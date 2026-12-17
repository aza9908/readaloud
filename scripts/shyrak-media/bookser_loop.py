"""Bookser's living loop, cut from the forest recording (real pixels, never redrawn).

    python3 -I scripts/shyrak-media/bookser_loop.py rec-c-app.mov OUT_DIR [--t0 20.6] [--span 2.733] [--fps 30]

Per frame (native 2940 px recording, no resizing):
 - the mouse cursor is found by template match and inpainted;
 - the body is keyed by brightness (the forest behind him is dark blue-green), the largest blob is kept
   (bokeh and sparks drop out), the eyes and pupils are filled in;
 - the edge is soft (1.2 px) but its colour is bled outward from the interior, so the cut-out carries no
   dark forest fringe onto light pages; his glow is drawn by CSS (bookser.css), which works on any page;
 - the last --fade frames crossfade into the first (premultiplied), or with --pingpong the clip plays
   forward then back; either way the loop is seamless.
Writes OUT_DIR/f000.png ... (RGBA, tight crop shared by all frames) and OUT_DIR/box.txt.
"""
import argparse, os, subprocess
import numpy as np, cv2

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("out")
ap.add_argument("--t0", type=float, default=20.6); ap.add_argument("--span", type=float, default=2.733)
ap.add_argument("--fps", type=int, default=30); ap.add_argument("--fade", type=int, default=5)
ap.add_argument("--pingpong", action="store_true", help="forward then back (seamless without a crossfade)")
a = ap.parse_args()
X0, Y0, W, H = 540, 650, 610, 720
here = os.path.dirname(os.path.abspath(__file__))
os.makedirs(a.out, exist_ok=True)
n_out = int(round(a.span * a.fps))
cmd = ["ffmpeg", "-v", "error", "-ss", str(a.t0), "-t", str(a.span + (a.fade + 2) / a.fps), "-i", a.src,
       "-vf", f"crop={W}:{H}:{X0}:{Y0},fps={a.fps}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
raw = subprocess.run(cmd, capture_output=True, check=True).stdout
frames = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)[: n_out + a.fade]
cur = cv2.imread(os.path.join(here, "cursor.png")); cm = cv2.imread(os.path.join(here, "cursor_mask.png"), 0)


def matte(f):
    f = f.copy()
    res = cv2.matchTemplate(f, cur, cv2.TM_SQDIFF, mask=cm); mn, _, loc, _ = cv2.minMaxLoc(res)
    if mn / (cm > 0).sum() < 900:
        m = np.zeros(f.shape[:2], np.uint8); x, y = loc
        m[y:y + cm.shape[0], x:x + cm.shape[1]] = cv2.dilate(cm, np.ones((5, 5), np.uint8))
        f = cv2.inpaint(f, m, 6, cv2.INPAINT_TELEA)
    c = f.astype(np.float32)
    L = c.max(axis=2)
    core = (L > 150).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(core)
    body = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
    ff = body.copy(); mm = np.zeros((H + 2, W + 2), np.uint8); cv2.floodFill(ff, mm, (0, 0), 1)
    body = body | (ff == 0).astype(np.uint8)
    body = cv2.morphologyEx(body, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    # the campfire under him joins the blob as a thin stem: cut below the last row of the round body
    widths = body.sum(axis=1)
    bottom = int(np.where(widths >= 0.35 * widths.max())[0].max()) + 3
    body[bottom:] = 0
    # soft fall-off from the body into the dimmer flame edge (warm and bright only), within 8 px
    near = cv2.dilate(body, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)))
    warm = np.clip((c[..., 2] - c[..., 0] - 10) / 60, 0, 1)
    edge = np.clip((L - 105) / 45, 0, 1) * warm * near
    edge[bottom + 4:] = 0
    alpha = np.maximum(body.astype(np.float32), edge)
    alpha = cv2.GaussianBlur(alpha, (0, 0), 1.2)
    # his base melts into the campfire light: fade the last 30 px instead of a flat cut
    rows = np.arange(H, dtype=np.float32)[:, None]
    alpha *= np.clip((bottom + 4 - rows) / 30.0, 0, 1) ** 0.8
    alpha[alpha < 0.03] = 0
    # bleed interior colour outward over everything that is not solid body
    inner = cv2.erode(body, np.ones((5, 5), np.uint8))
    bled = cv2.inpaint(f, (1 - inner).astype(np.uint8) * 255, 4, cv2.INPAINT_TELEA).astype(np.float32)
    solid = cv2.erode(body, np.ones((3, 3), np.uint8)).astype(np.float32)[..., None]
    # outside the solid body: the source hue lifted to the interior brightness (a dim edge pixel is
    # flame light mixed with dark forest), half-and-half with the bled interior colour
    lifted = np.clip(c * (235.0 / np.maximum(L, 1.0))[..., None], 0, 255)
    rgb = solid * c + (1 - solid) * (0.5 * lifted + 0.5 * bled)
    rgb = np.where(alpha[..., None] > 0, rgb, 0)
    return np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.float32)


rgba = [matte(f) for f in frames]
if a.pingpong:
    a.fade = 0
    rgba = rgba[:n_out]
    rgba = rgba + rgba[-2:0:-1]
    n_out = len(rgba)
# seamless: the tail frames fade into the head (premultiplied alpha)
for k in range(a.fade):
    t = (k + 1) / (a.fade + 1)
    A, B = rgba[n_out + k], rgba[k]
    pa, pb = A[..., :3] * A[..., 3:] / 255, B[..., :3] * B[..., 3:] / 255
    al = A[..., 3:] * (1 - t) + B[..., 3:] * t
    pm = pa * (1 - t) + pb * t
    rgba[k] = np.dstack([np.where(al > 0, pm * 255 / np.maximum(al, 1e-3), 0), al])
rgba = rgba[:n_out]
ys, xs = np.where(np.max([r[..., 3] for r in rgba], axis=0) > 0)
pad = 6
x0, x1, y0, y1 = max(xs.min() - pad, 0), min(xs.max() + pad, W), max(ys.min() - pad, 0), min(ys.max() + pad, H)
# even sizes for the video encoders
x1 -= (x1 - x0) % 2; y1 -= (y1 - y0) % 2
for i, r in enumerate(rgba):
    cv2.imwrite(f"{a.out}/f{i:03d}.png", r[y0:y1, x0:x1].astype(np.uint8))
open(f"{a.out}/box.txt", "w").write(f"{x1 - x0} {y1 - y0}\n")
print(len(rgba), "frames", x1 - x0, "x", y1 - y0)
