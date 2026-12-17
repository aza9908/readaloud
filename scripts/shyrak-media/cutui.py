"""Cut HUD art from the owner's screenshot (real pixels): warm-vs-blue key or a circle mask; text that the
app draws live is inpainted away (th>0: bright text, th<0: dark text)."""
import cv2, numpy as np, sys, json
src = cv2.imread(sys.argv[1]); out = sys.argv[2]
def save(name, rgba):
    cv2.imwrite(f"{out}/{name}@2x.webp", rgba, [cv2.IMWRITE_WEBP_QUALITY, 94])
    h, w = rgba.shape[:2]
    cv2.imwrite(f"{out}/{name}.webp", cv2.resize(rgba, (w // 2, h // 2), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, 94])
    print(name, w, h)
def inpaint_text(c, boxes, th=185):
    m = np.zeros(c.shape[:2], np.uint8)
    for x0, y0, x1, y1 in boxes:
        g = c[y0:y1, x0:x1].max(axis=2)
        m[y0:y1, x0:x1] = ((g < -th) if th < 0 else (g > th)).astype(np.uint8) * 255
    m = cv2.dilate(m, np.ones((7, 7), np.uint8))
    return cv2.inpaint(c, m, 9, cv2.INPAINT_TELEA) if m.any() else c
def warm(name, box, text=(), lo=8, hi=45, th=185):
    x0, y0, x1, y1 = box; c = src[y0:y1, x0:x1].copy()
    c = inpaint_text(c, [(a - x0, b - y0, cc - x0, d - y0) for a, b, cc, d in text], th)
    f = c.astype(np.float32); key = f[..., 2] - f[..., 0]
    a = np.clip((key - lo) / (hi - lo), 0, 1)
    solid = (a > .5).astype(np.uint8)
    ff = solid.copy(); mm = np.zeros((solid.shape[0] + 2, solid.shape[1] + 2), np.uint8); cv2.floodFill(ff, mm, (0, 0), 1)
    solid = solid | (ff == 0)
    n, lab, st, _ = cv2.connectedComponentsWithStats(solid)
    keep = np.zeros_like(solid)
    for i in range(1, n):
        if st[i, 4] > 0.02 * solid.size: keep |= (lab == i).astype(np.uint8)
    a = np.where(cv2.erode(keep, np.ones((3, 3), np.uint8)) > 0, 1, a * cv2.dilate(keep, np.ones((5, 5), np.uint8)))
    a = cv2.GaussianBlur(a.astype(np.float32), (0, 0), .7)
    save(name, np.dstack([c, a * 255]).astype(np.uint8))
def circle(name, cx, cy, r, text=(), feather=2.0, th=185):
    o = r + 4; c = src[cy - o:cy + o, cx - o:cx + o].copy()
    c = inpaint_text(c, [(a - (cx - o), b - (cy - o), cc - (cx - o), d - (cy - o)) for a, b, cc, d in text], th)
    yy, xx = np.mgrid[0:c.shape[0], 0:c.shape[1]]; d = np.hypot(xx - o, yy - o)
    a = np.clip((r - d) / feather + .5, 0, 1)
    save(name, np.dstack([c, a * 255]).astype(np.uint8))
for e in json.load(open(sys.argv[3])):
    (warm if e.pop("kind") == "warm" else circle)(**e)
