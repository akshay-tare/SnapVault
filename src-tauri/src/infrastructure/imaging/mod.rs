use std::fs;
use std::path::Path;

use image::imageops::FilterType;
use image::{ImageFormat, ImageReader};

use crate::contracts::{AppError, AppResult};

pub const MAX_DIMENSION_PX: u32 = 16_384;
pub const MAX_PIXELS: u64 = 40_000_000; // 40 MP provisional limit

#[derive(Debug, Clone)]
pub struct ImageInfo {
    pub format: String,
    pub width: u32,
    pub height: u32,
}

pub fn inspect_image(path: &Path) -> AppResult<ImageInfo> {
    let reader = ImageReader::open(path)
        .map_err(|_| AppError::unsupported_image("Unable to read image file."))?
        .with_guessed_format()
        .map_err(|_| AppError::unsupported_image("Unable to detect image format."))?;

    let fmt = match reader.format() {
        Some(ImageFormat::Png) => "png",
        Some(ImageFormat::Jpeg) => "jpeg",
        Some(ImageFormat::WebP) => "webp",
        Some(ImageFormat::Bmp) => "bmp",
        _ => {
            return Err(AppError::unsupported_image(
                "Unsupported image format. Supported formats: PNG, JPEG, WebP, BMP.",
            ));
        }
    };

    let (width, height) = reader
        .into_dimensions()
        .map_err(|_| AppError::decode_failed("Image header is corrupt or unreadable."))?;

    if width == 0 || height == 0 {
        return Err(AppError::decode_failed("Image has invalid zero dimensions."));
    }
    if width > MAX_DIMENSION_PX || height > MAX_DIMENSION_PX {
        return Err(AppError::unsupported_image(
            "Image dimensions exceed the 16,384 px limit.",
        ));
    }
    if (width as u64) * (height as u64) > MAX_PIXELS {
        return Err(AppError::unsupported_image(
            "Image exceeds the 40 megapixel decoded limit.",
        ));
    }

    Ok(ImageInfo {
        format: fmt.to_string(),
        width,
        height,
    })
}

pub fn generate_thumbnail(source_blob: &Path, dest_thumb: &Path, max_edge: u32) -> AppResult<()> {
    if dest_thumb.exists() {
        return Ok(());
    }
    if let Some(parent) = dest_thumb.parent() {
        fs::create_dir_all(parent)?;
    }

    let img = ImageReader::open(source_blob)
        .map_err(|_| AppError::decode_failed("Could not open managed image for thumbnail."))?
        .with_guessed_format()
        .map_err(|_| AppError::decode_failed("Could not detect managed image format."))?
        .decode()
        .map_err(|_| AppError::decode_failed("Failed to decode image for thumbnail."))?;

    let thumb = img.resize(max_edge, max_edge, FilterType::Triangle);

    let tmp = dest_thumb.with_extension(format!("{}.webp.part", uuid::Uuid::new_v4()));
    thumb
        .save_with_format(&tmp, ImageFormat::WebP)
        .map_err(|e| AppError::internal(format!("Failed to write thumbnail: {e}")))?;
    if !dest_thumb.exists() {
        let _ = fs::rename(&tmp, dest_thumb);
    } else {
        let _ = fs::remove_file(&tmp);
    }
    Ok(())
}

/// Computes a 64-bit perceptual difference hash (dHash) returned as 16 lowercase hex chars.
/// Fast, deterministic, and uses zero external crates.
pub fn compute_dhash(image_path: &Path) -> AppResult<String> {
    let img = ImageReader::open(image_path)
        .map_err(|_| AppError::decode_failed("Could not open image for perceptual hash."))?
        .with_guessed_format()
        .map_err(|_| AppError::decode_failed("Could not detect image format for perceptual hash."))?
        .decode()
        .map_err(|_| AppError::decode_failed("Failed to decode image for perceptual hash."))?;

    let small = img
        .grayscale()
        .resize_exact(9, 8, FilterType::Triangle)
        .to_luma8();

    let mut hash: u64 = 0;
    for y in 0..8 {
        for x in 0..8 {
            let left = small.get_pixel(x, y)[0];
            let right = small.get_pixel(x + 1, y)[0];
            if left > right {
                hash |= 1u64 << (y * 8 + x);
            }
        }
    }
    Ok(format!("{hash:016x}"))
}

pub fn hamming_distance_hex(a: &str, b: &str) -> Option<u32> {
    let ha = u64::from_str_radix(a, 16).ok()?;
    let hb = u64::from_str_radix(b, 16).ok()?;
    Some((ha ^ hb).count_ones())
}
