// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::Engine;
use lofty::config::ParseOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::{Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, Tag};
use serde::Serialize;
use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicU8, AtomicUsize, Ordering as AtomicOrdering};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

mod clipboard_formats;
mod explorer_sort;
mod image_transform;
mod media_server;

pub(crate) const MAX_COVER_ART_BYTES: usize = 20 * 1024 * 1024;
const MAX_STALLED_IO_THREADS: usize = 8;
const MAX_STALLED_METADATA_THREADS: usize = 2;
static ACTIVE_STALLED_IO_THREADS: AtomicUsize = AtomicUsize::new(0);
static ACTIVE_STALLED_METADATA_THREADS: AtomicUsize = AtomicUsize::new(0);

struct IoStallGuard {
    state: Arc<AtomicU8>,
    counter: &'static AtomicUsize,
}

impl Drop for IoStallGuard {
    fn drop(&mut self) {
        if self
            .state
            .compare_exchange(0, 1, AtomicOrdering::AcqRel, AtomicOrdering::Acquire)
            .is_err()
        {
            self.counter.fetch_sub(1, AtomicOrdering::AcqRel);
        }
    }
}

async fn run_blocking_with_stall_limit<T, F>(
    timeout_ms: u64,
    counter: &'static AtomicUsize,
    max_stalled: usize,
    thread_name: &'static str,
    f: F,
) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    if counter.load(AtomicOrdering::Acquire) >= max_stalled {
        return Err("파일 응답이 지연되어 요청을 중단했습니다.".to_string());
    }

    tauri::async_runtime::spawn_blocking(move || {
        let state = Arc::new(AtomicU8::new(0));
        let worker_state = Arc::clone(&state);
        let (tx, rx) = std::sync::mpsc::channel::<Result<T, String>>();
        let spawned = std::thread::Builder::new()
            .name(thread_name.to_string())
            .spawn(move || {
                let _guard = IoStallGuard {
                    state: worker_state,
                    counter,
                };
                let result = f();
                let _ = tx.send(result);
            });

        if let Err(err) = spawned {
            return Err(format!("I/O 스레드 시작 실패: {}", err));
        }

        match rx.recv_timeout(Duration::from_millis(timeout_ms)) {
            Ok(res) => res,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                if state
                    .compare_exchange(0, 2, AtomicOrdering::AcqRel, AtomicOrdering::Acquire)
                    .is_ok()
                {
                    counter.fetch_add(1, AtomicOrdering::AcqRel);
                }
                if let Ok(res) = rx.try_recv() {
                    return res;
                }
                Err("파일 응답 시간이 초과되었습니다.".to_string())
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                Err("파일 작업이 중단되었습니다.".to_string())
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn run_blocking_io_timeout<T, F>(timeout_ms: u64, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    run_blocking_with_stall_limit(
        timeout_ms,
        &ACTIVE_STALLED_IO_THREADS,
        MAX_STALLED_IO_THREADS,
        "menai-fs-io",
        f,
    )
    .await
}

async fn run_blocking_metadata_timeout<T, F>(timeout_ms: u64, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    run_blocking_with_stall_limit(
        timeout_ms,
        &ACTIVE_STALLED_METADATA_THREADS,
        MAX_STALLED_METADATA_THREADS,
        "menai-meta-io",
        f,
    )
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ScannedMediaEntry {
    path: String,
    name: String,
    #[serde(rename = "type")]
    media_type: String,
    size: u64,
    last_modified: u64,
    mime_type: String,
    is_remote: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProbeMediaAccessResult {
    reachable: bool,
    is_remote: bool,
    timed_out: bool,
    reason: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeleteFileResult {
    status: String,
    message: Option<String>,
    is_remote_or_webdav: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MediaMetadata {
    audio: Option<AudioMetadata>,
    image: Option<BTreeMap<String, String>>,
    cover_art_data_url: Option<String>,
}

#[derive(Serialize)]
struct AudioMetadata {
    common: AudioCommonMetadata,
    format: AudioFormatMetadata,
    lyrics: Option<String>,
}

#[derive(Serialize)]
struct AudioCommonMetadata {
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    year: Option<u32>,
    genre: Option<Vec<String>>,
}

#[derive(Serialize)]
struct AudioFormatMetadata {
    container: Option<String>,
    codec: Option<String>,
    bitrate: Option<u32>,
    #[serde(rename = "sampleRate")]
    sample_rate: Option<u32>,
    channels: Option<u8>,
    duration: Option<f64>,
}

#[cfg(windows)]
#[link(name = "shlwapi")]
extern "system" {
    fn StrCmpLogicalW(psz1: *const u16, psz2: *const u16) -> i32;
}

#[cfg(windows)]
#[link(name = "advapi32")]
extern "system" {
    fn RegCreateKeyExW(
        hKey: isize,
        lpSubKey: *const u16,
        Reserved: u32,
        lpClass: *mut u16,
        dwOptions: u32,
        samDesired: u32,
        lpSecurityAttributes: *const std::ffi::c_void,
        phkResult: *mut isize,
        lpdwDisposition: *mut u32,
    ) -> i32;
    fn RegSetValueExW(
        hKey: isize,
        lpValueName: *const u16,
        Reserved: u32,
        dwType: u32,
        lpData: *const u8,
        cbData: u32,
    ) -> i32;
    fn RegCloseKey(hKey: isize) -> i32;
}

#[cfg(windows)]
fn to_wide_null(text: &str) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    std::ffi::OsStr::new(text)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

#[cfg(not(windows))]
fn to_wide_null(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn compare_explorer_names(a_wide: &[u16], b_wide: &[u16], a_name: &str, b_name: &str) -> Ordering {
    let cmp = unsafe { StrCmpLogicalW(a_wide.as_ptr(), b_wide.as_ptr()) };
    if cmp < 0 {
        Ordering::Less
    } else if cmp > 0 {
        Ordering::Greater
    } else {
        a_name.cmp(b_name)
    }
}

#[cfg(not(windows))]
fn compare_explorer_names(_a_wide: &[u16], _b_wide: &[u16], a_name: &str, b_name: &str) -> Ordering {
    a_name.to_lowercase().cmp(&b_name.to_lowercase()).then_with(|| a_name.cmp(b_name))
}

#[cfg(windows)]
fn suppress_thumbnail_app_badge() {
    const HKEY_CURRENT_USER: isize = 0x8000_0001_u32 as isize;
    const KEY_SET_VALUE: u32 = 0x0002;
    const REG_SZ: u32 = 1;

    let mut subkeys = vec![
        "Software\\Classes\\Applications\\Menai.exe".to_string(),
        "Software\\Classes\\Applications\\menai.exe".to_string(),
        "Software\\Classes\\Menai.Image".to_string(),
        "Software\\Classes\\Menai.Video".to_string(),
        "Software\\Classes\\Menai.Audio".to_string(),
    ];

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(file_name) = exe_path.file_name().and_then(|n| n.to_str()) {
            let app_key = format!("Software\\Classes\\Applications\\{}", file_name);
            if !subkeys.iter().any(|k| k.eq_ignore_ascii_case(&app_key)) {
                subkeys.push(app_key);
            }
        }
    }

    let value_name = to_wide_null("TypeOverlay");
    let empty_value: [u16; 1] = [0];

    for subkey in subkeys {
        let subkey_wide = to_wide_null(&subkey);
        let mut hkey: isize = 0;
        let status = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                subkey_wide.as_ptr(),
                0,
                std::ptr::null_mut(),
                0,
                KEY_SET_VALUE,
                std::ptr::null(),
                &mut hkey,
                std::ptr::null_mut(),
            )
        };
        if status == 0 && hkey != 0 {
            unsafe {
                RegSetValueExW(
                    hkey,
                    value_name.as_ptr(),
                    0,
                    REG_SZ,
                    empty_value.as_ptr() as *const u8,
                    2,
                );
                RegCloseKey(hkey);
            }
        }
    }
}

pub(crate) fn classify_media(file_name: &str) -> Option<(&'static str, &'static str)> {
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())?
        .to_ascii_lowercase();

    match ext.as_str() {
        "jpg" | "jpeg" => Some(("image", "image/jpeg")),
        "png" => Some(("image", "image/png")),
        "gif" => Some(("image", "image/gif")),
        "webp" => Some(("image", "image/webp")),
        "bmp" => Some(("image", "image/bmp")),
        "avif" => Some(("image", "image/avif")),
        "svg" => Some(("image", "image/svg+xml")),
        "ico" => Some(("image", "image/x-icon")),
        "mp4" => Some(("video", "video/mp4")),
        "webm" => Some(("video", "video/webm")),
        "mkv" => Some(("video", "video/x-matroska")),
        "ts" => Some(("video", "video/mp2t")),
        "mp3" => Some(("audio", "audio/mpeg")),
        "wav" => Some(("audio", "audio/wav")),
        "ogg" => Some(("audio", "audio/ogg")),
        "flac" => Some(("audio", "audio/flac")),
        "m4a" => Some(("audio", "audio/mp4")),
        _ => None,
    }
}

pub(crate) fn extract_timestamp_ms(metadata: &std::fs::Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn extract_modified_ns(metadata: &std::fs::Metadata) -> u128 {
    metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

fn extract_created_ns(metadata: &std::fs::Metadata) -> u128 {
    metadata
        .created()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

#[tauri::command]
fn get_args() -> Vec<String> {
    std::env::args().collect()
}

#[tauri::command]
fn get_build_version() -> &'static str {
    option_env!("MENAI_BUILD_VERSION").unwrap_or(env!("CARGO_PKG_VERSION"))
}

#[tauri::command]
fn get_media_stream_base_url() -> String {
    media_server::get_media_stream_base_url()
}

#[tauri::command]
async fn inspect_dropped_path(path: String) -> Result<String, String> {
    let is_remote = is_remote_or_webdav_path(&path);
    let timeout_ms = if is_remote { 3000 } else { 2000 };
    run_blocking_io_timeout(timeout_ms, move || {
        let meta = match std::fs::metadata(Path::new(&path)) {
            Ok(m) => m,
            Err(_) => return Ok("none".to_string()),
        };
        if meta.is_dir() {
            Ok("dir".to_string())
        } else if meta.is_file() {
            Ok("file".to_string())
        } else {
            Ok("none".to_string())
        }
    })
    .await
}

#[tauri::command]
async fn inspect_media_file(path: String) -> Result<Option<ScannedMediaEntry>, String> {
    let is_remote = is_remote_or_webdav_path(&path);
    let timeout_ms = if is_remote { 3000 } else { 2000 };
    run_blocking_io_timeout(timeout_ms, move || {
        let p = Path::new(&path);
        let metadata = match std::fs::metadata(p) {
            Ok(meta) => meta,
            Err(_) => return Ok(None),
        };
        if !metadata.is_file() {
            return Ok(None);
        }
        let name = match p.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => return Ok(None),
        };
        let (media_type, mime_type) = match classify_media(&name) {
            Some(pair) => pair,
            None => return Ok(None),
        };

        Ok(Some(ScannedMediaEntry {
            path,
            name,
            media_type: media_type.to_string(),
            size: metadata.len(),
            last_modified: extract_timestamp_ms(&metadata),
            mime_type: mime_type.to_string(),
            is_remote,
        }))
    })
    .await
}

#[tauri::command]
async fn probe_media_access(path: String) -> Result<ProbeMediaAccessResult, String> {
    let is_remote = is_remote_or_webdav_path(&path);
    let timeout_ms = if is_remote { 2500 } else { 1500 };
    match run_blocking_io_timeout(timeout_ms, move || {
        let p = Path::new(&path);
        let meta = std::fs::metadata(p).map_err(|e| e.to_string())?;
        if !meta.is_file() {
            return Err("유효한 미디어 파일이 아닙니다.".to_string());
        }
        let mut file = File::open(p).map_err(|e| e.to_string())?;
        if meta.len() > 0 {
            let mut buf = [0u8; 1];
            file.read_exact(&mut buf).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    {
        Ok(()) => Ok(ProbeMediaAccessResult {
            reachable: true,
            is_remote,
            timed_out: false,
            reason: None,
        }),
        Err(err) => {
            let timed_out = err.contains("응답") || err.contains("시간");
            Ok(ProbeMediaAccessResult {
                reachable: false,
                is_remote,
                timed_out,
                reason: Some(err),
            })
        }
    }
}

struct ScanSortItem {
    wide_name: Vec<u16>,
    wide_type: Vec<u16>,
    name_lower: String,
    ext_lower: String,
    modified_ns: u128,
    created_ns: u128,
    entry: ScannedMediaEntry,
}

#[cfg(windows)]
fn compare_by_explorer_specs(
    a: &ScanSortItem,
    b: &ScanSortItem,
    specs: &[explorer_sort::ExplorerSortSpec],
) -> Ordering {
    for spec in specs {
        let ord = match spec.key {
            explorer_sort::ExplorerSortKey::Name => {
                compare_explorer_names(&a.wide_name, &b.wide_name, &a.entry.name, &b.entry.name)
            }
            explorer_sort::ExplorerSortKey::DateModified => a.modified_ns.cmp(&b.modified_ns),
            explorer_sort::ExplorerSortKey::DateCreated => a.created_ns.cmp(&b.created_ns),
            explorer_sort::ExplorerSortKey::Size => a.entry.size.cmp(&b.entry.size),
            explorer_sort::ExplorerSortKey::TypeText => {
                compare_explorer_names(&a.wide_type, &b.wide_type, &a.ext_lower, &b.ext_lower)
            }
            explorer_sort::ExplorerSortKey::Extension => a.ext_lower.cmp(&b.ext_lower),
        };

        if ord != Ordering::Equal {
            return if spec.ascending { ord } else { ord.reverse() };
        }
    }

    compare_explorer_names(&a.wide_name, &b.wide_name, &a.entry.name, &b.entry.name)
}

#[cfg(windows)]
fn sort_with_explorer_order(
    items: &mut [ScanSortItem],
    explorer_order: Option<&explorer_sort::ExplorerFolderViewOrder>,
) {
    items.sort_by(|a, b| {
        if let Some(order) = explorer_order {
            if !order.rank_by_name.is_empty() {
                let rank_a = order.rank_by_name.get(&a.name_lower);
                let rank_b = order.rank_by_name.get(&b.name_lower);
                match (rank_a, rank_b) {
                    (Some(ra), Some(rb)) => return ra.cmp(rb),
                    (Some(_), None) => return Ordering::Less,
                    (None, Some(_)) => return Ordering::Greater,
                    (None, None) => {}
                }
            }
            if !order.sort_specs.is_empty() {
                return compare_by_explorer_specs(a, b, &order.sort_specs);
            }
        }
        compare_explorer_names(&a.wide_name, &b.wide_name, &a.entry.name, &b.entry.name)
    });
}

#[cfg(not(windows))]
fn sort_with_explorer_order(items: &mut [ScanSortItem]) {
    items.sort_by(|a, b| compare_explorer_names(&a.wide_name, &b.wide_name, &a.entry.name, &b.entry.name));
}

#[tauri::command]
async fn scan_media_directory(
    dir_path: String,
    active_file_path: Option<String>,
) -> Result<Vec<ScannedMediaEntry>, String> {
    let is_remote_dir = is_remote_or_webdav_path(&dir_path);
    let timeout_ms = if is_remote_dir { 4500 } else { 8000 };
    run_blocking_io_timeout(timeout_ms, move || {
        let read_dir = std::fs::read_dir(&dir_path).map_err(|e| e.to_string())?;
        let mut items: Vec<ScanSortItem> = Vec::new();
        #[cfg(windows)]
        let mut type_name_cache: std::collections::HashMap<String, Vec<u16>> =
            std::collections::HashMap::new();

        for entry_res in read_dir {
            let entry = match entry_res {
                Ok(e) => e,
                Err(_) => continue,
            };
            let file_type = match entry.file_type() {
                Ok(ft) => ft,
                Err(_) => continue,
            };
            if !file_type.is_file() {
                continue;
            }
            let name = match entry.file_name().to_str() {
                Some(n) => n.to_string(),
                None => continue,
            };
            let (media_type, mime_type) = match classify_media(&name) {
                Some(pair) => pair,
                None => continue,
            };

            let (size, last_modified, modified_ns, created_ns) = match entry.metadata() {
                Ok(meta) => (
                    meta.len(),
                    extract_timestamp_ms(&meta),
                    extract_modified_ns(&meta),
                    extract_created_ns(&meta),
                ),
                Err(_) => (0, 0, 0, 0),
            };

            let full_path = entry.path().to_string_lossy().into_owned();
            let wide_name = to_wide_null(&name);
            let name_lower = name.to_lowercase();
            let ext_lower = Path::new(&name)
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_lowercase();

            #[cfg(windows)]
            let wide_type = type_name_cache
                .entry(ext_lower.clone())
                .or_insert_with(|| {
                    let shell_type = explorer_sort::get_shell_type_name(&ext_lower);
                    to_wide_null(&shell_type)
                })
                .clone();
            #[cfg(not(windows))]
            let wide_type = to_wide_null(&ext_lower);

            items.push(ScanSortItem {
                wide_name,
                wide_type,
                name_lower,
                ext_lower,
                modified_ns,
                created_ns,
                entry: ScannedMediaEntry {
                    path: full_path,
                    name,
                    media_type: media_type.to_string(),
                    size,
                    last_modified,
                    mime_type: mime_type.to_string(),
                    is_remote: is_remote_dir,
                },
            });
        }

        #[cfg(windows)]
        {
            let explorer_order = explorer_sort::query_explorer_folder_order(
                &dir_path,
                active_file_path.as_deref(),
            );
            sort_with_explorer_order(&mut items, explorer_order.as_ref());
        }
        #[cfg(not(windows))]
        {
            let _ = active_file_path;
            sort_with_explorer_order(&mut items);
        }

        Ok(items.into_iter().map(|item| item.entry).collect())
    })
    .await
}

fn strip_extended_path_prefix(raw: &str) -> String {
    let trimmed = raw.trim().replace('/', "\\");
    if let Some(rest) = trimmed.strip_prefix("\\\\?\\UNC\\") {
        format!("\\\\{}", rest)
    } else if let Some(rest) = trimmed.strip_prefix("\\\\?\\") {
        rest.to_string()
    } else {
        trimmed
    }
}

#[cfg(windows)]
pub(crate) fn is_remote_or_webdav_path(path: &str) -> bool {
    use windows::Win32::Storage::FileSystem::GetDriveTypeW;
    use windows::core::PCWSTR;

    let clean = strip_extended_path_prefix(path);
    if clean.starts_with("\\\\") {
        return true;
    }

    let bytes = clean.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' {
        let drive_root = format!("{}:\\", bytes[0] as char);
        let wide = to_wide_null(&drive_root);
        let drive_type = unsafe { GetDriveTypeW(PCWSTR::from_raw(wide.as_ptr())) };
        // DRIVE_REMOTE == 4
        return drive_type == 4;
    }

    false
}

#[cfg(not(windows))]
pub(crate) fn is_remote_or_webdav_path(_path: &str) -> bool {
    false
}

fn retry_fs_op<F>(mut op: F) -> Result<(), String>
where
    F: FnMut() -> Result<(), String>,
{
    let mut last_err = String::new();
    for attempt in 0..5 {
        match op() {
            Ok(()) => return Ok(()),
            Err(err) => {
                last_err = err;
                if attempt < 4 {
                    std::thread::sleep(std::time::Duration::from_millis(120));
                }
            }
        }
    }
    Err(last_err)
}

#[tauri::command]
async fn move_to_trash(path: String) -> Result<(), String> {
    let timeout_ms = if is_remote_or_webdav_path(&path) { 4500 } else { 8000 };
    run_blocking_io_timeout(timeout_ms, move || {
        retry_fs_op(|| trash::delete(&path).map_err(|e| e.to_string()))
    })
    .await
}

#[tauri::command]
async fn delete_media_file(path: String, permanent: bool) -> Result<DeleteFileResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let is_remote = is_remote_or_webdav_path(&path);

        if permanent {
            retry_fs_op(|| std::fs::remove_file(&path).map_err(|e| e.to_string()))?;
            return Ok(DeleteFileResult {
                status: "deleted_permanently".to_string(),
                message: None,
                is_remote_or_webdav: is_remote,
            });
        }

        match retry_fs_op(|| trash::delete(&path).map_err(|e| e.to_string())) {
            Ok(()) => Ok(DeleteFileResult {
                status: "trashed".to_string(),
                message: None,
                is_remote_or_webdav: is_remote,
            }),
            Err(err) => Ok(DeleteFileResult {
                status: "needs_permanent_confirm".to_string(),
                message: Some(err),
                is_remote_or_webdav: is_remote,
            }),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn open_in_windows_explorer(path: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use windows::Win32::Foundation::{RPC_E_CHANGED_MODE, S_FALSE, S_OK};
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{ILFree, SHOpenFolderAndSelectItems, SHParseDisplayName};
    use windows::core::PCWSTR;

    let win_path = strip_extended_path_prefix(path);
    if win_path.is_empty() {
        return Err("파일 경로가 비어 있습니다.".to_string());
    }

    let wide = to_wide_null(&win_path);
    let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    let should_uninit = hr == S_OK || hr == S_FALSE;
    let com_ok = should_uninit || hr == RPC_E_CHANGED_MODE;

    if com_ok {
        let mut pidl: *mut ITEMIDLIST = std::ptr::null_mut();
        let parse_res = unsafe {
            SHParseDisplayName(PCWSTR::from_raw(wide.as_ptr()), None, &mut pidl, 0, None)
        };
        let open_res = if parse_res.is_ok() && !pidl.is_null() {
            let res = unsafe { SHOpenFolderAndSelectItems(pidl as *const ITEMIDLIST, None, 0) };
            unsafe { ILFree(Some(pidl as *const ITEMIDLIST)) };
            res
        } else {
            parse_res
        };

        if should_uninit {
            unsafe { CoUninitialize() };
        }

        if open_res.is_ok() {
            return Ok(());
        }
    }

    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{}\"", win_path))
        .spawn()
        .map_err(|e| format!("탐색기 실행 실패: {}", e))?;
    Ok(())
}

#[tauri::command]
async fn reveal_in_explorer(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            open_in_windows_explorer(&path)
        }
        #[cfg(not(windows))]
        {
            let _ = path;
            Err("Windows 환경에서만 지원됩니다.".to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn copy_multi_format(path: String, image_data: Option<Vec<u8>>) -> Result<(), String> {
    run_blocking_io_timeout(5000, move || {
        let prepared_images = match image_data {
            Some(bytes) => clipboard_formats::prepare_clipboard_images_from_bytes(&bytes).ok(),
            None => std::fs::read(&path)
                .ok()
                .and_then(|bytes| clipboard_formats::prepare_clipboard_images_from_bytes(&bytes).ok()),
        };

        #[cfg(windows)]
        {
            use clipboard_win::{formats, options, raw, Clipboard, Setter};
            let _clip = Clipboard::new_attempts(10).map_err(|e| e.to_string())?;
            let _ = raw::empty();

            formats::Unicode.write_clipboard(&path).map_err(|e| e.to_string())?;
            let win_path = path.replace('/', "\\");
            raw::set_file_list_with(&[win_path], options::NoClear).map_err(|e| e.to_string())?;

            if let Some(ref images) = prepared_images {
                clipboard_formats::write_image_formats_without_clear(images)?;
            }
            Ok(())
        }
        #[cfg(not(windows))]
        {
            let _ = prepared_images;
            Err("Windows 환경에서만 지원됩니다.".to_string())
        }
    })
    .await
}

#[tauri::command]
async fn copy_text_only(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use clipboard_win::{formats, Clipboard, Setter};
            let _clip = Clipboard::new_attempts(10).map_err(|e| e.to_string())?;
            let _ = clipboard_win::raw::empty();
            formats::Unicode.write_clipboard(&text).map_err(|e| e.to_string())?;
            Ok(())
        }
        #[cfg(not(windows))]
        {
            let _ = text;
            Err("Windows 환경에서만 지원됩니다.".to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn copy_image_pixels_only(image_data: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let prepared = clipboard_formats::prepare_clipboard_images_from_bytes(&image_data)?;

        #[cfg(windows)]
        {
            use clipboard_win::Clipboard;
            let _clip = Clipboard::new_attempts(10).map_err(|e| e.to_string())?;
            let _ = clipboard_win::raw::empty();
            clipboard_formats::write_image_formats_without_clear(&prepared)?;
            Ok(())
        }
        #[cfg(not(windows))]
        {
            let _ = prepared;
            Err("Windows 환경에서만 지원됩니다.".to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_image_orientation(
    path: String,
    rotation_deg: i32,
    flip_h: bool,
    flip_v: bool,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        image_transform::save_image_orientation_file(&path, rotation_deg, flip_h, flip_v)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn find_companion_subtitle(video_path: String) -> Result<Option<String>, String> {
    run_blocking_io_timeout(2000, move || {
        let p = Path::new(&video_path);
        let Some(parent) = p.parent() else {
            return Ok(None);
        };
        let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else {
            return Ok(None);
        };
        let stem_lower = stem.to_lowercase();
        let exts = ["srt", "ass", "ssa", "vtt", "smi", "sami"];
        let lang_suffixes = ["", ".ko", ".kor", ".kr", ".en", ".eng"];

        let entries = match std::fs::read_dir(parent) {
            Ok(rd) => rd,
            Err(_) => return Ok(None),
        };

        let mut candidates: Vec<(usize, String)> = Vec::new();
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if !ft.is_file() {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(|s| s.to_string()) else {
                continue;
            };
            let name_lower = name.to_lowercase();
            let Some((base, ext)) = name_lower.rsplit_once('.') else {
                continue;
            };
            let Some(ext_idx) = exts.iter().position(|e| *e == ext) else {
                continue;
            };
            for (lang_idx, suffix) in lang_suffixes.iter().enumerate() {
                if base == format!("{}{}", stem_lower, suffix) {
                    let priority = lang_idx * 10 + ext_idx;
                    candidates.push((priority, entry.path().to_string_lossy().into_owned()));
                    break;
                }
            }
        }
        candidates.sort_by_key(|(priority, _)| *priority);
        Ok(candidates.into_iter().next().map(|(_, path)| path))
    })
    .await
    .or(Ok(None))
}

#[tauri::command]
async fn find_companion_lyrics(audio_path: String) -> Result<Option<String>, String> {
    run_blocking_io_timeout(2000, move || {
        let p = Path::new(&audio_path);
        let Some(parent) = p.parent() else {
            return Ok(None);
        };
        let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else {
            return Ok(None);
        };
        let target_lower = format!("{}.lrc", stem.to_lowercase());
        let entries = match std::fs::read_dir(parent) {
            Ok(rd) => rd,
            Err(_) => return Ok(None),
        };
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if !ft.is_file() {
                continue;
            }
            if let Some(name) = entry.file_name().to_str() {
                if name.to_lowercase() == target_lower {
                    return Ok(Some(entry.path().to_string_lossy().into_owned()));
                }
            }
        }
        Ok(None)
    })
    .await
    .or(Ok(None))
}

#[tauri::command]
async fn read_binary_file_bytes(path: String) -> Result<Vec<u8>, String> {
    let timeout_ms = if is_remote_or_webdav_path(&path) { 5000 } else { 4000 };
    run_blocking_io_timeout(timeout_ms, move || std::fs::read(&path).map_err(|e| e.to_string())).await
}

#[tauri::command]
async fn write_binary_file_bytes(path: String, data: Vec<u8>) -> Result<(), String> {
    run_blocking_io_timeout(8000, move || std::fs::write(&path, &data).map_err(|e| e.to_string())).await
}

#[cfg(windows)]
fn power_assertion_sender() -> &'static std::sync::mpsc::Sender<(bool, bool)> {
    static SENDER: std::sync::OnceLock<std::sync::mpsc::Sender<(bool, bool)>> =
        std::sync::OnceLock::new();
    SENDER.get_or_init(|| {
        let (tx, rx) = std::sync::mpsc::channel::<(bool, bool)>();
        std::thread::spawn(move || {
            use windows::Win32::System::Power::{
                SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
            };
            while let Ok((display, system)) = rx.recv() {
                let mut flags = ES_CONTINUOUS;
                if system || display {
                    flags |= ES_SYSTEM_REQUIRED;
                }
                if display {
                    flags |= ES_DISPLAY_REQUIRED;
                }
                unsafe {
                    SetThreadExecutionState(flags);
                }
            }
        });
        tx
    })
}

#[tauri::command]
fn set_display_sleep_prevented(display: bool, system: bool) {
    #[cfg(windows)]
    {
        let _ = power_assertion_sender().send((display, system));
    }
    #[cfg(not(windows))]
    {
        let _ = (display, system);
    }
}

fn is_valid_cover_picture(picture: &Picture) -> bool {
    let len = picture.data().len();
    len > 0 && len <= MAX_COVER_ART_BYTES
}

fn select_preferred_picture(tag: &Tag) -> Option<&Picture> {
    let pictures = tag.pictures();
    pictures
        .iter()
        .find(|p| p.pic_type() == PictureType::CoverFront && is_valid_cover_picture(p))
        .or_else(|| {
            pictures
                .iter()
                .find(|p| p.pic_type() == PictureType::CoverBack && is_valid_cover_picture(p))
        })
        .or_else(|| pictures.iter().find(|p| is_valid_cover_picture(p)))
}

pub(crate) fn extract_audio_cover_art(path: &str) -> Result<Option<(String, Vec<u8>)>, String> {
    let parse_options = ParseOptions::new()
        .read_properties(false)
        .read_cover_art(true);
    let tagged_file = Probe::open(path)
        .map_err(|e| e.to_string())?
        .options(parse_options)
        .guess_file_type()
        .map_err(|e| e.to_string())?
        .read()
        .map_err(|e| e.to_string())?;

    let primary = tagged_file.primary_tag().or_else(|| tagged_file.first_tag());
    let picture = primary
        .and_then(select_preferred_picture)
        .or_else(|| tagged_file.tags().iter().find_map(select_preferred_picture));

    Ok(picture.map(|pic| {
        let mime_type = pic
            .mime_type()
            .map(|mime_type| mime_type.to_string())
            .unwrap_or_else(|| "image/jpeg".to_string());
        (mime_type, pic.data().to_vec())
    }))
}

#[tauri::command]
async fn read_media_metadata(
    path: String,
    media_type: String,
    include_cover: Option<bool>,
) -> Result<MediaMetadata, String> {
    let should_include_cover = include_cover.unwrap_or(false);
    let timeout_ms = if is_remote_or_webdav_path(&path) { 5500 } else { 6000 };
    run_blocking_metadata_timeout(timeout_ms, move || match media_type.as_str() {
        "audio" => read_audio_metadata(&path, should_include_cover),
        "image" => read_image_metadata(&path),
        "video" => Ok(MediaMetadata {
            audio: None,
            image: None,
            cover_art_data_url: None,
        }),
        _ => Err("Unsupported media type".to_string()),
    })
    .await
}

fn read_audio_metadata(path: &str, include_cover: bool) -> Result<MediaMetadata, String> {
    let parse_options = ParseOptions::new()
        .read_properties(true)
        .read_cover_art(include_cover);
    let tagged_file = Probe::open(path)
        .map_err(|e| e.to_string())?
        .options(parse_options)
        .guess_file_type()
        .map_err(|e| e.to_string())?
        .read()
        .map_err(|e| e.to_string())?;
    let tag = tagged_file.primary_tag().or_else(|| tagged_file.first_tag());
    let properties = tagged_file.properties();

    let common = AudioCommonMetadata {
        title: tag.and_then(|tag| tag.title().map(|value| value.to_string())),
        artist: tag.and_then(|tag| tag.artist().map(|value| value.to_string())),
        album: tag.and_then(|tag| tag.album().map(|value| value.to_string())),
        year: tag.and_then(|tag| tag.date().map(|date| u32::from(date.year))),
        genre: tag
            .and_then(|tag| tag.genre().map(|value| vec![value.to_string()])),
    };

    let format = AudioFormatMetadata {
        container: Some(format!("{:?}", tagged_file.file_type())),
        codec: None,
        bitrate: properties.audio_bitrate().or_else(|| properties.overall_bitrate()),
        sample_rate: properties.sample_rate(),
        channels: properties.channels(),
        duration: Some(properties.duration().as_secs_f64()),
    };

    let lyrics = tag
        .and_then(|t| t.get_string(ItemKey::Lyrics))
        .map(|s| s.to_string())
        .filter(|s| !s.trim().is_empty());

    let cover_art_data_url = if include_cover {
        tag.and_then(select_preferred_picture)
            .or_else(|| tagged_file.tags().iter().find_map(select_preferred_picture))
            .map(|picture| {
                let mime_type = picture
                    .mime_type()
                    .map(|mime_type| mime_type.to_string())
                    .unwrap_or_else(|| "image/jpeg".to_string());
                let encoded = base64::engine::general_purpose::STANDARD.encode(picture.data());
                format!("data:{};base64,{}", mime_type, encoded)
            })
    } else {
        None
    };

    Ok(MediaMetadata {
        audio: Some(AudioMetadata {
            common,
            format,
            lyrics,
        }),
        image: None,
        cover_art_data_url,
    })
}

fn read_png_text_fields_from_reader<R: Read + Seek>(
    reader: &mut R,
    fields: &mut BTreeMap<String, String>,
) {
    const PNG_SIG: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
    const MAX_TEXT_CHUNK_BYTES: usize = 2 * 1024 * 1024;
    let mut sig = [0u8; 8];
    if reader.read_exact(&mut sig).is_err() || &sig != PNG_SIG {
        return;
    }

    for _ in 0..2048 {
        let mut hdr = [0u8; 8];
        if reader.read_exact(&mut hdr).is_err() {
            break;
        }
        let len = u32::from_be_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]) as usize;
        let chunk_type = &hdr[4..8];

        if chunk_type == b"IEND" {
            break;
        }

        if (chunk_type == b"tEXt" || chunk_type == b"iTXt") && len <= MAX_TEXT_CHUNK_BYTES {
            let mut payload = vec![0u8; len];
            if reader.read_exact(&mut payload).is_err() {
                break;
            }
            if chunk_type == b"tEXt" {
                if let Some(nul) = payload.iter().position(|&b| b == 0) {
                    let key = String::from_utf8_lossy(&payload[..nul]).trim().to_string();
                    let val = String::from_utf8_lossy(&payload[nul + 1..]).trim().to_string();
                    if !key.is_empty() && !val.is_empty() {
                        fields.insert(key, val);
                    }
                }
            } else if let Some(nul1) = payload.iter().position(|&b| b == 0) {
                let key = String::from_utf8_lossy(&payload[..nul1]).trim().to_string();
                if nul1 + 3 < payload.len() && payload[nul1 + 1] == 0 {
                    let rest = &payload[nul1 + 3..];
                    if let Some(nul2) = rest.iter().position(|&b| b == 0) {
                        let rest2 = &rest[nul2 + 1..];
                        if let Some(nul3) = rest2.iter().position(|&b| b == 0) {
                            let val = String::from_utf8_lossy(&rest2[nul3 + 1..])
                                .trim()
                                .to_string();
                            if !key.is_empty() && !val.is_empty() {
                                fields.insert(key, val);
                            }
                        }
                    }
                }
            }
            if reader.seek(SeekFrom::Current(4)).is_err() {
                break;
            }
        } else {
            let skip = (len as i64).saturating_add(4);
            if reader.seek(SeekFrom::Current(skip)).is_err() {
                break;
            }
        }
    }
}

fn read_image_metadata(path: &str) -> Result<MediaMetadata, String> {
    let mut fields = BTreeMap::new();
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if let Ok(file) = File::open(path) {
        let mut reader = BufReader::new(file);
        if ext == "png" {
            read_png_text_fields_from_reader(&mut reader, &mut fields);
            let _ = reader.seek(SeekFrom::Start(0));
        }

        if let Ok(exif) = exif::Reader::new().read_from_container(&mut reader) {
            for field in exif.fields() {
                fields.insert(
                    field.tag.to_string(),
                    field.display_value().with_unit(&exif).to_string(),
                );
            }
        }
    }

    Ok(MediaMetadata {
        audio: None,
        image: Some(fields),
        cover_art_data_url: None,
    })
}

fn main() {
    media_server::ensure_media_server_started();

    #[cfg(windows)]
    std::thread::spawn(|| {
        suppress_thumbnail_app_badge();
    });

    tauri::Builder::default()
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            get_args,
            get_build_version,
            get_media_stream_base_url,
            inspect_dropped_path,
            inspect_media_file,
            probe_media_access,
            scan_media_directory,
            move_to_trash,
            delete_media_file,
            reveal_in_explorer,
            copy_multi_format,
            copy_text_only,
            copy_image_pixels_only,
            save_image_orientation,
            find_companion_subtitle,
            find_companion_lyrics,
            read_binary_file_bytes,
            write_binary_file_bytes,
            set_display_sleep_prevented,
            read_media_metadata
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
