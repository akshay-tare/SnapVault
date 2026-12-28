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

    let tmp = dest_thumb.with_extension("webp.part");
    thumb
        .save_with_format(&tmp, ImageFormat::WebP)
        .map_err(|e| AppError::internal(format!("Failed to write thumbnail: {e}")))?;
    fs::rename(&tmp, dest_thumb)?;
    Ok(())
}
