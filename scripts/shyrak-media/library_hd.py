"""Delivery sizes of the super-resolved library pictures: OUT/<key>-1600.webp and -2400.webp from the
x4plus master (3840 px), Lanczos down, WebP at QUALITY (text-free painterly art stays crisp at 86).
usage: library_hd.py MASTERS_DIR OUT_DIR [QUALITY]"""
import sys, os, glob
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
q = int(sys.argv[3]) if len(sys.argv) > 3 else 86
os.makedirs(out, exist_ok=True)
for f in sorted(glob.glob(os.path.join(src, "*.png"))):
    key = os.path.basename(f)[:-4]
    im = Image.open(f).convert("RGB")
    for w in (1600, 2400):
        h = round(im.height * w / im.width)
        im.resize((w, h), Image.LANCZOS).save(os.path.join(out, f"{key}-{w}.webp"), quality=q, method=6)
    print(key, flush=True)
