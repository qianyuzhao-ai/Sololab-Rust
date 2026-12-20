"""Build a local, ad hoc signed macOS bundle, including the CEF sandbox helpers."""
import plistlib
import shutil
import subprocess
import sys
from pathlib import Path

out = Path(sys.argv[1]).resolve()
desktop = len(sys.argv) > 2
cache = Path(sys.argv[2]).resolve() if desktop else out
resources = Path(__file__).resolve().parents[1]
name = "SoloLab Chromium" if desktop else "SoloLabChromiumLab"
identifier = "com.sololab.chromium-preview" if desktop else "com.sololab.chromium-lab"
smoke = desktop and out.name == "smoke"
if smoke:
    name, identifier = "SoloLab Chromium Tests", "com.sololab.chromium-smoke"
app = out / (name + ".app")
frameworks = app / "Contents/Frameworks"
cef = "Chromium Embedded Framework"
framework = frameworks / (cef + ".framework")


def sign(path):
    subprocess.run(["codesign", "--force", "--sign", "-", path], check=True)


def bundle(folder, executable, binary, suffix=""):
    contents = folder / "Contents"
    info = dict(CFBundleExecutable=executable, CFBundleName=executable,
                CFBundleIdentifier=identifier + suffix,
                CFBundleShortVersionString="0.1.0", CFBundleVersion="1",
                CFBundlePackageType="APPL", NSHighResolutionCapable=True)
    (contents / "Resources").mkdir(parents=True, exist_ok=True)
    if suffix:
        info["LSUIElement"] = True
    else:
        if desktop:
            info.update(plistlib.loads((resources / "Info.plist").read_bytes()))
            info["CFBundleIconFile"] = "icon.icns"
            for asset in ["icons/icon.icns", "icons/DockDark.icns", "voice/VoiceOrb.png"]:
                shutil.copy2(resources / asset, contents / "Resources")
        else:
            info["CFBundleDisplayName"] = "SoloLab Chromium Lab"
        for license_file in ["LICENSE.txt", "CREDITS.html"]:
            shutil.copy2(cache / "cef" / license_file, contents / "Resources" / license_file)
    (contents / "MacOS").mkdir(parents=True, exist_ok=True)
    (contents / "Info.plist").write_bytes(plistlib.dumps(info))
    # Replace the inode so macOS never reuses a prior executable signature.
    staged = contents / "MacOS" / (executable + ".new")
    shutil.copy2(binary, staged)
    staged.replace(contents / "MacOS" / executable)
    sign(folder)


# Modern Xcode requires a versioned framework with relative links (CEF README).
version = framework / "Versions/A"
if not version.exists():
    shutil.copytree(cache / "cef/Release" / framework.name, version, symlinks=True)
    (framework / "Versions/Current").symlink_to("A")
    for entry in [cef, "Libraries", "Resources"]:
        (framework / entry).symlink_to("Versions/A/" + entry)
    for lib in (version / "Libraries").glob("*.dylib"):
        sign(lib)
    sign(framework)

for kind in ["", "Renderer", "GPU", "Alerts", "Plugin"]:
    helper = name + " Helper" + (f" ({kind})" if kind else "")
    suffix = ".helper" + ("." + kind.lower() if kind else "")
    bundle(frameworks / (helper + ".app"), helper, cache / "helper", suffix)
binary = "sololab-desktop" if desktop else "sololab-chromium-lab"
bundle(app, name, (out.parent if smoke else out) / "cargo/debug" / binary)
subprocess.run(["codesign", "--verify", "--deep", "--strict", app], check=True)
print(app)
