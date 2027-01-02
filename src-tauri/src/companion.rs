use std::collections::{HashMap, VecDeque};
use std::io::{Cursor, Read, Write};
use std::net::SocketAddr;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::extract::ws::{Message, WebSocket};
use axum::extract::{Path as UrlPath, RawQuery, State, WebSocketUpgrade};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use log::{error, info, warn};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{broadcast, oneshot, Mutex};
use tokio::time::{Instant, MissedTickBehavior};

use crate::storage::{read_custom_sound, StorageState};

// ── Events ──────────────────────────────────────────────────────────

pub const COMPANION_COMMAND_EVENT: &str = "companion:command";
pub const COMPANION_RECONNECT_EVENT: &str = "companion:reconnect";
pub const COMPANION_DISCONNECT_EVENT: &str = "companion:disconnect";
pub const COMPANION_QUICKBUTTON_EVENT: &str = "companion:quickbutton";
/// What the page asks of the app itself: its panels, not the game.
pub const COMPANION_ASK_EVENT: &str = "companion:ask";
/// Emitted whenever a phone connects or disconnects, with the live count.
pub const COMPANION_CLIENTS_EVENT: &str = "companion:clients";

#[derive(Clone, Serialize, Deserialize)]
pub struct CompanionQuickButtonPayload {
    pub id: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct CompanionCommandPayload {
    pub command: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct CompanionClientsPayload {
    pub count: usize,
}

// ── Keepalive / shutdown timing ─────────────────────────────────────

/// How often the server pings each phone so a dead socket is noticed.
const PING_INTERVAL: Duration = Duration::from_secs(20);
/// A socket with no inbound traffic at all (pong, command, anything) for this
/// long is treated as dead and closed.
const LIVENESS_TIMEOUT: Duration = Duration::from_secs(45);
/// How long a closing socket gets to flush its goodbye before we give up on it.
const CLOSE_GRACE: Duration = Duration::from_secs(2);
/// How long stop/restart waits for phones to acknowledge the shutdown notice
/// before moving on regardless.
const SHUTDOWN_DRAIN: Duration = Duration::from_secs(1);

// ── Broadcast message type ──────────────────────────────────────────

#[derive(Clone, Debug)]
pub enum CompanionMessage {
    MudOutput {
        data: String,
        /// `ReplayBuffer::end` with it: what a page has when it comes back
        end: u64,
    },
    ConnectionStatus {
        connected: bool,
        message: String,
    },
    CommandHistory {
        history: Vec<String>,
    },
    /// One more command: it comes first, any earlier one like it goes, and the
    /// `kept` newest stay. The whole history is far larger, and would go out
    /// with every command.
    CommandSent {
        command: String,
        kept: usize,
    },
    /// Parsed character status readouts (health, hunger, alignment, …) already
    /// resolved to display label + color on the desktop side. Sent as an opaque
    /// JSON array so the companion can render the status bar without re-parsing.
    Vitals {
        readouts: serde_json::Value,
    },
    /// Companion-relevant settings mirrored from the desktop client (e.g. the
    /// user's customizable numpad mappings). Opaque JSON object.
    Config {
        config: serde_json::Value,
    },
    /// Generic keyed live-state feed (e.g. "clock", "who", "counters",
    /// "quickbuttons"). The latest value per key is replayed to new clients.
    State {
        key: String,
        data: serde_json::Value,
    },
    /// Something that is only worth telling now: an answer to a page, or what
    /// changed since. Never replayed: a page asks for the whole of it.
    News {
        key: String,
        data: serde_json::Value,
    },
    /// The desktop just played this sound; phones play it too. Never replayed.
    Sound {
        name: String,
    },
    /// The server is going away (stop or port change). Every socket forwards
    /// a `server/stopping` notice to its phone and closes itself.
    Shutdown,
}

impl CompanionMessage {
    /// The wire form sent to the page. One place for every JSON shape so the
    /// replay burst and the live stream can never drift apart.
    fn to_json(&self) -> String {
        let value = match self {
            CompanionMessage::MudOutput { data, end } => serde_json::json!({
                "type": "output",
                "data": data,
                "end": end
            }),
            CompanionMessage::ConnectionStatus { connected, message } => serde_json::json!({
                "type": "status",
                "connected": connected,
                "message": message
            }),
            CompanionMessage::CommandHistory { history } => serde_json::json!({
                "type": "history",
                "history": history
            }),
            CompanionMessage::CommandSent { command, kept } => serde_json::json!({
                "type": "sent",
                "command": command,
                "kept": kept
            }),
            CompanionMessage::Vitals { readouts } => serde_json::json!({
                "type": "vitals",
                "readouts": readouts
            }),
            CompanionMessage::Config { config } => serde_json::json!({
                "type": "config",
                "config": config
            }),
            CompanionMessage::State { key, data } => serde_json::json!({
                "type": "state",
                "key": key,
                "data": data
            }),
            CompanionMessage::News { key, data } => serde_json::json!({
                "type": "news",
                "key": key,
                "data": data
            }),
            CompanionMessage::Sound { name } => serde_json::json!({
                "type": "sound",
                "name": name
            }),
            CompanionMessage::Shutdown => serde_json::json!({
                "type": "server",
                "event": "stopping"
            }),
        };
        value.to_string()
    }
}

/// `run`: whose `end`s those of the text are. `goes_on`: the text is what came
/// after the text the page has.
fn replay_start(run: &str, goes_on: bool) -> String {
    serde_json::json!({
        "type": "replay",
        "phase": "start",
        "run": run,
        "goesOn": goes_on
    })
    .to_string()
}

fn replay_end() -> String {
    serde_json::json!({ "type": "replay", "phase": "end" }).to_string()
}

fn ping_json() -> String {
    serde_json::json!({ "type": "ping" }).to_string()
}

// ── Replay buffer ───────────────────────────────────────────────────

/// The game's last text, so that a page that connects (again) can scroll back
/// instead of starting on a blank screen. It is counted in lines: counted in
/// pieces as they came, what a hidden line leaves behind (a color reset) pushed
/// the text out during a long fight with its lines hidden.
const REPLAY_LINES: usize = 1500;
const REPLAY_BYTES: usize = 400_000;
/// Small pieces are kept, and sent, as one of up to this size
const REPLAY_PIECE: usize = 8_000;
const COLOR_RESET: &str = "\x1b[0m";

#[derive(Default)]
pub struct ReplayBuffer {
    pieces: VecDeque<String>,
    lines: usize,
    bytes: usize,
    /// All that ever went in, in bytes
    end: u64,
    /// Another one each time the app starts: `end` begins again then
    run: String,
}

impl ReplayBuffer {
    pub fn new() -> Self {
        let started = SystemTime::now().duration_since(UNIX_EPOCH);
        Self {
            run: started.unwrap_or_default().as_nanos().to_string(),
            ..Self::default()
        }
    }

    /// False when it changes nothing on a page: a color reset after another
    fn push(&mut self, data: &str) -> bool {
        let only_resets = data.split(COLOR_RESET).all(str::is_empty);
        let last = self.pieces.back_mut();
        if only_resets && last.as_ref().is_none_or(|l| l.ends_with(COLOR_RESET)) {
            return false;
        }
        match last {
            Some(last) if last.len() + data.len() <= REPLAY_PIECE => last.push_str(data),
            _ => self.pieces.push_back(data.to_string()),
        }
        self.lines += line_ends(data);
        self.bytes += data.len();
        self.end += data.len() as u64;
        while self.pieces.len() > 1 && (self.lines > REPLAY_LINES || self.bytes > REPLAY_BYTES) {
            if let Some(oldest) = self.pieces.pop_front() {
                self.lines -= line_ends(&oldest);
                self.bytes -= oldest.len();
            }
        }
        true
    }

    /// Each with its `end`
    fn snapshot(&self) -> Vec<(String, u64)> {
        let mut end = self.end - self.bytes as u64;
        self.pieces
            .iter()
            .map(|piece| {
                end += piece.len() as u64;
                (piece.clone(), end)
            })
            .collect()
    }

    /// What came after the text a page has: it was away for a moment (a phone
    /// that slept), and need not get all of it again. `had` is "run-end" as the
    /// page says it; None when that is another run, or too long ago.
    fn since(&self, had: &str) -> Option<Vec<(String, u64)>> {
        let (run, had) = had.split_once('-')?;
        let had: u64 = had.parse().ok()?;
        if run != self.run || had > self.end || had < self.end - self.bytes as u64 {
            return None;
        }
        self.snapshot()
            .into_iter()
            .filter(|(_, end)| *end > had)
            .map(|(piece, end)| {
                let missing = usize::try_from(end - had).ok()?.min(piece.len());
                Some((piece.get(piece.len() - missing..)?.to_string(), end))
            })
            .collect()
    }
}

fn line_ends(text: &str) -> usize {
    text.bytes().filter(|&b| b == b'\n').count()
}

// ── Shared state ────────────────────────────────────────────────────

/// State shared between the axum server handlers.
struct AxumState {
    broadcast_tx: broadcast::Sender<CompanionMessage>,
    replay: Arc<Mutex<ReplayBuffer>>,
    last_status: Arc<Mutex<Option<(bool, String)>>>,
    last_history: Arc<Mutex<Vec<String>>>,
    last_vitals: Arc<Mutex<Option<serde_json::Value>>>,
    last_config: Arc<Mutex<Option<serde_json::Value>>>,
    last_states: Arc<Mutex<HashMap<String, serde_json::Value>>>,
    clients: Arc<AtomicUsize>,
    app_handle: AppHandle,
}

/// Tauri-managed state for the companion feature.
pub struct CompanionState {
    pub broadcast_tx: broadcast::Sender<CompanionMessage>,
    pub replay: Arc<Mutex<ReplayBuffer>>,
    pub last_status: Arc<Mutex<Option<(bool, String)>>>,
    pub last_history: Arc<Mutex<Vec<String>>>,
    pub last_vitals: Arc<Mutex<Option<serde_json::Value>>>,
    pub last_config: Arc<Mutex<Option<serde_json::Value>>>,
    pub last_states: Arc<Mutex<HashMap<String, serde_json::Value>>>,
    /// Number of phones currently holding an open WebSocket.
    pub clients: Arc<AtomicUsize>,
    server_handle: Mutex<Option<tokio::task::JoinHandle<()>>>,
    running_port: Mutex<Option<u16>>,
}

impl CompanionState {
    pub fn new(broadcast_tx: broadcast::Sender<CompanionMessage>) -> Self {
        Self {
            broadcast_tx,
            replay: Arc::new(Mutex::new(ReplayBuffer::new())),
            last_status: Arc::new(Mutex::new(None)),
            last_history: Arc::new(Mutex::new(Vec::new())),
            last_vitals: Arc::new(Mutex::new(None)),
            last_config: Arc::new(Mutex::new(None)),
            last_states: Arc::new(Mutex::new(HashMap::new())),
            clients: Arc::new(AtomicUsize::new(0)),
            server_handle: Mutex::new(None),
            running_port: Mutex::new(None),
        }
    }
}

// ── Client counting ─────────────────────────────────────────────────

fn emit_client_count(app: &AppHandle, count: usize) {
    if let Err(e) = app.emit(COMPANION_CLIENTS_EVENT, CompanionClientsPayload { count }) {
        warn!("Failed to emit companion client count: {e}");
    }
}

/// Counts one connected phone for as long as it lives. Dropping it (on any
/// exit path out of `handle_ws`: hang-up, keepalive timeout, server shutdown)
/// decrements the count and tells the desktop.
struct ClientGuard {
    clients: Arc<AtomicUsize>,
    app: AppHandle,
}

impl ClientGuard {
    fn connect(state: &AxumState) -> Self {
        let count = state.clients.fetch_add(1, Ordering::SeqCst) + 1;
        info!("Companion client connected ({count} online)");
        emit_client_count(&state.app_handle, count);
        Self {
            clients: state.clients.clone(),
            app: state.app_handle.clone(),
        }
    }
}

impl Drop for ClientGuard {
    fn drop(&mut self) {
        let count = self
            .clients
            .fetch_sub(1, Ordering::SeqCst)
            .saturating_sub(1);
        info!("Companion client disconnected ({count} online)");
        emit_client_count(&self.app, count);
    }
}

// ── QR code generation ──────────────────────────────────────────────

fn generate_qr_svg(url: &str) -> String {
    use qrcode::render::svg;
    use qrcode::QrCode;

    match QrCode::new(url.as_bytes()) {
        Ok(code) => code
            .render::<svg::Color>()
            .min_dimensions(200, 200)
            .max_dimensions(300, 300)
            .dark_color(svg::Color("#f8f8f2"))
            .light_color(svg::Color("#282a36"))
            .quiet_zone(false)
            .build(),
        Err(_) => String::new(),
    }
}

// ── Tauri commands ──────────────────────────────────────────────────

#[derive(Serialize)]
pub struct CompanionInfo {
    pub running: bool,
    pub port: u16,
    pub local_ip: String,
    /// Numeric address link. Always works on the same WiFi but changes
    /// whenever the router hands this machine a new address.
    pub url: String,
    /// Name-based link (`http://<computer-name>.local:<port>`), resolved by
    /// the phone over mDNS so it survives address changes. None when the
    /// machine's name is unknown or not usable as a hostname.
    pub name_url: Option<String>,
    pub qr_svg: String,
}

/// This machine's name as a usable mDNS hostname (lowercase, letters,
/// digits and dashes only), read at runtime so it is never baked in.
fn mdns_host_name() -> Option<String> {
    let raw = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()?;
    let name = raw.trim().trim_end_matches(".local").to_lowercase();
    let valid = !name.is_empty()
        && name.len() <= 63
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        && !name.starts_with('-')
        && !name.ends_with('-');
    valid.then_some(name)
}

/// Called by the frontend to broadcast post-gag output to companion clients.
///
/// The push and the send happen under the replay lock on purpose: `handle_ws`
/// snapshots the buffer and subscribes to the stream under that same lock, so
/// a chunk ends up in exactly one of the two, never both and never neither.
#[tauri::command]
pub async fn broadcast_companion_output(
    state: tauri::State<'_, CompanionState>,
    data: String,
) -> Result<(), String> {
    let mut replay = state.replay.lock().await;
    if replay.push(&data) {
        let _ = state.broadcast_tx.send(CompanionMessage::MudOutput {
            data,
            end: replay.end,
        });
    }
    Ok(())
}

/// Called by the frontend to sync command history to companion clients.
#[tauri::command]
pub async fn broadcast_companion_history(
    state: tauri::State<'_, CompanionState>,
    history: Vec<String>,
) -> Result<(), String> {
    // (Sent under the lock: what is told as a change must come in order)
    let mut last = state.last_history.lock().await;
    if *last == history {
        return Ok(());
    }
    let _ = state.broadcast_tx.send(history_news(&last, &history));
    *last = history;
    Ok(())
}

/// What tells a page that has `last` of the history as it is now
fn history_news(last: &[String], now: &[String]) -> CompanionMessage {
    if let Some(command) = now.first() {
        let rest = last.iter().filter(|c| *c != command);
        if std::iter::once(command).chain(rest).take(now.len()).eq(now) {
            return CompanionMessage::CommandSent {
                command: command.clone(),
                kept: now.len(),
            };
        }
    }
    CompanionMessage::CommandHistory {
        history: now.to_vec(),
    }
}

/// Called by the frontend to push parsed character status readouts to companion
/// clients. `readouts` is an opaque JSON array built on the desktop side.
#[tauri::command]
pub async fn broadcast_companion_vitals(
    state: tauri::State<'_, CompanionState>,
    readouts: serde_json::Value,
) -> Result<(), String> {
    *state.last_vitals.lock().await = Some(readouts.clone());
    let _ = state
        .broadcast_tx
        .send(CompanionMessage::Vitals { readouts });
    Ok(())
}

/// Called by the frontend to mirror companion-relevant settings (e.g. the
/// user's numpad mappings) to companion clients. `config` is an opaque JSON
/// object.
#[tauri::command]
pub async fn broadcast_companion_config(
    state: tauri::State<'_, CompanionState>,
    config: serde_json::Value,
) -> Result<(), String> {
    *state.last_config.lock().await = Some(config.clone());
    let _ = state.broadcast_tx.send(CompanionMessage::Config { config });
    Ok(())
}

/// Called by the frontend to push a keyed live-state feed (clock, who,
/// counters, quick buttons, …) to companion clients. The latest value per key
/// is retained and replayed to new clients.
#[tauri::command]
pub async fn broadcast_companion_state(
    state: tauri::State<'_, CompanionState>,
    key: String,
    data: serde_json::Value,
) -> Result<(), String> {
    state
        .last_states
        .lock()
        .await
        .insert(key.clone(), data.clone());
    let _ = state
        .broadcast_tx
        .send(CompanionMessage::State { key, data });
    Ok(())
}

/// Called by the frontend with something that is only worth telling now.
#[tauri::command]
pub fn broadcast_companion_news(
    state: tauri::State<'_, CompanionState>,
    key: String,
    data: serde_json::Value,
) {
    let _ = state
        .broadcast_tx
        .send(CompanionMessage::News { key, data });
}

/// Called by the frontend whenever it plays a notification sound.
#[tauri::command]
pub fn broadcast_companion_sound(state: tauri::State<'_, CompanionState>, name: String) {
    let _ = state.broadcast_tx.send(CompanionMessage::Sound { name });
}

/// Tear down the running server, if any: stop accepting, tell every phone the
/// server is stopping so their sockets close, wait briefly for them to go, and
/// wait for the serve task to actually finish so the port is free again.
async fn shutdown_server(state: &CompanionState) {
    let handle = state.server_handle.lock().await.take();
    let Some(handle) = handle else {
        return;
    };

    // Stop accepting first so no new phone can slip in after the notice goes
    // out. Sockets already upgraded run in their own tasks and are unaffected.
    handle.abort();

    let _ = state.broadcast_tx.send(CompanionMessage::Shutdown);
    let deadline = Instant::now() + SHUTDOWN_DRAIN;
    while state.clients.load(Ordering::SeqCst) > 0 && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(25)).await;
    }

    // The abort is asynchronous; a fast port change would otherwise try to
    // bind before the old listener is actually gone and report a bogus
    // "port in use" failure.
    let _ = handle.await;
    info!("Companion server stopped");
}

#[tauri::command]
pub async fn start_companion(
    app: AppHandle,
    state: tauri::State<'_, CompanionState>,
    port: u16,
) -> Result<CompanionInfo, String> {
    shutdown_server(&state).await;

    let local_ip = local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string());

    let url = format!("http://{local_ip}:{port}");
    let name_url = mdns_host_name().map(|h| format!("http://{h}.local:{port}"));
    // The QR always carries the numeric address: it works in every phone
    // browser. The name link is offered alongside for browsers that can
    // resolve it (Chrome on Android, Safari on iPhone; not Firefox).
    let qr_svg = generate_qr_svg(&url);

    let axum_state = Arc::new(AxumState {
        broadcast_tx: state.broadcast_tx.clone(),
        replay: state.replay.clone(),
        last_status: state.last_status.clone(),
        last_history: state.last_history.clone(),
        last_vitals: state.last_vitals.clone(),
        last_config: state.last_config.clone(),
        last_states: state.last_states.clone(),
        clients: state.clients.clone(),
        app_handle: app,
    });

    let router = Router::new()
        .route("/", get(serve_page))
        .route("/assets/*path", get(serve_asset))
        .route("/ws", get(ws_upgrade))
        .route("/manifest.webmanifest", get(serve_manifest))
        .route("/icon-256.png", get(serve_icon_256))
        .route("/icon-512.png", get(serve_icon_512))
        .route("/sound/:name", get(serve_sound))
        .with_state(axum_state);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Failed to bind port {port}: {e}"))?;

    info!("Companion server starting on {addr}");

    let handle = tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, router).await {
            error!("Companion server error: {e}");
        }
    });

    *state.server_handle.lock().await = Some(handle);
    *state.running_port.lock().await = Some(port);

    Ok(CompanionInfo {
        running: true,
        port,
        local_ip,
        url,
        name_url,
        qr_svg,
    })
}

#[tauri::command]
pub async fn stop_companion(state: tauri::State<'_, CompanionState>) -> Result<(), String> {
    shutdown_server(&state).await;
    *state.running_port.lock().await = None;
    Ok(())
}

#[tauri::command]
pub async fn get_companion_info(
    state: tauri::State<'_, CompanionState>,
) -> Result<CompanionInfo, String> {
    let port = state.running_port.lock().await;
    let running = port.is_some();
    let port_val = port.unwrap_or(3333);

    let local_ip = local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string());

    let url = if running {
        format!("http://{local_ip}:{port_val}")
    } else {
        String::new()
    };

    let name_url = if running {
        mdns_host_name().map(|h| format!("http://{h}.local:{port_val}"))
    } else {
        None
    };

    // Numeric address in the QR (works everywhere); the name link is shown
    // beside it for browsers that can resolve it.
    let qr_svg = if running {
        generate_qr_svg(&url)
    } else {
        String::new()
    };

    Ok(CompanionInfo {
        running,
        port: port_val,
        local_ip,
        url,
        name_url,
        qr_svg,
    })
}

/// Number of phones currently connected to the companion server.
#[tauri::command]
pub fn get_companion_clients(state: tauri::State<'_, CompanionState>) -> usize {
    state.clients.load(Ordering::SeqCst)
}

// ── Axum handlers ───────────────────────────────────────────────────

/// The phone's page is built with the app (companion.html, src/companion).
/// Never kept by the browser: it belongs to this version of DartForge.
async fn serve_page(State(state): State<Arc<AxumState>>) -> Response {
    match state
        .app_handle
        .asset_resolver()
        .get("companion.html".into())
    {
        Some(page) => ([(header::CACHE_CONTROL, "no-store")], Html(page.bytes)).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            "This page is not built yet. Run: npm run build",
        )
            .into_response(),
    }
}

async fn serve_asset(
    UrlPath(path): UrlPath<String>,
    headers: HeaderMap,
    State(state): State<Arc<AxumState>>,
) -> Response {
    let Some(asset) = state
        .app_handle
        .asset_resolver()
        .get(format!("assets/{path}"))
    else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let head = [
        (header::CONTENT_TYPE, asset.mime_type),
        // (Their names change with what they hold)
        (header::CACHE_CONTROL, KEEP.into()),
        (header::VARY, "accept-encoding".into()),
    ];
    let packed = takes_gzip(&headers).then(|| gzip(&asset.bytes)).flatten();
    match packed {
        Some(small) => (head, [(header::CONTENT_ENCODING, "gzip")], small).into_response(),
        None => (head, asset.bytes).into_response(),
    }
}

/// For what never changes under its address
const KEEP: &str = "max-age=31536000, immutable";

fn takes_gzip(headers: &HeaderMap) -> bool {
    headers
        .get(header::ACCEPT_ENCODING)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.contains("gzip"))
}

/// Packed for the way to the phone: code is a third as large then. Done by the
/// crate that writes the backups: what a zip holds of a file is what a gzip
/// holds, between another head and tail.
fn gzip(bytes: &[u8]) -> Option<Vec<u8>> {
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    zip.start_file("page", options).ok()?;
    zip.write_all(bytes).ok()?;
    let mut zip = zip::ZipArchive::new(zip.finish().ok()?).ok()?;
    let mut packed = zip.by_index_raw(0).ok()?;
    // Deflated, with no name, time or comment, by no system in particular
    let mut out = vec![0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255];
    packed.read_to_end(&mut out).ok()?;
    out.extend(packed.crc32().to_le_bytes());
    out.extend((bytes.len() as u32).to_le_bytes());
    Some(out)
}

/// Web app manifest so Android's "Add to Home screen" installs the companion
/// as a standalone app instead of a browser bookmark.
async fn serve_manifest() -> impl IntoResponse {
    let manifest = serde_json::json!({
        "name": "DartForge Companion",
        "short_name": "DartForge",
        "start_url": "/",
        "display": "standalone",
        "background_color": "#0d0d0d",
        "theme_color": "#0d0d0d",
        "icons": [
            { "src": "/icon-256.png", "sizes": "256x256", "type": "image/png" },
            { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }
        ]
    });
    (
        [(header::CONTENT_TYPE, "application/manifest+json")],
        manifest.to_string(),
    )
}

/// 256x256 app icon (src-tauri/icons/128x128@2x.png).
const ICON_256: &[u8] = include_bytes!("../icons/128x128@2x.png");
/// 512x512 app icon (src-tauri/icons/icon.png).
const ICON_512: &[u8] = include_bytes!("../icons/icon.png");

async fn serve_icon_256() -> impl IntoResponse {
    ([(header::CONTENT_TYPE, "image/png")], ICON_256)
}

async fn serve_icon_512() -> impl IntoResponse {
    ([(header::CONTENT_TYPE, "image/png")], ICON_512)
}

const CHIME_1: &[u8] = include_bytes!("../../public/chime1.wav");
const CHIME_2: &[u8] = include_bytes!("../../public/chime2.wav");

/// The sound the desktop plays under this name: the user's own file, or a
/// built-in chime they haven't replaced.
fn load_sound(sounds_dir: &Path, name: &str) -> Option<(Vec<u8>, &'static str)> {
    read_custom_sound(sounds_dir, name).or_else(|| match name {
        "chime1" => Some((CHIME_1.to_vec(), "audio/wav")),
        "chime2" => Some((CHIME_2.to_vec(), "audio/wav")),
        _ => None,
    })
}

async fn serve_sound(
    UrlPath(name): UrlPath<String>,
    RawQuery(query): RawQuery,
    State(state): State<Arc<AxumState>>,
) -> impl IntoResponse {
    let sounds_dir = state
        .app_handle
        .state::<StorageState>()
        .get_dir()
        .join("sounds");
    // The page asks for the sounds as of a `rev`, which is another one whenever
    // the desktop's sounds change
    let cache = match query {
        Some(q) if q.starts_with("rev=") => KEEP,
        _ => "no-store",
    };
    load_sound(&sounds_dir, &name)
        .map(|(bytes, mime)| {
            (
                [(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, cache)],
                bytes,
            )
        })
        .ok_or(StatusCode::NOT_FOUND)
}

/// Is this our own page, or no page at all (a script)? A browser lets any web
/// page open a socket to this computer and says in `Origin` which one it is:
/// without this check a site visited here could play the game. The name must be
/// one only a home network gives out, since a site can point its own at us.
fn is_our_page(origin: Option<&str>, host: Option<&str>) -> bool {
    let Some(origin) = origin else {
        return true;
    };
    let from = origin.split_once("://").map_or(origin, |(_, rest)| rest);
    if host != Some(from) {
        return false;
    }
    if from.starts_with('[') || from.parse::<SocketAddr>().is_ok() {
        return true;
    }
    let name = from.rsplit_once(':').map_or(from, |(name, _)| name);
    let name = name.to_ascii_lowercase();
    name.parse::<std::net::IpAddr>().is_ok()
        || !name.contains('.')
        || HOME_NAMES.iter().any(|end| name.ends_with(end))
}

/// How names at home end: no site on the internet can have one
const HOME_NAMES: [&str; 9] = [
    ".local",
    ".lan",
    ".home",
    ".home.arpa",
    ".internal",
    ".localdomain",
    ".localhost",
    ".fritz.box",
    ".ts.net",
];

async fn ws_upgrade(
    ws: WebSocketUpgrade,
    headers: HeaderMap,
    RawQuery(query): RawQuery,
    State(state): State<Arc<AxumState>>,
) -> Response {
    let header = |name| headers.get(name).and_then(|v| v.to_str().ok());
    let origin = header(header::ORIGIN);
    // (An unreadable one is not ours)
    let unreadable = origin.is_none() && headers.contains_key(header::ORIGIN);
    if unreadable || !is_our_page(origin, header(header::HOST)) {
        warn!("Companion: refused a page from elsewhere ({origin:?})");
        return StatusCode::FORBIDDEN.into_response();
    }
    // (A page that comes back says how much of the text it has)
    let had = query.and_then(|q| q.strip_prefix("had=").map(String::from));
    ws.on_upgrade(move |socket| handle_ws(socket, state, had))
}

async fn handle_ws(socket: WebSocket, state: Arc<AxumState>, had: Option<String>) {
    let (mut ws_tx, mut ws_rx) = socket.split();

    // Counted for the desktop until this function returns, whichever way it
    // leaves (hang-up, keepalive timeout, server shutdown, send failure).
    let _client = ClientGuard::connect(&state);

    // Snapshot the scrollback and subscribe to the live stream under the same
    // lock that broadcast_companion_output pushes + sends under, so a chunk
    // lands in exactly one of the two. Then let go of the lock: nothing is
    // ever sent while a lock is held, or one slow phone would stall every
    // broadcast for everyone.
    let (mut broadcast_rx, start, chunks) = {
        let buffer = state.replay.lock().await;
        let since = had.and_then(|had| buffer.since(&had));
        (
            state.broadcast_tx.subscribe(),
            replay_start(&buffer.run, since.is_some()),
            since.unwrap_or_else(|| buffer.snapshot()),
        )
    };
    let status = state.last_status.lock().await.clone();
    let history = state.last_history.lock().await.clone();
    let vitals = state.last_vitals.lock().await.clone();
    let config = state.last_config.lock().await.clone();
    let states: Vec<(String, serde_json::Value)> = state
        .last_states
        .lock()
        .await
        .iter()
        .map(|(key, data)| (key.clone(), data.clone()))
        .collect();

    // The whole catch-up burst, wrapped in markers: the page wipes its stale
    // scrollback on "start" (unless it goes on) and knows it is current on "end".
    let mut replay: Vec<String> = Vec::with_capacity(chunks.len() + states.len() + 6);
    replay.push(start);
    replay.extend(
        chunks
            .into_iter()
            .map(|(data, end)| CompanionMessage::MudOutput { data, end }.to_json()),
    );
    if let Some((connected, message)) = status {
        replay.push(CompanionMessage::ConnectionStatus { connected, message }.to_json());
    }
    if !history.is_empty() {
        replay.push(CompanionMessage::CommandHistory { history }.to_json());
    }
    if let Some(readouts) = vitals {
        replay.push(CompanionMessage::Vitals { readouts }.to_json());
    }
    if let Some(config) = config {
        replay.push(CompanionMessage::Config { config }.to_json());
    }
    replay.extend(
        states
            .into_iter()
            .map(|(key, data)| CompanionMessage::State { key, data }.to_json()),
    );
    replay.push(replay_end());

    for json in replay {
        if ws_tx.send(Message::Text(json)).await.is_err() {
            return;
        }
    }

    // The receive side fires this when it gives up on the socket so the send
    // side can say goodbye with a proper Close frame.
    let (close_tx, mut close_rx) = oneshot::channel::<()>();

    // Task: broadcast → WebSocket client, plus the 20s keepalive ping.
    let mut send_task = tokio::spawn(async move {
        let mut ping = tokio::time::interval_at(Instant::now() + PING_INTERVAL, PING_INTERVAL);
        ping.set_missed_tick_behavior(MissedTickBehavior::Delay);

        loop {
            let json = tokio::select! {
                _ = &mut close_rx => break,
                _ = ping.tick() => ping_json(),
                received = broadcast_rx.recv() => match received {
                    Ok(CompanionMessage::Shutdown) => {
                        let _ = ws_tx
                            .send(Message::Text(CompanionMessage::Shutdown.to_json()))
                            .await;
                        break;
                    }
                    Ok(msg) => msg.to_json(),
                    Err(broadcast::error::RecvError::Lagged(skipped)) => {
                        // The phone fell behind the broadcast ring.
                        warn!("Companion client fell {skipped} messages behind; closing");
                        // Lines of the game, and perhaps a piece of the map:
                        // only a fresh start puts all of it right.
                        break;
                    }
                    Err(broadcast::error::RecvError::Closed) => break,
                },
            };
            if ws_tx.send(Message::Text(json)).await.is_err() {
                break;
            }
        }

        // Explicit goodbye so the phone sees a clean close instead of a
        // dropped TCP connection. Bounded: a wedged socket must not hold us.
        let _ = tokio::time::timeout(CLOSE_GRACE, ws_tx.send(Message::Close(None))).await;
    });

    // Task: WebSocket client → frontend (via Tauri event for full command
    // processing). Any inbound frame, pong or otherwise, counts as liveness;
    // 45s of silence means the phone is gone.
    let app_handle = state.app_handle.clone();
    let mut recv_task = tokio::spawn(async move {
        loop {
            let msg = match tokio::time::timeout(LIVENESS_TIMEOUT, ws_rx.next()).await {
                Ok(Some(Ok(msg))) => msg,
                Ok(Some(Err(e))) => {
                    info!("Companion socket error: {e}");
                    break;
                }
                Ok(None) => break,
                Err(_) => {
                    warn!(
                        "Companion client silent for {}s; closing",
                        LIVENESS_TIMEOUT.as_secs()
                    );
                    break;
                }
            };

            let text = match msg {
                Message::Text(text) => text,
                Message::Close(_) => break,
                // Binary / protocol ping / protocol pong: liveness only.
                _ => continue,
            };

            // Check for special control messages (JSON with "type" field)
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) {
                if let Some(msg_type) = json.get("type").and_then(|v| v.as_str()) {
                    match msg_type {
                        "pong" => continue,
                        "reconnect" => {
                            if let Err(e) = app_handle.emit(COMPANION_RECONNECT_EVENT, ()) {
                                warn!("Failed to emit companion reconnect: {e}");
                            }
                            continue;
                        }
                        "disconnect" => {
                            if let Err(e) = app_handle.emit(COMPANION_DISCONNECT_EVENT, ()) {
                                warn!("Failed to emit companion disconnect: {e}");
                            }
                            continue;
                        }
                        "ask" => {
                            if let Err(e) = app_handle.emit(COMPANION_ASK_EVENT, &json) {
                                warn!("Failed to emit companion ask: {e}");
                            }
                            continue;
                        }
                        "quickbutton" => {
                            if let Some(id) = json.get("id").and_then(|v| v.as_str()) {
                                if let Err(e) = app_handle.emit(
                                    COMPANION_QUICKBUTTON_EVENT,
                                    CompanionQuickButtonPayload { id: id.to_string() },
                                ) {
                                    warn!("Failed to emit companion quickbutton: {e}");
                                }
                            }
                            continue;
                        }
                        _ => {}
                    }
                }
            }

            // Regular command
            if let Err(e) = app_handle.emit(
                COMPANION_COMMAND_EVENT,
                CompanionCommandPayload { command: text },
            ) {
                warn!("Failed to emit companion command: {e}");
                break;
            }
        }
    });

    // Whichever side finishes first decides the socket is done. The send side
    // always owns the goodbye: it either already sent Close on its own way
    // out, or is asked to send it now.
    tokio::select! {
        _ = &mut send_task => {
            recv_task.abort();
        }
        _ = &mut recv_task => {
            let _ = close_tx.send(());
            if tokio::time::timeout(CLOSE_GRACE, &mut send_task).await.is_err() {
                send_task.abort();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all_of(pieces: &[(String, u64)]) -> String {
        pieces.iter().map(|(text, _)| text.as_str()).collect()
    }

    #[test]
    fn a_page_that_comes_back_gets_what_it_missed() {
        let mut replay = ReplayBuffer::new();
        let mut ends = Vec::new();
        for n in 0..3000 {
            replay.push(&format!("line {n} \u{e9}\r\n"));
            ends.push(replay.end);
        }
        let run = replay.run.clone();
        let since = |had: String| replay.since(&had).map(|pieces| all_of(&pieces));
        let whole = all_of(&replay.snapshot());
        for n in [2200, 2500, 2998] {
            let missed = since(format!("{run}-{}", ends[n])).unwrap();
            assert!(missed.starts_with(&format!("line {} \u{e9}\r\n", n + 1)));
            assert!(whole.ends_with(&missed));
        }
        assert_eq!(since(format!("{run}-{}", ends[2999])).unwrap(), "");
        assert_eq!(replay.snapshot().last().unwrap().1, replay.end);
        // Away for too long, from before the app started, or nonsense: all of it
        for had in [
            format!("{run}-{}", ends[10]),
            format!("{run}-{}", replay.end + 1),
            format!("7-{}", ends[2500]),
            format!("{run}-{}", ends[2500] - 3), // (within a letter)
            format!("{run}-x"),
            String::new(),
        ] {
            assert_eq!(since(had.clone()), None, "{had}");
        }
    }

    #[test]
    fn hidden_lines_take_no_room_in_the_scrollback() {
        let mut replay = ReplayBuffer::new();
        assert!(!replay.push(COLOR_RESET), "nothing to reset yet");
        for n in 0..1000 {
            assert!(replay.push(&format!("line {n}\r\n")));
            assert!(replay.push("\x1b[0m\x1b[0m"), "it may end a color");
            for _ in 0..50 {
                assert!(!replay.push("\x1b[0m\x1b[0m"));
            }
        }
        let text = all_of(&replay.snapshot());
        assert_eq!(line_ends(&text), 1000);
        assert!(text.starts_with("line 0\r\n") && text.contains("line 999\r\n"));
        assert!(replay.snapshot().len() < 10, "few and large pieces");
    }

    #[test]
    fn the_scrollback_drops_its_oldest_lines() {
        let mut replay = ReplayBuffer::new();
        for n in 0..5000 {
            replay.push(&format!("line {n}\r\n"));
        }
        let text = all_of(&replay.snapshot());
        assert_eq!(replay.lines, line_ends(&text));
        assert_eq!(replay.bytes, text.len());
        assert!(replay.lines <= REPLAY_LINES && replay.lines > REPLAY_LINES / 2);
        assert!(text.ends_with("line 4999\r\n"));
        // One large piece stays, whatever its size
        replay.push(&"x".repeat(REPLAY_BYTES + 1));
        assert_eq!(replay.snapshot().len(), 1);
    }

    #[test]
    fn a_command_is_told_alone() {
        let list = |s: &str| s.split(' ').map(String::from).collect::<Vec<_>>();
        let told = |last: &str, now: &str| history_news(&list(last), &list(now)).to_json();
        let sent = r#"{"command":"look","kept":4,"type":"sent"}"#;
        assert_eq!(told("n s e", "look n s e"), sent);
        assert_eq!(
            told("n look s e", "look n s e"),
            sent,
            "an earlier one goes"
        );
        assert_eq!(told("n s e w", "look n s e"), sent, "the oldest falls off");
        // Anything else is told whole: another character's, or one shortened
        assert!(told("n s e", "look w").contains(r#""history":["look","w"]"#));
        assert!(told("look n s e", "n s e").contains(r#""type":"history""#));
        assert!(history_news(&list("n"), &[])
            .to_json()
            .contains(r#""history":[]"#));
    }

    #[test]
    fn what_goes_out_packed_can_be_read() {
        let page = "let a = 'the same again';\n".repeat(5000);
        let packed = gzip(page.as_bytes()).unwrap();
        assert!(packed.len() * 10 < page.len());
        assert_eq!(packed[..3], [0x1f, 0x8b, 8]);
        let tail = &packed[packed.len() - 4..];
        assert_eq!(tail, (page.len() as u32).to_le_bytes());
        let mut headers = HeaderMap::new();
        assert!(!takes_gzip(&headers));
        headers.insert(header::ACCEPT_ENCODING, "gzip, deflate".parse().unwrap());
        assert!(takes_gzip(&headers));
    }

    #[test]
    fn only_our_page_gets_a_socket() {
        let ours = [
            "192.168.1.5:3333",
            "127.0.0.1:3333",
            "localhost:3333",
            "my-pc:3333",
            "my-pc.local:3333",
            "my-pc.LAN:3333",
            "[::1]:3333",
        ];
        for host in ours {
            assert!(
                is_our_page(Some(&format!("http://{host}")), Some(host)),
                "{host}"
            );
        }
        // A script says no origin
        assert!(is_our_page(None, Some("127.0.0.1:3333")));
        let elsewhere = [
            ("https://evil.example", "127.0.0.1:3333"),
            ("http://localhost:8080", "localhost:3333"),
            ("null", "127.0.0.1:3333"),
            // Its own name, pointed at this computer
            ("http://evil.example:3333", "evil.example:3333"),
        ];
        for (origin, host) in elsewhere {
            assert!(!is_our_page(Some(origin), Some(host)), "{origin}");
        }
        assert!(!is_our_page(Some("http://localhost:3333"), None));
    }

    #[test]
    fn sounds_are_the_custom_file_then_the_chime() {
        let dir = std::env::temp_dir().join(format!("dartforge-sounds-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("custom-Impsound.wav"), b"imp").unwrap();
        std::fs::write(dir.join("custom-chime2.mp3"), b"mine").unwrap();

        assert_eq!(
            load_sound(&dir, "Impsound"),
            Some((b"imp".to_vec(), "audio/wav"))
        );
        assert_eq!(
            load_sound(&dir, "chime2"),
            Some((b"mine".to_vec(), "audio/mpeg"))
        );
        assert_eq!(load_sound(&dir, "chime1").unwrap().0, CHIME_1);
        assert_eq!(load_sound(&dir, "nope"), None);
        assert_eq!(load_sound(&dir, "../custom-Impsound"), None);

        std::fs::remove_dir_all(&dir).unwrap();
    }
}
