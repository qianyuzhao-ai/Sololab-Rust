use std::{env, path::Path};

pub fn compile(sources: &Path, entry: &Path) {
    let arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap();
    assert!(
        arch == "aarch64",
        "SoloLab for macOS requires an Apple Silicon (arm64) target, got {arch}"
    );
    println!("cargo:rerun-if-env-changed=APPLE_SIGNING_IDENTITY");
    println!("cargo:rerun-if-changed={}", sources.display());
    println!("cargo:rerun-if-changed={}", entry.display());
    let lab = env::var("CARGO_PKG_NAME").unwrap() == "sololab-chromium-lab";
    let script = sources.join("bundle.py").canonicalize().unwrap();
    let target = script.ancestors().nth(5).unwrap().join("target/chromium");
    let status = std::process::Command::new("python3")
        .arg(&script)
        .arg(if lab { "lab" } else { "desktop" })
        .status()
        .expect("Chromium requires Python 3");
    assert!(status.success(), "Failed to prepare Chromium");
    let cef = target.join("aarch64/cef");
    println!(
        "cargo:rerun-if-changed={}",
        cef.join("README.txt").display()
    );
    if !lab {
        let app = target.join("desktop/Sololab.app");
        println!(
            "cargo:rerun-if-changed={}",
            app.join("Contents/Info.plist").display()
        );
        if env::var("PROFILE").unwrap() == "debug" {
            let dev = Path::new(&env::var_os("OUT_DIR").unwrap()).join("Sololab.app/Contents");
            println!(
                "cargo:rerun-if-changed={}",
                dev.join("Info.plist").display()
            );
        }
    }
    let wrapper = cef.join("libcef_dll/wrapper");
    let mut build = cc::Build::new();
    if !lab {
        // Embed the same pinned axe-core used by our accessibility tests.
        // Rust-only workspace checks may run before pnpm install.
        let js = Path::new("../node_modules/axe-core/axe.min.js");
        let output = Path::new(&env::var_os("OUT_DIR").unwrap()).join("axe.min.js");
        println!("cargo:rerun-if-changed={}", js.display());
        if js.is_file() {
            std::fs::copy(js, output).expect("Cannot embed axe-core");
        } else {
            std::fs::write(output, "").unwrap();
        }
        build.file(sources.join("recording.mm"));
        for framework in [
            "AVFoundation",
            "CoreMedia",
            "CoreVideo",
            "ImageIO",
            "CoreGraphics",
        ] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
    }
    if env::var_os("CARGO_FEATURE_CHROMIUM_SMOKE").is_some() {
        build.define("SOLOLAB_CHROMIUM_SMOKE", None);
    }
    build
        .cpp(true)
        .define("WRAPPING_CEF_SHARED", None)
        .std("c++20")
        .flag("-Wno-missing-field-initializers")
        .flag("-isystem")
        .flag(cef.as_os_str())
        .flag("-fobjc-arc")
        .include(sources)
        .file(wrapper.join("libcef_dll_dylib.cc"))
        .file(wrapper.join("cef_scoped_library_loader_mac.mm"))
        .file(entry)
        .compile("chromium_host");
    println!("cargo:rustc-link-lib=framework=AppKit");
    println!("cargo:rustc-link-lib=framework=WebKit");
}
