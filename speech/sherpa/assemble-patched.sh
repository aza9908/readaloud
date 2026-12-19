#!/usr/bin/env bash
# Puts the patched libsherpa-onnx-c-api.so next to (never over) the stock sherpa-onnx package:
# OUT gets the stock sherpa-onnx.node and libonnxruntime.so and the patched library, which the addon finds
# through its RPATH ($ORIGIN). speech/sherpa-addon.js loads OUT only when BOOKSER_CONTEXT_EARLY_STOP is set.
# Usage: assemble-patched.sh STOCK_PACKAGE_DIR PATCHED_LIBRARY EXPECTED_SHA256 OUT_DIR
set -euo pipefail
stock=${1:?stock package dir}; patched=${2:?patched library}; expected=${3:?sha256}; out=${4:?out dir}
actual=$(sha256sum "$patched" | cut -d' ' -f1)
[ "$actual" = "$expected" ] || { echo "patched sherpa library: checksum mismatch" >&2; exit 1; }
grep -Eq '"version": *"2\.0\.3"' "$stock/../sherpa-onnx-node/package.json" 2>/dev/null ||
  { echo "patched sherpa library: stock sherpa-onnx-node is not 2.0.3" >&2; exit 1; }
tmp="$out.new.$$"
rm -rf "$tmp"; mkdir -p "$tmp"
install -m 0644 "$stock/sherpa-onnx.node" "$stock/libonnxruntime.so" "$tmp/"
install -m 0644 "$patched" "$tmp/libsherpa-onnx-c-api.so"
echo "$actual  libsherpa-onnx-c-api.so" > "$tmp/SHA256"
chmod 0755 "$tmp"
rm -rf "$out.old"; [ -d "$out" ] && mv "$out" "$out.old"
mv "$tmp" "$out"; rm -rf "$out.old"
echo "patched sherpa library installed in $out"
