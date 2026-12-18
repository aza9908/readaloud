"""Offline render of the owned campfire recording. No runtime GPU or JS added."""

import argparse
import itertools
import math
import os
import pathlib as pl
import subprocess as sp
import sys

import cv2 as cv
import numpy as np

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "source", type=pl.Path, help="Directory with the original 82-frame recordings"
)
parser.add_argument(
    "output", type=pl.Path, help="Separate directory for the finished movie"
)
parser.add_argument("size", choices=["720", "1080", "2160-hevc"])
parser.add_argument(
    "--preview", action="store_true", help="Render a contact sheet only"
)
args = parser.parse_args()
ff = os.environ.get("FFMPEG", "ffmpeg")
org = args.source
out = args.output
if out.resolve() == org.resolve():
    parser.error("Keep the source recordings intact. Choose another output directory.")
out.mkdir(parents=True, exist_ok=True)
size = args.size
w, h = {"720": (1280, 698), "1080": (1920, 1046), "2160-hevc": (3840, 2092)}[size]
src = org / ("scene-forest-" + size + ".mp4")
S = w / 1920
fmt = "yuv420p10le" if S == 2 else "yuv420p"
clip = lambda t: np.clip(t, 0.0, 1.0)


def ease(t):
    t = clip(t)
    return t * t * (3 - 2 * t)


def select_movie(src):
    # The prototype captures most moving frames more than once. Pick settled poses.
    vf = "select='eq(n,0)+eq(mod(n-8,5),0)*gte(n,8)'"
    proc = sp.Popen(
        [
            ff,
            "-v",
            "error",
            "-i",
            str(src),
            "-vf",
            vf,
            "-vsync",
            "0",
            "-pix_fmt",
            fmt,
            "-f",
            "rawvideo",
            "-",
        ],
        stdout=sp.PIPE,
    )
    nb = w * h * 3 // 2 * (2 if S == 2 else 1)
    planes = []
    while True:
        data = proc.stdout.read(nb)
        if not data:
            break
        y, u, v = np.split(
            np.frombuffer(data, np.uint16 if S == 2 else np.uint8),
            [w * h, w * h * 5 // 4],
        )
        planes.append(
            [y.reshape(h, w), u.reshape(h // 2, w // 2), v.reshape(h // 2, w // 2)]
        )
    assert proc.wait() == 0 and len(planes) == 16, len(planes)
    return planes


cv.setNumThreads(3)
frames = select_movie(src)
# Reference grid in pixels of the 1920 rendition.
X0, Y0, D = 294, 174, 540
unit = 4 if S == 2 else 1


def area(i):
    sc = S if i == 0 else S / 2
    x0, y0, d = [round(a * sc) for a in [X0, Y0, D]]
    y, x = np.mgrid[:d, :d].astype("f")
    x = x / sc + X0
    y = y / sc + Y0
    return np.s_[y0 : y0 + d, x0 : x0 + d], sc, x, y


grids = [area(0), area(1), area(2)]


# One of the original eyes, its eye ring and its warm feathered cheek.
def texture(i):
    section, sc, x, y = grids[i]
    raw = frames[0][i][section].astype("f") / unit
    dx = x - 562.8 + 0.17 * (y - 534.0)
    eye = ((dx / 9.6) ** 2 + ((y - 534) / 15.3) ** 2) < 1.0
    tex = cv.inpaint(
        np.uint8(raw), np.uint8(eye) * 255, max(2, int(3 * sc)), cv.INPAINT_NS
    ).astype("f")
    return tex


textures = list(map(texture, range(3)))


def clean(key, i):
    section, sc, x, y = grids[i]
    p = key[i][section].astype("f") / unit
    bright = key[0][grids[0][0]].astype("f") / unit
    if i:
        bright = cv.resize(
            bright, (p.shape[1], p.shape[0]), interpolation=cv.INTER_AREA
        )
    # Reconstruct just the inside of the flame. Keep the highlights on its silhouette.
    r = ((x - 581) / 124) ** 4 + ((y - 526) / 82) ** 4
    a = ease((1.52 - r) / 0.88) * ease((bright - 93) / 56)
    a = np.maximum(
        a, ease((1.44 - r) / 0.83) * ease((x - 482) / 18) * ease((690 - x) / 14)
    )
    a = np.maximum(
        a,
        ease((x - 470) / 25)
        * ease((y - 427) / 25)
        * ease((615 - y) / 20)
        * ease((692 - x) / 9)
        * ease((bright - 148) / 36),
    )
    # The orange pupils are darker than the rim.
    a = np.maximum(
        a,
        ease((x - 507) / 12)
        * ease((y - 485) / 21)
        * ease((574 - y) / 16)
        * ease((684 - x) / 13),
    )
    t = clip((y - 418) / 187)
    skin = [210 + 9 * t + 4 * np.cos((x - 572) / 50), 111 + 6 * t, 139 - 3 * t][i]
    a = cv.GaussianBlur(a, (0, 0), 2.3 * sc)
    return np.float32(p + (skin - p) * a)


body = [[clean(key, i) for i in range(3)] for key in frames[1:]]


# Optical flow only for the flickering tip/body. The gaze uses an ellipsoid, independent of the film.
def as_flow_input(k):
    return (
        cv.resize(k[0], (D, D), interpolation=cv.INTER_AREA)
        .clip(0, 255)
        .astype("uint8")
    )


def flow(a, b):
    f = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_MEDIUM)
    return cv.GaussianBlur(
        f.calc(as_flow_input(a), as_flow_input(b), None), (0, 0), 2.2
    )


vectors = [(flow(a, b), flow(b, a)) for a, b in itertools.pairwise(body)]


def lerp(a, b, t):
    return cv.addWeighted(a, 1 - t, b, t, 0)


def morph(i, k, t):
    _, sc, _, _ = grids[i]
    a, b = body[k][i], body[k + 1][i]
    fwd, back = vectors[k]
    v = cv.resize((back - fwd) * 0.5, (a.shape[1], a.shape[0])) * sc
    gy, gx = np.indices(a.shape, dtype="f")
    maps = np.stack((gx, gy), axis=-1)

    def at(pic, offset):
        return cv.remap(
            pic,
            maps + offset * v,
            None,
            cv.INTER_LINEAR,
            borderMode=cv.BORDER_REPLICATE,
        )

    return lerp(at(a, t), at(b, t - 1), t)


# A glance leads the turn; the torso and tip keep their own, quieter rhythm.
N = 246
points = [
    (0, 18),
    (15, 23),
    (42, 80),
    (53, 78),
    (87, -3),
    (98, -5),
    (134, -80),
    (146, -77),
    (176, -27),
    (195, 0),
    (209, 3),
    (229, 17),
    (N, 18),
]


def heading(n):
    n = n % N
    for (a, y0), (b, y1) in itertools.pairwise(points):
        if n <= b:
            f = (n - a) / (b - a)
            return y0 + (y1 - y0) * f * f * (3 - 2 * f)


def paint(i, face, n, angle):
    _, sc, x, y = grids[i]
    time = math.tau * n / N
    cy = 522 + 3 * math.cos(3 * time) - 2 * math.sin(2 * time)
    cx = 549 + 2 * math.sin(time * 2)
    pitch = 2.6 * math.sin(time * 4) - 2.3 * math.sin(time * 3)
    # Inverse-ray projection on the visible half of a rounded face with yaw in [-80,80].
    dy = y - cy
    radius = 136 * np.sqrt(np.maximum(0.42, 1 - (dy / 184) ** 2))
    u = (x - cx) / radius
    z = np.sqrt(np.maximum(0, 1 - u * u))
    longitude = np.arcsin(np.clip(u, -1, 1)) - math.radians(angle)
    q = longitude * 136
    side = np.sign(q)
    tx = 544 + 51 - abs(q)
    ty = 522 + dy - pitch * z + 7 * (1 - z)
    mask = (
        ease((138 - abs(q)) / 32)
        * ease((ty - 422) / 33)
        * ease((612 - ty) / 23)
        * ease(z / 0.27)
    )
    # Darken gently around the far side and let the outside edge dissolve into the rim.
    tex = cv.remap(
        textures[i],
        np.float32((tx - X0) * sc),
        np.float32((ty - Y0) * sc),
        cv.INTER_CUBIC,
        borderMode=cv.BORDER_REPLICATE,
    )
    look = math.tanh((heading(n + 6) - heading(n - 1)) / 17)
    pupilX = side * 46 + look * 13 + math.sin(time * 3) * 3
    pupilY = 524 + pitch * 0.75 + 3.5 * math.sin(time * 4 + 0.25)
    d = ((q - pupilX - 0.14 * side * (ty - pupilY)) / 8.45) ** 2 + (
        (ty - pupilY) / 14.2
    ) ** 2
    eye = ease((1.18 - d) / 0.34)
    color = [99 + (ty - pupilY) * 1.12, 77.0, 177.0][i]
    tex = tex + (color - tex) * eye
    image = face + (tex - face) * mask
    halo = np.exp(-(((x - cx) / 191) ** 2) - ((y - 489) / 205) ** 2)
    if i == 0:
        image += (
            halo
            * clip(image / 82)
            * clip((235 - image) / 55)
            * (15 + 1.6 * math.cos(time * 4))
            * (1 - 0.9 * eye)
        )
    elif i == 1:
        image -= halo * (9 + 1.1 * math.sin(time * 3)) * (1 - 0.79 * mask)
    else:
        image += halo * 4.0 * (1 - 0.64 * mask)
    return image


# Allocate time by the amount of actual movement at the logs. The last interval
# in the original movie spans more than one camera exposure.
ids = list(range(1, 16)) + [0, 1]


def fire_frame(idx):
    return cv.resize(frames[idx][0], (640, 350), interpolation=cv.INTER_AREA)[
        229:280, 154:230
    ].astype("f")


distance = np.array(
    [abs(fire_frame(a) - fire_frame(b)).mean() for a, b in itertools.pairwise(ids)]
)
duration = 0.1 + 0.9 * distance / distance.mean()
fire_clock = np.r_[0.0, np.cumsum(duration)] / sum(duration)


def compose(n):
    # Two gently eased excursions; fire and embers stay forward for three full cycles.
    phase = math.tau * n / N
    pos = 7 - 7 * math.cos(phase * 2 + 0.19 * math.sin(phase))
    k = min(int(pos), 13)
    a = pos - k
    angle = heading(n)
    back = np.interp(n % 82 / 82, fire_clock, np.arange(17))
    i0, i1 = int(back), int(back) + 1
    result = []
    for i in range(3):
        section, _, x, y = grids[i]
        base = lerp(frames[ids[i0]][i], frames[ids[i1]][i], back - i0)
        face = paint(i, morph(i, k, a), n, angle)
        rim = ease((1 - ((x - 554) / 237) ** 2 - ((y - 450) / 266) ** 2) / 0.31)
        blended = base[section] + rim * (face * unit - base[section])
        base[section] = np.rint(np.clip(blended, 0, 255 * unit)).astype(base.dtype)
        result.append(base)
    return result


if args.preview:
    views = []
    for n in [0, 29, 42, 68, 87, 112, 134, 162, 192, 226, 245, 2]:
        planes = compose(n)
        yuv = np.concatenate([p.ravel() for p in planes]).reshape(h * 3 // 2, w)
        bgr = cv.cvtColor(np.uint8(yuv // unit), cv.COLOR_YUV2BGR_I420)
        frame = bgr[round(S * 260) : round(S * 698), round(S * 360) : round(S * 744)]
        views.append(cv.resize(frame, (285, 325), interpolation=cv.INTER_AREA))
    cv.imwrite(
        str(out / ("film-" + size + ".png")),
        np.vstack([np.hstack(views[i : i + 4]) for i in (0, 4, 8)]),
    )
    sys.exit()

video = out / f"scene-forest-{size}.mp4"
opts = (
    [
        "-c:v",
        "libx265",
        "-preset",
        "fast",
        "-crf",
        "18",
        "-tag:v",
        "hvc1",
        "-x265-params",
        "log-level=error:pools=4:frame-threads=2:level-idc=5.0",
    ]
    if w == 3840
    else [
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-threads",
        "4",
        "-crf",
        ("16" if w == 1920 else "18"),
        "-profile:v",
        "high",
        "-level",
        ("5.0" if w == 1920 else "3.1"),
    ]
)
if w != 3840:
    opts += ["-x264-params", "zones=0,1,q=12/2,4,q=14/240,241,q=14/242,245,q=12"]
proc = sp.Popen(
    [
        ff,
        "-v",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-s",
        f"{w}x{h}",
        "-pix_fmt",
        fmt,
        "-framerate",
        "30",
        "-i",
        "-",
        "-an",
        *opts,
        "-movflags",
        "+faststart",
        str(video),
    ],
    stdin=sp.PIPE,
)
for n in range(N):
    for plane in compose(n):
        proc.stdin.write(plane.tobytes())
    if n % 48 == 0:
        print(w, n, flush=True)
proc.stdin.close()
assert proc.wait() == 0
print(w, "size", video.stat().st_size, flush=True)
