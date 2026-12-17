"""Text-free plates rebuilt from the owner's screenshot 06: a clean vertical slice of the plate (wood grain
runs horizontally, so it stretches cleanly) between the real end caps. Real pixels only."""
import cv2, numpy as np
src = cv2.imread("/home/claude/readaloud/screens/shyrak-ref/06.png")
OUT = "/home/claude/shyrak-tools/ui"
def key(c, lo=22, hi=48):
    f = c.astype(np.float32)
    a = np.clip((f[..., 2] - f[..., 0] - lo) / (hi - lo), 0, 1) * np.clip((f.max(axis=2) - 45) / 30, 0, 1)
    solid = (a > .5).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(solid)
    keep = np.zeros_like(solid)
    for i in range(1, n):
        if st[i, 4] > 0.03 * solid.size: keep |= (lab == i).astype(np.uint8)
    ff = keep.copy(); mm = np.zeros((keep.shape[0] + 2, keep.shape[1] + 2), np.uint8); cv2.floodFill(ff, mm, (keep.shape[1] - 1, 0), 1); keep |= (ff == 0)
    return np.where(cv2.erode(keep, np.ones((3, 3), np.uint8)) > 0, 1, a * cv2.dilate(keep, np.ones((3, 3), np.uint8)))
def plate(name, y0, y1, left, col, right, width, pad=8, keyleft=False):
    Y0, Y1 = y0 - pad, y1 + pad
    def band(x0, x1, keyed):
        c = src[Y0:Y1, x0:x1].copy()
        a = np.zeros(c.shape[:2], np.float32); a[pad:pad + (y1 - y0)] = 1
        a = cv2.GaussianBlur(a, (0, 0), .8)
        if keyed: a = np.maximum(a * 0, key(c)) * (cv2.GaussianBlur(np.pad(np.ones((y1 - y0 + 8, x1 - x0), np.float32), ((pad - 4, pad - 4), (0, 0))), (0, 0), 2) > .1)
        return c, a
    L = band(*left, keyleft); R = band(*right, True); C = band(*col, False)
    n = width - L[0].shape[1] - R[0].shape[1]
    mid = cv2.resize(C[0], (n, C[0].shape[0]), interpolation=cv2.INTER_LINEAR); ma = cv2.resize(C[1], (n, C[1].shape[0]))
    rgb = np.hstack([L[0], mid, R[0]]); a = np.hstack([L[1], ma, R[1]])
    rgba = np.dstack([rgb, np.clip(a, 0, 1) * 255]).astype(np.uint8)
    cv2.imwrite(f"{OUT}/{name}@2x.webp", rgba, [cv2.IMWRITE_WEBP_QUALITY, 94])
    h, w = rgba.shape[:2]
    cv2.imwrite(f"{OUT}/{name}.webp", cv2.resize(rgba, (w // 2, h // 2), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, 94])
    print(name, w, h, "caps", L[0].shape[1], R[0].shape[1])
plate("rank-ribbon", 91, 205, (232, 240), (508, 520), (520, 595), 360)
plate("xp-plate", 228, 292, (262, 270), (282, 294), (606, 664), 420)
