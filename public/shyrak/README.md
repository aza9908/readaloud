Media of the campfire shell («Шырақ»). Names are fixed by src/shyrak/assets.ts; the original master
files from the prototype replace these one-to-one (same names). Any missing file falls back to the
drawn scene, the canvas Shyraq or the synthesised crackle.

Cut on 2026-12-17 from the owner's screen recordings of the prototype (2940x1912, 60 fps) with
scripts/shyrak-media/cut.py: browser chrome cropped, mouse cursor inpainted, burnt-in HUD/subtitles
blurred or cropped, no upscaling.

- scene-forest-{hq-hevc,hq,lite}.mp4, scene-forest.webp: home/talk loop, rec-c 20.6–23.5 s, 60 fps,
  seamless (loop point found by frame matching, 0.17 s crossfade). hq = 1920 px (HEVC CRF 21 / H.264 High CRF 18),
  lite = 1280 px H.264 CRF 22. Poster 1920 px webp q90.
- intro-1..4-{hq-hevc,hq,lite}.mp4, intro-N.webp: rec-a 3.9–11.9, 13.6–21.4, 22.9–31.4, 33.0–43.2 s,
  30 fps, played once (subtitle rows cropped off; our karaoke subtitle is drawn over).
- fire-loop.{ogg,m4a}: clean campfire crackle, 24 s seamless loop, -23 LUFS, peak -7 dBFS, synthesised
  offline by scripts/shyrak-media/fire_synth.py (seed 11). The crackle in the recordings sat under the
  prototype's music, birdsong and AAC hiss (tonal lines at 1 kHz and 8 kHz, a 16 kHz codec shelf) and could
  not be cleaned without artefacts. Ogg first; m4a (AAC 112k) for Safari before 17. Fetched only after a tap.
- bookser/: Bookser, the one mascot (src/shyrak/Bookser.tsx). rec-c 20.7–23.5 s, his eyes looking around
  and the flame tips swaying, played forward then back (seamless, 5.5 s), cut by
  scripts/shyrak-media/bookser_loop.py (cursor inpainted, brightness key, interior colour bled over the
  edge so no dark forest fringe on light pages, soft base; the glow is CSS) and encoded by bookser_encode.sh:
  bookser-loop.webm / -s.webm (VP9 alpha, 508x640 / 190x240, Chrome, Android, Firefox),
  bookser-loop.webp / -s.webp (animated WebP 16 fps, Safari and the iOS app), bookser-{1,2,3}x.webp (still).
- skin-{classic,moon,emerald,amethyst,gold}.webp: Market flame pictures, rec-c 18.0 s, 300 px with a soft round mask.
