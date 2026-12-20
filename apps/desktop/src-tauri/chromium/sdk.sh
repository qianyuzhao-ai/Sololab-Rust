#!/bin/bash
# Sourced by both macOS hosts. The caller selects the build cache.
set -euo pipefail
sources="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
archive=cef_binary_156.0.35%2Bgee5e2fa%2Bchromium-156.0.8078.149_macosarm64_minimal.tar.xz
digest=0e5581353f2afa0dcc514a11e64a69e3b168da04d5e85d92b8c820b69847d6fd
if [[ ! -e "$out/cef.tar.xz" ]]; then
  curl -fL --retry 3 "https://cef-builds.spotifycdn.com/$archive" -o "$out/cef.part"
  echo "$digest  $out/cef.part" | shasum -a 256 -c -
  mv "$out/cef.part" "$out/cef.tar.xz"
else
  echo "$digest  $out/cef.tar.xz" | shasum -a 256 -c -
fi
if [[ ! -e "$CEF_ROOT/$digest" ]]; then
  mkdir -p "$CEF_ROOT"
  tar xf "$out/cef.tar.xz" --strip-components=1 -C "$CEF_ROOT"
  touch "$CEF_ROOT/$digest"
fi
if [[ ! -e "$out/helper" || "$sources/helper.cc" -nt "$out/helper" || "$CEF_ROOT/$digest" -nt "$out/helper" ]]; then
  wrapper="$CEF_ROOT/libcef_dll/wrapper"
  xcrun clang++ -std=c++20 -DWRAPPING_CEF_SHARED -I"$CEF_ROOT" "$sources/helper.cc" \
    "$wrapper"/{libcef_dll_dylib.cc,cef_scoped_library_loader_mac.mm,cef_scoped_sandbox_context_mac.mm} \
    -framework Foundation -o "$out/helper"
fi
