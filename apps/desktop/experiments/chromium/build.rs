use std::env;

fn main() {
    println!("cargo:rerun-if-env-changed=CEF_ROOT");
    println!("cargo:rerun-if-changed=src/embed.mm");
    let cef = std::path::PathBuf::from(env::var_os("CEF_ROOT").expect("use ./build.sh"));
    let wrapper = cef.join("libcef_dll/wrapper");
    cc::Build::new()
        .cpp(true)
        .define("WRAPPING_CEF_SHARED", None)
        .flag("-Wno-missing-field-initializers")
        .std("c++20")
        .flag("-isystem")
        .flag(cef.as_os_str())
        .flag("-fobjc-arc")
        .file(wrapper.join("libcef_dll_dylib.cc"))
        .file(wrapper.join("cef_scoped_library_loader_mac.mm"))
        .file("src/embed.mm")
        .compile("chromium_host");
    println!("cargo:rustc-link-lib=framework=AppKit");
    tauri_build::build();
}
