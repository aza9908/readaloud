"""Real-pixel cut-out of Bookser from the forest recording: luminance key, largest blob, soft glow edge,
colour decontaminated against the dark forest. Writes RGBA PNG frames."""
import subprocess, sys, os, numpy as np, cv2
src, t0, t1, out = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
X0, Y0, W, H = 570, 680, 550, 670
os.makedirs(out, exist_ok=True)
cmd = ["ffmpeg", "-v", "error", "-ss", str(t0), "-t", str(t1 - t0), "-i", src, "-vf", f"crop={W}:{H}:{X0}:{Y0},fps=30", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
raw = subprocess.run(cmd, capture_output=True, check=True).stdout
fr = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)
cur = cv2.imread(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cursor.png")); cm = cv2.imread(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cursor_mask.png"), 0)
for i, f in enumerate(fr):
    f = f.copy()
    res = cv2.matchTemplate(f, cur, cv2.TM_SQDIFF, mask=cm); mn, _, loc, _ = cv2.minMaxLoc(res)
    if mn / (cm > 0).sum() < 900:
        m = np.zeros(f.shape[:2], np.uint8); x, y = loc; m[y:y+cm.shape[0], x:x+cm.shape[1]] = cv2.dilate(cm, np.ones((5,5),np.uint8)); f = cv2.inpaint(f, m, 6, cv2.INPAINT_TELEA)
    c = f.astype(np.float32)
    L = c.max(axis=2)
    # warm/bright: the mascot; the forest is dark blue-green
    warm = (c[..., 2] - c[..., 0])  # R - B
    a = np.clip((L - 95) / 85, 0, 1) ** 1.6
    core = (L > 150).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(core)
    big = 1 + np.argmax(st[1:, 4]); body = (lab == big).astype(np.uint8)
    # fill holes (eyes' pupils, mouth)
    ff = body.copy(); mm = np.zeros((H+2, W+2), np.uint8); cv2.floodFill(ff, mm, (0, 0), 1); body = body | (ff == 0)
    region = cv2.GaussianBlur(cv2.dilate(body, np.ones((19, 19), np.uint8)).astype(np.float32), (0, 0), 4)
    a = np.where(body > 0, 1.0, a * region)
    # the body edge itself: soften by 1.5 px so it is not jagged
    a = cv2.GaussianBlur(np.clip(a, 0, 1).astype(np.float32), (0, 0), 1.0)
    bg = np.array([38, 30, 18], np.float32)  # BGR of the dark forest behind him
    al = np.clip(a, 1e-3, 1)[..., None]
    rgb = np.clip((c - bg * (1 - al)) / al, 0, 255)
    rgb = np.where(a[..., None] < 0.02, 0, rgb)
    cv2.imwrite(f"{out}/f{i:03d}.png", np.dstack([rgb, a * 255]).astype(np.uint8))
print(len(fr))
