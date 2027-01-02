use std::collections::HashMap;
use std::fs;
use std::io::{Read as _, Seek as _, SeekFrom, Write as _};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use base64::Engine as _;
use regex::Regex;
use serde::{Deserialize, Serialize};
use tauri::Manager;

pub struct StorageState {
    data_dir: Mutex<PathBuf>,
    locks: Arc<DiskLocks>,
    /// One log search at a time, in the order asked: the viewer shows
    /// whichever answer comes last
    search: tokio::sync::Mutex<()>,
    /// The shared map's lock file while this window has the map (see
    /// `claim_shared_map`), and the data folder it is for
    map_claim: Mutex<Option<(PathBuf, fs::File)>>,
}

/// Backups run beside the main thread, which writes the data files. Take
/// `backup` before `files` when both are needed.
#[derive(Default)]
struct DiskLocks {
    /// Each data file as this window last read or wrote it (see `is_as_seen`)
    seen: Mutex<HashMap<PathBuf, Stamp>>,
    /// Held while a backup is made: two in the same second share a file name
    backup: Mutex<()>,
    /// Held while data files are written, or read for a backup, so a backup
    /// never has a file open that a save is replacing
    files: Mutex<()>,
}

fn lock(m: &Mutex<()>) -> MutexGuard<'_, ()> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl StorageState {
    pub fn new(default_dir: PathBuf) -> Self {
        Self {
            data_dir: Mutex::new(default_dir),
            locks: Arc::default(),
            search: tokio::sync::Mutex::default(),
            map_claim: Mutex::default(),
        }
    }

    pub fn get_dir(&self) -> PathBuf {
        self.data_dir
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn set_dir(&self, dir: PathBuf) {
        *self.data_dir.lock().unwrap_or_else(|e| e.into_inner()) = dir;
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupEntry {
    pub path: String,
    pub filename: String,
    pub timestamp: String,
    pub tag: String,
    pub size: u64,
    pub files: Vec<String>,
}

/// Validate that a filename is safe (no path traversal or directory separators).
fn validate_filename(filename: &str) -> Result<(), String> {
    if filename.contains("..")
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains('\0')
        || filename.is_empty()
    {
        return Err(format!("Invalid filename: {filename}"));
    }
    Ok(())
}

/// Sanitize a backup tag to only allow safe filename characters.
fn sanitize_tag(tag: &str) -> String {
    tag.chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect()
}

/// Check if a directory exists and is writable by creating and removing a temp file.
fn is_dir_writable(path: &Path) -> bool {
    if !path.is_dir() {
        return false;
    }
    let test_file = path.join(".dartforge_write_test");
    match fs::write(&test_file, b"test") {
        Ok(_) => {
            let _ = fs::remove_file(&test_file);
            true
        }
        Err(_) => false,
    }
}

/// List all data files (*.json, *.txt and the shared script, excluding the
/// backups dir) in a directory.
fn list_data_files(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
        return vec![];
    };
    entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && (p
                    .extension()
                    .is_some_and(|ext| ext == "json" || ext == "txt")
                    || p.file_name().is_some_and(|name| name == "global-script.js"))
                && p.file_name()
                    .is_some_and(|name| name != "local-config.json")
        })
        .collect()
}

#[tauri::command]
pub fn resolve_data_dir(
    candidates: Vec<String>,
    state: tauri::State<'_, StorageState>,
    app: tauri::AppHandle,
) -> String {
    for candidate in &candidates {
        let path = PathBuf::from(candidate);
        if is_dir_writable(&path) {
            state.set_dir(path.clone());
            log::info!("Resolved data dir to configured path: {}", path.display());
            return path.to_string_lossy().to_string();
        }
    }

    // Fall back to default app data dir
    let default_dir = match app.path().app_data_dir() {
        Ok(dir) => dir,
        Err(e) => {
            log::error!("Failed to get app data dir: {e}");
            return String::new();
        }
    };
    if let Err(e) = fs::create_dir_all(&default_dir) {
        log::warn!(
            "Failed to create default data dir {}: {e}",
            default_dir.display()
        );
    }
    state.set_dir(default_dir.clone());
    log::info!(
        "No configured paths valid, using default: {}",
        default_dir.display()
    );
    default_dir.to_string_lossy().to_string()
}

#[tauri::command]
pub fn get_active_data_dir(state: tauri::State<'_, StorageState>) -> String {
    state.get_dir().to_string_lossy().to_string()
}

/// When a file was written, and how long it is
type Stamp = (std::time::SystemTime, u64);

fn stamp(path: &Path) -> Option<Stamp> {
    let meta = fs::metadata(path).ok()?;
    Some((meta.modified().ok()?, meta.len()))
}

/// Is the file as this window last read or wrote it? Another window or, through
/// Dropbox, another computer may have saved it since: written over whole, their
/// changes would be gone. (A file that is gone, or was never read, is no reason
/// not to write.) A map's files have one writer (`claim_shared_map`), and their
/// parts belong together, so they are never merged.
fn is_as_seen(seen: &HashMap<PathBuf, Stamp>, path: &Path, filename: &str) -> bool {
    filename.starts_with("map-")
        || match (seen.get(path), stamp(path)) {
            (Some(seen), Some(now)) => *seen == now,
            _ => true,
        }
}

/// The lock file for a data folder's shared map: in the computer's temp
/// folder, since a file held open in the data folder would trouble Dropbox
fn map_lock_path(data_dir: &Path) -> PathBuf {
    lock_path("map", data_dir)
}

fn lock_path(what: &str, data_dir: &Path) -> PathBuf {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    data_dir
        .to_string_lossy()
        .to_lowercase()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .hash(&mut hasher);
    std::env::temp_dir().join(format!("dartforge-{what}-{:016x}.lock", hasher.finish()))
}

/// Held for the moment of a write, so that no other window writes between the
/// look at the file and the write. One that does not come free is not waited
/// for long: this is the main thread.
fn hold_write_lock(data_dir: &Path) -> Option<fs::File> {
    let path = lock_path("write", data_dir);
    for _ in 0..50 {
        match hold_lock_file(&path) {
            Ok(Some(file)) => return Some(file),
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(5)),
            Err(_) => break,
        }
    }
    None
}

/// Open the lock file so that no other process can (`None`: one has it).
/// Windows lets go of it when the process ends, however it ends.
fn hold_lock_file(path: &Path) -> std::io::Result<Option<fs::File>> {
    let mut options = fs::OpenOptions::new();
    options.create(true).truncate(false).write(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(0);
    }
    const ERROR_SHARING_VIOLATION: i32 = 32;
    match options.open(path) {
        Ok(file) => Ok(Some(file)),
        Err(e) if cfg!(windows) && e.raw_os_error() == Some(ERROR_SHARING_VIOLATION) => Ok(None),
        Err(e) => Err(e),
    }
}

/// May this window write the shared map? The first window to ask keeps it
/// until it closes (src/lib/sharedMap.ts). When the lock itself fails the
/// answer is yes: one window is the usual case, and its map must be saved.
#[tauri::command]
pub fn claim_shared_map(state: tauri::State<'_, StorageState>) -> bool {
    let dir = state.get_dir();
    let mut claim = state.map_claim.lock().unwrap_or_else(|e| e.into_inner());
    if claim.as_ref().is_some_and(|(held, _)| *held == dir) {
        return true;
    }
    match hold_lock_file(&map_lock_path(&dir)) {
        Ok(Some(file)) => {
            *claim = Some((dir, file));
            true
        }
        Ok(None) => false,
        Err(e) => {
            log::warn!("Could not lock the shared map: {e}");
            true
        }
    }
}

/// Tries per read before a file counts as unreadable: Dropbox can hold a file
/// for a moment while it syncs it.
const READ_ATTEMPTS: u32 = 3;
const READ_RETRY_DELAY: std::time::Duration = std::time::Duration::from_millis(150);

/// Read a file, telling "no such file" (`Ok(None)`) apart from a file that is
/// there but can't be read, or can't be parsed (`Err`). Both used to come back
/// as "no file", so a file caught locked or half-synced loaded as empty, and
/// the next save wrote that emptiness over everything in it.
async fn read_file_with<T>(
    path: &Path,
    filename: &str,
    parse: impl Fn(String) -> Result<T, String>,
) -> Result<Option<T>, String> {
    let mut last_err = String::new();
    for attempt in 0..READ_ATTEMPTS {
        if attempt > 0 {
            tokio::time::sleep(READ_RETRY_DELAY).await;
        }
        match fs::read_to_string(path) {
            Ok(contents) => match parse(contents) {
                Ok(value) => return Ok(Some(value)),
                Err(e) => last_err = format!("{filename} is damaged: {e}"),
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => last_err = format!("Could not read {filename}: {e}"),
        }
    }
    log::error!("{last_err}");
    Err(last_err)
}

#[tauri::command]
pub async fn read_data_file(
    filename: String,
    state: tauri::State<'_, StorageState>,
) -> Result<Option<serde_json::Value>, String> {
    validate_filename(&filename)?;
    let path = state.get_dir().join(&filename);
    // (Before the reading: a save that comes in between counts as a change)
    {
        let mut seen = state.locks.seen.lock().unwrap_or_else(|e| e.into_inner());
        match stamp(&path) {
            Some(now) => seen.insert(path.clone(), now),
            None => seen.remove(&path),
        };
    }
    read_file_with(&path, &filename, |contents| {
        serde_json::from_str(&contents).map_err(|e| e.to_string())
    })
    .await
}

/// Replace a file's contents by writing a temp file and renaming it over the
/// old one. A file that already holds exactly `bytes` is left alone: saves
/// often repeat what is there (everything loaded is saved once at login), and
/// each rewrite makes Dropbox upload the file again. The comparison is with
/// the file itself, so a file changed from outside is still written.
fn replace_file(path: &Path, tmp_path: &Path, filename: &str, bytes: &[u8]) -> Result<(), String> {
    let same_size = fs::metadata(path).is_ok_and(|m| m.len() == bytes.len() as u64);
    if same_size && fs::read(path).is_ok_and(|old| old == bytes) {
        return Ok(());
    }
    fs::write(tmp_path, bytes).map_err(|e| format!("Failed to write {filename}: {e}"))?;
    // Dropbox and virus scanners hold a file for a moment: a short wait is
    // enough for most (the frontend tries again later for the rest)
    let mut renamed = fs::rename(tmp_path, path);
    for _ in 0..RENAME_RETRIES {
        if renamed.is_ok() {
            break;
        }
        std::thread::sleep(RENAME_RETRY_DELAY);
        renamed = fs::rename(tmp_path, path);
    }
    renamed.map_err(|e| format!("Failed to rename {filename}: {e}"))
}

const RENAME_RETRIES: u32 = 4;
const RENAME_RETRY_DELAY: std::time::Duration = std::time::Duration::from_millis(15);

/// Accepts exactly the JSON that `serde_json::Value` accepts, keeping
/// nothing. (`IgnoredAny` is laxer: it lets through string escapes the
/// next read of the file would reject as damaged.)
struct ValidJson;

impl<'de> Deserialize<'de> for ValidJson {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        use serde::de::{MapAccess, SeqAccess, Visitor};

        struct Check;
        impl<'de> Visitor<'de> for Check {
            type Value = ValidJson;

            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("any JSON value")
            }
            fn visit_bool<E>(self, _: bool) -> Result<ValidJson, E> {
                Ok(ValidJson)
            }
            fn visit_i64<E>(self, _: i64) -> Result<ValidJson, E> {
                Ok(ValidJson)
            }
            fn visit_u64<E>(self, _: u64) -> Result<ValidJson, E> {
                Ok(ValidJson)
            }
            fn visit_f64<E>(self, _: f64) -> Result<ValidJson, E> {
                Ok(ValidJson)
            }
            fn visit_str<E>(self, _: &str) -> Result<ValidJson, E> {
                Ok(ValidJson)
            }
            fn visit_unit<E>(self) -> Result<ValidJson, E> {
                Ok(ValidJson)
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<ValidJson, A::Error> {
                while seq.next_element::<ValidJson>()?.is_some() {}
                Ok(ValidJson)
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<ValidJson, A::Error> {
                while map.next_entry::<ValidJson, ValidJson>()?.is_some() {}
                Ok(ValidJson)
            }
        }
        deserializer.deserialize_any(Check)
    }
}

/// The big files only the program reads, rewritten every few seconds in play:
/// saved without indentation (40% of a map file was spaces)
fn is_compact_file(filename: &str) -> bool {
    (filename.starts_with("chat-") || filename.starts_with("map-")) && filename.ends_with(".json")
}

/// The bytes to store for a data file sent as `json`. Files people may open
/// (settings, aliases, ...) are indented with sorted keys.
fn data_file_bytes<'a>(
    filename: &str,
    json: &'a [u8],
) -> Result<std::borrow::Cow<'a, [u8]>, String> {
    let bad = |e: serde_json::Error| format!("Not saving {filename}: bad JSON: {e}");
    if is_compact_file(filename) {
        serde_json::from_slice::<ValidJson>(json).map_err(bad)?;
        return Ok(json.into());
    }
    let data: serde_json::Value = serde_json::from_slice(json).map_err(bad)?;
    Ok(serde_json::to_vec_pretty(&data).map_err(bad)?.into())
}

/// A write_data_file request: the file name, a newline, then the file's JSON
/// (encodeDataFileWrite in src/lib/dataFileCache.ts)
fn split_data_file_write(body: &[u8]) -> Result<(&str, &[u8]), String> {
    let end = body
        .iter()
        .position(|&b| b == b'\n')
        .ok_or("Bad write request: no filename")?;
    let filename = std::str::from_utf8(&body[..end]).map_err(|e| e.to_string())?;
    validate_filename(filename)?;
    Ok((filename, &body[end + 1..]))
}

/// Save a data file. The request is raw bytes (see `split_data_file_write`):
/// as an ordinary JSON argument a 2 MB map was built into a tree of values
/// twice before being written out again.
///
/// Not async on purpose: commands on the main thread run in the order they
/// were sent and finish before the app can exit.
///
/// False, and nothing is written, when the file is not as this window last saw
/// it: the frontend reads it again and puts its own changes on top.
#[tauri::command]
pub fn write_data_file(
    request: tauri::ipc::Request<'_>,
    state: tauri::State<'_, StorageState>,
) -> Result<bool, String> {
    let from_json: Vec<u8>;
    let body: &[u8] = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes,
        // Tauri's fallback transport turns the bytes into an array of numbers
        tauri::ipc::InvokeBody::Json(value) => {
            from_json = Vec::<u8>::deserialize(value).map_err(|e| e.to_string())?;
            &from_json
        }
    };
    let (filename, json) = split_data_file_write(body)?;
    let bytes = data_file_bytes(filename, json)?;

    let _files = lock(&state.locks.files);
    let dir = state.get_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create data dir: {e}"))?;
    save_as_seen(&state.locks, &dir, filename, &bytes)
}

fn save_as_seen(
    locks: &DiskLocks,
    dir: &Path,
    filename: &str,
    bytes: &[u8],
) -> Result<bool, String> {
    let path = dir.join(filename);
    let _writing = hold_write_lock(dir);
    let mut seen = locks.seen.lock().unwrap_or_else(|e| e.into_inner());
    if !is_as_seen(&seen, &path, filename) {
        return Ok(false);
    }
    replace_file(&path, &path.with_extension("json.tmp"), filename, bytes)?;
    if let Some(now) = stamp(&path) {
        seen.insert(path, now);
    }
    Ok(true)
}

/// Has somebody else saved this file since this window last read or wrote it?
#[tauri::command]
pub fn data_file_changed(
    filename: String,
    state: tauri::State<'_, StorageState>,
) -> Result<bool, String> {
    validate_filename(&filename)?;
    let path = state.get_dir().join(&filename);
    let seen = state.locks.seen.lock().unwrap_or_else(|e| e.into_inner());
    Ok(!is_as_seen(&seen, &path, &filename))
}

#[tauri::command]
pub async fn read_text_file(
    filename: String,
    state: tauri::State<'_, StorageState>,
) -> Result<Option<String>, String> {
    validate_filename(&filename)?;
    let path = state.get_dir().join(&filename);
    read_file_with(&path, &filename, Ok).await
}

#[tauri::command]
pub fn write_text_file(
    filename: String,
    content: String,
    state: tauri::State<'_, StorageState>,
) -> Result<(), String> {
    validate_filename(&filename)?;
    let dir = state.get_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create data dir: {e}"))?;
    let path = dir.join(&filename);

    let _files = lock(&state.locks.files);
    replace_file(
        &path,
        &path.with_extension("txt.tmp"),
        &filename,
        content.as_bytes(),
    )
}

#[tauri::command]
pub fn delete_text_file(
    filename: String,
    state: tauri::State<'_, StorageState>,
) -> Result<(), String> {
    validate_filename(&filename)?;
    let path = state.get_dir().join(&filename);
    let _files = lock(&state.locks.files);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed to delete {filename}: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn copy_data_to_dir(
    target_dir: String,
    state: tauri::State<'_, StorageState>,
) -> Result<Vec<String>, String> {
    let source = state.get_dir();
    let target = PathBuf::from(&target_dir);

    if !target.is_dir() {
        return Err(format!("Target directory does not exist: {target_dir}"));
    }

    let files = list_data_files(&source);
    let mut copied = Vec::new();

    for file in &files {
        let file_name = file
            .file_name()
            .ok_or_else(|| "Invalid filename".to_string())?;
        let dest = target.join(file_name);
        fs::copy(file, &dest)
            .map_err(|e| format!("Failed to copy {}: {}", file_name.to_string_lossy(), e))?;
        copied.push(file_name.to_string_lossy().to_string());
    }

    Ok(copied)
}

#[tauri::command]
pub fn check_dir_valid(path: String) -> bool {
    is_dir_writable(Path::new(&path))
}

/// Parse a backup zip filename: backup_{timestamp}.{tag}.zip
fn parse_backup_filename(filename: &str) -> Option<(String, String)> {
    let without_ext = filename.strip_suffix(".zip")?;
    let without_prefix = without_ext.strip_prefix("backup_")?;
    let (timestamp, tag) = without_prefix.rsplit_once('.')?;
    Some((timestamp.to_string(), tag.to_string()))
}

/// Runs beside the main thread: compressing takes long enough to feel, and
/// it happens every hour of play
#[tauri::command]
pub async fn create_backup(
    tag: String,
    state: tauri::State<'_, StorageState>,
) -> Result<String, String> {
    let data_dir = state.get_dir();
    let locks = state.locks.clone();
    beside(move || back_up(&tag, &data_dir, &locks)).await?
}

fn back_up(tag: &str, data_dir: &Path, locks: &DiskLocks) -> Result<String, String> {
    let _backup = lock(&locks.backup);
    let tag = sanitize_tag(tag);
    if tag.is_empty() {
        return Err("Backup tag must contain at least one alphanumeric character".to_string());
    }
    let backup_dir = data_dir.join("backups");
    fs::create_dir_all(&backup_dir).map_err(|e| format!("Failed to create backup dir: {e}"))?;

    // Read everything first, so a save waits only for the reading
    let mut files: Vec<(String, Vec<u8>)> = Vec::new();
    {
        let _files = lock(&locks.files);
        for file in list_data_files(data_dir) {
            let name = file
                .file_name()
                .ok_or("Invalid filename")?
                .to_string_lossy()
                .into_owned();
            let contents = fs::read(&file).map_err(|e| format!("Failed to read {name}: {e}"))?;
            files.push((name, contents));
        }
    }
    if files.is_empty() {
        return Ok(String::new());
    }

    let now = chrono::Local::now().format("%Y-%m-%dT%H-%M-%S").to_string();
    let zip_name = format!("backup_{now}.{tag}.zip");
    let zip_path = backup_dir.join(&zip_name);
    let tmp_path = zip_path.with_extension("zip.tmp");

    let zip_file =
        fs::File::create(&tmp_path).map_err(|e| format!("Failed to create backup zip: {e}"))?;
    let mut zip_writer = zip::ZipWriter::new(zip_file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    for (name, contents) in &files {
        zip_writer
            .start_file(name.as_str(), options)
            .map_err(|e| format!("Failed to add {name} to zip: {e}"))?;
        zip_writer
            .write_all(contents)
            .map_err(|e| format!("Failed to write {name} to zip: {e}"))?;
    }

    zip_writer
        .finish()
        .map_err(|e| format!("Failed to finalize zip: {e}"))?;

    fs::rename(&tmp_path, &zip_path).map_err(|e| format!("Failed to rename backup zip: {e}"))?;

    Ok(zip_name)
}

/// Runs beside the main thread: it opens every backup there is
#[tauri::command]
pub async fn list_backups(
    state: tauri::State<'_, StorageState>,
) -> Result<Vec<BackupEntry>, String> {
    let backup_dir = state.get_dir().join("backups");
    beside(move || backups_in(&backup_dir)).await
}

/// Run something slow where it holds up nothing else
async fn beside<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("Stopped: {e}"))
}

fn backups_in(backup_dir: &Path) -> Vec<BackupEntry> {
    let Ok(entries) = fs::read_dir(backup_dir) else {
        return vec![];
    };

    let mut backups: Vec<BackupEntry> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_file() && e.path().extension().is_some_and(|ext| ext == "zip"))
        .filter_map(|e| {
            let path = e.path();
            let filename = path.file_name()?.to_string_lossy().to_string();
            let size = e.metadata().ok()?.len();
            let (timestamp, tag) = parse_backup_filename(&filename)?;

            // Read file list from zip
            let zip_file = fs::File::open(&path).ok()?;
            let archive = zip::ZipArchive::new(zip_file).ok()?;
            let files: Vec<String> = (0..archive.len())
                .filter_map(|i| archive.name_for_index(i).map(|name| name.to_string()))
                .collect();

            Some(BackupEntry {
                path: path.to_string_lossy().to_string(),
                filename,
                timestamp,
                tag,
                size,
                files,
            })
        })
        .collect();

    // Sort newest first by timestamp
    backups.sort_by(|a, b| b.timestamp.cmp(&a.timestamp));
    backups
}

/// The map every character shares (src/lib/sharedMap.ts)
const SHARED_MAP_FILE: &str = "map-_shared.json";

/// Do these files (a backup's) hold characters' own maps but no shared one?
fn holds_only_own_maps<'a>(mut files: impl Iterator<Item = &'a str>) -> bool {
    let mut own = false;
    files.all(|f| {
        own |= f.starts_with("map-") && f.ends_with(".json");
        f != SHARED_MAP_FILE
    }) && own
}

/// Is it what a second window mapped, waiting to be joined into the shared map?
fn is_side_map(name: &str) -> bool {
    name.starts_with("map-_shared-") && name.ends_with(".json")
}

#[tauri::command]
pub fn restore_backup(
    backup_path: String,
    state: tauri::State<'_, StorageState>,
) -> Result<(), String> {
    let backup = PathBuf::from(&backup_path);
    if !backup.is_file() {
        return Err(format!("Backup file not found: {backup_path}"));
    }

    // Ensure the backup path is under our backups directory
    let backup_dir = state.get_dir().join("backups");
    let canonical_backup = backup
        .canonicalize()
        .map_err(|e| format!("Invalid backup path: {e}"))?;
    let canonical_dir = backup_dir
        .canonicalize()
        .map_err(|e| format!("Backup dir error: {e}"))?;
    if !canonical_backup.starts_with(&canonical_dir) {
        return Err("Backup path is outside the backups directory".to_string());
    }

    // Create a pre-restore backup first
    let data_dir = state.get_dir();
    back_up("pre-restore", &data_dir, &state.locks)?;

    let _files = lock(&state.locks.files);
    put_back(&backup, &data_dir)
}

/// Put a backup's files in the data folder: all of them, or none. It is read
/// to its end before anything is touched, and an error on the way (a file that
/// Dropbox holds, a full disk) gives every file back what it held.
fn put_back(backup: &Path, data_dir: &Path) -> Result<(), String> {
    let zip_file = fs::File::open(backup).map_err(|e| format!("Failed to open backup: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(zip_file).map_err(|e| format!("Invalid backup zip: {e}"))?;
    let mut files: Vec<(String, Vec<u8>)> = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed to read zip entry: {e}"))?;
        let name = entry.name().to_string();
        // Safety: only extract files with safe names
        validate_filename(&name)?;
        let mut contents = Vec::new();
        entry
            .read_to_end(&mut contents)
            .map_err(|e| format!("Failed to read {name} from zip: {e}"))?;
        files.push((name, contents));
    }

    let mut gone: Vec<PathBuf> = Vec::new();
    // A backup from before characters shared one map holds a map each: the
    // shared one (in the safety backup just made) goes, and is built again
    // from them. Kept, it would hide the restored maps.
    if holds_only_own_maps(files.iter().map(|(name, _)| name.as_str())) {
        let shared = data_dir.join(SHARED_MAP_FILE);
        if shared.exists() {
            gone.push(shared);
        }
    }
    // Nor may a second window's map bring back what the restore undoes
    if files.iter().any(|(name, _)| name.starts_with("map-")) {
        gone.extend(list_data_files(data_dir).into_iter().filter(|path| {
            path.file_name()
                .is_some_and(|name| is_side_map(&name.to_string_lossy()))
        }));
    }

    let mut before: Vec<(PathBuf, Option<Vec<u8>>)> = Vec::new();
    let paths = files.iter().map(|(name, _)| data_dir.join(name));
    for path in paths.chain(gone.iter().cloned()) {
        let held = match fs::read(&path) {
            Ok(bytes) => Some(bytes),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(format!("Failed to read {}: {e}", path.display())),
        };
        before.push((path, held));
    }

    let write = |path: &Path, bytes: &[u8]| {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        replace_file(path, &data_dir.join(format!("{name}.tmp")), &name, bytes)
    };
    let done = files
        .iter()
        .try_for_each(|(name, contents)| write(&data_dir.join(name), contents))
        .and_then(|()| {
            gone.iter().try_for_each(|path| {
                fs::remove_file(path)
                    .map_err(|e| format!("Failed to replace {}: {e}", path.display()))
            })
        });
    if done.is_err() {
        for (path, held) in &before {
            let undone = match held {
                Some(bytes) => write(path, bytes),
                None if path.exists() => fs::remove_file(path).map_err(|e| e.to_string()),
                None => Ok(()),
            };
            if let Err(e) = undone {
                log::error!("Could not undo the restore of {}: {e}", path.display());
            }
        }
    }
    done
}

#[tauri::command]
pub fn append_to_log(
    subdir: String,
    filename: String,
    content: String,
    state: tauri::State<'_, StorageState>,
) -> Result<(), String> {
    validate_filename(&filename)?;
    // Validate subdir: only allow simple directory names
    if subdir.contains("..")
        || subdir.contains('/')
        || subdir.contains('\\')
        || subdir.contains('\0')
        || subdir.is_empty()
    {
        return Err(format!("Invalid subdirectory: {subdir}"));
    }

    let dir = state.get_dir().join(&subdir);
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create log dir: {e}"))?;
    let path = dir.join(&filename);

    use std::fs::OpenOptions;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("Failed to open log file: {e}"))?;
    file.write_all(content.as_bytes())
        .map_err(|e| format!("Failed to write to log: {e}"))?;

    Ok(())
}

/* ── Custom sound files ──────────────────────────────────── */

const MAX_SOUND_SIZE: u64 = 5 * 1024 * 1024; // 5 MB
const ALLOWED_SOUND_EXTENSIONS: &[&str] = &["wav", "mp3", "ogg", "webm"];

fn validate_sound_id(sound_id: &str) -> Result<(), String> {
    if sound_id.is_empty() || sound_id.len() > 64 {
        return Err("Sound id must be 1–64 characters".into());
    }
    if !sound_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(format!(
            "Invalid sound id: {sound_id}. Use letters, digits, hyphens, underscores."
        ));
    }
    Ok(())
}

/// Find an existing custom sound file for a sound id (any supported extension).
fn find_custom_sound(sounds_dir: &Path, sound_id: &str) -> Option<PathBuf> {
    for ext in ALLOWED_SOUND_EXTENSIONS {
        let path = sounds_dir.join(format!("custom-{sound_id}.{ext}"));
        if path.is_file() {
            return Some(path);
        }
    }
    None
}

/// Remove a sound's files, in whatever formats there are, but not `keep`
fn remove_sound_files(
    sounds_dir: &Path,
    sound_id: &str,
    keep: Option<&Path>,
) -> Result<(), String> {
    for ext in ALLOWED_SOUND_EXTENSIONS {
        let path = sounds_dir.join(format!("custom-{sound_id}.{ext}"));
        if path.is_file() && keep != Some(path.as_path()) {
            fs::remove_file(&path).map_err(|e| format!("Failed to remove custom sound: {e}"))?;
        }
    }
    Ok(())
}

/// A custom sound's bytes and content type, if there is one for this id.
pub fn read_custom_sound(sounds_dir: &Path, sound_id: &str) -> Option<(Vec<u8>, &'static str)> {
    validate_sound_id(sound_id).ok()?;
    let path = find_custom_sound(sounds_dir, sound_id)?;
    let bytes = fs::read(&path).ok()?;
    let mime = match path.extension().and_then(|e| e.to_str()) {
        Some("mp3") => "audio/mpeg",
        Some("ogg") => "audio/ogg",
        Some("webm") => "audio/webm",
        _ => "audio/wav",
    };
    Some((bytes, mime))
}

#[tauri::command]
pub fn import_sound_file(
    source_path: String,
    sound_id: String,
    state: tauri::State<'_, StorageState>,
) -> Result<String, String> {
    validate_sound_id(&sound_id)?;

    let source = PathBuf::from(&source_path);
    if !source.is_file() {
        return Err(format!("File not found: {source_path}"));
    }

    // Validate extension
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();
    if !ALLOWED_SOUND_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!(
            "Unsupported audio format: .{ext}. Use wav, mp3, ogg, or webm."
        ));
    }

    // Validate file size
    let metadata = fs::metadata(&source).map_err(|e| format!("Cannot read file: {e}"))?;
    if metadata.len() > MAX_SOUND_SIZE {
        return Err(format!(
            "File too large ({:.1} MB). Maximum is 5 MB.",
            metadata.len() as f64 / (1024.0 * 1024.0)
        ));
    }

    let sounds_dir = state.get_dir().join("sounds");
    fs::create_dir_all(&sounds_dir).map_err(|e| format!("Failed to create sounds dir: {e}"))?;

    let dest_name = format!("custom-{sound_id}.{ext}");
    let dest = sounds_dir.join(&dest_name);

    // Atomic write: copy to temp file then rename (before deleting old)
    let tmp_dest = dest.with_extension(format!("{ext}.tmp"));
    fs::copy(&source, &tmp_dest).map_err(|e| format!("Failed to copy sound file: {e}"))?;
    fs::rename(&tmp_dest, &dest).map_err(|e| format!("Failed to finalize sound file: {e}"))?;

    // Remove old custom sound only after new one is safely in place
    // (it may have a different extension, e.g. old .mp3 replaced by new .wav)
    remove_sound_files(&sounds_dir, &sound_id, Some(&dest))?;

    Ok(dest_name)
}

#[tauri::command]
pub fn get_sound_base64(sound_id: String, state: tauri::State<'_, StorageState>) -> Option<String> {
    let (bytes, mime) = read_custom_sound(&state.get_dir().join("sounds"), &sound_id)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Some(format!("data:{mime};base64,{b64}"))
}

#[tauri::command]
pub fn remove_custom_sound(
    sound_id: String,
    state: tauri::State<'_, StorageState>,
) -> Result<(), String> {
    validate_sound_id(&sound_id)?;

    remove_sound_files(&state.get_dir().join("sounds"), &sound_id, None)
}

#[tauri::command]
pub fn list_custom_sounds(state: tauri::State<'_, StorageState>) -> Vec<String> {
    let sounds_dir = state.get_dir().join("sounds");
    let mut ids: Vec<String> = Vec::new();
    let entries = match fs::read_dir(&sounds_dir) {
        Ok(e) => e,
        Err(_) => return ids,
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if let Some(stem) = name.strip_prefix("custom-") {
            // Strip extension to get the sound id
            if let Some(dot) = stem.rfind('.') {
                let ext = &stem[dot + 1..];
                if ALLOWED_SOUND_EXTENSIONS.contains(&ext) {
                    let id = &stem[..dot];
                    if !ids.contains(&id.to_string()) {
                        ids.push(id.to_string());
                    }
                }
            }
        }
    }
    ids
}

/* ── Session log viewer ──────────────────────────────────── */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionLogEntry {
    pub filename: String,
    pub size: u64,
    pub modified: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionLogPage {
    pub lines: Vec<String>,
    pub total_lines: usize,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchMatch {
    pub filename: String,
    pub line_number: usize,
    pub line: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub matches: Vec<SearchMatch>,
    pub total_matches: usize,
    pub truncated: bool,
}

/// Beside the main thread: there can be hundreds
#[tauri::command]
pub async fn list_session_logs(
    state: tauri::State<'_, StorageState>,
) -> Result<Vec<SessionLogEntry>, String> {
    let sessions_dir = state.get_dir().join("sessions");
    beside(move || logs_in(&sessions_dir)).await
}

fn logs_in(sessions_dir: &Path) -> Vec<SessionLogEntry> {
    let Ok(entries) = fs::read_dir(sessions_dir) else {
        return vec![];
    };

    let mut logs: Vec<SessionLogEntry> = entries
        .filter_map(|e| e.ok())
        .filter(|e| is_session_log(&e.path()))
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            let modified = meta.modified().ok()?;
            let datetime: chrono::DateTime<chrono::Local> = modified.into();
            Some(SessionLogEntry {
                filename: e.file_name().to_string_lossy().to_string(),
                size: meta.len(),
                modified: datetime.to_rfc3339(),
            })
        })
        .collect();

    logs.sort_by(|a, b| b.modified.cmp(&a.modified));
    logs
}

/// A log's first and last stamps (as written: "2026-12-25 8:45:31 AM") and who played
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SessionLogFacts {
    pub filename: String,
    pub start: Option<String>,
    pub end: Option<String>,
    pub character: Option<String>,
}

/// Who played is said within this much of a log's start: at the login, or with the score
const LOG_HEAD_BYTES: u64 = 64 * 1024;
const LOG_TAIL_BYTES: u64 = 16 * 1024;

fn describe_log(path: &Path, who: &Regex) -> std::io::Result<SessionLogFacts> {
    fn stamp(line: &str) -> Option<String> {
        let (stamp, _) = line.strip_prefix('[')?.split_once(']')?;
        stamp
            .starts_with(|c: char| c.is_ascii_digit())
            .then(|| stamp.to_string())
    }
    let mut file = fs::File::open(path)?;
    let mut head = Vec::new();
    (&file).take(LOG_HEAD_BYTES).read_to_end(&mut head)?;
    let head = String::from_utf8_lossy(&head);

    let size = file.metadata()?.len();
    file.seek(SeekFrom::Start(size.saturating_sub(LOG_TAIL_BYTES)))?;
    let mut tail = Vec::new();
    file.read_to_end(&mut tail)?;
    let tail = String::from_utf8_lossy(&tail);

    Ok(SessionLogFacts {
        filename: String::new(),
        start: head.lines().find_map(stamp),
        end: tail.lines().rev().find_map(stamp),
        character: who
            .captures(&head)
            .and_then(|c| c.iter().skip(1).flatten().next())
            .map(|m| m.as_str().to_string()),
    })
}

/// "Entering the game as Tester...", or the score's "You are Tester the spyder."
fn who_played() -> Result<Regex, regex::Error> {
    Regex::new(r"\] (?:> )?(?:Entering the game as ([A-Z][\w'-]+)|You are ([A-Z][\w'-]+) the )")
}

/// What the list of logs shows of each. Beside the main thread: it opens every one
#[tauri::command]
pub async fn describe_session_logs(
    state: tauri::State<'_, StorageState>,
) -> Result<Vec<SessionLogFacts>, String> {
    let sessions_dir = state.get_dir().join("sessions");
    beside(move || {
        let who = who_played().map_err(|e| e.to_string())?;
        let entries = fs::read_dir(&sessions_dir).map_err(|e| e.to_string())?;
        Ok(entries
            .filter_map(|e| e.ok())
            .filter(|e| is_session_log(&e.path()))
            .filter_map(|e| {
                Some(SessionLogFacts {
                    filename: e.file_name().to_string_lossy().to_string(),
                    ..describe_log(&e.path(), &who).ok()?
                })
            })
            .collect())
    })
    .await?
}

fn is_session_log(path: &Path) -> bool {
    path.is_file()
        && path.extension().is_some_and(|ext| ext == "log")
        && path
            .file_name()
            .is_some_and(|n| n.to_string_lossy().starts_with("session_"))
}

/// Opens a log in whatever the player opens .log files with
#[tauri::command]
pub fn open_session_log(
    filename: String,
    state: tauri::State<'_, StorageState>,
) -> Result<(), String> {
    validate_filename(&filename)?;
    let path = state.get_dir().join("sessions").join(&filename);
    if !is_session_log(&path) {
        return Err("That log is gone".into());
    }
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| e.to_string())
}

/// The longest log there is has some 150,000 lines: enough to send one whole
const MAX_LOG_LINES: usize = 1_000_000;

/// Beside the main thread: a log can be ten megabytes long
#[tauri::command]
pub async fn read_session_log(
    filename: String,
    offset: usize,
    limit: usize,
    state: tauri::State<'_, StorageState>,
) -> Result<SessionLogPage, String> {
    validate_filename(&filename)?;
    let path = state.get_dir().join("sessions").join(&filename);
    beside(move || read_log(&path, offset, limit)).await?
}

fn read_log(path: &Path, offset: usize, limit: usize) -> Result<SessionLogPage, String> {
    let content = fs::read_to_string(path).map_err(|e| format!("Failed to read log: {e}"))?;
    let all_lines: Vec<&str> = content.lines().collect();
    let total = all_lines.len();
    let clamped = limit.min(MAX_LOG_LINES);
    let page: Vec<String> = all_lines
        .iter()
        .skip(offset)
        .take(clamped)
        .map(|s| s.to_string())
        .collect();
    let has_more = offset + clamped < total;
    Ok(SessionLogPage {
        lines: page,
        total_lines: total,
        has_more,
    })
}

/// Runs beside the main thread: it reads every session log there is
#[tauri::command]
pub async fn search_session_logs(
    query: String,
    is_regex: bool,
    kind: LineKind,
    max_results: usize,
    state: tauri::State<'_, StorageState>,
) -> Result<SearchResult, String> {
    let _turn = state.search.lock().await;
    let sessions_dir = state.get_dir().join("sessions");
    beside(move || search_logs(&sessions_dir, &query, is_regex, kind, max_results)).await?
}

/// Which lines a search looks at. What is chat and what an improve is decided
/// in lib/logView.ts: this only leaves out what cannot be one.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LineKind {
    All,
    Typed,
    Chat,
    Improve,
}

impl LineKind {
    fn may_be(self, text: &str) -> bool {
        // (A prompt can stand before a line of the game's)
        let line = || text.trim_start_matches(['>', ' ']);
        match self {
            LineKind::All => true,
            LineKind::Typed => text.starts_with(">> "),
            LineKind::Improve => line().starts_with("* You think"),
            LineKind::Chat => {
                let end = text.trim_end();
                end.ends_with('\'') || end.ends_with("'.") || line().starts_with("[ann")
            }
        }
    }
}

/// A search stops counting here (after the log it is in)
const ENOUGH_FINDS: usize = 10_000;

fn search_logs(
    sessions_dir: &Path,
    query: &str,
    is_regex: bool,
    kind: LineKind,
    max_results: usize,
) -> Result<SearchResult, String> {
    if query.is_empty() {
        return Ok(SearchResult {
            matches: vec![],
            total_matches: 0,
            truncated: false,
        });
    }

    let cap = max_results.min(ENOUGH_FINDS);
    let pattern = if is_regex {
        query.to_string()
    } else {
        regex::escape(query)
    };
    let re = regex::RegexBuilder::new(&pattern)
        .case_insensitive(true)
        .build()
        .map_err(|e| format!("Invalid regex: {e}"))?;
    // Only what the log's window shows: no messages of the game's to the
    // client, and no commands as sent. The time before a line is not its text.
    let text_of = |line: &str| -> Option<usize> {
        let at = if line.starts_with('[') {
            line.find("] ").map_or(line.len(), |i| i + 2)
        } else {
            0
        };
        let text = &line[at..];
        // ("Password:" stands in every login: who looks for a sword wants none of it)
        (!text.starts_with("<< [gmcp] ")
            && !text.starts_with(">> [sent] ")
            && !text.trim_end().ends_with("Password:"))
        .then_some(at)
    };

    let Ok(dir_entries) = fs::read_dir(sessions_dir) else {
        return Ok(SearchResult {
            matches: vec![],
            total_matches: 0,
            truncated: false,
        });
    };

    // Collect and sort files newest-first
    let mut files: Vec<_> = dir_entries
        .filter_map(|e| e.ok())
        .filter(|e| is_session_log(&e.path()))
        .collect();
    // (Those of the test server have another start: "session_beta_2026-…")
    files.sort_by_cached_key(|e| {
        let name = e.file_name().to_string_lossy().to_string();
        let from = name.find(|c: char| c.is_ascii_digit()).unwrap_or(0);
        std::cmp::Reverse(name[from..].to_string())
    });

    let mut results = Vec::new();
    let mut total = 0usize;

    for entry in &files {
        let Ok(content) = fs::read_to_string(entry.path()) else {
            continue;
        };
        // Most logs do not have the word at all, which is told much faster of
        // the whole than line by line. (A pattern can ask for a line's start)
        if !is_regex && !re.is_match(&content) {
            continue;
        }
        let fname = entry.file_name().to_string_lossy().to_string();
        let found: Vec<_> = content
            .lines()
            .enumerate()
            .filter(|(_, line)| {
                text_of(line).is_some_and(|at| kind.may_be(&line[at..]) && re.is_match(&line[at..]))
            })
            .collect();
        total += found.len();
        // Of a log that holds more than there is room for, the newest
        let over = found.len().saturating_sub(cap - results.len());
        results.extend(found[over..].iter().map(|(i, line)| SearchMatch {
            filename: fname.clone(),
            line_number: i + 1,
            line: line.to_string(),
        }));
        if total >= ENOUGH_FINDS {
            break;
        }
    }

    let truncated = results.len() < total;
    Ok(SearchResult {
        matches: results,
        total_matches: total,
        truncated,
    })
}

#[tauri::command]
pub fn delete_session_log(
    filename: String,
    state: tauri::State<'_, StorageState>,
) -> Result<(), String> {
    validate_filename(&filename)?;
    let path = state.get_dir().join("sessions").join(&filename);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed to delete log: {e}"))?;
    }
    Ok(())
}

/// Backups younger than this many days keep one per day
const DAILY_BACKUP_DAYS: i64 = 30;
/// Backups younger than this many days (and past the daily window) keep one per week;
/// older ones keep one per month
const WEEKLY_BACKUP_DAYS: i64 = 365;

/// Which backup files to delete, given their names and the current time.
///
/// Keeps the `recent` newest, plus the newest backup of each day for the last
/// 30 days, of each week for the last year, and of each month before that. A
/// busy day of restarts used to push every older backup out of a plain
/// "newest 30" rule, leaving nothing from before that day. Names that don't
/// parse as backups are never deleted.
fn backups_to_prune(names: &[String], recent: usize, now: chrono::NaiveDateTime) -> Vec<String> {
    use chrono::Datelike as _;

    #[derive(PartialEq, Eq, Hash)]
    enum Bucket {
        Day(chrono::NaiveDate),
        Week(i32, u32),
        Month(i32, u32),
    }

    let mut dated: Vec<(chrono::NaiveDateTime, &String)> = names
        .iter()
        .filter_map(|name| {
            let (timestamp, _tag) = parse_backup_filename(name)?;
            let at = chrono::NaiveDateTime::parse_from_str(&timestamp, "%Y-%m-%dT%H-%M-%S").ok()?;
            Some((at, name))
        })
        .collect();
    // Newest first
    dated.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(a.1)));

    let today = now.date();
    let mut filled = std::collections::HashSet::new();
    let mut prune = Vec::new();
    for (i, (at, name)) in dated.iter().enumerate() {
        let date = at.date();
        let age_days = (today - date).num_days();
        let bucket = if age_days < DAILY_BACKUP_DAYS {
            Bucket::Day(date)
        } else if age_days < WEEKLY_BACKUP_DAYS {
            let week = date.iso_week();
            Bucket::Week(week.year(), week.week())
        } else {
            Bucket::Month(date.year(), date.month())
        };
        // The first (newest) backup in each bucket fills it; the recent ones
        // are kept either way but still fill their bucket
        let first_in_bucket = filled.insert(bucket);
        if i >= recent && !first_in_bucket {
            prune.push((*name).clone());
        }
    }
    prune
}

/// Delete old backups, keeping the `keep` newest plus a daily, weekly and
/// monthly history (see `backups_to_prune`). Returns how many were deleted.
#[tauri::command]
pub async fn prune_backups(
    keep: usize,
    state: tauri::State<'_, StorageState>,
) -> Result<usize, String> {
    let backup_dir = state.get_dir().join("backups");
    beside(move || prune(&backup_dir, keep)).await
}

fn prune(backup_dir: &Path, keep: usize) -> usize {
    let Ok(entries) = fs::read_dir(backup_dir) else {
        return 0;
    };

    let names: Vec<String> = entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().is_some_and(|ext| ext == "zip"))
        .filter_map(|p| p.file_name()?.to_str().map(str::to_string))
        .collect();

    let mut deleted = 0;
    for name in backups_to_prune(&names, keep, chrono::Local::now().naive_local()) {
        if fs::remove_file(backup_dir.join(&name)).is_ok() {
            deleted += 1;
        }
    }

    deleted
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_json(contents: String) -> Result<serde_json::Value, String> {
        serde_json::from_str(&contents).map_err(|e| e.to_string())
    }

    #[test]
    fn an_old_backup_replaces_the_shared_map() {
        let old = ["settings.json", "map-tester.json", "map-helper.json"];
        assert!(holds_only_own_maps(old.into_iter()));
        let new = ["map-_shared.json", "map-tester.json"];
        assert!(!holds_only_own_maps(new.into_iter()));
        assert!(!holds_only_own_maps(["settings.json"].into_iter()));
        assert!(!holds_only_own_maps(std::iter::empty()));
    }

    #[test]
    fn a_file_another_window_saved_is_not_written_over() {
        let dir = temp_dir("two-windows");
        let (one, two) = (DiskLocks::default(), DiskLocks::default());
        let save = |locks: &DiskLocks, name: &str, text: &str| {
            save_as_seen(locks, &dir, name, text.as_bytes()).unwrap()
        };
        assert!(save(&one, "variables.json", "{}"));
        assert!(save(&one, "variables.json", "{\"a\":1}"));
        let path = dir.join("variables.json");
        let now = stamp(&path).unwrap();
        two.seen.lock().unwrap().insert(path.clone(), now);
        assert!(save(&two, "variables.json", "{\"b\":22}"));
        assert!(!save(&one, "variables.json", "{\"a\":333}"));
        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"b\":22}");
        // Read again, it may; and one that is gone is written anew
        let now = stamp(&path).unwrap();
        one.seen.lock().unwrap().insert(path.clone(), now);
        assert!(save(&one, "variables.json", "{\"a\":4444}"));
        fs::remove_file(&path).unwrap();
        assert!(save(&two, "variables.json", "{\"b\":5}"));
        // A map has one writer
        assert!(save(&one, "map-x.json", "{}"));
        assert!(save(&two, "map-x.json", "{\"c\":1}"));
        assert!(save(&one, "map-x.json", "{\"d\":12}"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn one_window_has_the_shared_map() {
        let dir = temp_dir("claim");
        let path = dir.join("map.lock");
        let first = hold_lock_file(&path).unwrap();
        assert!(first.is_some());
        #[cfg(windows)]
        assert!(hold_lock_file(&path).unwrap().is_none(), "a second one");
        drop(first);
        assert!(
            hold_lock_file(&path).unwrap().is_some(),
            "once it is closed"
        );
        let _ = fs::remove_dir_all(&dir);

        let one = map_lock_path(Path::new("C:/Data/DartForge"));
        assert_eq!(one, map_lock_path(Path::new("c:\\data\\dartforge\\")));
        assert_ne!(one, map_lock_path(Path::new("C:/Data/Other")));
        assert!(is_side_map("map-_shared-helper.json"));
        assert!(!is_side_map("map-_shared.json") && !is_side_map("map-helper.json"));
    }

    #[tokio::test]
    async fn read_file_with_tells_missing_apart_from_damaged() {
        let dir = std::env::temp_dir().join(format!("dartforge-read-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();

        let missing = dir.join("missing.json");
        let _ = fs::remove_file(&missing);
        let r = read_file_with(&missing, "missing.json", parse_json).await;
        assert!(matches!(r, Ok(None)), "missing file: {r:?}");

        let good = dir.join("good.json");
        fs::write(&good, r#"{"global":{"a":1}}"#).unwrap();
        let r = read_file_with(&good, "good.json", parse_json).await;
        assert_eq!(r.unwrap().unwrap()["global"]["a"], 1);

        // Half-written / damaged: must be an error, never "no file"
        let bad = dir.join("bad.json");
        fs::write(&bad, r#"{"global":{"a":"#).unwrap();
        let r = read_file_with(&bad, "bad.json", parse_json).await;
        assert!(r.is_err(), "damaged file: {r:?}");

        let empty = dir.join("empty.json");
        fs::write(&empty, "").unwrap();
        assert!(read_file_with(&empty, "empty.json", parse_json)
            .await
            .is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn session_logs_are_described_and_searched() {
        let dir = temp_dir("logs");
        let old = "session_beta_2026-12-10T16-01-43-119.log";
        let new = "session_2026-12-25T15-45-29-253.log";
        fs::write(
            dir.join(new),
            "[2026-12-25 8:45:31 AM] Welcome to DartMUD.\n\
             [2026-12-25 8:45:31 AM] Entering the game as Tester...\n\
             [2026-12-25 8:45:32 AM] >> [sent] look sword\n\
             [2026-12-25 8:45:32 AM] << [gmcp] Room.Info {\"name\":\"Sword\"}\n\
             [2026-12-25 9:04:55 AM] >> look Sword\n",
        )
        .unwrap();
        fs::write(
            dir.join(old),
            "[2026-12-10 9:01:44 AM] > You are Helper the human.  You carry a sword.\n",
        )
        .unwrap();
        fs::write(dir.join("notes.log"), "sword").unwrap();

        let who = who_played().unwrap();
        let facts = describe_log(&dir.join(new), &who).unwrap();
        assert_eq!(facts.start.as_deref(), Some("2026-12-25 8:45:31 AM"));
        assert_eq!(facts.end.as_deref(), Some("2026-12-25 9:04:55 AM"));
        assert_eq!(facts.character.as_deref(), Some("Tester"));
        let facts = describe_log(&dir.join(old), &who).unwrap();
        assert_eq!(facts.character.as_deref(), Some("Helper"));

        let found = search_logs(&dir, "sword", false, LineKind::All, 10).unwrap();
        let at: Vec<_> = found
            .matches
            .iter()
            .map(|m| (m.filename.as_str(), m.line_number))
            .collect();
        assert_eq!(at, [(new, 5), (old, 1)], "newest first, only what shows");
        let count = |q: &str, re| {
            search_logs(&dir, q, re, LineKind::All, 10)
                .unwrap()
                .total_matches
        };
        assert_eq!(count("8:45", false), 0, "the time is not its text");
        assert_eq!(count("you (are|see)", true), 1);
        assert_eq!(count("sword.", false), 1, "a dot is a dot");
        assert_eq!(count("^>> look", true), 1, "a line's start is its text's");
        assert_eq!(count("HELPER", false), 1, "large letters or small");
        assert_eq!(count("axe", false), 0);
        assert!(search_logs(&dir, "(", true, LineKind::All, 10).is_err());

        // Of one kind only, and the newest when there are too many
        fs::write(
            dir.join(new),
            "[1] Ann says, 'a sword'\n[2] A sword.\n[3] >> get sword\n\
             [4] > * You think your sword has improved.\n[5] Ann says, 'my sword'\n",
        )
        .unwrap();
        let at = |kind, cap| {
            let found = search_logs(&dir, "sword", false, kind, cap).unwrap();
            let lines: Vec<_> = found.matches.iter().map(|m| m.line_number).collect();
            (lines, found.total_matches)
        };
        assert_eq!(at(LineKind::Chat, 10), (vec![1, 5], 2));
        assert_eq!(at(LineKind::Typed, 10), (vec![3], 1));
        assert_eq!(at(LineKind::Improve, 10), (vec![4], 1));
        assert_eq!(at(LineKind::All, 2), (vec![4, 5], 6));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_restore_changes_all_or_nothing() {
        let dir = temp_dir("restore");
        let put = |name: &str, text: &str| fs::write(dir.join(name), text).unwrap();
        let get = |name: &str| fs::read_to_string(dir.join(name)).unwrap_or_default();
        put("a.json", "old a");
        put("map-tester.json", "old map");
        let zip = dir
            .join("backups")
            .join(back_up("auto", &dir, &DiskLocks::default()).unwrap());

        put("a.json", "new a");
        put("map-_shared.json", "shared");
        put("map-_shared-helper.json", "side");
        put("z.json", "not in it");
        // One of its files can't be written: a folder has its name
        fs::remove_file(dir.join("map-tester.json")).unwrap();
        fs::create_dir(dir.join("map-tester.json")).unwrap();
        assert!(put_back(&zip, &dir).is_err());
        assert_eq!(get("a.json"), "new a");
        assert_eq!(get("map-_shared.json"), "shared");

        // A temp file that can't be made stops it after the first file
        fs::remove_dir(dir.join("map-tester.json")).unwrap();
        fs::create_dir(dir.join("map-tester.json.tmp")).unwrap();
        assert!(put_back(&zip, &dir).is_err());
        assert_eq!(get("a.json"), "new a");
        assert_eq!(get("map-_shared-helper.json"), "side");

        fs::remove_dir(dir.join("map-tester.json.tmp")).unwrap();
        put_back(&zip, &dir).unwrap();
        assert_eq!(get("a.json"), "old a");
        assert_eq!(get("map-tester.json"), "old map");
        assert_eq!(get("z.json"), "not in it");
        assert!(!dir.join("map-_shared.json").exists());
        assert!(!dir.join("map-_shared-helper.json").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_sound_goes_in_every_format() {
        let dir = temp_dir("sound-files");
        for ext in ["mp3", "wav"] {
            fs::write(dir.join(format!("custom-chime1.{ext}")), ext).unwrap();
        }
        fs::write(dir.join("custom-chime2.mp3"), "other").unwrap();
        remove_sound_files(&dir, "chime1", Some(&dir.join("custom-chime1.wav"))).unwrap();
        assert_eq!(read_custom_sound(&dir, "chime1").unwrap().0, b"wav");
        remove_sound_files(&dir, "chime1", None).unwrap();
        assert!(read_custom_sound(&dir, "chime1").is_none());
        assert!(read_custom_sound(&dir, "chime2").is_some());
        fs::remove_dir_all(&dir).unwrap();
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dartforge-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn valid_json_is_what_the_reader_accepts() {
        let cases = [
            r#"{"a":[1,-2,3.5,1e3,true,false,null,"x\n\u00e9\ud83d\ude00"],"b":{"":{}}}"#,
            "{}",
            "[]",
            " 1 ",
            "",
            "{",
            r#"{"a":1,}"#,
            r#"{"a":1} x"#,
            r#"{"a":"half"#,
            // Half of a surrogate pair, as a value and as a key
            r#"{"a":"\ud83d"}"#,
            r#"{"\ud83d":1}"#,
            r#"{"a":1e999}"#,
            "{\"a\":\"\u{1}\"}",
            "{1:2}",
        ];
        for json in cases {
            assert_eq!(
                serde_json::from_str::<ValidJson>(json).is_ok(),
                serde_json::from_str::<serde_json::Value>(json).is_ok(),
                "{json}"
            );
        }
        // Not UTF-8
        assert!(serde_json::from_slice::<ValidJson>(b"{\"a\":\"\xff\"}").is_err());
    }

    #[test]
    fn big_files_are_compact_and_the_rest_indented() {
        let json = br#"{"b":1,"a":["x"]}"#;
        for name in ["map-tester.json", "chat-history.json", "chat-recent.json"] {
            assert_eq!(&*data_file_bytes(name, json).unwrap(), json, "{name}");
        }
        for name in ["settings.json", "map-notes.txt", "aliases.json"] {
            assert_eq!(
                &*data_file_bytes(name, json).unwrap(),
                b"{\n  \"a\": [\n    \"x\"\n  ],\n  \"b\": 1\n}",
                "{name}"
            );
        }
        for name in ["map-tester.json", "settings.json"] {
            assert!(data_file_bytes(name, br#"{"b":1"#).is_err(), "{name}");
            assert!(data_file_bytes(name, b"").is_err(), "{name}");
        }
    }

    #[test]
    fn a_write_request_is_a_name_then_the_json() {
        assert_eq!(
            split_data_file_write(b"a.json\n{\"x\":\n1}").unwrap(),
            ("a.json", &b"{\"x\":\n1}"[..])
        );
        assert!(split_data_file_write(b"a.json").is_err());
        assert!(split_data_file_write(b"\n{}").is_err());
        assert!(split_data_file_write(b"../a.json\n{}").is_err());
    }

    #[test]
    fn replace_file_skips_only_an_identical_file() {
        let dir = temp_dir("replace");
        let (path, tmp) = (dir.join("a.json"), dir.join("a.json.tmp"));
        let modified = |p: &Path| fs::metadata(p).unwrap().modified().unwrap();

        replace_file(&path, &tmp, "a.json", b"one").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"one");
        let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
        let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
        file.set_modified(long_ago).unwrap();
        drop(file);
        let before = modified(&path);

        replace_file(&path, &tmp, "a.json", b"one").unwrap();
        assert_eq!(modified(&path), before, "identical: not written");
        // Same length, other contents
        replace_file(&path, &tmp, "a.json", b"two").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"two");
        assert_ne!(modified(&path), before);
        // Changed from outside: written again
        fs::write(&path, b"xxx").unwrap();
        replace_file(&path, &tmp, "a.json", b"two").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"two");
        assert!(!tmp.exists());

        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_backup_holds_every_data_file() {
        let dir = temp_dir("backup");
        fs::write(dir.join("map-x.json"), b"{\"a\":1}").unwrap();
        fs::write(dir.join("notes.txt"), b"hello").unwrap();
        fs::write(dir.join("local-config.json"), b"{}").unwrap();

        let name = back_up("auto", &dir, &DiskLocks::default()).unwrap();
        let zip = fs::File::open(dir.join("backups").join(&name)).unwrap();
        let mut zip = zip::ZipArchive::new(zip).unwrap();
        assert_eq!(zip.len(), 2);
        for (file, contents) in [("map-x.json", "{\"a\":1}"), ("notes.txt", "hello")] {
            let mut text = String::new();
            let mut entry = zip.by_name(file).unwrap();
            entry.read_to_string(&mut text).unwrap();
            assert_eq!(text, contents);
        }

        fs::remove_dir_all(&dir).unwrap();
    }

    fn backup_name(at: chrono::NaiveDateTime, tag: &str) -> String {
        format!("backup_{}.{tag}.zip", at.format("%Y-%m-%dT%H-%M-%S"))
    }

    fn at(date: &str, time: &str) -> chrono::NaiveDateTime {
        chrono::NaiveDateTime::parse_from_str(&format!("{date} {time}"), "%Y-%m-%d %H:%M:%S")
            .unwrap()
    }

    #[test]
    fn busy_day_does_not_push_out_older_days() {
        let now = at("2026-12-03", "23:00:00");
        let mut names = Vec::new();
        // 40 restarts today, a few minutes apart
        for i in 0..40 {
            names.push(backup_name(
                now - chrono::Duration::minutes(i * 5),
                "session-start",
            ));
        }
        // One backup on each of the 10 days before
        let older: Vec<String> = (1..=10)
            .map(|d| backup_name(now - chrono::Duration::days(d), "auto"))
            .collect();
        names.extend(older.iter().cloned());

        let pruned = backups_to_prune(&names, 30, now);
        assert_eq!(pruned.len(), 10, "only today's 10 extras go");
        for name in &older {
            assert!(!pruned.contains(name), "{name} should be kept");
        }
        // The 30 newest stay
        for name in &names[..30] {
            assert!(!pruned.contains(name));
        }
    }

    #[test]
    fn daily_then_weekly_then_monthly() {
        let now = at("2026-12-03", "12:00:00");
        // Two backups a day for two years
        let mut names = Vec::new();
        for d in 0..730 {
            let day = now - chrono::Duration::days(d);
            names.push(backup_name(day, "auto"));
            names.push(backup_name(day - chrono::Duration::hours(1), "auto"));
        }
        let pruned: std::collections::HashSet<String> =
            backups_to_prune(&names, 5, now).into_iter().collect();
        let kept: Vec<&String> = names.iter().filter(|n| !pruned.contains(*n)).collect();

        // Last 30 days: exactly one per day (the 5 newest all fall on today)
        let daily = kept
            .iter()
            .filter(|n| n.as_str() >= backup_name(now - chrono::Duration::days(29), "").as_str())
            .count();
        // One per day, plus the second backup of today and yesterday, which are
        // among the 5 newest
        assert_eq!(daily, 30 + 2);

        // Something from every week of the past year
        for w in 5..51 {
            let day = now - chrono::Duration::weeks(w);
            let from = day - chrono::Duration::days(3);
            let to = day + chrono::Duration::days(3);
            assert!(
                kept.iter().any(|n| {
                    let (ts, _) = parse_backup_filename(n).unwrap();
                    let t =
                        chrono::NaiveDateTime::parse_from_str(&ts, "%Y-%m-%dT%H-%M-%S").unwrap();
                    t >= from && t <= to
                }),
                "nothing kept around {day}"
            );
        }

        // Past a year: one per month
        let year_ago = now - chrono::Duration::days(366);
        let old_kept = kept
            .iter()
            .filter(|n| n.as_str() < backup_name(year_ago, "").as_str())
            .count();
        assert!(
            (11..=14).contains(&old_kept),
            "about one a month, got {old_kept}"
        );

        // Far fewer than the 1,460 we started with
        assert!(kept.len() < 140, "kept {}", kept.len());
    }

    #[test]
    fn prune_never_touches_unknown_names_or_small_sets() {
        let now = at("2026-12-03", "12:00:00");
        let mut names: Vec<String> = (0..3)
            .map(|h| backup_name(now - chrono::Duration::hours(h), "auto"))
            .collect();
        assert!(backups_to_prune(&names, 30, now).is_empty());
        names.push("my-manual-copy.zip".to_string());
        names.push("backup_not-a-date.auto.zip".to_string());
        let pruned = backups_to_prune(&names, 0, now);
        assert!(!pruned.iter().any(|n| n == "my-manual-copy.zip"));
        assert!(!pruned.iter().any(|n| n == "backup_not-a-date.auto.zip"));
    }
}
