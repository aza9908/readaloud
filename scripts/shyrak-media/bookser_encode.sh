#!/usr/bin/env bash
# Encode Bookser's loop frames (bookser_loop.py output, RGBA PNG at 24 fps) for the web:
#   bookser-loop{,-s}.webm  VP9 with alpha (Chrome, Android WebView, Firefox)
#   bookser-loop{,-s}.webp  animated WebP at 16 fps (Safari, iOS WKWebView until the HEVC-alpha files land)
#   bookser-{1,2,3}x.webp   the first frame as the instant still
# usage: bookser_encode.sh FRAMES_DIR OUT_DIR
set -euo pipefail
F="$1/f%03d.png"; O="$2"; mkdir -p "$O"
W=$(python3 -c "from PIL import Image; print(Image.open('$1/f000.png').width)")
ffmpeg -v error -y -framerate 24 -i "$F" -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 28 -row-mt 1 -auto-alt-ref 0 -an "$O/bookser-loop.webm"
ffmpeg -v error -y -framerate 24 -i "$F" -vf "scale=-2:240:flags=lanczos" -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 30 -auto-alt-ref 0 -an "$O/bookser-loop-s.webm"
ffmpeg -v error -y -framerate 24 -i "$F" -vf "fps=16" -c:v libwebp_anim -q:v 66 -compression_level 4 -loop 0 "$O/bookser-loop.webp"
ffmpeg -v error -y -framerate 24 -i "$F" -vf "fps=16,scale=-2:240:flags=lanczos" -c:v libwebp_anim -q:v 70 -compression_level 4 -loop 0 "$O/bookser-loop-s.webp"
for k in 1 2 3; do
  w=$(( W * k / 3 )); w=$(( w - w % 2 ))
  ffmpeg -v error -y -i "$1/f000.png" -vf "scale=$w:-2:flags=lanczos" -c:v libwebp -quality 88 -frames:v 1 "$O/bookser-${k}x.webp"
done
ls -la "$O"
