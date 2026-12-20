#[cfg(feature = "native-chromium")]
#[path = "chromium/compile.rs"]
mod cef;

fn main() {
    println!("cargo:rustc-check-cfg=cfg(sololab_chromium)");
    #[cfg(feature = "native-chromium")]
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap() == "macos"
        && std::env::var("CARGO_CFG_TARGET_ARCH").unwrap() == "aarch64"
    {
        println!("cargo:rerun-if-env-changed=CEF_ROOT");
        if std::env::var_os("CEF_ROOT").is_some() {
            cef::compile("chromium".as_ref(), "chromium/host.mm".as_ref());
            println!("cargo:rustc-cfg=sololab_chromium");
        } else {
            println!("cargo:warning=CEF_ROOT missing, building the classic browser only. Use pnpm build:chromium for the experiment.");
        }
    }

    if std::env::var("CARGO_CFG_TARGET_OS").unwrap() == "macos" {
        build_macos();
    }
    tauri_build::build()
}

fn build_macos() {
    use std::{env, path::Path, process::Command};
    println!("cargo:rerun-if-changed=voice");
    println!("cargo:rerun-if-changed=macos");
    println!("cargo:rerun-if-changed=screenshot");
    let out = env::var("OUT_DIR").unwrap();
    let arch = match env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
        "aarch64" => "arm64",
        _ => "x86_64",
    };
    let swift = Command::new("xcrun")
        .args(["--find", "swiftc"])
        .output()
        .unwrap();
    let swift = String::from_utf8(swift.stdout).unwrap();
    let libs = Path::new(swift.trim())
        .parent()
        .unwrap()
        .join("../lib/swift/macosx");
    assert!(Command::new("xcrun")
        .arg("swiftc")
        .args([
            "-target",
            &format!("{arch}-apple-macosx12.0"),
            "-emit-library",
            "-static",
            "-O",
            "-module-name",
            "SoloVoice",
            "macos/DisplayRefresh.swift",
            "macos/Notifications.swift",
            "macos/Theme.generated.swift",
            "macos/Theme.swift",
            "macos/NotchChrome.swift",
            "voice/Voice.swift",
            "voice/VoiceHud.swift",
            "voice/Stream.swift",
            "screenshot/Screenshot.swift",
            "screenshot/ScreenshotOverlay.swift",
            "screenshot/ScreenshotAnnotations.swift",
            "screenshot/ScreenshotPin.swift",
            "screenshot/ScreenshotTranslate.swift",
            "-o",
            &format!("{out}/libSoloVoice.a")
        ])
        .status()
        .unwrap()
        .success());
    println!("cargo:rustc-link-search=native={out}");
    println!("cargo:rustc-link-search=native={}", libs.display());
    println!("cargo:rustc-link-search=native=/usr/lib/swift");
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    println!("cargo:rustc-link-arg=-Wl,-weak_framework,ScreenCaptureKit");
    println!("cargo:rustc-link-lib=static=SoloVoice");
}
