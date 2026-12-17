"""Cut the front-facing «Классика» Bookser (owner's Market picture, screenshot 05, after Real-ESRGAN x4plus)
into the layers of his 2.5D rig. Real pixels only: nothing is drawn except the eyelid, which is filled with
the colour sampled from his own eye ring.

    python3 -I scripts/shyrak-media/rig_cut.py SR_PNG OUT_DIR [--height 1280]

Writes OUT_DIR/{still,body,pupil-l,pupil-r,mouth,spark}.webp and rig.json (geometry in output pixels):
 - still: the whole mascot, matted (first paint, reduced motion, a failed renderer);
 - body: the same with the pupils and the mouth painted out (inpainted from the eye white / skin around);
 - pupil-l/-r, mouth: the cut features, drawn back on top by the renderer (pupils drift, mouth opens);
 - spark: the floating spark beside his head, its light over the card as colour + alpha (drifts up, fades).
Matte: background estimated by inpainting the dark card around him, alpha by unmixing against it with a
foreground colour bled from his interior (keeps the soft glow and wisps, no dark fringe), premultiplied-safe.
"""
import argparse, json, os
import numpy as np, cv2
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("out"); ap.add_argument("--height", type=int, default=1280)
ap.add_argument("--contrast", type=float, default=0.3, help="S-curve strength on value (0 = none)")
ap.add_argument("--saturation", type=float, default=0.22, help="extra saturation for coloured parts")
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
img = cv2.imread(a.src).astype(np.float32)  # BGR, the super-resolved Market card art


def grade(bgr):
    """The owner found him pale: a gentle S-curve on value (0 and 1 stay put, no clipping) and more
    saturation for the already-coloured parts (eye rims, cheeks, flame tips, mouth). The cream body
    (low saturation) keeps its hue; only its shading gains contrast."""
    hsv = cv2.cvtColor(np.clip(bgr, 0, 255).astype(np.uint8), cv2.COLOR_BGR2HSV_FULL).astype(np.float32) / 255
    h, sat, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    v = v + a.contrast * 4 * v * (1 - v) * (v - 0.5)
    ramp = np.clip((sat - 0.18) / 0.25, 0, 1) * (1 - 0.6 * np.clip((sat - 0.62) / 0.3, 0, 1))   # gentler on the red mouth
    sat = np.clip(sat * (1 + a.saturation * ramp), 0, 1)
    out = cv2.cvtColor((np.dstack([h, sat, np.clip(v, 0, 1)]) * 255 + 0.5).astype(np.uint8), cv2.COLOR_HSV2BGR_FULL)
    return out.astype(np.float32)


if a.contrast or a.saturation:
    img = grade(img)
H0, W0 = img.shape[:2]
L = img.max(axis=2)
S = H0 / 1200.0                      # sizes below are tuned on the 4x master (1200 px); scale with the input
K = lambda n: max(1, int(round(n * S)) // 2 * 2 + 1)   # an odd kernel size

# --- background: the dark card, estimated without him -------------------------------------------
fg_guess = (L > 60).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(fg_guess)
body_id = 1 + np.argmax(st[1:, 4])
region = cv2.dilate((lab == body_id).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (K(61), K(61))))
small = cv2.resize(img, (W0 // 8, H0 // 8), interpolation=cv2.INTER_AREA)
smask = cv2.resize(region * 255, (W0 // 8, H0 // 8), interpolation=cv2.INTER_NEAREST)
bg = cv2.inpaint(np.clip(small, 0, 255).astype(np.uint8), smask, 9, cv2.INPAINT_TELEA).astype(np.float32)
bg = cv2.GaussianBlur(cv2.resize(bg, (W0, H0), interpolation=cv2.INTER_CUBIC), (0, 0), 6 * S)

# --- foreground colour: his interior bled outward ------------------------------------------------
core = (L > 200).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(core)
core = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
ff = core.copy(); cv2.floodFill(ff, np.zeros((H0 + 2, W0 + 2), np.uint8), (0, 0), 1)
core = core | (ff == 0).astype(np.uint8)   # eyes, pupils, mouth are inside
inner = cv2.erode(core, np.ones((K(9), K(9)), np.uint8))
# (bled at the 4x-master scale and resized: the colour is smooth, inpainting at full size is slow)
sw, sh = int(W0 / S), int(H0 / S)
fgc = cv2.inpaint(cv2.resize(np.clip(img, 0, 255).astype(np.uint8), (sw, sh), interpolation=cv2.INTER_AREA),
                  cv2.resize((1 - inner) * 255, (sw, sh), interpolation=cv2.INTER_NEAREST), 12, cv2.INPAINT_TELEA)
fgc = cv2.GaussianBlur(cv2.resize(fgc, (W0, H0), interpolation=cv2.INTER_CUBIC).astype(np.float32), (0, 0), 3 * S)

# --- alpha by unmixing c = a F + (1 - a) B -------------------------------------------------------
d = fgc - bg
alpha = np.sum((img - bg) * d, axis=2) / np.maximum(np.sum(d * d, axis=2), 1.0)
alpha = np.clip(alpha, 0, 1)
alpha[inner > 0] = 1
keep = cv2.dilate(core, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (K(81), K(81))))
alpha *= keep
alpha[alpha < 0.02] = 0
alpha = cv2.GaussianBlur(alpha, (0, 0), 0.8 * S)
a3 = np.maximum(alpha, 1e-3)[..., None]
colour = np.clip((img - (1 - a3) * bg) / a3, 0, 255)
colour = np.where(alpha[..., None] > 0.97, img, colour)

# --- the spark beside his head: the brightest small round blob that is not him ------------------
blobs = ((L > 200) & (core == 0)).astype(np.uint8)
n, lab, st, cen = cv2.connectedComponentsWithStats(blobs)
spark, spark_hole = None, np.zeros_like(core)
best = [k for k in range(1, n) if 100 * S * S < st[k][4] < 4000 * S * S and 0.6 < st[k][2] / max(st[k][3], 1) < 1.6]
if best:
    k = max(best, key=lambda k: st[k][4] / (np.pi * (max(st[k][2], st[k][3]) / 2) ** 2))   # the roundest
    cx, cy = cen[k]
    r = int(max(st[k][2], st[k][3]) * 1.8 + 10 * S)
    x0s, y0s = int(cx - r), int(cy - r)
    patch = img[y0s:y0s + 2 * r, x0s:x0s + 2 * r]
    border = np.concatenate([patch[0], patch[-1], patch[:, 0], patch[:, -1]])
    pb = np.median(border, axis=0)[None, None, :]   # the card right around it (bg above includes the spark)
    yy, xx = np.mgrid[-r:r, -r:r]
    fall = np.clip(1 - np.hypot(xx, yy) / r, 0, 1)
    # its light over the dark card (drawn additively by the renderer): real pixels minus the background
    light = np.clip((patch - pb) * fall[..., None], 0, 255)[..., ::-1]
    sa = light.max(axis=2)
    spark = (np.dstack([np.where(sa[..., None] > 0, light * 255 / np.maximum(sa, 1)[..., None], 0), sa]), x0s, y0s, r)
    cv2.circle(spark_hole, (int(cx), int(cy)), r, 1, -1)

# --- features ------------------------------------------------------------------------------------
hsv = cv2.cvtColor(np.clip(img, 0, 255).astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
white = ((L > 215) & (hsv[..., 1] < 45)).astype(np.uint8)
white = cv2.morphologyEx(white, cv2.MORPH_OPEN, np.ones((K(5), K(5)), np.uint8))
n, lab, st, cen = cv2.connectedComponentsWithStats(white)
# the eye whites: tall ovals; the pale lower body is one large wide blob and is skipped
cands = [k for k in range(1, n) if st[k][3] > st[k][2] * 1.1 and st[k][4] < 0.05 * H0 * W0]
order = sorted(cands, key=lambda k: -st[k][4])[:2]
eyes = []
for k in sorted(order, key=lambda k: cen[k][0]):
    m = (lab == k).astype(np.uint8)
    cnt = max(cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
    m = np.zeros_like(m); cv2.fillConvexPoly(m, cv2.convexHull(cnt), 1)   # the white with the pupil in it
    (ex, ey), (ew, eh), ang = cv2.fitEllipse(cnt)
    # the pupil: dark inside the eye
    pm = ((hsv[..., 1] > 110) & (m > 0)).astype(np.uint8)
    pm = cv2.morphologyEx(pm, cv2.MORPH_OPEN, np.ones((K(3), K(3)), np.uint8))
    pn, plab, pst, pcen = cv2.connectedComponentsWithStats(pm)
    pk = 1 + np.argmax(pst[1:, 4])
    eyes.append({"mask": m, "ellipse": (ex, ey, ew, eh, ang), "pupil": (plab == pk).astype(np.uint8), "pc": pcen[pk], "pbox": pst[pk][:4]})

red = ((img[..., 2] - img[..., 1] > 55) & (L < 235) & (inner > 0)).astype(np.uint8)
ylow = max(e["ellipse"][1] + e["ellipse"][3] / 2 for e in eyes)
red[: int(ylow)] = 0
red = cv2.morphologyEx(red, cv2.MORPH_CLOSE, np.ones((K(7), K(7)), np.uint8))
n, lab, st, _ = cv2.connectedComponentsWithStats(red)
mk = 1 + np.argmax(st[1:, 4])
mouth = (lab == mk).astype(np.uint8)
ff = mouth.copy(); cv2.floodFill(ff, np.zeros((H0 + 2, W0 + 2), np.uint8), (0, 0), 1)
mouth = mouth | (ff == 0).astype(np.uint8)   # the teeth band inside
mouth_soft = cv2.GaussianBlur(cv2.dilate(mouth, np.ones((K(9), K(9)), np.uint8)).astype(np.float32), (0, 0), 2.5 * S)

# body without pupils and mouth
body = np.clip(img, 0, 255).astype(np.uint8)
for e in eyes:
    hole = cv2.dilate(e["pupil"], np.ones((K(11), K(11)), np.uint8)) & e["mask"]
    whites = body[(e["mask"] > 0) & (hole == 0) & (L > 225)]
    tone = np.median(whites, axis=0) if len(whites) else np.array([245, 248, 250])
    patch = body.copy(); patch[hole > 0] = tone
    body = np.where(hole[..., None] > 0, cv2.GaussianBlur(patch, (0, 0), 3 * S), body)
    # eyelid colour: the orange ring just above the eye
    ex, ey, ew, eh, _ = e["ellipse"]
    ring = img[int(ey - eh / 2 - eh * .12): int(ey - eh / 2 - eh * .03), int(ex - ew * .2): int(ex + ew * .2)].reshape(-1, 3)
    e["lid"] = np.median(ring, axis=0)[::-1].round().astype(int).tolist()   # RGB
mouth_hole = cv2.dilate(mouth, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (K(31), K(39))))
fill = body.astype(np.float32)
for y in np.where(mouth_hole.any(axis=1))[0]:
    xs_ = np.where(mouth_hole[y])[0]
    l, r = max(xs_.min() - int(3 * S), 0), min(xs_.max() + int(3 * S), W0 - 1)
    t = ((np.arange(l, r + 1) - l) / max(r - l, 1))[:, None]
    fill[y, l:r + 1] = fill[y, l] * (1 - t) + fill[y, r] * t
fill = cv2.GaussianBlur(fill, (0, 0), 6 * S)
body = np.where(mouth_hole[..., None] > 0, fill, body).astype(np.uint8)
body = cv2.GaussianBlur(body, (0, 0), 1.2) * (mouth_hole[..., None] > 0) + body * (mouth_hole[..., None] == 0)
body = body.astype(np.float32)
body = np.where(alpha[..., None] > 0.97, body, colour)

# --- crop, scale, write --------------------------------------------------------------------------
ys, xs = np.where(alpha > 0.02)
pad = int(24 * S)
x0, x1, y0, y1 = max(xs.min() - pad, 0), min(xs.max() + pad, W0), max(ys.min() - pad, 0), min(ys.max() + pad, H0)
s = a.height / (y1 - y0)
W, H = int(round((x1 - x0) * s)) // 2 * 2, a.height


def fit(rgb, al):
    rgba = np.dstack([rgb[y0:y1, x0:x1][..., ::-1], al[y0:y1, x0:x1] * 255]).astype(np.float32)
    # premultiply for resizing, then un-premultiply (no dark halo from transparent pixels)
    pm = rgba.copy(); pm[..., :3] *= pm[..., 3:] / 255
    pm = cv2.resize(pm, (W, H), interpolation=cv2.INTER_AREA)
    out = pm.copy(); out[..., :3] = np.where(pm[..., 3:] > 0, pm[..., :3] * 255 / np.maximum(pm[..., 3:], 1e-3), 0)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")


def save(im, name, q=90):
    im.save(os.path.join(a.out, name + ".webp"), quality=q, method=6, exact=True)


def save_part(im, name):
    """A feature layer, cropped to its pixels; returns its box in rig pixels."""
    l, t, r, b = im.getchannel("A").point(lambda v: 255 if v > 2 else 0).getbbox()
    l, t, r, b = max(l - 2, 0), max(t - 2, 0), min(r + 2, im.width), min(b + 2, im.height)
    save(im.crop((l, t, r, b)), name, 92)
    return {"x": l, "y": t, "w": r - l, "h": b - t}


save(fit(colour, alpha), "still")
save(fit(body, alpha * (1 - spark_hole)), "body")
geo = {"width": W, "height": H, "eyes": [], "spark": None}
for side, e in zip(("l", "r"), eyes):
    pa = cv2.GaussianBlur(cv2.dilate(e["pupil"], np.ones((K(3), K(3)), np.uint8)).astype(np.float32), (0, 0), 1.2 * S)
    pbox = save_part(fit(img, pa), "pupil-" + side)
    ex, ey, ew, eh, ang = e["ellipse"]
    geo["eyes"].append({"cx": round((ex - x0) * s, 1), "cy": round((ey - y0) * s, 1), "rx": round(ew / 2 * s, 1), "ry": round(eh / 2 * s, 1), "angle": round(ang, 1),
                        "pupil": pbox, "lid": e["lid"]})
geo["mouth"] = save_part(fit(img, mouth_soft), "mouth")
if spark:
    rgba, sx, sy, _ = spark
    Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA").resize((int(rgba.shape[1] * s), int(rgba.shape[0] * s)), Image.LANCZOS).save(
        os.path.join(a.out, "spark.webp"), quality=90, method=6)
    geo["spark"] = {"x": round((sx - x0) * s, 1), "y": round((sy - y0) * s, 1), "size": int(rgba.shape[0] * s)}
json.dump(geo, open(os.path.join(a.out, "rig.json"), "w"), indent=1)
print(json.dumps(geo))

# the small rendition (3/8) for avatars: the same layers, premultiplied resize, same geometry
os.makedirs(os.path.join(a.out, "s"), exist_ok=True)
for name in ("still", "body", "pupil-l", "pupil-r", "mouth", "spark"):
    p = os.path.join(a.out, name + ".webp")
    if not os.path.exists(p):
        continue
    im = Image.open(p).convert("RGBA")
    arr = np.asarray(im).astype(np.float32)
    arr[..., :3] *= arr[..., 3:] / 255
    w, h = max(1, round(im.width * 0.375)), max(1, round(im.height * 0.375))
    sm = cv2.resize(arr, (w, h), interpolation=cv2.INTER_AREA)
    sm[..., :3] = np.where(sm[..., 3:] > 0, sm[..., :3] * 255 / np.maximum(sm[..., 3:], 1e-3), 0)
    Image.fromarray(np.clip(sm, 0, 255).astype(np.uint8), "RGBA").save(os.path.join(a.out, "s", name + ".webp"), quality=90, method=6, exact=True)
