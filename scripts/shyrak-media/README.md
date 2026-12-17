Cuts loops from the prototype recordings (see public/shyrak/README.md for the exact ranges):

    python3 -I scripts/shyrak-media/cut.py rec-c-app.mov 20.6 23.5 public/shyrak/scene-forest --fps 60 --fade 0.167 \
      --hide 0,0,820,420 --hide 820,0,1600,300 --hide 2080,0,2940,470 --hide 1500,520,2940,780 --hide 1940,1150,2940,1602
    python3 -I scripts/shyrak-media/cut.py rec-a-intro.mov 3.9 11.9 public/shyrak/intro-1 --height 1290 --hide 2280,0,2940,240 --bottom 160 --fade 0

Needs ffmpeg (libx264, libx265), numpy and opencv. The recordings are not in the repository.
