use std::{
    env,
    path::{Path, PathBuf},
};

pub fn compile(sources: &Path, entry: &Path) {
    println!("cargo:rerun-if-env-changed=CEF_ROOT");
    println!("cargo:rerun-if-changed={}", sources.display());
    println!("cargo:rerun-if-changed={}", entry.display());
    let cef = PathBuf::from(env::var_os("CEF_ROOT").expect("use the Chromium build script"));
    let wrapper = cef.join("libcef_dll/wrapper");
    let mut build = cc::Build::new();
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
