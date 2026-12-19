//! Images are content-addressed inside the notebook, so backup and restoration need one file.
use super::*;
use base64::prelude::{Engine as _, BASE64_STANDARD, BASE64_URL_SAFE_NO_PAD};

const LIMIT: usize = 8 * 1024 * 1024;

pub(super) fn store(tx: &Connection, data: &str) -> Result<String> {
    ensure!(data.len() <= LIMIT.div_ceil(3) * 4, "每张图片最大 8 MB");
    let bytes = BASE64_STANDARD.decode(data).context("未能解码图片")?;
    ensure!(bytes.len() <= LIMIT, "每张图片最大 8 MB");
    // Never serve SVG or arbitrary file contents as a webview document.
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF89a") || bytes.starts_with(b"GIF87a") {
        "image/gif"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "image/webp"
    } else {
        bail!("支持 PNG、JPEG、GIF 和 WebP 格式的图片")
    };
    let id = BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(&bytes));
    tx.execute(
        "INSERT OR IGNORE INTO images(id, mime, data) VALUES (?, ?, ?)",
        params![id, mime, bytes],
    )?;
    Ok(id)
}

pub(super) fn read(tx: &Connection, id: &str) -> Result<String> {
    let (mime, bytes): (String, Vec<u8>) = tx
        .query_row("SELECT mime,data FROM images WHERE id=?", [id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?
        .context("找不到这张笔记图片")?;
    Ok(format!(
        "data:{mime};base64,{}",
        BASE64_STANDARD.encode(bytes)
    ))
}
