use image::{DynamicImage, GenericImageView, ImageFormat};
use std::io::Cursor;

const BITMAPINFOHEADER_SIZE: u32 = 40;
const BITMAPV5HEADER_SIZE: u32 = 124;
const BI_RGB: u32 = 0;
const BI_BITFIELDS: u32 = 3;
const LCS_SRGB: u32 = 0x7352_4742; // 'sRGB'
const LCS_GM_IMAGES: u32 = 4;

pub struct PreparedClipboardImages {
    pub png: Vec<u8>,
    pub dib_v5: Vec<u8>,
    pub dib: Vec<u8>,
}

fn is_png_bytes(bytes: &[u8]) -> bool {
    bytes.len() >= 8 && &bytes[..8] == b"\x89PNG\r\n\x1a\n"
}

fn composite_channel_over_white(channel: u8, alpha: u8) -> u8 {
    if alpha == 255 {
        return channel;
    }
    if alpha == 0 {
        return 255;
    }
    let a = u16::from(alpha);
    let c = u16::from(channel);
    ((c * a + 255 * (255 - a) + 127) / 255) as u8
}

/// Builds a strictly standard 40-byte BITMAPINFOHEADER (24-bit BI_RGB, bottom-up BGR)
/// compatible with all legacy and strict Windows clipboard consumers (Photoshop, Chromium, Paint).
pub fn build_dib_v1_24bpp(img: &DynamicImage) -> Result<Vec<u8>, String> {
    let rgba = img.to_rgba8();
    let (width, height) = rgba.dimensions();
    if width == 0 || height == 0 {
        return Err("이미지 크기가 0입니다.".to_string());
    }

    let row_bytes = (width as usize)
        .checked_mul(3)
        .ok_or_else(|| "이미지 너비가 너무 큽니다.".to_string())?;
    let stride = (row_bytes + 3) & !3;
    let pixel_data_len = stride
        .checked_mul(height as usize)
        .ok_or_else(|| "이미지 크기가 너무 큽니다.".to_string())?;
    let image_size = u32::try_from(pixel_data_len)
        .map_err(|_| "클립보드 DIB 용량 한도를 초과했습니다.".to_string())?;

    let mut out = Vec::with_capacity(BITMAPINFOHEADER_SIZE as usize + pixel_data_len);
    out.extend_from_slice(&BITMAPINFOHEADER_SIZE.to_le_bytes()); // biSize
    out.extend_from_slice(&(width as i32).to_le_bytes()); // biWidth
    out.extend_from_slice(&(height as i32).to_le_bytes()); // biHeight (>0 = bottom-up)
    out.extend_from_slice(&1u16.to_le_bytes()); // biPlanes
    out.extend_from_slice(&24u16.to_le_bytes()); // biBitCount
    out.extend_from_slice(&BI_RGB.to_le_bytes()); // biCompression
    out.extend_from_slice(&image_size.to_le_bytes()); // biSizeImage
    out.extend_from_slice(&0i32.to_le_bytes()); // biXPelsPerMeter
    out.extend_from_slice(&0i32.to_le_bytes()); // biYPelsPerMeter
    out.extend_from_slice(&0u32.to_le_bytes()); // biClrUsed
    out.extend_from_slice(&0u32.to_le_bytes()); // biClrImportant

    let raw = rgba.as_raw();
    let pad_len = stride - row_bytes;
    let pad_zeros = [0u8; 3];

    for y in (0..height as usize).rev() {
        let row_start = y * (width as usize) * 4;
        for x in 0..width as usize {
            let idx = row_start + x * 4;
            let r = raw[idx];
            let g = raw[idx + 1];
            let b = raw[idx + 2];
            let a = raw[idx + 3];
            out.push(composite_channel_over_white(b, a));
            out.push(composite_channel_over_white(g, a));
            out.push(composite_channel_over_white(r, a));
        }
        if pad_len > 0 {
            out.extend_from_slice(&pad_zeros[..pad_len]);
        }
    }

    Ok(out)
}

/// Builds a 124-byte BITMAPV5HEADER (32-bit BGRA BI_BITFIELDS, sRGB, bottom-up) for CF_DIBV5.
pub fn build_dib_v5_32bpp(img: &DynamicImage) -> Result<Vec<u8>, String> {
    let rgba = img.to_rgba8();
    let (width, height) = rgba.dimensions();
    if width == 0 || height == 0 {
        return Err("이미지 크기가 0입니다.".to_string());
    }

    let pixel_data_len = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(4))
        .ok_or_else(|| "이미지 크기가 너무 큽니다.".to_string())?;
    let image_size = u32::try_from(pixel_data_len)
        .map_err(|_| "클립보드 DIBV5 용량 한도를 초과했습니다.".to_string())?;

    let mut out = Vec::with_capacity(BITMAPV5HEADER_SIZE as usize + pixel_data_len);
    out.extend_from_slice(&BITMAPV5HEADER_SIZE.to_le_bytes()); // bV5Size (0..4)
    out.extend_from_slice(&(width as i32).to_le_bytes()); // bV5Width (4..8)
    out.extend_from_slice(&(height as i32).to_le_bytes()); // bV5Height (8..12)
    out.extend_from_slice(&1u16.to_le_bytes()); // bV5Planes (12..14)
    out.extend_from_slice(&32u16.to_le_bytes()); // bV5BitCount (14..16)
    out.extend_from_slice(&BI_BITFIELDS.to_le_bytes()); // bV5Compression (16..20)
    out.extend_from_slice(&image_size.to_le_bytes()); // bV5SizeImage (20..24)
    out.extend_from_slice(&0i32.to_le_bytes()); // bV5XPelsPerMeter (24..28)
    out.extend_from_slice(&0i32.to_le_bytes()); // bV5YPelsPerMeter (28..32)
    out.extend_from_slice(&0u32.to_le_bytes()); // bV5ClrUsed (32..36)
    out.extend_from_slice(&0u32.to_le_bytes()); // bV5ClrImportant (36..40)
    out.extend_from_slice(&0x00FF_0000u32.to_le_bytes()); // bV5RedMask (40..44)
    out.extend_from_slice(&0x0000_FF00u32.to_le_bytes()); // bV5GreenMask (44..48)
    out.extend_from_slice(&0x0000_00FFu32.to_le_bytes()); // bV5BlueMask (48..52)
    out.extend_from_slice(&0xFF00_0000u32.to_le_bytes()); // bV5AlphaMask (52..56)
    out.extend_from_slice(&LCS_SRGB.to_le_bytes()); // bV5CSType (56..60)
    out.extend_from_slice(&[0u8; 36]); // bV5Endpoints (60..96)
    out.extend_from_slice(&0u32.to_le_bytes()); // bV5GammaRed (96..100)
    out.extend_from_slice(&0u32.to_le_bytes()); // bV5GammaGreen (100..104)
    out.extend_from_slice(&0u32.to_le_bytes()); // bV5GammaBlue (104..108)
    out.extend_from_slice(&LCS_GM_IMAGES.to_le_bytes()); // bV5Intent (108..112)
    out.extend_from_slice(&0u32.to_le_bytes()); // bV5ProfileData (112..116)
    out.extend_from_slice(&0u32.to_le_bytes()); // bV5ProfileSize (116..120)
    out.extend_from_slice(&0u32.to_le_bytes()); // bV5Reserved (120..124)

    let raw = rgba.as_raw();
    for y in (0..height as usize).rev() {
        let row_start = y * (width as usize) * 4;
        for x in 0..width as usize {
            let idx = row_start + x * 4;
            out.push(raw[idx + 2]); // B
            out.push(raw[idx + 1]); // G
            out.push(raw[idx]);     // R
            out.push(raw[idx + 3]); // A
        }
    }

    Ok(out)
}

pub fn prepare_clipboard_images_from_bytes(raw_bytes: &[u8]) -> Result<PreparedClipboardImages, String> {
    let img = image::load_from_memory(raw_bytes).map_err(|e| e.to_string())?;
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return Err("이미지 크기가 0입니다.".to_string());
    }

    let dib = build_dib_v1_24bpp(&img)?;
    let dib_v5 = build_dib_v5_32bpp(&img)?;

    let png = if is_png_bytes(raw_bytes) {
        raw_bytes.to_vec()
    } else {
        let mut cur = Cursor::new(Vec::new());
        img.write_to(&mut cur, ImageFormat::Png)
            .map_err(|e| e.to_string())?;
        cur.into_inner()
    };

    Ok(PreparedClipboardImages { png, dib_v5, dib })
}

#[cfg(windows)]
pub fn write_image_formats_without_clear(images: &PreparedClipboardImages) -> Result<(), String> {
    use clipboard_win::{formats, raw};

    if let Some(png_format) = raw::register_format("PNG") {
        let _ = raw::set_without_clear(png_format.get(), &images.png);
    }
    let _ = raw::set_without_clear(formats::CF_DIBV5, &images.dib_v5);
    raw::set_without_clear(formats::CF_DIB, &images.dib).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb, Rgba};

    #[test]
    fn build_dib_v1_24bpp_writes_40_byte_header_with_4_byte_row_padding_and_white_alpha_matte() {
        // 3x2 RGBA image (odd width -> 3*3 = 9 bytes/row -> stride = 12)
        let mut rgba: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::new(3, 2);
        // Top row (y=0): red opaque, green transparent (a=0), blue half-transparent (a=128)
        rgba.put_pixel(0, 0, Rgba([200, 10, 20, 255]));
        rgba.put_pixel(1, 0, Rgba([0, 0, 0, 0]));
        rgba.put_pixel(2, 0, Rgba([0, 0, 255, 128]));
        // Bottom row (y=1): pure cyan opaque
        rgba.put_pixel(0, 1, Rgba([0, 255, 255, 255]));
        rgba.put_pixel(1, 1, Rgba([10, 20, 30, 255]));
        rgba.put_pixel(2, 1, Rgba([40, 50, 60, 255]));

        let dyn_img = DynamicImage::ImageRgba8(rgba);
        let dib = build_dib_v1_24bpp(&dyn_img).expect("dib generation");

        // Header checks
        assert_eq!(u32::from_le_bytes(dib[0..4].try_into().unwrap()), 40);
        assert_eq!(i32::from_le_bytes(dib[4..8].try_into().unwrap()), 3);
        assert_eq!(i32::from_le_bytes(dib[8..12].try_into().unwrap()), 2);
        assert_eq!(u16::from_le_bytes(dib[12..14].try_into().unwrap()), 1);
        assert_eq!(u16::from_le_bytes(dib[14..16].try_into().unwrap()), 24);
        assert_eq!(u32::from_le_bytes(dib[16..20].try_into().unwrap()), BI_RGB);
        assert_eq!(u32::from_le_bytes(dib[20..24].try_into().unwrap()), 24);
        assert_eq!(dib.len(), 40 + 24);

        // First DIB scanline is bottom row (y=1), BGR order + 3 padding bytes
        assert_eq!(&dib[40..43], &[255, 255, 0]);
        assert_eq!(&dib[43..46], &[30, 20, 10]);
        assert_eq!(&dib[46..49], &[60, 50, 40]);
        assert_eq!(&dib[49..52], &[0, 0, 0]); // row padding

        // Second DIB scanline is top row (y=0)
        assert_eq!(&dib[52..55], &[20, 10, 200]); // opaque
        assert_eq!(&dib[55..58], &[255, 255, 255]); // a=0 matted to white
        // a=128 blue=[0,0,255] over white -> R=(0*128 + 255*127 + 127)/255 = 127, G=127, B=255
        assert_eq!(&dib[58..61], &[255, 127, 127]);
        assert_eq!(&dib[61..64], &[0, 0, 0]);
    }

    #[test]
    fn build_dib_v5_32bpp_writes_124_byte_header_and_bottom_up_bgra() {
        let mut rgba: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::new(2, 2);
        rgba.put_pixel(0, 0, Rgba([10, 20, 30, 40]));
        rgba.put_pixel(1, 0, Rgba([50, 60, 70, 80]));
        rgba.put_pixel(0, 1, Rgba([90, 100, 110, 120]));
        rgba.put_pixel(1, 1, Rgba([130, 140, 150, 160]));

        let dib_v5 = build_dib_v5_32bpp(&DynamicImage::ImageRgba8(rgba)).expect("dibv5 generation");
        assert_eq!(u32::from_le_bytes(dib_v5[0..4].try_into().unwrap()), 124);
        assert_eq!(u16::from_le_bytes(dib_v5[14..16].try_into().unwrap()), 32);
        assert_eq!(u32::from_le_bytes(dib_v5[16..20].try_into().unwrap()), BI_BITFIELDS);
        assert_eq!(u32::from_le_bytes(dib_v5[56..60].try_into().unwrap()), LCS_SRGB);
        assert_eq!(dib_v5.len(), 124 + 16);

        // First scanline is y=1 in BGRA
        assert_eq!(&dib_v5[124..128], &[110, 100, 90, 120]);
        assert_eq!(&dib_v5[128..132], &[150, 140, 130, 160]);
        // Second scanline is y=0 in BGRA
        assert_eq!(&dib_v5[132..136], &[30, 20, 10, 40]);
        assert_eq!(&dib_v5[136..140], &[70, 60, 50, 80]);
    }

    #[test]
    fn prepare_clipboard_images_converts_non_png_to_png_and_preserves_valid_png() {
        let mut rgb: ImageBuffer<Rgb<u8>, Vec<u8>> = ImageBuffer::new(2, 2);
        rgb.put_pixel(0, 0, Rgb([255, 0, 0]));
        rgb.put_pixel(1, 0, Rgb([0, 255, 0]));
        rgb.put_pixel(0, 1, Rgb([0, 0, 255]));
        rgb.put_pixel(1, 1, Rgb([255, 255, 255]));

        let mut bmp_bytes = Vec::new();
        DynamicImage::ImageRgb8(rgb.clone())
            .write_to(&mut Cursor::new(&mut bmp_bytes), ImageFormat::Bmp)
            .unwrap();

        let from_bmp = prepare_clipboard_images_from_bytes(&bmp_bytes).unwrap();
        assert!(is_png_bytes(&from_bmp.png));
        assert_eq!(u32::from_le_bytes(from_bmp.dib[0..4].try_into().unwrap()), 40);
        assert_eq!(u16::from_le_bytes(from_bmp.dib[14..16].try_into().unwrap()), 24);
        assert_eq!(u32::from_le_bytes(from_bmp.dib[16..20].try_into().unwrap()), BI_RGB);

        let mut png_bytes = Vec::new();
        DynamicImage::ImageRgb8(rgb)
            .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
            .unwrap();
        let from_png = prepare_clipboard_images_from_bytes(&png_bytes).unwrap();
        assert_eq!(from_png.png, png_bytes);
    }
}
