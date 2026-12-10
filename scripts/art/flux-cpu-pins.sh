#!/usr/bin/env bash
# Prints what scripts/art/setup-flux-cpu.sh pins: the stable-diffusion.cpp release asset digest and the
# Hugging Face revision and LFS sha256 of each model file. Run once in CI when updating the pins.
set -euo pipefail
curl -fsSL -H "authorization: Bearer $GITHUB_TOKEN" https://api.github.com/repos/leejet/stable-diffusion.cpp/releases/tags/master-1218-1f84309 \
  | python3 -c "import json,sys; d=json.load(sys.stdin); [print(a['name'], a.get('digest'), a['size']) for a in d['assets'] if 'Linux-Ubuntu-24.04-x86_64.zip' in a['name']]"
curl -fsSL https://huggingface.co/api/models/second-state/FLUX.1-schnell-GGUF | python3 -c "import json,sys; print('revision', json.load(sys.stdin)['sha'])"
curl -fsSL "https://huggingface.co/api/models/second-state/FLUX.1-schnell-GGUF/tree/main" | python3 -c "
import json,sys
for f in json.load(sys.stdin):
  if f['path'] in ('flux1-schnell-Q4_0.gguf','flux1-schnell-Q5_0.gguf','flux1-schnell-Q8_0.gguf','t5xxl-Q4_0.gguf','t5xxl-Q8_0.gguf','clip_l.safetensors','ae.safetensors'):
    print(f['path'], (f.get('lfs') or {}).get('oid'), f['size'])"
