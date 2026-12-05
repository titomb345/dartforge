mod ansi;
mod companion;
mod connection;
mod events;
mod storage;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::Manager;
use tokio::sync::Mutex as TokioMutex;
use tokio::sync::{broadcast, mpsc};

use companion::CompanionState;
use connection::{LastStatus, Outgoing, SessionEvents};

/// The two game connections the app can hold at once: the main one, which
/// every panel, tracker and the Mobile Companion follow, and the beta tab's
/// (game screen, aliases and triggers only).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Session {
    Main,
    Beta,
}

impl Session {
    /// The frontend's name for a session; anything but "beta" is the main one.
    fn from_name(name: Option<&str>) -> Self {
        match name {
            Some("beta") => Session::Beta,
            _ => Session::Main,
        }
    }
}

#[derive(Default)]
struct SessionSlot {
    cmd_tx: Mutex<Option<mpsc::Sender<Outgoing>>>,
    task_handle: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    /// The server agreed to GMCP on the current connection
    gmcp_on: Arc<AtomicBool>,
}

impl SessionSlot {
    /// Drop the command sender and abort the connection task, if any
    fn stop(&self) {
        *self.cmd_tx.lock().unwrap_or_else(|e| e.into_inner()) = None;
        self.gmcp_on.store(false, Ordering::SeqCst);
        if let Some(h) = self
            .task_handle
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
        {
            h.abort();
        }
    }
}

struct ConnectionState {
    main: SessionSlot,
    beta: SessionSlot,
    /// The beta tab's last status (the main session's lives in CompanionState,
    /// which the companion also reads)
    beta_last_status: LastStatus,
}

impl ConnectionState {
    fn slot(&self, session: Session) -> &SessionSlot {
        match session {
            Session::Main => &self.main,
            Session::Beta => &self.beta,
        }
    }

    /// Where a session's output and status go. Only the main session reaches
    /// the Mobile Companion.
    fn events(&self, session: Session, companion_state: &CompanionState) -> SessionEvents {
        match session {
            Session::Main => SessionEvents {
                output: events::MUD_OUTPUT_EVENT,
                status: events::CONNECTION_STATUS_EVENT,
                gmcp: events::GMCP_EVENT,
                companion: Some(companion_state.broadcast_tx.clone()),
                last_status: companion_state.last_status.clone(),
            },
            Session::Beta => SessionEvents {
                output: events::BETA_MUD_OUTPUT_EVENT,
                status: events::BETA_CONNECTION_STATUS_EVENT,
                gmcp: events::BETA_GMCP_EVENT,
                companion: None,
                last_status: self.beta_last_status.clone(),
            },
        }
    }
}

fn spawn_connection(
    app: &tauri::AppHandle,
    state: &ConnectionState,
    companion_state: &CompanionState,
    session: Session,
    server: connection::Server,
) {
    let slot = state.slot(session);
    slot.stop();

    let (tx, rx) = mpsc::channel::<Outgoing>(100);
    *slot.cmd_tx.lock().unwrap_or_else(|e| e.into_inner()) = Some(tx);

    let app_handle = app.clone();
    let events = state.events(session, companion_state);
    let gmcp_on = slot.gmcp_on.clone();
    let join = tauri::async_runtime::spawn(async move {
        connection::connect(app_handle, rx, events, server, gmcp_on).await;
    });

    *slot.task_handle.lock().unwrap_or_else(|e| e.into_inner()) = Some(join);
}

/// Send down a session's connection, if it has one
async fn send_out(
    state: &ConnectionState,
    session: Option<String>,
    out: Outgoing,
) -> Result<(), String> {
    let tx = {
        let slot = state.slot(Session::from_name(session.as_deref()));
        let guard = slot.cmd_tx.lock().map_err(|e| e.to_string())?;
        guard.clone()
    };
    if let Some(tx) = tx {
        tx.send(out).await.map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("Not connected".to_string())
    }
}

#[tauri::command]
async fn send_command(
    state: tauri::State<'_, ConnectionState>,
    command: String,
    // "main" (default) or "beta"
    session: Option<String>,
) -> Result<(), String> {
    send_out(&state, session, Outgoing::Line(command)).await
}

/// Send a GMCP message ("Package.Name <json>") to the server. An error when
/// the server hasn't agreed to GMCP on this connection.
#[tauri::command]
async fn send_gmcp(
    state: tauri::State<'_, ConnectionState>,
    message: String,
    // "main" (default) or "beta"
    session: Option<String>,
) -> Result<(), String> {
    let slot = state.slot(Session::from_name(session.as_deref()));
    if !slot.gmcp_on.load(Ordering::SeqCst) {
        return Err("GMCP is not on for this connection".to_string());
    }
    send_out(&state, session, Outgoing::Gmcp(message)).await
}

/// Greet the GMCP server again (Core.Hello and Core.Supports.Set), if GMCP is
/// on: sent after login, in case the game keeps the login screen's apart
#[tauri::command]
async fn gmcp_hello(
    state: tauri::State<'_, ConnectionState>,
    // "main" (default) or "beta"
    session: Option<String>,
) -> Result<(), String> {
    let slot = state.slot(Session::from_name(session.as_deref()));
    if !slot.gmcp_on.load(Ordering::SeqCst) {
        return Ok(());
    }
    send_out(&state, session, Outgoing::GmcpHello).await
}

/// Whether the server agreed to GMCP on the session's current connection
#[tauri::command]
fn gmcp_status(
    state: tauri::State<'_, ConnectionState>,
    // "main" (default) or "beta"
    session: Option<String>,
) -> bool {
    state
        .slot(Session::from_name(session.as_deref()))
        .gmcp_on
        .load(Ordering::SeqCst)
}

#[tauri::command]
async fn reconnect(
    app: tauri::AppHandle,
    state: tauri::State<'_, ConnectionState>,
    companion_state: tauri::State<'_, CompanionState>,
    // "main" (default) or "beta"
    session: Option<String>,
    // "live" (default) or "beta"
    server: Option<String>,
) -> Result<(), String> {
    let session = Session::from_name(session.as_deref());
    let server = connection::Server::from_name(server.as_deref());
    spawn_connection(&app, &state, &companion_state, session, server);
    Ok(())
}

#[tauri::command]
async fn disconnect(
    app: tauri::AppHandle,
    state: tauri::State<'_, ConnectionState>,
    companion_state: tauri::State<'_, CompanionState>,
    // "main" (default) or "beta"
    session: Option<String>,
) -> Result<(), String> {
    let session = Session::from_name(session.as_deref());
    state.slot(session).stop();
    let events = state.events(session, &companion_state);
    connection::report_status(&app, &events, false, "Disconnected".to_string()).await;
    Ok(())
}

/// The backend's last known connection status. The TCP session lives in
/// this process, so it survives a webview reload; the frontend asks for this
/// on startup to pick the live session back up instead of assuming it's
/// disconnected.
#[tauri::command]
async fn get_connection_status(
    state: tauri::State<'_, ConnectionState>,
    companion_state: tauri::State<'_, CompanionState>,
    // "main" (default) or "beta"
    session: Option<String>,
) -> Result<crate::events::ConnectionStatusPayload, String> {
    let last_status = match Session::from_name(session.as_deref()) {
        Session::Main => &companion_state.last_status,
        Session::Beta => &state.beta_last_status,
    };
    let status = last_status.lock().await.clone();
    let (connected, message) = status.unwrap_or((false, "Connecting...".to_string()));
    Ok(crate::events::ConnectionStatusPayload { connected, message })
}

#[tauri::command]
fn read_system_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("Failed to read {path}: {e}"))
}

#[tauri::command]
fn write_system_file(path: String, content: String) -> Result<(), String> {
    // Ensure parent directory exists
    if let Some(parent) = std::path::Path::new(&path).parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory for {path}: {e}"))?;
    }
    std::fs::write(&path, &content).map_err(|e| format!("Failed to write {path}: {e}"))
}

const KEYRING_SERVICE: &str = "dartforge";

#[tauri::command]
fn store_credential(account: String, password: String) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &account)
        .map_err(|e| format!("Keyring error: {e}"))?;
    entry
        .set_password(&password)
        .map_err(|e| format!("Failed to store credential: {e}"))?;
    Ok(())
}

#[tauri::command]
fn get_credential(account: String) -> Result<Option<String>, String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &account)
        .map_err(|e| format!("Keyring error: {e}"))?;
    match entry.get_password() {
        Ok(password) => Ok(Some(password)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Failed to get credential: {e}")),
    }
}

#[tauri::command]
fn delete_credential(account: String) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &account)
        .map_err(|e| format!("Keyring error: {e}"))?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()), // Already gone
        Err(e) => Err(format!("Failed to delete credential: {e}")),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::init();

    // Create a long-lived broadcast channel for companion WebSocket clients
    let (broadcast_tx, _) = broadcast::channel::<companion::CompanionMessage>(256);

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(ConnectionState {
            main: SessionSlot::default(),
            beta: SessionSlot::default(),
            beta_last_status: Arc::new(TokioMutex::new(None)),
        })
        .manage(CompanionState::new(broadcast_tx))
        .invoke_handler(tauri::generate_handler![
            send_command,
            send_gmcp,
            gmcp_hello,
            gmcp_status,
            reconnect,
            disconnect,
            get_connection_status,
            companion::start_companion,
            companion::stop_companion,
            companion::get_companion_info,
            companion::get_companion_clients,
            companion::broadcast_companion_output,
            companion::broadcast_companion_history,
            companion::broadcast_companion_vitals,
            companion::broadcast_companion_config,
            companion::broadcast_companion_state,
            storage::resolve_data_dir,
            storage::get_active_data_dir,
            storage::read_data_file,
            storage::write_data_file,
            storage::read_text_file,
            storage::write_text_file,
            storage::delete_text_file,
            storage::copy_data_to_dir,
            storage::check_dir_valid,
            storage::create_backup,
            storage::list_backups,
            storage::restore_backup,
            storage::prune_backups,
            storage::append_to_log,
            storage::list_session_logs,
            storage::read_session_log,
            storage::search_session_logs,
            storage::delete_session_log,
            storage::import_sound_file,
            storage::get_sound_base64,
            storage::remove_custom_sound,
            storage::list_custom_sounds,
            read_system_file,
            write_system_file,
            store_credential,
            get_credential,
            delete_credential,
        ])
        .setup(|app| {
            // Initialize storage state with default app data dir
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Failed to get app data dir: {e}"))?;
            if let Err(e) = std::fs::create_dir_all(&data_dir) {
                log::warn!("Failed to create data dir {}: {e}", data_dir.display());
            }
            app.manage(storage::StorageState::new(data_dir));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
