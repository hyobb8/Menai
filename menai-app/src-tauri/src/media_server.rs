use std::collections::hash_map::RandomState;
use std::collections::VecDeque;
use std::fs::File;
use std::hash::BuildHasher;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::atomic::{AtomicU8, AtomicUsize, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const MAX_HUNG_STREAM_THREADS: usize = 8;
const MAX_HUNG_COVER_THREADS: usize = 2;
const STREAM_CHUNK_SIZE: usize = 64 * 1024;
const MID_STREAM_READ_TIMEOUT_MS: u64 = 8000;
const MAX_CACHED_COVERS: usize = 16;
const MAX_COVER_CACHE_TOTAL_BYTES: usize = 32 * 1024 * 1024;

static HUNG_STREAM_THREADS: AtomicUsize = AtomicUsize::new(0);
static HUNG_COVER_THREADS: AtomicUsize = AtomicUsize::new(0);

#[derive(Clone, Debug, PartialEq, Eq)]
struct CoverCacheKey {
    path: String,
    size: u64,
    modified_ms: u64,
}

#[derive(Clone)]
struct CachedCover {
    mime_type: String,
    data: Vec<u8>,
    etag: String,
}

struct CoverArtCache {
    entries: VecDeque<(CoverCacheKey, Option<Arc<CachedCover>>)>,
    total_bytes: usize,
    max_entries: usize,
    max_total_bytes: usize,
}

impl CoverArtCache {
    fn new(max_entries: usize, max_total_bytes: usize) -> Self {
        Self {
            entries: VecDeque::new(),
            total_bytes: 0,
            max_entries,
            max_total_bytes,
        }
    }

    fn get(&mut self, key: &CoverCacheKey) -> Option<Option<Arc<CachedCover>>> {
        let idx = self.entries.iter().position(|(k, _)| k == key)?;
        let (k, v) = self.entries.remove(idx)?;
        let cloned = v.clone();
        self.entries.push_back((k, v));
        Some(cloned)
    }

    fn insert(&mut self, key: CoverCacheKey, value: Option<Arc<CachedCover>>) {
        if let Some(idx) = self.entries.iter().position(|(k, _)| k == &key) {
            if let Some((_, Some(old))) = self.entries.remove(idx) {
                self.total_bytes = self.total_bytes.saturating_sub(old.data.len());
            }
        }

        let added_bytes = value.as_ref().map(|c| c.data.len()).unwrap_or(0);
        if added_bytes > self.max_total_bytes {
            return;
        }

        self.total_bytes = self.total_bytes.saturating_add(added_bytes);
        self.entries.push_back((key, value));

        while self.entries.len() > self.max_entries || self.total_bytes > self.max_total_bytes {
            if let Some((_, Some(evicted))) = self.entries.pop_front() {
                self.total_bytes = self.total_bytes.saturating_sub(evicted.data.len());
            } else if self.entries.is_empty() {
                break;
            }
        }
    }
}

static COVER_ART_CACHE: OnceLock<Mutex<CoverArtCache>> = OnceLock::new();

fn cover_cache() -> &'static Mutex<CoverArtCache> {
    COVER_ART_CACHE.get_or_init(|| {
        Mutex::new(CoverArtCache::new(
            MAX_CACHED_COVERS,
            MAX_COVER_CACHE_TOTAL_BYTES,
        ))
    })
}

fn build_cover_etag(key: &CoverCacheKey, data_len: usize) -> String {
    let hasher = RandomState::new();
    let digest = hasher.hash_one((&key.path, key.size, key.modified_ms, data_len));
    format!("\"{:016x}\"", digest)
}

struct MediaServerConfig {
    port: u16,
    token: String,
}

static MEDIA_SERVER_CONFIG: OnceLock<MediaServerConfig> = OnceLock::new();

struct StallTrackerGuard {
    state: Arc<AtomicU8>,
    counter: &'static AtomicUsize,
}

impl Drop for StallTrackerGuard {
    fn drop(&mut self) {
        if self
            .state
            .compare_exchange(0, 1, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            self.counter.fetch_sub(1, Ordering::AcqRel);
        }
    }
}

fn claim_stall_if_timed_out(state: &Arc<AtomicU8>, counter: &'static AtomicUsize) {
    if state
        .compare_exchange(0, 2, Ordering::AcqRel, Ordering::Acquire)
        .is_ok()
    {
        counter.fetch_add(1, Ordering::AcqRel);
    }
}

fn generate_launch_token() -> String {
    let pid = u64::from(std::process::id());
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);

    let mut out = String::with_capacity(64);
    for i in 0..4u64 {
        let hasher = RandomState::new();
        let val = hasher.hash_one((pid, nanos, i));
        out.push_str(&format!("{:016x}", val));
    }
    out
}

pub fn get_media_stream_base_url() -> String {
    let cfg = MEDIA_SERVER_CONFIG.get_or_init(start_media_server_inner);
    format!("http://127.0.0.1:{}/media?token={}", cfg.port, cfg.token)
}

pub fn ensure_media_server_started() {
    let _ = MEDIA_SERVER_CONFIG.get_or_init(start_media_server_inner);
}

fn start_media_server_inner() -> MediaServerConfig {
    let listener =
        TcpListener::bind("127.0.0.1:0").expect("failed to bind localhost media streaming server");
    let port = listener
        .local_addr()
        .expect("failed to read media streaming server port")
        .port();
    let token = Arc::new(generate_launch_token());
    let listener_token = Arc::clone(&token);

    let _ = std::thread::Builder::new()
        .name("menai-media-accept".to_string())
        .spawn(move || {
            for incoming in listener.incoming() {
                let Ok(stream) = incoming else {
                    continue;
                };
                let req_token = Arc::clone(&listener_token);
                let _ = std::thread::Builder::new()
                    .name("menai-media-http".to_string())
                    .spawn(move || {
                        handle_http_connection(stream, &req_token);
                    });
            }
        });

    MediaServerConfig {
        port,
        token: (*token).clone(),
    }
}

pub fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = hex_nibble(bytes[i + 1])?;
            let lo = hex_nibble(bytes[i + 2])?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }

    String::from_utf8(out).ok()
}

fn hex_nibble(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

pub fn parse_query_params(query: &str) -> Vec<(String, String)> {
    let mut params = Vec::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (raw_k, raw_v) = match pair.split_once('=') {
            Some((k, v)) => (k, v),
            None => (pair, ""),
        };
        if let (Some(k), Some(v)) = (percent_decode(raw_k), percent_decode(raw_v)) {
            params.push((k, v));
        }
    }
    params
}

pub fn parse_byte_range(header: &str, total_len: u64) -> Option<Result<(u64, u64), ()>> {
    let trimmed = header.trim();
    let rest = trimmed.strip_prefix("bytes=")?;
    // Multi-range requests are uncommon for media elements; use the first range cleanly
    let first_spec = rest.split(',').next()?.trim();
    if first_spec.is_empty() {
        return Some(Err(()));
    }
    if total_len == 0 {
        return Some(Err(()));
    }

    let (start_str, end_str) = first_spec.split_once('-')?;
    let start_str = start_str.trim();
    let end_str = end_str.trim();

    if start_str.is_empty() {
        // Suffix byte range: bytes=-N
        let suffix: u64 = match end_str.parse() {
            Ok(v) if v > 0 => v,
            _ => return Some(Err(())),
        };
        let start = total_len.saturating_sub(suffix);
        return Some(Ok((start, total_len - 1)));
    }

    let start: u64 = match start_str.parse() {
        Ok(v) => v,
        Err(_) => return Some(Err(())),
    };
    if start >= total_len {
        return Some(Err(()));
    }

    let end = if end_str.is_empty() {
        total_len - 1
    } else {
        match end_str.parse::<u64>() {
            Ok(v) if v >= start => v.min(total_len - 1),
            _ => return Some(Err(())),
        }
    };

    Some(Ok((start, end)))
}

fn write_status_response(
    stream: &mut TcpStream,
    status_line: &str,
    extra_headers: &[(&str, &str)],
    body: &[u8],
) {
    let mut head = format!(
        "HTTP/1.1 {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n",
        status_line,
        body.len()
    );
    for (k, v) in extra_headers {
        head.push_str(&format!("{}: {}\r\n", k, v));
    }
    head.push_str("\r\n");

    let _ = stream.write_all(head.as_bytes());
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

enum OpenOutcome {
    Ready {
        total_len: u64,
        first_chunk: Vec<u8>,
        file: Option<File>,
    },
    NotFound,
    IoError(String),
}

fn open_and_prime_with_timeout(
    path: String,
    is_head: bool,
    range_header: Option<String>,
    timeout_ms: u64,
) -> Result<(OpenOutcome, Option<(u64, u64)>), &'static str> {
    if HUNG_STREAM_THREADS.load(Ordering::Acquire) >= MAX_HUNG_STREAM_THREADS {
        return Err("too_many_hung_io");
    }

    let state = Arc::new(AtomicU8::new(0));
    let worker_state = Arc::clone(&state);
    let (tx, rx) = mpsc::channel::<(OpenOutcome, Option<(u64, u64)>)>();

    let spawned = std::thread::Builder::new()
        .name("menai-media-open".to_string())
        .spawn(move || {
            let _guard = StallTrackerGuard {
                state: worker_state,
                counter: &HUNG_STREAM_THREADS,
            };
            let p = Path::new(&path);
            let mut file = match File::open(p) {
                Ok(f) => f,
                Err(err) => {
                    let outcome = if err.kind() == std::io::ErrorKind::NotFound {
                        OpenOutcome::NotFound
                    } else {
                        OpenOutcome::IoError(err.to_string())
                    };
                    let _ = tx.send((outcome, None));
                    return;
                }
            };

            let meta = match file.metadata() {
                Ok(m) if m.is_file() => m,
                Ok(_) => {
                    let _ = tx.send((OpenOutcome::NotFound, None));
                    return;
                }
                Err(err) => {
                    let _ = tx.send((OpenOutcome::IoError(err.to_string()), None));
                    return;
                }
            };

            let total_len = meta.len();
            let parsed_range = match range_header.as_deref() {
                Some(hdr) => match parse_byte_range(hdr, total_len) {
                    Some(Ok(r)) => Some(Ok(r)),
                    Some(Err(())) => Some(Err(())),
                    None => None,
                },
                None => None,
            };

            if let Some(Err(())) = parsed_range {
                let _ = tx.send((
                    OpenOutcome::IoError(format!("416:{}", total_len)),
                    None,
                ));
                return;
            }

            let resolved_range = match parsed_range {
                Some(Ok((s, e))) => Some((s, e)),
                _ => None,
            };

            if is_head || total_len == 0 {
                let _ = tx.send((
                    OpenOutcome::Ready {
                        total_len,
                        first_chunk: Vec::new(),
                        file: None,
                    },
                    resolved_range,
                ));
                return;
            }

            let (start, end) = resolved_range.unwrap_or((0, total_len - 1));
            if start > 0 {
                if let Err(err) = file.seek(SeekFrom::Start(start)) {
                    let _ = tx.send((OpenOutcome::IoError(err.to_string()), resolved_range));
                    return;
                }
            }

            let requested_len = end - start + 1;
            let prime_len = (requested_len as usize).min(STREAM_CHUNK_SIZE);
            let mut first_buf = vec![0u8; prime_len];
            let mut read_so_far = 0usize;
            while read_so_far < prime_len {
                match file.read(&mut first_buf[read_so_far..]) {
                    Ok(0) => break,
                    Ok(n) => read_so_far += n,
                    Err(err) => {
                        let _ = tx.send((OpenOutcome::IoError(err.to_string()), resolved_range));
                        return;
                    }
                }
            }
            first_buf.truncate(read_so_far);

            let remaining_after_prime = requested_len.saturating_sub(read_so_far as u64);
            let keep_file = if remaining_after_prime > 0 && read_so_far > 0 {
                Some(file)
            } else {
                None
            };

            let _ = tx.send((
                OpenOutcome::Ready {
                    total_len,
                    first_chunk: first_buf,
                    file: keep_file,
                },
                resolved_range,
            ));
        });

    if spawned.is_err() {
        return Err("spawn_failed");
    }

    match rx.recv_timeout(Duration::from_millis(timeout_ms)) {
        Ok(res) => Ok(res),
        Err(RecvTimeoutError::Timeout) => {
            claim_stall_if_timed_out(&state, &HUNG_STREAM_THREADS);
            if let Ok(res) = rx.try_recv() {
                return Ok(res);
            }
            Err("timeout")
        }
        Err(RecvTimeoutError::Disconnected) => Err("disconnected"),
    }
}

enum CoverOutcome {
    Found(Arc<CachedCover>),
    Empty,
    NotFound,
    IoError(String),
}

fn load_cover_art_with_timeout(path: String, timeout_ms: u64) -> Result<CoverOutcome, &'static str> {
    if HUNG_COVER_THREADS.load(Ordering::Acquire) >= MAX_HUNG_COVER_THREADS {
        return Err("too_many_hung_cover_io");
    }

    let state = Arc::new(AtomicU8::new(0));
    let worker_state = Arc::clone(&state);
    let (tx, rx) = mpsc::channel::<CoverOutcome>();

    let spawned = std::thread::Builder::new()
        .name("menai-cover-io".to_string())
        .spawn(move || {
            let _guard = StallTrackerGuard {
                state: worker_state,
                counter: &HUNG_COVER_THREADS,
            };
            let meta = match std::fs::metadata(Path::new(&path)) {
                Ok(m) if m.is_file() => m,
                Ok(_) => {
                    let _ = tx.send(CoverOutcome::NotFound);
                    return;
                }
                Err(err) => {
                    let outcome = if err.kind() == std::io::ErrorKind::NotFound {
                        CoverOutcome::NotFound
                    } else {
                        CoverOutcome::IoError(err.to_string())
                    };
                    let _ = tx.send(outcome);
                    return;
                }
            };

            let key = CoverCacheKey {
                path: path.clone(),
                size: meta.len(),
                modified_ms: crate::extract_timestamp_ms(&meta),
            };

            if let Ok(mut guard) = cover_cache().lock() {
                if let Some(cached) = guard.get(&key) {
                    let outcome = match cached {
                        Some(c) => CoverOutcome::Found(c),
                        None => CoverOutcome::Empty,
                    };
                    let _ = tx.send(outcome);
                    return;
                }
            }

            let parsed = match crate::extract_audio_cover_art(&path) {
                Ok(opt) => opt,
                Err(err) => {
                    let _ = tx.send(CoverOutcome::IoError(err));
                    return;
                }
            };

            let cached = parsed.map(|(mime_type, data)| {
                let etag = build_cover_etag(&key, data.len());
                Arc::new(CachedCover {
                    mime_type,
                    data,
                    etag,
                })
            });

            if let Ok(mut guard) = cover_cache().lock() {
                guard.insert(key, cached.clone());
            }

            let outcome = match cached {
                Some(c) => CoverOutcome::Found(c),
                None => CoverOutcome::Empty,
            };
            let _ = tx.send(outcome);
        });

    if spawned.is_err() {
        return Err("spawn_failed");
    }

    match rx.recv_timeout(Duration::from_millis(timeout_ms)) {
        Ok(res) => Ok(res),
        Err(RecvTimeoutError::Timeout) => {
            claim_stall_if_timed_out(&state, &HUNG_COVER_THREADS);
            if let Ok(res) = rx.try_recv() {
                return Ok(res);
            }
            Err("timeout")
        }
        Err(RecvTimeoutError::Disconnected) => Err("disconnected"),
    }
}

fn write_cover_response(
    stream: &mut TcpStream,
    status_line: &str,
    extra_headers: &[(&str, &str)],
    body: &[u8],
) {
    let mut head = format!(
        "HTTP/1.1 {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type, If-None-Match\r\nAccess-Control-Expose-Headers: ETag, Content-Length\r\nConnection: close\r\nContent-Length: {}\r\n",
        status_line,
        body.len()
    );
    for (k, v) in extra_headers {
        head.push_str(&format!("{}: {}\r\n", k, v));
    }
    head.push_str("\r\n");

    let _ = stream.write_all(head.as_bytes());
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn handle_cover_request(
    stream: &mut TcpStream,
    raw_path: String,
    is_head: bool,
    if_none_match: Option<&str>,
) {
    let Some((media_type, _)) = crate::classify_media(&raw_path) else {
        write_status_response(stream, "403 Forbidden", &[], b"Unsupported media type");
        return;
    };
    if media_type != "audio" {
        write_status_response(stream, "403 Forbidden", &[], b"Cover art is only available for audio");
        return;
    }

    let is_remote = crate::is_remote_or_webdav_path(&raw_path);
    let timeout_ms = if is_remote { 5500 } else { 6000 };

    match load_cover_art_with_timeout(raw_path, timeout_ms) {
        Ok(CoverOutcome::Found(cover)) => {
            if let Some(inm) = if_none_match {
                if inm.trim() == cover.etag {
                    write_cover_response(
                        stream,
                        "304 Not Modified",
                        &[
                            ("ETag", &cover.etag),
                            ("Cache-Control", "private, max-age=300"),
                        ],
                        b"",
                    );
                    return;
                }
            }
            let body = if is_head { &[][..] } else { cover.data.as_slice() };
            let mut head = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: {}\r\nETag: {}\r\nCache-Control: private, max-age=300\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Expose-Headers: ETag, Content-Length\r\nConnection: close\r\n\r\n",
                cover.mime_type,
                cover.data.len(),
                cover.etag
            );
            let _ = stream.write_all(head.as_bytes());
            head.clear();
            if !body.is_empty() {
                let _ = stream.write_all(body);
            }
            let _ = stream.flush();
        }
        Ok(CoverOutcome::Empty) => {
            write_cover_response(
                stream,
                "204 No Content",
                &[("Cache-Control", "private, max-age=300")],
                b"",
            );
        }
        Ok(CoverOutcome::NotFound) => {
            write_status_response(
                stream,
                "404 Not Found",
                &[("Content-Type", "text/plain; charset=utf-8")],
                b"Not Found",
            );
        }
        Ok(CoverOutcome::IoError(msg)) => {
            write_status_response(
                stream,
                "502 Bad Gateway",
                &[("Content-Type", "text/plain; charset=utf-8")],
                msg.as_bytes(),
            );
        }
        Err(_) => {
            write_status_response(
                stream,
                "504 Gateway Timeout",
                &[("Content-Type", "text/plain; charset=utf-8")],
                b"Cover art read timed out",
            );
        }
    }
}

fn handle_http_connection(mut stream: TcpStream, expected_token: &str) {
    let _ = stream.set_read_timeout(Some(Duration::from_millis(3000)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(5000)));

    let Ok(cloned_reader) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(cloned_reader);

    let mut request_line = String::new();
    if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
        return;
    }

    let mut parts = request_line.split_whitespace();
    let Some(method) = parts.next() else {
        write_status_response(&mut stream, "400 Bad Request", &[], b"Bad Request");
        return;
    };
    let Some(target) = parts.next() else {
        write_status_response(&mut stream, "400 Bad Request", &[], b"Bad Request");
        return;
    };

    let mut range_header: Option<String> = None;
    let mut if_none_match_header: Option<String> = None;
    for _ in 0..128 {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    break;
                }
                if let Some((name, value)) = trimmed.split_once(':') {
                    if name.trim().eq_ignore_ascii_case("range") {
                        range_header = Some(value.trim().to_string());
                    } else if name.trim().eq_ignore_ascii_case("if-none-match") {
                        if_none_match_header = Some(value.trim().to_string());
                    }
                }
            }
        }
    }

    if method == "OPTIONS" {
        write_status_response(&mut stream, "204 No Content", &[], b"");
        return;
    }

    if method != "GET" && method != "HEAD" {
        write_status_response(&mut stream, "405 Method Not Allowed", &[], b"Method Not Allowed");
        return;
    }

    let (route, query) = match target.split_once('?') {
        Some((r, q)) => (r, q),
        None => (target, ""),
    };

    if route != "/media" && route != "/cover" {
        write_status_response(&mut stream, "404 Not Found", &[], b"Not Found");
        return;
    }

    let params = parse_query_params(query);
    let token = params
        .iter()
        .find(|(k, _)| k == "token")
        .map(|(_, v)| v.as_str())
        .unwrap_or("");
    if token != expected_token {
        write_status_response(&mut stream, "403 Forbidden", &[], b"Forbidden");
        return;
    }

    let raw_path = params
        .iter()
        .find(|(k, _)| k == "path")
        .map(|(_, v)| v.clone())
        .unwrap_or_default();

    if raw_path.trim().is_empty() {
        write_status_response(&mut stream, "400 Bad Request", &[], b"Missing path");
        return;
    }

    if route == "/cover" {
        handle_cover_request(
            &mut stream,
            raw_path,
            method == "HEAD",
            if_none_match_header.as_deref(),
        );
        return;
    }

    let Some((_, mime_type)) = crate::classify_media(&raw_path) else {
        write_status_response(&mut stream, "403 Forbidden", &[], b"Unsupported media type");
        return;
    };

    let is_remote = crate::is_remote_or_webdav_path(&raw_path);
    let open_timeout_ms = if is_remote { 3500 } else { 2000 };
    let is_head = method == "HEAD";

    let (outcome, resolved_range) =
        match open_and_prime_with_timeout(raw_path, is_head, range_header, open_timeout_ms) {
            Ok(res) => res,
            Err(_) => {
                write_status_response(
                    &mut stream,
                    "504 Gateway Timeout",
                    &[("Content-Type", "text/plain; charset=utf-8")],
                    b"Media read timed out",
                );
                return;
            }
        };

    let (total_len, first_chunk, maybe_file) = match outcome {
        OpenOutcome::Ready {
            total_len,
            first_chunk,
            file,
        } => (total_len, first_chunk, file),
        OpenOutcome::NotFound => {
            write_status_response(
                &mut stream,
                "404 Not Found",
                &[("Content-Type", "text/plain; charset=utf-8")],
                b"Not Found",
            );
            return;
        }
        OpenOutcome::IoError(msg) => {
            if let Some(len_str) = msg.strip_prefix("416:") {
                let cr = format!("bytes */{}", len_str);
                write_status_response(
                    &mut stream,
                    "416 Range Not Satisfiable",
                    &[("Content-Range", &cr)],
                    b"",
                );
            } else {
                write_status_response(
                    &mut stream,
                    "502 Bad Gateway",
                    &[("Content-Type", "text/plain; charset=utf-8")],
                    msg.as_bytes(),
                );
            }
            return;
        }
    };

    let (status_line, content_length, content_range_header) = if let Some((start, end)) = resolved_range {
        let len = end - start + 1;
        (
            "206 Partial Content",
            len,
            Some(format!("bytes {}-{}/{}", start, end, total_len)),
        )
    } else {
        ("200 OK", total_len, None)
    };

    let mut head = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nAccept-Ranges: bytes\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nCache-Control: no-store\r\nConnection: close\r\n",
        status_line, mime_type, content_length
    );
    if let Some(cr) = &content_range_header {
        head.push_str(&format!("Content-Range: {}\r\n", cr));
    }
    head.push_str("\r\n");

    if stream.write_all(head.as_bytes()).is_err() {
        return;
    }

    if is_head || content_length == 0 {
        let _ = stream.flush();
        return;
    }

    if !first_chunk.is_empty() && stream.write_all(&first_chunk).is_err() {
        return;
    }

    let mut remaining = content_length.saturating_sub(first_chunk.len() as u64);
    let Some(mut file) = maybe_file else {
        let _ = stream.flush();
        return;
    };

    if remaining == 0 {
        let _ = stream.flush();
        return;
    }

    let state = Arc::new(AtomicU8::new(0));
    let worker_state = Arc::clone(&state);
    let (chunk_tx, chunk_rx) = mpsc::sync_channel::<Result<Vec<u8>, ()>>(4);

    let spawned = std::thread::Builder::new()
        .name("menai-media-stream".to_string())
        .spawn(move || {
            let _guard = StallTrackerGuard {
                state: worker_state,
                counter: &HUNG_STREAM_THREADS,
            };
            while remaining > 0 {
                let to_read = (remaining as usize).min(STREAM_CHUNK_SIZE);
                let mut buf = vec![0u8; to_read];
                match file.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        buf.truncate(n);
                        remaining -= n as u64;
                        if chunk_tx.send(Ok(buf)).is_err() {
                            break;
                        }
                    }
                    Err(_) => {
                        let _ = chunk_tx.send(Err(()));
                        break;
                    }
                }
            }
        });

    if spawned.is_err() {
        return;
    }

    loop {
        match chunk_rx.recv_timeout(Duration::from_millis(MID_STREAM_READ_TIMEOUT_MS)) {
            Ok(Ok(chunk)) => {
                if stream.write_all(&chunk).is_err() {
                    break;
                }
            }
            Ok(Err(())) => break,
            Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => {
                claim_stall_if_timed_out(&state, &HUNG_STREAM_THREADS);
                break;
            }
        }
    }

    let _ = stream.flush();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_decode_preserves_plus_and_decodes_utf8() {
        assert_eq!(
            percent_decode("Z%3A%5C%EC%9D%8C%EC%95%85%5Ca%2Bb%20c.mp3").as_deref(),
            Some("Z:\\음악\\a+b c.mp3")
        );
        assert_eq!(percent_decode("track+01.flac").as_deref(), Some("track+01.flac"));
        assert_eq!(percent_decode("broken%2").as_deref(), None);
    }

    #[test]
    fn parse_query_params_handles_arbitrary_param_order() {
        let params = parse_query_params("token=abc123&path=C%3A%5Cclip.mp4&retry=2");
        assert_eq!(params.len(), 3);
        assert_eq!(params[0], ("token".to_string(), "abc123".to_string()));
        assert_eq!(params[1], ("path".to_string(), "C:\\clip.mp4".to_string()));
        assert_eq!(params[2], ("retry".to_string(), "2".to_string()));
    }

    #[test]
    fn parse_byte_range_handles_open_closed_suffix_and_oob() {
        assert_eq!(parse_byte_range("bytes=0-", 1000), Some(Ok((0, 999))));
        assert_eq!(parse_byte_range("bytes=100-199", 1000), Some(Ok((100, 199))));
        assert_eq!(parse_byte_range("bytes=900-5000", 1000), Some(Ok((900, 999))));
        assert_eq!(parse_byte_range("bytes=-250", 1000), Some(Ok((750, 999))));
        assert_eq!(parse_byte_range("bytes=1000-", 1000), Some(Err(())));
        assert_eq!(parse_byte_range("bytes=500-200", 1000), Some(Err(())));
        assert_eq!(parse_byte_range("bytes=0-", 0), Some(Err(())));
    }

    #[test]
    fn cover_art_cache_supports_lru_negative_caching_and_byte_budget() {
        let mut cache = CoverArtCache::new(2, 10);
        let k1 = CoverCacheKey {
            path: "a.mp3".to_string(),
            size: 100,
            modified_ms: 1,
        };
        let k2 = CoverCacheKey {
            path: "b.mp3".to_string(),
            size: 200,
            modified_ms: 2,
        };
        let k3 = CoverCacheKey {
            path: "c.mp3".to_string(),
            size: 300,
            modified_ms: 3,
        };
        let make_cover = |n: usize| {
            Some(Arc::new(CachedCover {
                mime_type: "image/jpeg".to_string(),
                data: vec![1u8; n],
                etag: "\"e\"".to_string(),
            }))
        };

        cache.insert(k1.clone(), make_cover(6));
        cache.insert(k2.clone(), None);
        assert!(matches!(cache.get(&k2), Some(None)));
        // Accessing k1 refreshes it; inserting k3 (6 bytes) exceeds 10-byte budget & entry limit
        assert!(matches!(cache.get(&k1), Some(Some(_))));
        cache.insert(k3.clone(), make_cover(6));
        assert!(cache.get(&k2).is_none());
        assert!(cache.get(&k1).is_none());
        assert!(matches!(cache.get(&k3), Some(Some(_))));
        assert_eq!(cache.total_bytes, 6);
    }
}
