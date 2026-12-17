"""Level badge and XP plate re-cut from the owner's screenshot 06 (owner, 2026-12-18: «всё съехало»).

One fixed coordinate system: 1 unit = 1 pixel of screenshot 06 (the @2x size). The pieces keep their place in
it, so the CSS (src/shyrak/hud.css) can lay them out with one --u and they always meet:
  level-emblem   star + XP hex, number removed (fitted surface, no smear), cut on its own silhouette
                 (polar outline from the clean upper-left half, mirrored where the ribbon, flame and hex hid it)
  ribbon-mid     12-px slice of the rank ribbon's clean wood (stretches); ribbon-end its arrow end
  plate-start    the XP plate's left end with its chamfer under the hex; plate-mid / plate-end as the ribbon
Real pixels only. Run: python3 scripts/shyrak-media/hudbadge.py <out-dir>
"""
import sys, json, cv2, numpy as np
SRC = "/home/claude/readaloud/screens/shyrak-ref/06.png"
OUT = sys.argv[1] if len(sys.argv) > 1 else "public/shyrak/ui"
s = cv2.imread(SRC).astype(np.float32)
H, W = s.shape[:2]
B, G, R_ = s[..., 0], s[..., 1], s[..., 2]
lum = .3 * R_ + .59 * G + .11 * B
fg = ((R_ - B) > 8) & (lum > 24)
CX, CY = 144.5, 160.0
SS = 4  # supersampling for anti-aliased edges

def ray(deg):
    t = np.radians(deg); last = 0; miss = 0
    for rr in np.arange(50, 140, .25):
        x = CX + rr * np.cos(t); y = CY - rr * np.sin(t)
        if fg[int(round(y)), int(round(x))]: last = rr; miss = 0
        else:
            miss += 1
            if miss > 6: break
    return last
def norm(d): return (d + 180) % 360 - 180
def radius(deg):
    d = norm(deg)
    if -40 < d < 40: return ray(180 - d)                 # right: the left spike, mirrored
    if -72 <= d <= -40: return ray(-d) + 1                # lower right (under the hex): the upper right, mirrored
    if -132 <= d <= -108: return ray(-d) + 1              # lower left (tree behind): the upper left, mirrored
    return ray(d)
angles = np.arange(0, 360, .25)
rad = np.array([radius(a) for a in angles])
# A light smoothing of the outline (the key steps in half pixels), keeping the spike tips.
rad = np.maximum(rad, np.convolve(np.r_[rad[-2:], rad, rad[:2]], np.ones(5) / 5, "valid"))

def poly_mask(points, box):
    x0, y0, x1, y1 = box
    m = np.zeros(((y1 - y0) * SS, (x1 - x0) * SS), np.uint8)
    pts = np.array([[(x - x0) * SS, (y - y0) * SS] for x, y in points], np.int32)
    cv2.fillPoly(m, [pts], 255, lineType=cv2.LINE_AA)
    return cv2.resize(m, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA).astype(np.float32) / 255

# ── Emblem: star + XP hex ────────────────────────────────────────────────────
EB = (6, 28, 276, 300)  # box in screenshot pixels
x0, y0, x1, y1 = EB
star_pts = [(CX + r * np.cos(np.radians(a)), CY - r * np.sin(np.radians(a))) for a, r in zip(angles, rad)]
star_a = poly_mask(star_pts, EB)
HEX_C, HEX_R = (217.2, 237.6), 40.6
hex_pts = [(HEX_C[0] + HEX_R * np.cos(np.radians(90 + 60 * k)), HEX_C[1] - HEX_R * np.sin(np.radians(90 + 60 * k))) for k in range(6)]
hex_a = poly_mask(hex_pts, EB)
alpha = np.maximum(star_a, hex_a)
rgb = s[y0:y1, x0:x1].copy()
yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
ang = np.degrees(np.arctan2(-(yy - CY), xx - CX)); rr = np.hypot(xx - CX, yy - CY)
# Right spike: the ribbon and the rank's flame lie on it in the screenshot, so take the left spike mirrored.
mirror = s[np.clip(yy.astype(int), 0, H - 1), np.clip((2 * CX - xx).round().astype(int), 0, W - 1)]
wa = np.clip((25 - np.abs(ang - (-8))) / 6, 0, 1) * np.clip((rr - 74) / 5, 0, 1)   # angles -40..24, from the ring out
wa *= (1 - hex_a)
rgb = rgb * (1 - wa[..., None]) + mirror * wa[..., None]
# The number «1»: white digit + its dark-red drop shadow, replaced by a surface fitted to the disc around it.
loc = (slice(0, None), slice(0, None))
white = ((lum[y0:y1, x0:x1] > 185) & (np.abs(R_ - B)[y0:y1, x0:x1] < 70) & (rr < 66)).astype(np.uint8)
shadow = np.zeros_like(white)
for dx in range(-5, 1):
    for dy in range(0, 8): shadow |= np.roll(np.roll(white, dy, 0), dx, 1)
hole = cv2.dilate(white | shadow, np.ones((7, 7), np.uint8)) & (rr < 66).astype(np.uint8)
ring = cv2.dilate(hole, np.ones((31, 31), np.uint8)) & (1 - hole) & (rr < 64).astype(np.uint8)
ys_, xs_ = np.nonzero(ring)
def basis(x, y):
    x = (x - CX) / 60; y = (y - CY) / 60
    return np.stack([np.ones_like(x), x, y, x * x, x * y, y * y, x ** 3, x * x * y, x * y * y, y ** 3], -1)
A = basis(xs_ + x0, ys_ + y0)
hy, hx = np.nonzero(hole)
fill = np.zeros((len(hy), 3), np.float32)
for c in range(3):
    coef, *_ = np.linalg.lstsq(A, rgb[ys_, xs_, c], rcond=None)
    fill[:, c] = basis(hx + x0, hy + y0) @ coef
rng = np.random.default_rng(7)
grain = cv2.GaussianBlur(rng.normal(0, 2.2, hole.shape).astype(np.float32), (0, 0), .8)
patched = rgb.copy(); patched[hy, hx] = fill + grain[hy, hx, None]
soft = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 1.6); soft = np.maximum(soft, hole)
rgb = rgb * (1 - soft[..., None]) + patched * soft[..., None]

def save(name, rgb, a):
    rgba = np.dstack([np.clip(rgb, 0, 255), np.clip(a, 0, 1) * 255]).astype(np.uint8)
    # Premultiply-safe edges: colour of fully transparent pixels from their neighbours (no dark fringe when scaled).
    m = (rgba[..., 3] > 0).astype(np.uint8)
    if m.any() and (m == 0).any():
        filled = cv2.inpaint(rgba[..., :3], 1 - m, 3, cv2.INPAINT_TELEA)
        rgba[..., :3] = np.where(m[..., None] > 0, rgba[..., :3], filled)
    cv2.imwrite(f"{OUT}/{name}@2x.webp", rgba, [cv2.IMWRITE_WEBP_QUALITY, 100])
    h, w = rgba.shape[:2]
    small = cv2.resize(rgba, ((w + 1) // 2, (h + 1) // 2), interpolation=cv2.INTER_AREA)
    cv2.imwrite(f"{OUT}/{name}.webp", small, [cv2.IMWRITE_WEBP_QUALITY, 100])
    return {"w": w, "h": h}

meta = {"unit": "pixels of screenshot 06 (@2x)"}
meta["emblem"] = {"x": x0, "y": y0, **save("level-emblem", rgb, alpha), "disc": [CX, CY, 66], "hex": [*HEX_C, HEX_R]}

# ── Ribbon and plate: per-row edge profile from a clean column, cut columns from the screenshot ─────────
def profile(xs, top, bottom):
    col = np.stack([fg[top:bottom, x] for x in xs], 1).astype(np.float32).mean(1)
    # The edge rows: soft (anti-aliased) from the screenshot's own luminance against the background.
    return col
def band(x0, x1, top, bottom, prof_x):
    rgb = s[top:bottom, x0:x1].copy()
    l = lum[top:bottom, prof_x[0]:prof_x[1]].mean(1)
    inside = profile(range(*prof_x), top, bottom) > .5
    a = inside.astype(np.float32)
    # Soften the first and last row by their brightness relative to the next inside row.
    idx = np.nonzero(inside)[0]
    a = cv2.GaussianBlur(a[:, None], (1, 0), .5).ravel() if False else a
    return rgb, np.repeat(a[:, None], x1 - x0, 1), idx[0] + top, idx[-1] + top + 1

RT, RB = 88, 212   # ribbon rows (with background margin for the edge)
rib_mid, rib_ma, rt, rb = band(512, 524, RT, RB, (512, 524))
meta["ribbon"] = {"top": rt, "bottom": rb}
# Ribbon end: from the clean wood to the arrow tip, alpha from the key (background is the dark forest there).
def outline(points, x0, x1, top, bottom, grow=1.5):
    m = poly_mask(points, (x0, top, x1, bottom))
    return np.clip(cv2.GaussianBlur(m, (0, 0), .6) * 1.0 + cv2.dilate(m, np.ones((3, 3), np.float32)) * 0, 0, 1) if grow else m
def match(end_rgb, end_a, mid_rgb, cols=24):
    # The wood darkens towards the arrow: bring the end's first columns to the slice's tone, fading out.
    d = mid_rgb[:, -3:].mean(1) - end_rgb[:, :3].mean(1)
    ramp = np.clip(1 - np.arange(end_rgb.shape[1]) / cols, 0, 1)
    return end_rgb + d[:, None, :] * ramp[None, :, None] * (end_a[:, :1, None] > .5)
def keyed(x0, x1, top, bottom, rows):
    c = s[top:bottom, x0:x1]
    f = c.astype(np.float32); l = .3 * f[..., 2] + .59 * f[..., 1] + .11 * f[..., 0]
    warm = f[..., 2] - f[..., 0]
    a = np.clip((warm - 4) / 14, 0, 1) * np.clip((l - 20) / 18, 0, 1) * np.clip((f[..., 2] - f[..., 1] + 2) / 6, 0, 1)  # no green forest specks
    solid = (a > .5).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(solid, connectivity=4)
    keep = np.zeros_like(solid)
    if n > 1: keep = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
    hole = keep.copy(); ff = np.zeros((hole.shape[0] + 2, hole.shape[1] + 2), np.uint8)
    cv2.floodFill(hole, ff, (hole.shape[1] - 1, 0), 1); keep = keep | (hole == 0).astype(np.uint8)
    core = cv2.erode(keep, np.ones((3, 3), np.uint8))
    a = np.where(core > 0, 1, a * cv2.dilate(keep, np.ones((3, 3), np.uint8)))
    a[:, :] *= rows[:, None] if rows is not None else 1
    return c.copy(), a
rows_r = np.zeros(RB - RT, np.float32); rows_r[rt - RT - 0: rb - RT] = 1
end_rgb, end_a = keyed(524, 604, RT, RB, None)
end_a *= outline([(520, 90), (531, 91.5), (542, 96), (560, 106), (589.5, 149.5), (572, 174.5), (552, 192.5), (532, 205.5), (520, 211.5)], 524, 604, RT, RB)
end_a[:, :3] = rib_ma[:, :3]   # first columns continue the slice exactly
end_rgb = match(end_rgb, end_a, rib_mid)
meta["ribbon"].update({"mid": save("ribbon-mid", rib_mid, rib_ma), "end": save("ribbon-end", end_rgb, end_a), "x_mid": 512, "x_end": 524, "rows": [RT, RB]})

PT, PB = 216, 306
pl_mid, pl_ma, pt, pb = band(300, 312, PT, PB, (556, 568))
meta["plate"] = {"top": pt, "bottom": pb}
# Plate start: from under the hex to the clean wood, cut on the chamfer that follows the hex's lower-left edge.
SX0, SX1 = 180, 300
st_rgb = s[PT:PB, SX0:SX1].copy()
yy, xx = np.mgrid[PT:PB, SX0:SX1].astype(np.float32)
k = (282.5 - 259.5) / (218.5 - 181.5)
cham = np.clip((259.5 + k * (xx - 181.5) + .5) - yy, 0, 1)          # above the chamfer line
st_a = np.repeat(pl_ma[:, :1], SX1 - SX0, 1) * np.clip(xx - SX0 + .5, 0, 1) * np.maximum(cham, (xx > 236).astype(np.float32))
# Below the plate the screenshot has a tree trunk: keep only the plate's own rows.
meta["plate"].update({"start": save("plate-start", st_rgb, st_a), "mid": save("plate-mid", pl_mid, pl_ma),
                      "x_start": SX0, "x_mid": 300})
pe_rgb, pe_a = keyed(610, 672, PT, PB, None)
pe_a[:, :4] = pl_ma[:, :4]
pe_rgb = match(pe_rgb, pe_a, pl_mid)
meta["plate"].update({"end": save("plate-end", pe_rgb, pe_a), "x_end": 610, "rows": [PT, PB]})
print(json.dumps(meta, indent=1, default=float))
