#!/usr/bin/env bash
# Fetches stable-diffusion.cpp and FLUX.1 [schnell] for drawing on the CPU of a GitHub Actions runner
# (.github/workflows/illustrate-flux-cpu.yml). Official sources only, pinned and checked by sha256:
#   stable-diffusion.cpp release master-1218-1f84309 (github.com/leejet/stable-diffusion.cpp, MIT)
#   second-state/FLUX.1-schnell-GGUF at revision 8c45a2b (Apache-2.0, ungated): FLUX.1 [schnell] Q5_0,
#   T5-XXL Q4_0 and CLIP-L text encoders, FLUX autoencoder.
# Pins were read with scripts/art/flux-cpu-pins.sh. Usage: setup-flux-cpu.sh <dir>; prints the binary path.
set -euo pipefail
DIR=${1:-/tmp/flux}
mkdir -p "$DIR/bin" "$DIR/models"
SD_URL=https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1218-1f84309/sd-master-1f84309-bin-Linux-Ubuntu-24.04-x86_64.zip
SD_SHA=e5e609cb3c200defa9ba501bff5a9d866a58ae17b392dd70aeacb4096fbfa284
HF=https://huggingface.co/second-state/FLUX.1-schnell-GGUF/resolve/8c45a2ba25e2d02bd34230989fb54983f39e44ec
FILES=(
  "flux1-schnell-Q5_0.gguf 7324362f5366f404fbf662357f321d6335a889e3f2030f1788270323eebd9116"
  "t5xxl-Q4_0.gguf 098daa07ac5a926ebf2814a8e02ef1221eee53b8268db0d965ecb608603682de"
  "clip_l.safetensors 660c6f5b1abae9dc498ac2d21e1347d2abdb0cf6c0c0c8576cd796491d9a6cdd"
  "ae.safetensors afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38"
)
fetch() { # url file sha256
  curl -fsSL --retry 5 --retry-delay 10 -o "$2" "$1"
  echo "$3  $2" | sha256sum -c --quiet - >&2 || { echo "checksum mismatch: $2" >&2; exit 1; }
}
pids=()
fetch "$SD_URL" "$DIR/sd.zip" "$SD_SHA" & pids+=($!)
for entry in "${FILES[@]}"; do set -- $entry; fetch "$HF/$1" "$DIR/models/$1" "$2" & pids+=($!); done
for pid in "${pids[@]}"; do wait "$pid"; done
unzip -o -q "$DIR/sd.zip" -d "$DIR/bin"
BIN=$(find "$DIR/bin" -type f \( -name sd-cli -o -name sd \) | head -1)
chmod +x "$BIN"
echo "$BIN"
