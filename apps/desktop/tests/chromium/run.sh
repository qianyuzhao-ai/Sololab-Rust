#!/bin/bash
# Use the same Tauri bundler, helper layout and IPC commands as the desktop app.
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ "$(uname -sm)" == "Darwin arm64" ]] || { echo "Requires macOS arm64" >&2; exit 1; }
for option in "$@"; do
  case "$option" in
    --dev|--release|--capture|--) ;;
    *) echo "Unknown option: $option. Usage: pnpm test:chromium [--dev|--release] [--capture]" >&2; exit 2 ;;
  esac
done
out="$(cd ../.. && pwd)/target/desktop-chromium"
export CARGO_TARGET_DIR="$out/cargo"
# Release runs exercise the actual signing configuration, always locally.
unset APPLE_ID APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH
if [[ " $* " == *" --dev "* ]]; then
  exec node tests/chromium/build.mjs "$@"
fi
node tests/chromium/build.mjs "$out/smoke/web"
mode=debug
flags=(--debug --no-sign)
if [[ " $* " == *" --release "* ]]; then
  mode=release
  flags=(--ci)
fi
pnpm exec tauri build "${flags[@]}" --bundles app --features chromium-smoke --config \
  '{"identifier":"com.sololab.chromium-smoke","build":{"beforeBuildCommand":"","frontendDist":"../../../target/desktop-chromium/smoke/web"}}'
app="$CARGO_TARGET_DIR/$mode/bundle/macos/Sololab.app"
if [[ "$mode" == debug ]] || ! codesign -d "$app" 2>/dev/null; then
  codesign --force --sign - "$app"
fi
codesign --verify --deep --strict "$app"
node tests/chromium/verify.mjs "$@"
