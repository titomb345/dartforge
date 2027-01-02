mod ansi;
mod companion;
mod connection;
mod events;
mod storage;
mod web;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager};
use tokio::sync::{broadcast, mpsc};

use companion::CompanionState;
use connection::{Outgoing, SessionEvents};

/// The game connection
#[derive(Default)]
struct ConnectionState {
    cmd_tx: Mutex<Option<mpsc::Sender<Outgoing>>>,
    task_handle: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    /// The server agreed to GMCP on the current connection
    gmcp_on: Arc<AtomicBool>,
}

impl ConnectionState {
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

/// How long the page may take to save what it still holds when the window is
/// closed. A page that hangs must not keep the window open.
const LAST_SAVES: Duration = Duration::from_secs(2);

/// The window was asked to close, and the page was told
#[derive(Default)]
struct Closing(AtomicBool);

/// Give the page a moment to save, then close. Asked a second time, the window
/// closes at once.
fn on_window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    let tauri::WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if window.state::<Closing>().0.swap(true, Ordering::SeqCst)
        || window.emit(events::APP_CLOSING_EVENT, ()).is_err()
    {
        return;
    }
    api.prevent_close();
    let window = window.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(LAST_SAVES).await;
        let _ = window.destroy();
    });
}

/// The page has saved everything: the window can go
#[tauri::command]
fn saved_for_closing(window: tauri::Window, closing: tauri::State<'_, Closing>) {
    if closing.0.load(Ordering::SeqCst) {
        let _ = window.destroy();
    }
}

/// Where the connection's output and status go: the frontend and the
/// Mobile Companion
fn session_events(companion_state: &CompanionState) -> SessionEvents {
    SessionEvents {
        output: events::MUD_OUTPUT_EVENT,
        status: events::CONNECTION_STATUS_EVENT,
        gmcp: events::GMCP_EVENT,
        companion: Some(companion_state.broadcast_tx.clone()),
        last_status: companion_state.last_status.clone(),
    }
}

fn spawn_connection(
    app: &tauri::AppHandle,
    state: &ConnectionState,
    companion_state: &CompanionState,
) {
    state.stop();

    let (tx, rx) = mpsc::channel::<Outgoing>(100);
    *state.cmd_tx.lock().unwrap_or_else(|e| e.into_inner()) = Some(tx);

    let app_handle = app.clone();
    let events = session_events(companion_state);
    let gmcp_on = state.gmcp_on.clone();
    let join = tauri::async_runtime::spawn(async move {
        connection::connect(app_handle, rx, events, gmcp_on).await;
    });

    *state.task_handle.lock().unwrap_or_else(|e| e.into_inner()) = Some(join);
}

/// Send down the connection, if there is one
async fn send_out(state: &ConnectionState, out: Outgoing) -> Result<(), String> {
    let tx = {
        let guard = state.cmd_tx.lock().map_err(|e| e.to_string())?;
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
) -> Result<(), String> {
    send_out(&state, Outgoing::Line(command)).await
}

/// Send a GMCP message ("Package.Name <json>") to the server. An error when
/// the server hasn't agreed to GMCP on this connection.
#[tauri::command]
async fn send_gmcp(
    state: tauri::State<'_, ConnectionState>,
    message: String,
) -> Result<(), String> {
    if !state.gmcp_on.load(Ordering::SeqCst) {
        return Err("GMCP is not on for this connection".to_string());
    }
    send_out(&state, Outgoing::Gmcp(message)).await
}

/// Greet the GMCP server again (Core.Hello and Core.Supports.Set), if GMCP is
/// on: sent after login, in case the game keeps the login screen's apart
#[tauri::command]
async fn gmcp_hello(state: tauri::State<'_, ConnectionState>) -> Result<(), String> {
    if !state.gmcp_on.load(Ordering::SeqCst) {
        return Ok(());
    }
    send_out(&state, Outgoing::GmcpHello).await
}

/// Turn GMCP off and on again and greet anew, if GMCP is on: after a resumed
/// login the game may send no updates (src/lib/gmcpRestart.ts)
#[tauri::command]
async fn gmcp_restart(state: tauri::State<'_, ConnectionState>) -> Result<(), String> {
    if !state.gmcp_on.load(Ordering::SeqCst) {
        return Ok(());
    }
    send_out(&state, Outgoing::GmcpRestart).await
}

/// Whether the server agreed to GMCP on the current connection
#[tauri::command]
fn gmcp_status(state: tauri::State<'_, ConnectionState>) -> bool {
    state.gmcp_on.load(Ordering::SeqCst)
}

#[tauri::command]
async fn reconnect(
    app: tauri::AppHandle,
    state: tauri::State<'_, ConnectionState>,
    companion_state: tauri::State<'_, CompanionState>,
) -> Result<(), String> {
    spawn_connection(&app, &state, &companion_state);
    Ok(())
}

#[tauri::command]
async fn disconnect(
    app: tauri::AppHandle,
    state: tauri::State<'_, ConnectionState>,
    companion_state: tauri::State<'_, CompanionState>,
) -> Result<(), String> {
    state.stop();
    let events = session_events(&companion_state);
    connection::report_status(&app, &events, false, "Disconnected".to_string()).await;
    Ok(())
}

/// The backend's last known connection status. The TCP session lives in
/// this process, so it survives a webview reload; the frontend asks for this
/// on startup to pick the live session back up instead of assuming it's
/// disconnected.
#[tauri::command]
async fn get_connection_status(
    companion_state: tauri::State<'_, CompanionState>,
) -> Result<crate::events::ConnectionStatusPayload, String> {
    let status = companion_state.last_status.lock().await.clone();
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
    let (broadcast_tx, _) = broadcast::channel::<companion::CompanionMessage>(1024);

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .on_window_event(on_window_event)
        .manage(Closing::default())
        .manage(ConnectionState::default())
        .manage(CompanionState::new(broadcast_tx))
        .invoke_handler(tauri::generate_handler![
            send_command,
            send_gmcp,
            gmcp_hello,
            gmcp_restart,
            gmcp_status,
            reconnect,
            disconnect,
            get_connection_status,
            saved_for_closing,
            companion::start_companion,
            companion::stop_companion,
            companion::get_companion_info,
            companion::get_companion_clients,
            companion::broadcast_companion_output,
            companion::broadcast_companion_history,
            companion::broadcast_companion_vitals,
            companion::broadcast_companion_config,
            companion::broadcast_companion_state,
            companion::broadcast_companion_news,
            companion::broadcast_companion_sound,
            storage::resolve_data_dir,
            storage::get_active_data_dir,
            storage::claim_shared_map,
            storage::read_data_file,
            storage::write_data_file,
            storage::data_file_changed,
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
            storage::describe_session_logs,
            storage::open_session_log,
            storage::read_session_log,
            storage::search_session_logs,
            storage::delete_session_log,
            storage::import_sound_file,
            storage::get_sound_base64,
            storage::remove_custom_sound,
            storage::list_custom_sounds,
            web::web_request,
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
