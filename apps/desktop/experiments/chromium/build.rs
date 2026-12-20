#[path = "../../src-tauri/chromium/compile.rs"]
mod cef;

fn main() {
    cef::compile("../../src-tauri/chromium".as_ref(), "src/embed.mm".as_ref());
    tauri_build::build();
}
