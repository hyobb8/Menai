use image::{DynamicImage, ImageFormat};
use std::fs::OpenOptions;
use std::io::Cursor;
use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Mat2([[i8; 2]; 2]);

impl Mat2 {
    const fn mul(self, rhs: Self) -> Self {
        let a = self.0;
        let b = rhs.0;
        Mat2([
            [
                a[0][0] * b[0][0] + a[0][1] * b[1][0],
                a[0][0] * b[0][1] + a[0][1] * b[1][1],
            ],
            [
                a[1][0] * b[0][0] + a[1][1] * b[1][0],
                a[1][0] * b[0][1] + a[1][1] * b[1][1],
            ],
        ])
    }
}

const MAT_IDENTITY: Mat2 = Mat2([[1, 0], [0, 1]]);
const MAT_CW90: Mat2 = Mat2([[0, -1], [1, 0]]);
const MAT_FLIP_H: Mat2 = Mat2([[-1, 0], [0, 1]]);
const MAT_FLIP_V: Mat2 = Mat2([[1, 0], [0, -1]]);

fn orientation_to_mat(orientation: u16) -> Mat2 {
    match orientation {
        1 => MAT_IDENTITY,
        2 => MAT_FLIP_H,
        3 => Mat2([[-1, 0], [0, -1]]),
        4 => MAT_FLIP_V,
        5 => Mat2([[0, 1], [1, 0]]),
        6 => MAT_CW90,
        7 => Mat2([[0, -1], [-1, 0]]),
        8 => Mat2([[0, 1], [-1, 0]]),
        _ => MAT_IDENTITY,
    }
}

fn mat_to_orientation(m: Mat2) -> u16 {
    for code in 1..=8u16 {
        if orientation_to_mat(code) == m {
            return code;
        }
    }
    1
}

/// Composes an existing EXIF orientation (1..=8) with CSS-order user transform:
/// `rotate(rotation_deg) scaleX(flip_h) scaleY(flip_v)` (rightmost applied first).
pub fn compose_exif_orientation(
    current: u16,
    rotation_deg: i32,
    flip_h: bool,
    flip_v: bool,
) -> u16 {
    let orig = orientation_to_mat(current);
    let mut user = MAT_IDENTITY;
    if flip_v {
        user = MAT_FLIP_V.mul(user);
    }
    if flip_h {
        user = MAT_FLIP_H.mul(user);
    }
    let steps = ((rotation_deg / 90).rem_euclid(4)) as usize;
    for _ in 0..steps {
        user = MAT_CW90.mul(user);
    }
    mat_to_orientation(user.mul(orig))
}

#[derive(Clone, Copy)]
enum Endian {
    Little,
    Big,
}

fn read_u16(data: &[u8], offset: usize, endian: Endian) -> Option<u16> {
    let bytes: [u8; 2] = data.get(offset..offset + 2)?.try_into().ok()?;
    Some(match endian {
        Endian::Little => u16::from_le_bytes(bytes),
        Endian::Big => u16::from_be_bytes(bytes),
    })
}

fn read_u32(data: &[u8], offset: usize, endian: Endian) -> Option<u32> {
    let bytes: [u8; 4] = data.get(offset..offset + 4)?.try_into().ok()?;
    Some(match endian {
        Endian::Little => u32::from_le_bytes(bytes),
        Endian::Big => u32::from_be_bytes(bytes),
    })
}

fn write_u16(data: &mut [u8], offset: usize, val: u16, endian: Endian) {
    let bytes = match endian {
        Endian::Little => val.to_le_bytes(),
        Endian::Big => val.to_be_bytes(),
    };
    data[offset..offset + 2].copy_from_slice(&bytes);
}

fn build_minimal_exif_app1(orientation: u16) -> Vec<u8> {
    // APP1 marker (FF E1) + length (2 bytes) + "Exif\0\0" (6) + TIFF header (8) + IFD0 count (2) + 1 entry (12) + next_ifd (4) = 38 bytes total
    let mut seg = Vec::with_capacity(38);
    seg.extend_from_slice(&[0xFF, 0xE1]);
    seg.extend_from_slice(&36u16.to_be_bytes()); // length excludes 2-byte marker
    seg.extend_from_slice(b"Exif\0\0");
    // Little-endian TIFF header ("II", 42, IFD0 offset = 8)
    seg.extend_from_slice(b"II");
    seg.extend_from_slice(&42u16.to_le_bytes());
    seg.extend_from_slice(&8u32.to_le_bytes());
    // IFD0: 1 entry
    seg.extend_from_slice(&1u16.to_le_bytes());
    seg.extend_from_slice(&0x0112u16.to_le_bytes()); // Tag: Orientation
    seg.extend_from_slice(&3u16.to_le_bytes()); // Type: SHORT
    seg.extend_from_slice(&1u32.to_le_bytes()); // Count: 1
    seg.extend_from_slice(&orientation.to_le_bytes());
    seg.extend_from_slice(&[0u8; 2]); // Value padding
    seg.extend_from_slice(&0u32.to_le_bytes()); // Next IFD = 0
    seg
}

pub fn update_jpeg_orientation_preserving_metadata(
    jpeg_bytes: &[u8],
    rotation_deg: i32,
    flip_h: bool,
    flip_v: bool,
) -> Result<Vec<u8>, String> {
    if jpeg_bytes.len() < 4 || jpeg_bytes[0] != 0xFF || jpeg_bytes[1] != 0xD8 {
        return Err("올바른 JPEG 파일이 아닙니다.".to_string());
    }

    let mut pos = 2usize;
    while pos + 4 <= jpeg_bytes.len() {
        if jpeg_bytes[pos] != 0xFF {
            break;
        }
        while pos < jpeg_bytes.len() && jpeg_bytes[pos] == 0xFF {
            pos += 1;
        }
        if pos >= jpeg_bytes.len() {
            break;
        }
        let marker = jpeg_bytes[pos];
        pos += 1;

        if marker == 0xD9 || marker == 0xDA {
            // EOI or SOS reached without EXIF APP1
            break;
        }
        if marker == 0x00 || (0xD0..=0xD7).contains(&marker) || marker == 0x01 {
            continue;
        }
        if pos + 2 > jpeg_bytes.len() {
            break;
        }
        let seg_len = u16::from_be_bytes([jpeg_bytes[pos], jpeg_bytes[pos + 1]]) as usize;
        if seg_len < 2 || pos + seg_len > jpeg_bytes.len() {
            break;
        }
        let payload_start = pos + 2;
        let payload_end = pos + seg_len;

        if marker == 0xE1
            && payload_end - payload_start >= 14
            && &jpeg_bytes[payload_start..payload_start + 6] == b"Exif\0\0"
        {
            let tiff_start = payload_start + 6;
            let tiff = &jpeg_bytes[tiff_start..payload_end];
            let endian = match tiff.get(0..2) {
                Some(b"II") => Endian::Little,
                Some(b"MM") => Endian::Big,
                _ => {
                    pos = payload_end;
                    continue;
                }
            };
            if read_u16(tiff, 2, endian) != Some(42) {
                pos = payload_end;
                continue;
            }
            let Some(ifd0_rel) = read_u32(tiff, 4, endian).map(|v| v as usize) else {
                pos = payload_end;
                continue;
            };
            let Some(entry_count) = read_u16(tiff, ifd0_rel, endian).map(|v| v as usize) else {
                pos = payload_end;
                continue;
            };
            let entries_start = ifd0_rel + 2;
            if entries_start + entry_count * 12 > tiff.len() {
                pos = payload_end;
                continue;
            }

            // Look for existing Orientation tag (0x0112)
            for i in 0..entry_count {
                let entry_off = entries_start + i * 12;
                let tag = read_u16(tiff, entry_off, endian).unwrap_or(0);
                let typ = read_u16(tiff, entry_off + 2, endian).unwrap_or(0);
                let count = read_u32(tiff, entry_off + 4, endian).unwrap_or(0);
                if tag == 0x0112 && typ == 3 && count == 1 {
                    let current_orient = read_u16(tiff, entry_off + 8, endian).unwrap_or(1);
                    let next_orient =
                        compose_exif_orientation(current_orient, rotation_deg, flip_h, flip_v);
                    let mut out = jpeg_bytes.to_vec();
                    write_u16(&mut out, tiff_start + entry_off + 8, next_orient, endian);
                    return Ok(out);
                }
            }

            // EXIF exists, but Orientation tag (0x0112) is absent:
            // Append a cloned IFD0 + new Orientation entry at the end of APP1 so all internal TIFF offsets stay valid!
            let next_ifd = if entries_start + entry_count * 12 + 4 <= tiff.len() {
                read_u32(tiff, entries_start + entry_count * 12, endian).unwrap_or(0)
            } else {
                0
            };
            let new_ifd0_rel = tiff.len() as u32;
            let new_ifd0_len = 2 + (entry_count + 1) * 12 + 4;
            let new_seg_len = seg_len + new_ifd0_len;
            if new_seg_len <= u16::MAX as usize {
                let next_orient = compose_exif_orientation(1, rotation_deg, flip_h, flip_v);
                let mut new_ifd = Vec::with_capacity(new_ifd0_len);
                let count_bytes = match endian {
                    Endian::Little => ((entry_count + 1) as u16).to_le_bytes(),
                    Endian::Big => ((entry_count + 1) as u16).to_be_bytes(),
                };
                new_ifd.extend_from_slice(&count_bytes);

                // Keep IFD0 entries sorted by tag ascending (TIFF spec requirement)
                let orig_entries = &tiff[entries_start..entries_start + entry_count * 12];
                let mut inserted = false;
                let mut orient_entry = [0u8; 12];
                write_u16(&mut orient_entry, 0, 0x0112, endian);
                write_u16(&mut orient_entry, 2, 3, endian);
                match endian {
                    Endian::Little => orient_entry[4..8].copy_from_slice(&1u32.to_le_bytes()),
                    Endian::Big => orient_entry[4..8].copy_from_slice(&1u32.to_be_bytes()),
                }
                write_u16(&mut orient_entry, 8, next_orient, endian);

                for i in 0..entry_count {
                    let slice = &orig_entries[i * 12..(i + 1) * 12];
                    let tag = read_u16(orig_entries, i * 12, endian).unwrap_or(0);
                    if !inserted && tag > 0x0112 {
                        new_ifd.extend_from_slice(&orient_entry);
                        inserted = true;
                    }
                    new_ifd.extend_from_slice(slice);
                }
                if !inserted {
                    new_ifd.extend_from_slice(&orient_entry);
                }
                match endian {
                    Endian::Little => new_ifd.extend_from_slice(&next_ifd.to_le_bytes()),
                    Endian::Big => new_ifd.extend_from_slice(&next_ifd.to_be_bytes()),
                }

                let mut out = Vec::with_capacity(jpeg_bytes.len() + new_ifd.len());
                out.extend_from_slice(&jpeg_bytes[..payload_end]);
                out.extend_from_slice(&new_ifd);
                out.extend_from_slice(&jpeg_bytes[payload_end..]);
                out[pos..pos + 2].copy_from_slice(&(new_seg_len as u16).to_be_bytes());
                let ifd_off_bytes = match endian {
                    Endian::Little => new_ifd0_rel.to_le_bytes(),
                    Endian::Big => new_ifd0_rel.to_be_bytes(),
                };
                out[tiff_start + 4..tiff_start + 8].copy_from_slice(&ifd_off_bytes);
                return Ok(out);
            }
        }

        pos = payload_end;
    }

    // No EXIF APP1 found: insert a minimal EXIF APP1 segment right after SOI (0xFF 0xD8)
    let next_orient = compose_exif_orientation(1, rotation_deg, flip_h, flip_v);
    let app1 = build_minimal_exif_app1(next_orient);
    let mut out = Vec::with_capacity(jpeg_bytes.len() + app1.len());
    out.extend_from_slice(&jpeg_bytes[..2]);
    out.extend_from_slice(&app1);
    out.extend_from_slice(&jpeg_bytes[2..]);
    Ok(out)
}

fn transform_dynamic_image(
    mut img: DynamicImage,
    rotation_deg: i32,
    flip_h: bool,
    flip_v: bool,
) -> DynamicImage {
    // CSS order: rotate(rotation_deg) scaleX(flip_h) scaleY(flip_v)
    // Apply flipV -> flipH -> rotate
    if flip_v {
        img = img.flipv();
    }
    if flip_h {
        img = img.fliph();
    }
    match rotation_deg.rem_euclid(360) {
        90 => img.rotate90(),
        180 => img.rotate180(),
        270 => img.rotate270(),
        _ => img,
    }
}

fn extract_png_ancillary_chunks(png_bytes: &[u8]) -> Vec<Vec<u8>> {
    const PNG_SIG: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
    if png_bytes.len() < 8 || &png_bytes[..8] != PNG_SIG {
        return Vec::new();
    }

    let mut chunks = Vec::new();
    let mut pos = 8usize;
    while pos + 12 <= png_bytes.len() {
        let len = u32::from_be_bytes(png_bytes[pos..pos + 4].try_into().unwrap()) as usize;
        let chunk_type = &png_bytes[pos + 4..pos + 8];
        let total = 12 + len;
        if pos + total > png_bytes.len() {
            break;
        }
        if matches!(
            chunk_type,
            b"tEXt" | b"zTXt" | b"iTXt" | b"iCCP" | b"pHYs" | b"sRGB" | b"gAMA" | b"cHRM" | b"tIME"
        ) {
            chunks.push(png_bytes[pos..pos + total].to_vec());
        }
        pos += total;
        if chunk_type == b"IEND" {
            break;
        }
    }
    chunks
}

pub fn transform_png_preserving_chunks(
    png_bytes: &[u8],
    rotation_deg: i32,
    flip_h: bool,
    flip_v: bool,
) -> Result<Vec<u8>, String> {
    let ancillary = extract_png_ancillary_chunks(png_bytes);
    let decoded =
        image::load_from_memory_with_format(png_bytes, ImageFormat::Png).map_err(|e| e.to_string())?;
    let transformed = transform_dynamic_image(decoded, rotation_deg, flip_h, flip_v);

    let mut encoded = Cursor::new(Vec::new());
    transformed
        .write_to(&mut encoded, ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    let base_png = encoded.into_inner();

    if ancillary.is_empty() || base_png.len() < 33 {
        return Ok(base_png);
    }

    // Insert original ancillary chunks right after IHDR (8-byte sig + 25-byte IHDR chunk = 33 bytes)
    let ihdr_end = 33usize;
    if &base_png[12..16] != b"IHDR" {
        return Ok(base_png);
    }

    let extra_len: usize = ancillary.iter().map(|c| c.len()).sum();
    let mut out = Vec::with_capacity(base_png.len() + extra_len);
    out.extend_from_slice(&base_png[..ihdr_end]);
    for chunk in ancillary {
        out.extend_from_slice(&chunk);
    }
    out.extend_from_slice(&base_png[ihdr_end..]);
    Ok(out)
}

fn is_animated_gif(bytes: &[u8]) -> bool {
    // Scan for more than one Image Descriptor (0x2C) or skip minimal heuristic using image crate?
    // Quick check: count Graphic Control Extensions (0x21 0xF9) or use simple heuristic
    let mut gce_count = 0usize;
    for win in bytes.windows(2) {
        if win == [0x21, 0xF9] {
            gce_count += 1;
            if gce_count > 1 {
                return true;
            }
        }
    }
    false
}

fn write_bytes_preserving_timestamps(path: &Path, data: &[u8]) -> Result<(), String> {
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    let modified = meta.modified().ok();
    let accessed = meta.accessed().ok();
    #[cfg(windows)]
    let created = meta.created().ok();

    let file = OpenOptions::new()
        .write(true)
        .truncate(true)
        .open(path)
        .map_err(|e| e.to_string())?;
    use std::io::Write;
    let mut writer = file;
    writer.write_all(data).map_err(|e| e.to_string())?;
    writer.flush().map_err(|e| e.to_string())?;

    let mut times = std::fs::FileTimes::new();
    if let Some(m) = modified {
        times = times.set_modified(m);
    }
    if let Some(a) = accessed {
        times = times.set_accessed(a);
    }
    #[cfg(windows)]
    if let Some(c) = created {
        use std::os::windows::fs::FileTimesExt;
        times = times.set_created(c);
    }

    let _ = writer.set_times(times);
    Ok(())
}

pub fn save_image_orientation_file(
    path: &str,
    rotation_deg: i32,
    flip_h: bool,
    flip_v: bool,
) -> Result<(), String> {
    let normalized_rot = rotation_deg.rem_euclid(360);
    if normalized_rot == 0 && !flip_h && !flip_v {
        return Ok(());
    }

    let p = Path::new(path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let raw = std::fs::read(p).map_err(|e| e.to_string())?;
    let next_bytes = match ext.as_str() {
        "jpg" | "jpeg" => {
            update_jpeg_orientation_preserving_metadata(&raw, normalized_rot, flip_h, flip_v)?
        }
        "png" => transform_png_preserving_chunks(&raw, normalized_rot, flip_h, flip_v)?,
        "webp" => {
            let img = image::load_from_memory_with_format(&raw, ImageFormat::WebP)
                .map_err(|e| e.to_string())?;
            let transformed = transform_dynamic_image(img, normalized_rot, flip_h, flip_v);
            let mut cur = Cursor::new(Vec::new());
            transformed
                .write_to(&mut cur, ImageFormat::WebP)
                .map_err(|e| e.to_string())?;
            cur.into_inner()
        }
        "bmp" => {
            let img = image::load_from_memory_with_format(&raw, ImageFormat::Bmp)
                .map_err(|e| e.to_string())?;
            let transformed = transform_dynamic_image(img, normalized_rot, flip_h, flip_v);
            let mut cur = Cursor::new(Vec::new());
            transformed
                .write_to(&mut cur, ImageFormat::Bmp)
                .map_err(|e| e.to_string())?;
            cur.into_inner()
        }
        "gif" => {
            if is_animated_gif(&raw) {
                return Err("애니메이션 GIF는 방향 저장을 지원하지 않습니다. (JPG/PNG/WebP/BMP 지원)".to_string());
            }
            let img = image::load_from_memory_with_format(&raw, ImageFormat::Gif)
                .map_err(|e| e.to_string())?;
            let transformed = transform_dynamic_image(img, normalized_rot, flip_h, flip_v);
            let mut cur = Cursor::new(Vec::new());
            transformed
                .write_to(&mut cur, ImageFormat::Gif)
                .map_err(|e| e.to_string())?;
            cur.into_inner()
        }
        _ => {
            return Err("이 포맷은 방향 저장을 지원하지 않습니다. (JPG/PNG/WebP/BMP 지원)".to_string());
        }
    };

    write_bytes_preserving_timestamps(p, &next_bytes)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exif_d4_orientation_composition_matches_spec() {
        // Upright + 90 CW => 6 (Right-Top)
        assert_eq!(compose_exif_orientation(1, 90, false, false), 6);
        // Upright + 180 => 3
        assert_eq!(compose_exif_orientation(1, 180, false, false), 3);
        // Upright + 270 CW (90 CCW) => 8 (Left-Bottom)
        assert_eq!(compose_exif_orientation(1, 270, false, false), 8);
        // Upright + flipH => 2
        assert_eq!(compose_exif_orientation(1, 0, true, false), 2);
        // Upright + flipV => 4
        assert_eq!(compose_exif_orientation(1, 0, false, true), 4);
        // Orientation 6 (Right-Top) + 270 CW => back to 1 (Upright)
        assert_eq!(compose_exif_orientation(6, 270, false, false), 1);
        // Orientation 6 + 90 CW => 3 (180)
        assert_eq!(compose_exif_orientation(6, 90, false, false), 3);
        // Double flip cancels out
        assert_eq!(compose_exif_orientation(5, 0, true, false), 6);
        assert_eq!(compose_exif_orientation(6, 0, true, false), 5);
    }

    #[test]
    fn jpeg_inserts_minimal_exif_when_missing_and_patches_in_place() {
        // Minimal dummy JPEG: SOI + SOS + EOI
        let dummy_jpeg = vec![0xFF, 0xD8, 0xFF, 0xDA, 0x00, 0x02, 0xFF, 0xD9];
        let step1 = update_jpeg_orientation_preserving_metadata(&dummy_jpeg, 90, false, false)
            .expect("insert EXIF");
        assert_eq!(&step1[0..4], &[0xFF, 0xD8, 0xFF, 0xE1]);
        assert_eq!(&step1[6..12], b"Exif\0\0");
        // Orientation should be 6 at offset 32 (2 + 30)
        assert_eq!(u16::from_le_bytes([step1[32], step1[33]]), 6);

        // Now rotate another +90 CW -> should become 3 with exact same byte length
        let step2 = update_jpeg_orientation_preserving_metadata(&step1, 90, false, false)
            .expect("patch EXIF in place");
        assert_eq!(step2.len(), step1.len());
        assert_eq!(u16::from_le_bytes([step2[32], step2[33]]), 3);
    }
}
