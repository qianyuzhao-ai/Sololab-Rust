#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ "$(uname -sm)" == "Darwin arm64" ]] || { echo "Requires macOS arm64" >&2; exit 1; }
repo="$(cd ../../../.. && pwd)"
out="$repo/target/chromium-lab"
export CEF_ROOT="$out/cef" CARGO_TARGET_DIR="$out/cargo"
mkdir -p "$out"
source ../../src-tauri/chromium/sdk.sh
../../node_modules/.bin/tsc -p tsconfig.json
../../node_modules/.bin/vite build --logLevel error
cargo build --locked
python3 ../../src-tauri/chromium/bundle.py "$out"
