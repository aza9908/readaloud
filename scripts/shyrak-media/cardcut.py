"""Cut the mascot off a Market card (flat-ish dark brown card): background estimated per pixel by
inpainting the mascot area, alpha from the distance to it, colours decontaminated."""
import cv2, numpy as np, sys
src, x0, y0, x1, y1, out = sys.argv[1], *map(int, sys.argv[2:6]), sys.argv[6]
im = cv2.imread(src)[y0:y1, x0:x1].copy(); f = im.astype(np.float32)
L = f.max(axis=2)
rough = (L > 95).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(rough); big = 1 + np.argmax(st[1:, 4]); body = (lab == big).astype(np.uint8)
ff = body.copy(); mm = np.zeros((body.shape[0]+2, body.shape[1]+2), np.uint8); cv2.floodFill(ff, mm, (0, 0), 1); body |= (ff == 0)
zone = cv2.dilate(body, np.ones((31, 31), np.uint8))
bg = cv2.inpaint(im, zone * 255, 15, cv2.INPAINT_TELEA).astype(np.float32)
bg = cv2.GaussianBlur(bg, (0, 0), 6)
d = np.linalg.norm(f - bg, axis=2)
a = np.clip((d - 14) / 70, 0, 1)
a = np.where(cv2.erode(body, np.ones((5, 5), np.uint8)) > 0, 1, a * cv2.GaussianBlur(cv2.dilate(body, np.ones((17, 17), np.uint8)).astype(np.float32), (0, 0), 4))
a = cv2.GaussianBlur(a.astype(np.float32), (0, 0), .6)
al = np.clip(a, 1e-3, 1)[..., None]
rgb = np.clip((f - bg * (1 - al)) / al, 0, 255); rgb[a < .02] = 0
ys, xs = np.where(a > .03); pad = 6
rgba = np.dstack([rgb, a * 255]).astype(np.uint8)[max(0, ys.min()-pad):ys.max()+pad, max(0, xs.min()-pad):xs.max()+pad]
# square canvas, mascot bottom-centred
h, w = rgba.shape[:2]; S = max(h, w); sq = np.zeros((S, S, 4), np.uint8); sq[S-h:, (S-w)//2:(S-w)//2+w] = rgba
cv2.imwrite(out, sq); print(out, sq.shape)
