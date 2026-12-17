"""Coin medallion re-cut from the owner's screenshot 06 (owner, 2026-12-18: «не видно монет сколько»).
The printed «0» and what lay under it are removed (the count is live text on its own plate in the app); the
lower lip's outline is fitted through the gap from both sides. Real pixels only.
Run: python3 scripts/shyrak-media/coincut.py <out-dir>"""
import sys, cv2, numpy as np
OUT = sys.argv[1] if len(sys.argv) > 1 else "public/shyrak/ui"
s = cv2.imread("/home/claude/readaloud/screens/shyrak-ref/06.png")
X0, Y0, X1, Y1 = 1932, 22, 2122, 200
c = s[Y0:Y1, X0:X1].copy(); f = c.astype(np.float32)
l = .3 * f[..., 2] + .59 * f[..., 1] + .11 * f[..., 0]
a = np.clip((f[..., 2] - f[..., 0] - 6) / 16, 0, 1) * np.clip((l - 22) / 20, 0, 1)
solid = (a > .5).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(solid, connectivity=4)
keep = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
hole = keep.copy(); ff = np.zeros((hole.shape[0] + 2, hole.shape[1] + 2), np.uint8)
cv2.floodFill(hole, ff, (0, 0), 1); keep |= (hole == 0).astype(np.uint8)
alpha = np.where(cv2.erode(keep, np.ones((3, 3), np.uint8)) > 0, 1, a * cv2.dilate(keep, np.ones((3, 3), np.uint8)))
# The «0»: bright cream glyph and its dark shadow, under the lip's centre.
cx = (X1 - X0) / 2
glyph = ((l > 170) & (np.abs(f[..., 2] - f[..., 0]) < 90)).astype(np.uint8)
glyph[:136] = 0; glyph[:, : int(cx - 22)] = 0; glyph[:, int(cx + 22):] = 0
gx = np.nonzero(glyph.any(0))[0]; G0, G1 = gx.min() - 6, gx.max() + 7
print("glyph cols", G0 + X0, G1 + X0)
# Lower outline: last solid row per column, fitted (4th order) on the columns beside the glyph, used inside it.
cols = np.arange(alpha.shape[1]); bottom = np.array([np.nonzero(alpha[:, x] > .5)[0].max() if (alpha[:, x] > .5).any() else 0 for x in cols], float)
side = ((cols > G0 - 40) & (cols < G0)) | ((cols > G1) & (cols < G1 + 40))
p = np.polyfit(cols[side] - cx, bottom[side], 2)
fit = np.polyval(p, cols - cx)
yy, xx = np.mgrid[0:alpha.shape[0], 0:alpha.shape[1]].astype(np.float32)
inside = (xx >= G0) & (xx <= G1) & (yy >= 130)
alpha = np.where(inside, np.clip(fit[None, :] + .5 - yy, 0, 1), alpha)
# Colour inside the gap: inpainted from the lip and the plate around it.
mask = (inside & (yy >= 134)).astype(np.uint8) * 255
mask = cv2.dilate(cv2.bitwise_and(mask, cv2.dilate(glyph * 255, np.ones((9, 9), np.uint8))), np.ones((5, 5), np.uint8))
fixed = cv2.inpaint(c, mask, 6, cv2.INPAINT_TELEA)
rgba = np.dstack([fixed, (np.clip(alpha, 0, 1) * 255).astype(np.uint8)])
cv2.imwrite(f"{OUT}/coin-medallion@2x.webp", rgba, [cv2.IMWRITE_WEBP_QUALITY, 100])
h, w = rgba.shape[:2]
cv2.imwrite(f"{OUT}/coin-medallion.webp", cv2.resize(rgba, (w // 2, h // 2), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, 100])
print("coin", w, h)
