"""Prepare CEF for the regular Tauri dev executable and the macOS app bundler."""
import fcntl
import hashlib
import json
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sources = Path(__file__).resolve().parent
target = sources.parents[3] / "target"
root = target / "chromium"
arch, mode = sys.argv[1:]
platform, clang_arch, digest = {
    "aarch64": ("macosarm64", "arm64", "0e5581353f2afa0dcc514a11e64a69e3b168da04d5e85d92b8c820b69847d6fd"),
    "x86_64": ("macosx64", "x86_64", "a07feffbbd3ad136cdb3e088868ee222d852898b7d1c6c8165f4bb432fd0cc35"),
}[arch]
cache = root / arch
cef = cache / "cef"
framework = "Chromium Embedded Framework"
archive = "cef_binary_156.0.35%2Bgee5e2fa%2Bchromium-156.0.8078.149_" + platform + "_minimal.tar.xz"
helper = cache / "helper"
axe = sources.parents[1] / "node_modules/axe-core"


def run(*args):
    subprocess.run(args, check=True)


def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def prepare_sdk():
    if (cef / digest).exists() and (cef / "README.txt").exists():
        return
    packed = cache / "cef.tar.xz"
    if not packed.exists() or sha256(packed) != digest:
        url = "https://cef-builds.spotifycdn.com/" + archive
        partial = cache / "cef.part"
        # Resume a truncated transfer. Never extract an unverified archive.
        for attempt in range(5):
            subprocess.run(["curl", "-fsSL", "--retry", "2", "-C", "-", "-o", partial, url])
            if partial.is_file() and sha256(partial) == digest:
                partial.replace(packed)
                break
            if attempt == 3:
                partial.unlink(missing_ok=True)
        else:
            raise SystemExit("Failed to download or verify " + archive)
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        unpacked = Path(tmp) / "cef"
        unpacked.mkdir()
        run("tar", "xf", packed, "--strip-components=1", "-C", unpacked)
        (unpacked / digest).touch()
        if cef.exists():
            cef.rename(Path(tmp) / "previous")
        unpacked.rename(cef)


def compile_helper():
    if helper.exists() and helper.stat().st_mtime > max(
        f.stat().st_mtime for f in [sources / "helper.cc", Path(__file__), cef / digest]
    ):
        return
    wrapper = cef / "libcef_dll/wrapper"
    run("xcrun", "clang++", "-std=c++20", "-arch", clang_arch, "-mmacosx-version-min=13.0",
        "-DWRAPPING_CEF_SHARED", "-I", cef, sources / "helper.cc",
        wrapper / "libcef_dll_dylib.cc", wrapper / "cef_scoped_library_loader_mac.mm",
        wrapper / "cef_scoped_sandbox_context_mac.mm", "-framework", "Foundation",
        "-o", cache / "helper.new")
    (cache / "helper.new").replace(helper)


def identity():
    # Tauri signs the framework and outer app. Its macOS.files entries must be
    # signed before copying. Use the same configured identity for helper apps.
    if mode != "desktop" or os.environ.get("PROFILE") != "release":
        return "-"
    local = sources.parent / "tauri.macos.conf.json"
    signer = os.environ.get("APPLE_SIGNING_IDENTITY")
    for config in [local.read_text() if local.exists() else "{}", os.environ.get("TAURI_CONFIG", "{}")]:
        signer = json.loads(config).get("bundle", {}).get("macOS", {}).get("signingIdentity", signer)
    return signer or "-"


def sign(path, signer="-", *options):
    run("codesign", "--force", "--sign", signer, *options, path)


def populate(app, name, identifier, signer):
    contents = app / "Contents"
    frameworks = contents / "Frameworks"
    assets = contents / "Resources/CEF"
    assets.mkdir(parents=True)
    for item in ["LICENSE.txt", "CREDITS.html"]:
        shutil.copy2(cef / item, assets / item)
    if (axe / "axe.min.js").is_file():
        for item in ("LICENSE", "LICENSE-3RD-PARTY.txt"):
            shutil.copy2(axe / item, assets / ("axe-core-" + item))
    info = dict(CFBundleExecutable="sololab-desktop", CFBundleName=name,
                CFBundleIdentifier=identifier, CFBundlePackageType="APPL",
                CFBundleShortVersionString="0.2.0", CFBundleVersion="1",
                LSMinimumSystemVersion="13.0", NSHighResolutionCapable=True)
    if mode == "lab-app":
        info.update(CFBundleExecutable=name, CFBundleDisplayName="SoloLab Chromium Lab")
    (contents / "Info.plist").write_bytes(plistlib.dumps(info))

    # Xcode requires a versioned framework with relative links (CEF README).
    folder = frameworks / (framework + ".framework")
    version = folder / "Versions/A"
    shutil.copytree(cef / "Release" / folder.name, version, symlinks=True)
    (folder / "Versions/Current").symlink_to("A")
    for entry in [framework, "Libraries", "Resources"]:
        (folder / entry).symlink_to("Versions/A/" + entry)
    for lib in (version / "Libraries").glob("*.dylib"):
        sign(lib, signer)
    sign(folder, signer)
    for kind in ["", "Renderer", "GPU", "Alerts", "Plugin"]:
        executable = name + " Helper" + (f" ({kind})" if kind else "")
        suffix = ".helper" + ("." + kind.lower() if kind else "")
        child = frameworks / (executable + ".app")
        binary = child / "Contents/MacOS" / executable
        binary.parent.mkdir(parents=True)
        (child / "Contents/Resources").mkdir()
        child_info = dict(info, CFBundleExecutable=executable, CFBundleName=executable,
                          CFBundleIdentifier=identifier + suffix, LSUIElement=True)
        (child / "Contents/Info.plist").write_bytes(plistlib.dumps(child_info))
        shutil.copy2(helper, binary)
        # Local ad hoc signatures have no Team ID. Match the outer application:
        # hardened runtime with a signing identity, ordinary ad hoc for dev.
        options = ["--options", "runtime"] if signer != "-" else []
        if signer != "-" and kind in ("", "Renderer"):
            options += ["--entitlements", sources / "Helper.plist"]
        sign(child, signer, *options)


def stage():
    lab = mode == "lab-app"
    dest = target / "chromium-lab" if lab else root / "desktop"
    name = "SoloLabChromiumLab" if lab else "Sololab"
    identifier = "com.sololab.chromium-lab" if lab else "com.sololab.app"
    app = dest / (name + ".app")
    dest.mkdir(parents=True, exist_ok=True)
    signer = identity()
    version = digest + sha256(helper) + sha256(Path(__file__)) + sha256(sources / "Helper.plist")
    version += hashlib.sha256(signer.encode()).hexdigest()
    if (axe / "axe.min.js").is_file():
        version += sha256(axe / "axe.min.js")
    marker = dest / ".bundle-version"
    if not (marker.exists() and marker.read_text() == version and (app / "Contents/Info.plist").is_file()):
        with tempfile.TemporaryDirectory(dir=dest) as tmp:
            new = Path(tmp) / app.name
            populate(new, name, identifier, signer)
            if app.exists():
                app.rename(Path(tmp) / "previous")
            new.rename(app)
            marker.write_text(version)
    if not lab and os.environ.get("PROFILE") == "debug":
        # Chromium's sandbox grants helpers access inside the enclosing .app.
        # Each Cargo build gets a private shell so different dev instances and
        # the smoke build cannot replace one another's MCP executable.
        dev = Path(os.environ["OUT_DIR"]) / app.name
        marker = dev.parent / ".bundle-version"
        if not (dev / "Contents/Info.plist").exists() or not marker.exists() or marker.read_text() != version:
            def link(src, dst):
                try:
                    os.link(src, dst)
                except OSError:
                    shutil.copy2(src, dst)
            with tempfile.TemporaryDirectory(dir=dev.parent) as tmp:
                new = Path(tmp) / dev.name
                shutil.copytree(app, new, copy_function=link, symlinks=True)
                (new / "Contents/MacOS").mkdir()
                plist = new / "Contents/Info.plist"
                info = plistlib.loads(plist.read_bytes())
                if os.environ.get("CARGO_FEATURE_CHROMIUM_SMOKE"):
                    info["CFBundleIdentifier"] = "com.sololab.chromium-smoke"
                plist.unlink()  # never write through a shared hard link
                plist.write_bytes(plistlib.dumps(info))
                for resource in ("icons/DockDark.icns", "voice/VoiceOrb.png"):
                    shutil.copy2(sources.parent / resource, new / "Contents/Resources")
                if dev.exists():
                    dev.rename(Path(tmp) / "previous")
                new.rename(dev)
                marker.write_text(version)
    if lab:
        output = app / "Contents/MacOS"
        output.mkdir(exist_ok=True)
        shutil.copy2(dest / "cargo/debug/sololab-chromium-lab", output / (name + ".new"))
        (output / (name + ".new")).replace(output / name)
        sign(app)
        run("codesign", "--verify", "--deep", "--strict", app)
        print(app)


cache.mkdir(parents=True, exist_ok=True)
with (root / ".lock").open("w") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    prepare_sdk()
    compile_helper()
    if mode in ("desktop", "lab-app"):
        stage()
