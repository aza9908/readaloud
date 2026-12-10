#!/usr/bin/env bash
# Temporary probe (illustrate/library-v2 only): FLUX.1 [schnell] on the runner CPU with stable-diffusion.cpp.
set -euo pipefail
lscpu | grep -E "Model name|^CPU\(s\)|Flags" | cut -c1-200; free -g
for r in second-state/FLUX.1-schnell-GGUF city96/FLUX.1-schnell-gguf city96/t5-v1_1-xxl-encoder-gguf comfyanonymous/flux_text_encoders; do
  echo "== $r"; curl -s "https://huggingface.co/api/models/$r" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('gated'), d.get('cardData',{}).get('license')); [print(' ',s['rfilename']) for s in d.get('siblings',[])]"
done
curl -s https://api.github.com/repos/leejet/stable-diffusion.cpp/releases/latest | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['tag_name']); [print(' ',a['name']) for a in d['assets']]"
