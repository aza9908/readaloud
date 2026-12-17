"""Cut a seamless muted loop from a screen recording of the prototype (native 2940 px source).

usage: python3 -I cut.py SRC START END OUT_BASE [--hide x0,y0,x1,y1]... [--height H] [--bottom PX] [--fade S] [--fps N]
 - crops the browser chrome (content starts at y=310 in the 2940x1912 recordings) and, with --height,
   the burnt-in subtitle rows at the bottom,
 - finds and inpaints the mouse cursor in every frame (template match at native resolution),
 - --hide boxes (content px) are blurred and darkened, so the burnt-in HUD and texts vanish under ours,
 - --bottom: a dark gradient over that many source rows at the bottom,
 - crossfades the last --fade seconds into the start (seamless loop),
 - writes OUT-hq.mp4 (H.264 High, 1920 px, CRF 18), OUT-hq-hevc.mp4 (HEVC hvc1, 1920 px, CRF 21),
   OUT-lite.mp4 (H.264, 1280 px, CRF 22) and OUT.webp (poster, 1920 px). Never upscales.
"""
import subprocess, argparse, os, tempfile
import numpy as np, cv2

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("start", type=float); ap.add_argument("end", type=float); ap.add_argument("out")
ap.add_argument("--hide", action="append", default=[]); ap.add_argument("--bottom", type=int, default=0)
ap.add_argument("--fade", type=float, default=0.6); ap.add_argument("--width", type=int, default=1920)
ap.add_argument("--fps", type=int, default=30); ap.add_argument("--top", type=int, default=310)
ap.add_argument("--height", type=int, default=0)
a = ap.parse_args()

W, H = 2940, (a.height or 1912 - a.top)
w = min(a.width, W); h = round(H * w / W / 2) * 2
cmd = ["ffmpeg", "-v", "error", "-ss", str(a.start), "-t", str(a.end - a.start), "-i", a.src,
       "-vf", f"crop={W}:{H}:0:{a.top},fps={a.fps}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)
tpl = cv2.imread(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cursor.png"))
tmask = cv2.imread(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cursor_mask.png"), 0)
th, tw = tpl.shape[:2]

mask = None
if a.hide:
    m = np.ones((H, W), np.float32)
    for box in a.hide:
        x0, y0, x1, y1 = map(int, box.split(","))
        m[max(0, y0):y1, max(0, x0):x1] = 0
    mask = cv2.resize(cv2.GaussianBlur(cv2.resize(m, (W // 4, H // 4)), (0, 0), 6), (w, h))[..., None]
ramp = None
if a.bottom:
    ramp = np.ones((h, 1, 1), np.float32)
    nb = round(a.bottom * h / H)
    ramp[h - nb:, 0, 0] = np.linspace(1, 0.06, nb) ** 1.5

tmp = tempfile.mkdtemp()
raw = os.path.join(tmp, "frames.raw")
n = removed = 0
size = W * H * 3
with open(raw, "wb") as sink:
    while True:
        buf = proc.stdout.read(size)
        if len(buf) < size: break
        f = np.frombuffer(buf, np.uint8).reshape(H, W, 3).copy()
        res = cv2.matchTemplate(f, tpl, cv2.TM_SQDIFF, mask=tmask)
        mn, _, loc, _ = cv2.minMaxLoc(res)
        if mn / (tmask > 0).sum() < 900:
            x, y = loc
            x2, y2 = max(0, x - 8), max(0, y - 8)
            patch = f[y2:y + th + 8, x2:x + tw + 8]
            pm = np.zeros(patch.shape[:2], np.uint8)
            pm[y - y2:y - y2 + th, x - x2:x - x2 + tw] = cv2.dilate(tmask, np.ones((5, 5), np.uint8))
            f[y2:y + th + 8, x2:x + tw + 8] = cv2.inpaint(patch, pm, 6, cv2.INPAINT_TELEA)
            removed += 1
        sm = cv2.resize(f, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32)
        if mask is not None:
            blur = cv2.resize(cv2.GaussianBlur(cv2.resize(sm, (w // 8, h // 8)), (0, 0), 3), (w, h)) * 0.45
            sm = sm * mask + blur * (1 - mask)
        if ramp is not None:
            sm = sm * ramp
        sink.write(np.clip(sm, 0, 255).astype(np.uint8).tobytes())
        n += 1
print("frames", n, "cursor removed in", removed)

frames = np.memmap(raw, np.uint8, "r", shape=(n, h, w, 3))
k = int(a.fade * a.fps)
loop = os.path.join(tmp, "loop.raw")
with open(loop, "wb") as sink:
    if k and n > 2 * k:
        for i in range(k):
            t = i / (k - 1)
            sink.write((frames[n - k + i].astype(np.float32) * (1 - t) + frames[i].astype(np.float32) * t).astype(np.uint8).tobytes())
        for i in range(k, n - k): sink.write(frames[i].tobytes())
    else:
        for i in range(n): sink.write(frames[i].tobytes())
cv2.imwrite(a.out + ".webp", np.array(frames[k if n > 2 * k else 0]), [cv2.IMWRITE_WEBP_QUALITY, 90])
del frames

inp = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", str(a.fps), "-i", loop]
common = ["-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an"]
subprocess.run(inp + ["-c:v", "libx264", "-profile:v", "high", "-crf", "18", "-preset", "slow", *common, a.out + "-hq.mp4"], check=True)
subprocess.run(inp + ["-c:v", "libx265", "-crf", "21", "-preset", "medium", "-tag:v", "hvc1", "-x265-params", "log-level=error", *common, a.out + "-hq-hevc.mp4"], check=True)
subprocess.run(inp + ["-vf", "scale=1280:-2:flags=lanczos", "-c:v", "libx264", "-profile:v", "high", "-crf", "22", "-preset", "slow", *common, a.out + "-lite.mp4"], check=True)
os.remove(raw); os.remove(loop); os.rmdir(tmp)
print({e: os.path.getsize(a.out + e) for e in ("-hq.mp4", "-hq-hevc.mp4", "-lite.mp4", ".webp")})
