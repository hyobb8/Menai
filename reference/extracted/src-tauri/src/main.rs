// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::Engine;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::Accessor;
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::BufReader;

const MAX_COVER_ART_BYTES: usize = 20 * 1024 * 1024;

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

#[tauri::command]
fn get_args() -> Vec<String> {
    std::env::args().collect()
}

#[tauri::command]
fn move_to_trash(path: String) -> Result<(), String> {
    trash::delete(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn copy_multi_format(path: String, image_data: Option<Vec<u8>>) -> Result<(), String> {
    use clipboard_win::{formats, Clipboard, Setter};
    let _clip = Clipboard::new_attempts(10).map_err(|e| e.to_string())?;
    let _ = clipboard_win::raw::empty();
    
    formats::Unicode.write_clipboard(&path).map_err(|e| e.to_string())?;
    let win_path = path.replace('/', "\\");
    formats::FileList.write_clipboard(&vec![win_path]).map_err(|e| e.to_string())?;
    
    let img_res = match image_data {
        Some(bytes) => image::load_from_memory(&bytes).ok(),
        None => image::open(&path).ok(),
    };
    
    if let Some(img) = img_res {
        let mut cur = std::io::Cursor::new(Vec::new());
        if img.write_to(&mut cur, image::ImageFormat::Bmp).is_ok() {
            let bmp_data = cur.into_inner();
            if bmp_data.len() > 14 {
                let dib_data = &bmp_data[14..];
                clipboard_win::raw::set_without_clear(formats::CF_DIB, dib_data)
                    .map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
async fn read_media_metadata(path: String, media_type: String) -> Result<MediaMetadata, String> {
    tauri::async_runtime::spawn_blocking(move || match media_type.as_str() {
        "audio" => read_audio_metadata(&path),
        "image" => read_image_metadata(&path),
        "video" => Ok(MediaMetadata {
            audio: None,
            image: None,
            cover_art_data_url: None,
        }),
        _ => Err("Unsupported media type".to_string()),
    })
    .await
    .map_err(|e| e.to_string())?
}

fn read_audio_metadata(path: &str) -> Result<MediaMetadata, String> {
    let tagged_file = lofty::read_from_path(path).map_err(|e| e.to_string())?;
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

    let cover_art_data_url = tag
        .and_then(|tag| tag.pictures().first())
        .and_then(|picture| {
            let data = picture.data();
            if data.is_empty() || data.len() > MAX_COVER_ART_BYTES {
                return None;
            }

            let mime_type = picture
                .mime_type()
                .map(|mime_type| mime_type.to_string())
                .unwrap_or_else(|| "image/jpeg".to_string());
            let encoded = base64::engine::general_purpose::STANDARD.encode(data);
            Some(format!("data:{};base64,{}", mime_type, encoded))
        });

    Ok(MediaMetadata {
        audio: Some(AudioMetadata { common, format }),
        image: None,
        cover_art_data_url,
    })
}

fn read_image_metadata(path: &str) -> Result<MediaMetadata, String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut reader = BufReader::new(file);
    let exif = exif::Reader::new()
        .read_from_container(&mut reader)
        .map_err(|e| e.to_string())?;

    let mut fields = BTreeMap::new();
    for field in exif.fields() {
        fields.insert(
            field.tag.to_string(),
            field.display_value().with_unit(&exif).to_string(),
        );
    }

    Ok(MediaMetadata {
        audio: None,
        image: Some(fields),
        cover_art_data_url: None,
    })
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            get_args,
            move_to_trash,
            copy_multi_format,
            read_media_metadata
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
