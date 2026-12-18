Media of the campfire shell («Шырақ»). Names are fixed by src/shyrak/assets.ts; the original master
files from the prototype replace these one-to-one (same names). Any missing file falls back to the
drawn scene, the canvas Shyraq or the synthesised crackle.

Cut on 2026-12-17 from the owner's screen recordings of the prototype (2940x1912, 60 fps) with
scripts/shyrak-media/cut.py: browser chrome cropped, mouse cursor inpainted, burnt-in HUD/subtitles
blurred or cropped, no upscaling.

- scene-forest-*, intro-1..4-*: since 2026-12-18 super-resolved frame by frame (Real-ESRGAN x2plus, workflow
  bookser-scenes-sr on branch assets/bookser-sr; frame-to-frame change within 0.3 of the source, no flicker) and
  delivered at 30 fps as -2160-hevc.mp4 (3840 px HEVC Main10 hvc1: the iOS app, Apple devices, 2000+ px
  screens), -1080.mp4 (H.264 High), -720.mp4 (H.264, phones), poster .webp (1920) + -3840.webp (srcset).
  The iOS build keeps HEVC and the 1080p H.264 fallback. The cuts below are the masters.
- intro-story-* is the complete 45.6 s film, 30 fps. The six scenes share one video timeline.
  The iOS and web packages omit the four separate, silent editing sources. Still images stay available
  for reduced motion and for devices without a compatible decoder.
- intro-story-{ru,kk,en}.m4a are final 44.1 kHz mono mixes. The original Russian narrator was
  cleaned locally with DTLN and the room sound muted in the gaps between phrases. The shared
  melody was replayed from notes so the music carries no recorded conversations or room noise.
  Azhar (kk) and Vexa (en) retain their original ElevenLabs performances and timings.
  IntroStory uses the chosen track as its clock, including for src/shyrak/introTiming.json.
  Preserve these mixes. The older scripts/shyrak-media/intro_voice.py only recreates the prior dry
  synthetic narration and its timeline. Its inputs were the extracted main takes, then the
  retakes, then the English ending, in that order. Each input folder has MP3s and timings.json.
  The voice-samples branches bookser-intro9, bookser-retake9, bookser-ending9 contain the recording
  scripts. Rendering again uses provider credits and would require a new listening check.
- scene-forest (master): home/talk loop, rec-c 20.6–23.5 s, 60 fps,
  seamless (loop point found by frame matching, 0.17 s crossfade). hq = 1920 px (HEVC CRF 21 / H.264 High CRF 18),
  lite = 1280 px H.264 CRF 22. Poster 1920 px webp q90.
- intro-1..4 (masters), intro-N.webp: rec-a 3.9–11.9, 13.6–21.4, 22.9–31.4, 33.0–43.2 s,
  30 fps, played once (subtitle rows cropped off; our karaoke subtitle is drawn over).
- fire-loop.{ogg,m4a}: clean campfire crackle, 24 s seamless loop, -23 LUFS, peak -7 dBFS, synthesised
  offline by scripts/shyrak-media/fire_synth.py (seed 11). The crackle in the recordings sat under the
  prototype's music, birdsong and AAC hiss (tonal lines at 1 kHz and 8 kHz, a 16 kHz codec shelf) and could
  not be cleaned without artefacts. Ogg first; m4a (AAC 112k) for Safari before 17. Fetched only after a tap.
- skin-{classic,moon,emerald,amethyst,gold}.webp: Market flame pictures, rec-c 18.0 s, 300 px with a soft round mask.
- bookser/rig/ (and rig/s/, 3/8 size): Bookser's 2.5D rig, the one mascot (src/shyrak/Bookser.tsx,
  bookserRig.ts). Source: the front-facing «Классика» in the owner's Market screenshot 05, super-resolved
  with Real-ESRGAN x4plus (workflow bookser-sr, branch assets/bookser-sr), cut by
  scripts/shyrak-media/rig_cut.py into body (pupils and mouth painted out), pupils, mouth, the real spark,
  and the still (first paint, reduced motion). Graded in the cut (rig_cut.py --contrast 0.3 --saturation 0.22:
  gentle S-curve, livelier oranges, cream body hue kept). Geometry in src/shyrak/bookserRig.json.
For the standalone 4K file run node scripts/shyrak-media/prepare-intro.mjs. Vite also assembles it automatically before development and release builds, with SHA-256 verification.
