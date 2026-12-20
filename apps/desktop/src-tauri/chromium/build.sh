#!/bin/bash
# Optional desktop bundle. Plain pnpm dev/build:desktop need neither CEF nor its SDK.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
[[ "$(uname -sm)" == "Darwin arm64" ]] || { echo "Requires macOS arm64" >&2; exit 1; }
out="$PWD/target/chromium-lab"
desktop="$PWD/target/desktop-chromium"
export CEF_ROOT="$out/cef" CARGO_TARGET_DIR="$desktop/cargo"
mkdir -p "$out" "$desktop"
source apps/desktop/src-tauri/chromium/sdk.sh
export TAURI_CONFIG='{"identifier":"com.sololab.chromium-preview","productName":"SoloLab Chromium"}'
features="native-chromium,tauri/custom-protocol"
if [[ "${1:-}" == "--smoke" ]]; then
  features="$features,chromium-smoke"
  desktop="$desktop/smoke"
  mkdir -p "$desktop"
  export TAURI_CONFIG='{"identifier":"com.sololab.chromium-smoke","productName":"SoloLab Chromium Tests","build":{"frontendDist":"../../../target/desktop-chromium/smoke/web"}}'
  node apps/desktop/experiments/chromium/workbench/build.mjs "$desktop/web"
else
  pnpm --filter @sololab/desktop build
fi
cargo build --locked -p sololab-desktop --features "$features"
python3 apps/desktop/src-tauri/chromium/bundle.py "$desktop" "$out"
