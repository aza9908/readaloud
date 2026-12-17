"""Side-by-side contact sheet of the super-resolution models: for each still, the source (bicubic 4x)
and every model's 4x output, a 100 % crop of the face. usage: sr_sheet.py IN_DIR OUT_ROOT SHEET.jpg MODEL..."""
import sys, os, glob
from PIL import Image, ImageDraw
src, root, sheet, models = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
rows = []
C = 420
for f in sorted(glob.glob(os.path.join(src, "*.png"))):
    name = os.path.basename(f)
    im = Image.open(f).convert("RGB")
    w, h = im.size
    box = (int(w * 4 * .5 - C / 2), int(h * 4 * .55 - C / 2))
    crop = lambda x: x.crop((box[0], box[1], box[0] + C, box[1] + C))
    tiles = [("bicubic", crop(im.resize((w * 4, h * 4), Image.BICUBIC)))]
    for m in models:
        p = os.path.join(root, m, name)
        if os.path.exists(p):
            tiles.append((m, crop(Image.open(p).convert("RGB"))))
    rows.append((name, tiles))
W = (C + 8) * (len(models) + 1) + 8
out = Image.new("RGB", (W, len(rows) * (C + 28) + 8), "white")
d = ImageDraw.Draw(out)
for r, (name, tiles) in enumerate(rows):
    y = r * (C + 28) + 4
    for k, (label, t) in enumerate(tiles):
        x = 8 + k * (C + 8)
        d.text((x, y), f"{name} · {label}", fill="black")
        out.paste(t, (x, y + 18))
out.save(sheet, quality=90)
print(sheet, out.size)
