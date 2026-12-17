Cuts loops from the prototype recordings (see public/shyrak/README.md for the exact ranges):

    python3 -I scripts/shyrak-media/cut.py rec-c-app.mov 20.6 23.5 public/shyrak/scene-forest --fps 60 --fade 0.167 \
      --hide 0,0,820,420 --hide 820,0,1600,300 --hide 2080,0,2940,470 --hide 1500,520,2940,780 --hide 1940,1150,2940,1602
    python3 -I scripts/shyrak-media/cut.py rec-a-intro.mov 3.9 11.9 public/shyrak/intro-1 --height 1290 --hide 2280,0,2940,240 --bottom 160 --fade 0

Needs ffmpeg (libx264, libx265), numpy and opencv. The recordings are not in the repository.

Clean campfire sound (replaces the crackle cut from the recording):

    python3 -I scripts/shyrak-media/fire_synth.py /tmp/fire.wav 24 11
    # normalise to -23 LUFS (measure I with ffmpeg ebur128, apply the gain), then:
    ffmpeg -i /tmp/fire-23.wav -c:a libvorbis -q:a 4 public/shyrak/fire-loop.ogg
    ffmpeg -i /tmp/fire-23.wav -c:a aac -b:a 112k -movflags +faststart public/shyrak/fire-loop.m4a

Bookser's rig (front-facing «Классика», real pixels): crop screenshot 05's first Market card, super-resolve on
Actions (push to assets/bookser-sr: .github/workflows/bookser-sr.yml, sr.py, Real-ESRGAN x4plus, then x2plus for
the 4K masters), then cut the layers:

    python3 -I scripts/shyrak-media/rig_cut.py skin-classic-8x.png /tmp/rig   # the 8x master (x4plus then x2plus); layers at 1280 px
    cp /tmp/rig/*.webp public/shyrak/bookser/rig/ && cp -r /tmp/rig/s public/shyrak/bookser/rig/ && cp /tmp/rig/rig.json src/shyrak/bookserRig.json
