#!/usr/bin/env bash
# Builds the patched libsherpa-onnx-c-api.so from the pinned sherpa-onnx source (v2.0.3, commit checked),
# in manylinux2014 as sherpa-onnx's own npm-addon-linux-x64 job does, so it runs on older glibc too.
# Usage: speech/sherpa/build.sh OUT_DIR   (OUT_DIR gets libsherpa-onnx-c-api.so, SHA256, SOURCE)
set -euo pipefail
out=${1:?out dir}
here=$(cd "$(dirname "$0")" && pwd)
ref=v2.0.3
commit=38016c6e0622e90bf417c35e8b47e0eb805af417
src=$(mktemp -d)
git clone -q --depth 1 --branch "$ref" https://github.com/k2-fsa/sherpa-onnx.git "$src"
[ "$(git -C "$src" rev-parse HEAD)" = "$commit" ] || { echo "sherpa-onnx $ref is not $commit" >&2; exit 1; }
python3 -I "$here/patch-context-early-stop.py" "$src"
docker run --rm --volume "$src:/shared" -w /shared --platform linux/amd64 quay.io/pypa/manylinux2014_x86_64 bash -c '
  set -e
  mkdir -p build && cd build
  cmake -DCMAKE_INSTALL_PREFIX=./install -DBUILD_SHARED_LIBS=ON -DCMAKE_BUILD_TYPE=Release \
    -DSHERPA_ONNX_ENABLE_WEBSOCKET=OFF -DSHERPA_ONNX_ENABLE_PORTAUDIO=OFF -DSHERPA_ONNX_ENABLE_BINARY=OFF .. > /dev/null
  make -j4 > /dev/null
  make install > /dev/null'
mkdir -p "$out"
cp "$src/build/install/lib/libsherpa-onnx-c-api.so" "$out/"
(cd "$out" && sha256sum libsherpa-onnx-c-api.so > SHA256)
echo "$ref $commit patch $(sha256sum "$here/patch-context-early-stop.py" | cut -d' ' -f1)" > "$out/SOURCE"
cat "$out/SHA256" "$out/SOURCE"
