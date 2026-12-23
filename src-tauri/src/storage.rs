use std::fs;
use std::io::{Read as _, Write as _};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine as _;
use regex::Regex;
use serde::{Deserialize, Serialize};
use tauri::Manager;

pub struct StorageState {
    data_dir: Mutex<PathBuf>,
}

impl StorageState {
    pub fn new(default_dir: PathBuf) -> Self {
        Self {
            data_dir: Mutex::new(default_dir),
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

/// List all data files (*.json + *.txt, excluding backups dir) in a directory.
fn list_data_files(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
        return vec![];
    };
    entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .is_some_and(|ext| ext == "json" || ext == "txt")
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
    read_file_with(&path, &filename, |contents| {
        serde_json::from_str(&contents).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub fn write_data_file(
    filename: String,
    data: serde_json::Value,
    state: tauri::State<'_, StorageState>,
) -> Result<(), String> {
    validate_filename(&filename)?;
    let dir = state.get_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create data dir: {e}"))?;
    let path = dir.join(&filename);

    // Atomic write: write to temp file then rename
    let tmp_path = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    fs::write(&tmp_path, json.as_bytes())
        .map_err(|e| format!("Failed to write {filename}: {e}"))?;
    fs::rename(&tmp_path, &path).map_err(|e| format!("Failed to rename {filename}: {e}"))?;

    Ok(())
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

    // Atomic write: write to temp file then rename
    let tmp_path = path.with_extension("txt.tmp");
    fs::write(&tmp_path, content.as_bytes())
        .map_err(|e| format!("Failed to write {filename}: {e}"))?;
    fs::rename(&tmp_path, &path).map_err(|e| format!("Failed to rename {filename}: {e}"))?;

    Ok(())
}

#[tauri::command]
pub fn delete_text_file(
    filename: String,
    state: tauri::State<'_, StorageState>,
) -> Result<(), String> {
    validate_filename(&filename)?;
    let path = state.get_dir().join(&filename);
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

#[tauri::command]
pub fn create_backup(tag: String, state: tauri::State<'_, StorageState>) -> Result<String, String> {
    let tag = sanitize_tag(&tag);
    if tag.is_empty() {
        return Err("Backup tag must contain at least one alphanumeric character".to_string());
    }
    let data_dir = state.get_dir();
    let backup_dir = data_dir.join("backups");
    fs::create_dir_all(&backup_dir).map_err(|e| format!("Failed to create backup dir: {e}"))?;

    let files = list_data_files(&data_dir);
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

    for file in &files {
        let name = file
            .file_name()
            .ok_or("Invalid filename")?
            .to_string_lossy();
        let contents = fs::read(file).map_err(|e| format!("Failed to read {name}: {e}"))?;
        zip_writer
            .start_file(name.as_ref(), options)
            .map_err(|e| format!("Failed to add {name} to zip: {e}"))?;
        zip_writer
            .write_all(&contents)
            .map_err(|e| format!("Failed to write {name} to zip: {e}"))?;
    }

    zip_writer
        .finish()
        .map_err(|e| format!("Failed to finalize zip: {e}"))?;

    fs::rename(&tmp_path, &zip_path).map_err(|e| format!("Failed to rename backup zip: {e}"))?;

    Ok(zip_name)
}

#[tauri::command]
pub fn list_backups(state: tauri::State<'_, StorageState>) -> Vec<BackupEntry> {
    let backup_dir = state.get_dir().join("backups");
    let Ok(entries) = fs::read_dir(&backup_dir) else {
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
    create_backup("pre-restore".to_string(), state.clone())?;

    // Extract zip contents to data dir
    let data_dir = state.get_dir();
    let zip_file = fs::File::open(&backup).map_err(|e| format!("Failed to open backup: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(zip_file).map_err(|e| format!("Invalid backup zip: {e}"))?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed to read zip entry: {e}"))?;
        let name = entry.name().to_string();

        // Safety: only extract files with safe names
        validate_filename(&name)?;

        let dest = data_dir.join(&name);
        let mut contents = Vec::new();
        entry
            .read_to_end(&mut contents)
            .map_err(|e| format!("Failed to read {name} from zip: {e}"))?;
        fs::write(&dest, &contents).map_err(|e| format!("Failed to restore {name}: {e}"))?;
    }

    Ok(())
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
    if let Some(existing) = find_custom_sound(&sounds_dir, &sound_id) {
        if existing != dest {
            let _ = fs::remove_file(&existing);
        }
    }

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

    let sounds_dir = state.get_dir().join("sounds");
    if let Some(path) = find_custom_sound(&sounds_dir, &sound_id) {
        fs::remove_file(&path).map_err(|e| format!("Failed to remove custom sound: {e}"))?;
    }
    Ok(())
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
    pub context_before: Vec<String>,
    pub context_after: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub matches: Vec<SearchMatch>,
    pub total_matches: usize,
    pub truncated: bool,
}

#[tauri::command]
pub fn list_session_logs(state: tauri::State<'_, StorageState>) -> Vec<SessionLogEntry> {
    let sessions_dir = state.get_dir().join("sessions");
    let Ok(entries) = fs::read_dir(&sessions_dir) else {
        return vec![];
    };

    let mut logs: Vec<SessionLogEntry> = entries
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.path().is_file()
                && e.path().extension().is_some_and(|ext| ext == "log")
                && e.path()
                    .file_name()
                    .is_some_and(|n| n.to_string_lossy().starts_with("session_"))
        })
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

#[tauri::command]
pub fn read_session_log(
    filename: String,
    offset: usize,
    limit: usize,
    state: tauri::State<'_, StorageState>,
) -> Result<SessionLogPage, String> {
    validate_filename(&filename)?;
    let path = state.get_dir().join("sessions").join(&filename);
    let content = fs::read_to_string(&path).map_err(|e| format!("Failed to read log: {e}"))?;
    let all_lines: Vec<&str> = content.lines().collect();
    let total = all_lines.len();
    let clamped = limit.min(5000);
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

#[tauri::command]
pub fn search_session_logs(
    query: String,
    is_regex: bool,
    context_lines: usize,
    max_results: usize,
    state: tauri::State<'_, StorageState>,
) -> Result<SearchResult, String> {
    if query.is_empty() {
        return Ok(SearchResult {
            matches: vec![],
            total_matches: 0,
            truncated: false,
        });
    }

    let ctx = context_lines.min(10);
    let cap = max_results.min(500);
    let query_lower = query.to_lowercase();

    let re = if is_regex {
        Some(Regex::new(&query).map_err(|e| format!("Invalid regex: {e}"))?)
    } else {
        None
    };

    let sessions_dir = state.get_dir().join("sessions");
    let Ok(dir_entries) = fs::read_dir(&sessions_dir) else {
        return Ok(SearchResult {
            matches: vec![],
            total_matches: 0,
            truncated: false,
        });
    };

    // Collect and sort files newest-first
    let mut files: Vec<_> = dir_entries
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.path().is_file()
                && e.path().extension().is_some_and(|ext| ext == "log")
                && e.path()
                    .file_name()
                    .is_some_and(|n| n.to_string_lossy().starts_with("session_"))
        })
        .collect();
    files.sort_by(|a, b| {
        b.file_name()
            .to_string_lossy()
            .cmp(&a.file_name().to_string_lossy())
    });

    let mut results = Vec::new();
    let mut total = 0usize;

    'outer: for entry in &files {
        let Ok(content) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let lines: Vec<&str> = content.lines().collect();
        let fname = entry.file_name().to_string_lossy().to_string();

        for (i, line) in lines.iter().enumerate() {
            let matched = match &re {
                Some(r) => r.is_match(line),
                None => line.to_lowercase().contains(&query_lower),
            };
            if !matched {
                continue;
            }
            total += 1;
            if results.len() < cap {
                let before_start = i.saturating_sub(ctx);
                let after_end = (i + 1 + ctx).min(lines.len());
                results.push(SearchMatch {
                    filename: fname.clone(),
                    line_number: i + 1,
                    line: line.to_string(),
                    context_before: lines[before_start..i]
                        .iter()
                        .map(|s| s.to_string())
                        .collect(),
                    context_after: lines[i + 1..after_end]
                        .iter()
                        .map(|s| s.to_string())
                        .collect(),
                });
            }
            // Stop counting after a reasonable amount to avoid scanning forever
            if total >= 10_000 {
                break 'outer;
            }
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
pub fn prune_backups(keep: usize, state: tauri::State<'_, StorageState>) -> Result<usize, String> {
    let backup_dir = state.get_dir().join("backups");
    let Ok(entries) = fs::read_dir(&backup_dir) else {
        return Ok(0);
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

    Ok(deleted)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_json(contents: String) -> Result<serde_json::Value, String> {
        serde_json::from_str(&contents).map_err(|e| e.to_string())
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
