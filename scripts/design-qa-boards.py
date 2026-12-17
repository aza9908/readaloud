"""Side-by-side boards for the design QA: before | after of one screen, labelled.
Usage: python3 scripts/design-qa-boards.py screens/design-qa name1 name2 ...  (names without .png)"""
import sys, os
from PIL import Image, ImageDraw, ImageFont

root, names = sys.argv[1], sys.argv[2:]
os.makedirs(os.path.join(root, "boards"), exist_ok=True)
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 28)
except OSError:
    font = ImageFont.load_default()
for name in names:
    a = Image.open(os.path.join(root, "before", name + ".png")).convert("RGB")
    b = Image.open(os.path.join(root, "after", name + ".png")).convert("RGB")
    h = max(a.height, b.height)
    scale = min(1.0, 1400 / h)
    a = a.resize((int(a.width * scale), int(a.height * scale)))
    b = b.resize((int(b.width * scale), int(b.height * scale)))
    gap, top = 24, 56
    board = Image.new("RGB", (a.width + b.width + gap * 3, max(a.height, b.height) + top + gap), "#1a120c")
    d = ImageDraw.Draw(board)
    d.text((gap, 14), os.environ.get("LEFT", "BEFORE") + " · " + name, fill="#c9bcaa", font=font)
    d.text((a.width + gap * 2, 14), os.environ.get("RIGHT", "AFTER"), fill="#f6d98a", font=font)
    board.paste(a, (gap, top)); board.paste(b, (a.width + gap * 2, top))
    board.save(os.path.join(root, "boards", name + ".png"), optimize=True)
    print("board", name)
