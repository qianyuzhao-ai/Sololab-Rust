//! The baseline belongs to one live tab and is discarded on close.
use crate::browser::{BrowserDiffScreenshotResult, BrowserDiffSnapshotResult};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use similar::{ChangeTag, TextDiff};
use std::io::Cursor;

#[derive(Clone)]
pub(super) struct Baseline {
    pub text: String,
    pub png: String,
}

pub(super) fn text(before: &str, after: &str) -> BrowserDiffSnapshotResult {
    let diff = TextDiff::from_lines(before, after);
    let (mut additions, mut removals) = (0, 0);
    for change in diff.iter_all_changes() {
        match change.tag() {
            ChangeTag::Insert => additions += 1,
            ChangeTag::Delete => removals += 1,
            _ => {}
        }
    }
    BrowserDiffSnapshotResult {
        changed: additions + removals > 0,
        additions: Some(additions),
        removals: Some(removals),
        diff: diff
            .unified_diff()
            .header("baseline", "current")
            .to_string(),
    }
}

fn decode(data: &str) -> Result<(u32, u32, Vec<u8>), String> {
    let bytes = STANDARD.decode(data).map_err(|_| "截图格式错误")?;
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().map_err(|_| "无法读取截图")?;
    let size = reader
        .output_buffer_size()
        .filter(|n| *n <= 48 * 1024 * 1024)
        .ok_or("截图过大，请缩小网页后重新设置基线")?;
    let mut data = vec![0; size];
    let frame = reader.next_frame(&mut data).map_err(|_| "无法解码截图")?;
    match frame.color_type {
        png::ColorType::Rgb => (),
        png::ColorType::Rgba => {
            for i in 0..data.len() / 4 {
                data.copy_within(4 * i..4 * i + 3, 3 * i);
            }
            data.truncate(data.len() / 4 * 3);
        }
        _ => return Err("不支持此截图格式".into()),
    }
    Ok((frame.width, frame.height, data))
}

fn encode(width: u32, height: u32, pixels: &[u8]) -> Result<String, String> {
    let mut data = Vec::new();
    let mut encoder = png::Encoder::new(&mut data, width, height);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Fast);
    encoder
        .write_header()
        .and_then(|mut writer| writer.write_image_data(pixels))
        .map_err(|_| "无法生成差异图")?;
    if data.len() > 8 * 1024 * 1024 {
        return Err("差异图过大，请缩小网页后重试".into());
    }
    Ok(STANDARD.encode(data))
}

pub(super) fn pixels(
    before: &str,
    after: &str,
    threshold: f64,
) -> Result<BrowserDiffScreenshotResult, String> {
    if !(0.0..=1.0).contains(&threshold) {
        return Err("无效的比较阈值".into());
    }
    let (width, height, baseline) = decode(before)?;
    let (w, h, mut current) = decode(after)?;
    if (width, height) != (w, h) {
        return Err("页面尺寸已变化，请恢复原来的大小或重新设置基线".into());
    }
    let mut count = 0;
    let total = u64::from(width) * u64::from(height);
    let delta = (255.0 * threshold).round() as u8;
    let (before, _) = baseline.as_chunks::<3>();
    let (after, _) = current.as_chunks_mut::<3>();
    for (a, b) in before.iter().zip(after) {
        if a.iter().zip(b.iter()).any(|(v, w)| v.abs_diff(*w) > delta) {
            count += 1;
            b.copy_from_slice(&[211, 43, 70]);
        } else {
            let gray = 140 + b.iter().map(|v| u16::from(*v)).sum::<u16>() / 7;
            b.fill(gray as u8);
        }
    }
    Ok(BrowserDiffScreenshotResult {
        diff_image_base64: if count > 0 {
            Some(encode(width, height, &current)?)
        } else {
            None
        },
        mismatch_percent: Some(100.0 * count as f64 / total as f64),
        diff_pixels: Some(count),
        total_pixels: Some(total),
        changed: count != 0,
        raw: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compare_real_pixels_and_reject_different_dimensions() {
        let a = encode(2, 1, &[0; 6]).unwrap();
        let b = encode(2, 1, &[1, 0, 1, 255, 0, 1]).unwrap();
        let diff = pixels(&a, &b, 0.1).unwrap();
        assert_eq!(diff.mismatch_percent, Some(50.0));
        assert_eq!(diff.diff_pixels, Some(1));
        assert!(diff.diff_image_base64.is_some());
        assert!(!pixels(&b, &b, 0.0).unwrap().changed);
        assert!(pixels(&a, &encode(1, 2, &[0; 6]).unwrap(), 0.0).is_err());
    }

    #[test]
    fn count_line_changes() {
        let result = text("first\nsecond\n", "first\nthird\nadded\n");
        assert_eq!((result.additions, result.removals), (Some(2), Some(1)));
        assert!(result.diff.contains("-second"));
    }
}
