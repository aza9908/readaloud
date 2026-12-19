"""Render one 30 fps movie from the six Bookser scenes, keeping the recordings intact.

Use the assets from commit 4f982fb. Requires Python 3.12, NumPy, OpenCV 5 and
FFmpeg with libx265 (10 bit) and libx264. Run from the repository root:
    python3 scripts/shyrak-media/intro_story.py public/shyrak /tmp/bookser-intro
    python3 scripts/shyrak-media/intro_story.py /tmp/bookser-intro /tmp/compact --compact-1080
    python3 scripts/shyrak-media/intro_story.py /tmp/bookser-intro /tmp/compact --compact-720

The first command produces all three playback files in a single pass.
The last two commands are optional for an extra, smaller delivery budget.

Durations are the *visible* lengths in frames, with cuts centred on the
narration boundaries. Audio stays separate so all locales share one movie.
"""
import argparse
import math
import os
from pathlib import Path
import subprocess as sp
import tempfile

import cv2 as cv
import numpy as np

FF = os.environ.get("FFMPEG", "ffmpeg")
LENGTHS = [216, 225, 222, 276, 255, 174]
# Enter the warm room slowly enough for the eye to follow the change in light.
# A half-length on each side keeps the scene centres locked to the narration.
DISSOLVES = (0, 40, 14, 14, 14, 14, 0)
# (left, top, width, height) in the 3840 masters. Keep the window, the
# children's silhouettes, and the sleeping children behind the new flame.
CROPS = {
    1: (824, 0, 2992, 1684),
    2: (124, 0, 2992, 1684),
    3: (368, 0, 2992, 1684),
    4: (0, 0, 2992, 1684),
    6: (8, 440, 2560, 1440),
}
# Cadence of the original 24 fps recordings inside the captured 30 fps clips.
# Omit the frozen tails and replace the damaged campfire interval with a
# short dissolve between moving flames. The forest already runs at 30 fps.
SKIP = {
    1: (set(range(3, 237, 5)) - {18}) | {17, 71, 151},
    2: (set(range(2, 224, 5)) - {97, 132}) | {96, 131},
    3: (set(range(5, 168, 5)) - {80}) | {79, 103} | set(range(168, 197))
       | (set(range(198, 256, 5)) - {248}) | {247},
    4: set(range(6, 307, 5)) | {99},
    6: set(),
}
END = {1: 237, 2: 224, 3: 256, 4: 307, 6: 246}
FIRE_BLEND = 10


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, fraction):
    return [cv.addWeighted(x, 1 - fraction, y, fraction, 0) for x, y in zip(a, b)]


def planes(data, w, h):
    y, u, v = np.split(data, (w * h, w * h * 5 // 4))
    return [y.reshape(h, w), u.reshape(h // 2, w // 2), v.reshape(h // 2, w // 2)]


def capture(folder, scene, width):
    base = "scene-forest" if scene == 6 else f"intro-{scene}"
    video = folder / f"{base}-2160-hevc.mp4"
    height = width * 9 // 16
    left, top, w, h = CROPS[scene]
    vf = f"crop={w}:{h}:{left}:{top},scale={width}:{height}:flags=lanczos"
    command = [FF, "-v", "error", "-threads", "3", "-filter_threads", "2",
               "-i", str(video), "-frames:v", str(END[scene]), "-vf", vf,
               "-pix_fmt", "yuv420p10le", "-f", "rawvideo", "-"]
    # Old screen recordings have a blurred skip button. Restore the night
    # sky from a clean section of the same frame, feathering both boundaries.
    if scene in (1, 3):
        masks = []
        for scale in (1, 2, 2):
            ratio = width / w / scale
            start = round((2030 if scene == 1 else 2450) * ratio)
            stop = round(400 * ratio)
            yy, xx = np.ogrid[:stop, :width // scale - start]
            masks.append((start, stop, np.float32(
                ease(xx / (155 * ratio)) * ease((stop - yy) / (112 * ratio)))))
    # Correct for the old subtitle vignette on the fire and warm the spark.
    sat = {1: 1.12, 2: 1.10, 3: 1.05, 4: 1.31, 6: 1.35}[scene]
    lift = {1: .23, 2: .13, 3: .05, 4: .19, 6: .13}[scene]
    # Smoothly roll off at display white, preserving flame detail.
    lut = np.arange(65536, dtype=np.float32)
    normalized = np.clip((lut - 64) / 876, 0, 1)
    gain = normalized + (2.2 * lift) * normalized * (1 - normalized)
    luma = np.uint16(np.rint(64 + 876 * gain))
    chroma = np.uint16(np.clip((lut - 512) * sat + 512, 64, 960))
    with sp.Popen(command, stdout=sp.PIPE) as decoder:
        for i in range(END[scene]):
            data = decoder.stdout.read(width * height * 3)
            if len(data) != width * height * 3:
                raise ValueError(f"Unexpected end in {base} at frame {i}")
            if i in SKIP[scene]:
                continue
            frame = planes(np.frombuffer(data, "<u2"), width, height)
            frame = [cv.LUT(p, table) for p, table in zip(frame, (luma, chroma, chroma))]
            if scene in (1, 3):
                for p, (x, h, alpha) in zip(frame, masks):
                    target = p[:h, x:]
                    offset = x // 3 if scene == 1 else 0
                    clean = p[:h, offset:offset + target.shape[1]][:, ::-1]
                    target[:] = target + (clean.astype("f") - target) * alpha
            yield frame
        if decoder.wait():
            raise RuntimeError(f"Decoding failed for {video}")


def repaired(folder, scene, width):
    frames = capture(folder, scene, width)
    if scene != 3:
        yield from frames
        return
    count = 168 - len([i for i in SKIP[3] if i < 168])
    for _ in range(count - FIRE_BLEND):
        yield next(frames)
    left = [next(frames) for _ in range(FIRE_BLEND)]
    for i, frame in enumerate(left):
        yield mix(frame, next(frames), ease((i + 1) / (FIRE_BLEND + 1)))
    yield from frames


def interpolate(a, b, t, cubic=False):
    """Align motion before blending. Use cubic resampling around Bookser's eyes."""
    if min(t, 1 - t) < .05:
        return mix(a, b, t)
    w = 704
    small = [np.uint8(cv.resize(p[0], (w, 396), interpolation=cv.INTER_AREA) // 4)
             for p in (a, b)]
    flow = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_FAST)
    delta = cv.GaussianBlur(flow.calc(*small, None), (5, 5), 1.2)
    result = []
    for i, (x, y) in enumerate(zip(a, b)):
        if i != 2:
            factor = x.shape[1] / w
            gy, gx = np.indices(x.shape, dtype="f")
            coords = cv.merge((gx, gy))
            vectors = cv.resize(delta, x.shape[::-1]) * factor
        def warp(plane, offset):
            return cv.remap(plane, cv.addWeighted(coords, 1, vectors, offset, 0),
                            None, cv.INTER_CUBIC if cubic else cv.INTER_LINEAR,
                            borderMode=cv.BORDER_REPLICATE)
        result.append(cv.addWeighted(warp(x, -t), 1 - t, warp(y, 1 - t), t, 0))
    return result


def retimed(folder, scene, width, count):
    frames = repaired(folder, scene, width)
    length = END[scene] - len(SKIP[scene]) - (FIRE_BLEND if scene == 3 else 0)
    if scene == 6 and count <= length:
        # The forest already runs at 30 fps. Keep one exposure per frame:
        # 18..198 contains both turns (42, 134) and the return to centre (195).
        start = min(18, length - count)
        for i, frame in enumerate(frames):
            if start <= i < start + count:
                yield frame
        return
    last = length - 1
    a, b = next(frames), next(frames)
    k = 0
    for n in range(count):
        pos = n * last / (count - 1)
        while pos > k + 1 and k + 1 < last:
            a, b = b, next(frames)
            k += 1
        if scene in (3, 4, 6):
            yield interpolate(a, b, pos - k, cubic=scene != 3)
        else:
            yield mix(a, b, pos - k)
    assert next(frames, None) is None


def moon_window(folder, width, count):
    """Follow the moon with the same eyes as the awakening shot."""
    photo = cv.imread(str(folder / "intro-5.webp"))
    assert photo.shape[:2] == (894, 1920)
    # The screenshot predates the open-eye artwork. Sample the actual iris
    # from the end of the preceding scene and project it on both eyes.
    sample = sp.check_output([
        FF, "-v", "error", "-ss", "8.8", "-i", str(folder / "intro-4-2160-hevc.mp4"),
        "-vf", "crop=168:168:780:892", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"
    ])
    iris = np.frombuffer(sample, np.uint8).reshape(168, 168, 3)
    y, x = np.indices(photo.shape[:2], dtype="f")
    mask = np.exp(-((x - 683) / 405) ** 2 - ((y - 600) / 430) ** 2)
    color = photo.astype("f")
    color += mask[:, :, None] * (255 - color) * np.float32([.03, .32, .65])
    color += (color - color.mean(axis=2, keepdims=True)) * .20
    # Recover mid-scale edges in the original window plate only around
    # Bookser. Keep the mountains out of focus and limit halos on bright tips.
    detail = color - cv.GaussianBlur(color, (0, 0), 2.3)
    color += mask[:, :, None] * np.clip(.8 * detail, -10, 10)
    plate = np.clip(color, 0, 255).astype(np.uint8)
    rng = np.random.default_rng(8)
    sparks = [(rng.uniform(0, 1), rng.uniform(2.5, 5), rng.uniform(350, 1040),
               rng.uniform(1, 3.2)) for _ in range(22)]
    sy, sx = np.mgrid[-22:23, -22:23]
    for n in range(count):
        t = n / 30
        progress = ease(n / (count - 1))
        paint = plate.copy()
        for phase, life, x0, radius in sparks:
            age = (phase + t / life) % 1
            xc = x0 + 165 * age + 22 * math.sin(phase * 9 + t * 2)
            yc = 470 - 455 * age
            ix, iy = round(xc), round(yc)
            if iy < 23:
                continue
            d = ((sx + ix - xc) ** 2 + (sy + iy - yc) ** 2) / radius ** 2
            glow = (np.exp(-d * .85) + .16 * np.exp(-d * .035)) * math.sin(math.pi * age)
            patch = paint[iy-22:iy+23, ix-22:ix+23]
            patch[:] = np.minimum(255, patch + glow[..., None] * np.array([108, 181, 255]))
        # A gentle pullback reveals the moon without altering the aspect ratio.
        scale = width / (1455 + 134 * progress)
        matrix = np.array([[scale, 0, -scale * (60 + 78 * progress)],
                           [0, scale, -scale * (74 * (1 - progress))]])
        result = cv.warpAffine(paint, matrix, (width, width * 9 // 16),
                               flags=cv.INTER_CUBIC, borderMode=cv.BORDER_REPLICATE)
        # Project the UHD irises directly into the final coordinate system.
        # The gaze leads the camera towards the moon, looks back, then up.
        look = ease((t - .8) / .7) - ease((t - 3.2) / 1.0) + .83 * ease((t - 5.75) / .9)
        pitch = 18 * look + 4 * math.sin(t * 2.2)
        for cx, cy, radius, slope in [(706, 614, 41, .16), (900, 607, 24, -.40)]:
            ox, oy = scale * cx + matrix[0, 2], scale * cy + matrix[1, 2]
            margin = math.ceil(80 * scale)
            x0, y0 = round(ox) - margin, round(oy) - margin
            patch = result[y0:y0 + 2 * margin, x0:x0 + 2 * margin]
            py, px = np.indices(patch.shape[:2], dtype="f")
            py = (py - float(oy - y0)) / scale + pitch
            px = (px - float(ox - x0)) / scale - radius * (.03 + look * .43) + slope * py
            u, v = px * (64.0 / radius), py * 1.52
            alpha = ease((1.05 - (u / 64) ** 2 - (v / 70) ** 2) / .18)[:, :, None]
            eye = cv.remap(iris, np.float32(u + 82.5), np.float32(v + 84.5), cv.INTER_CUBIC)
            patch[:] = patch + (eye.astype("f") - patch) * alpha
        yuv = cv.cvtColor(result, cv.COLOR_BGR2YUV_I420)
        yield planes(np.uint16(yuv.ravel()) * 4, width, width * 9 // 16)


# Bounds of the moving flame only, in a 768 × 432 reference frame.
FOCUS = {4: (95, 24, 390, 421), 5: (60, 0, 548, 432), 6: (182, 0, 504, 308)}


def sharpen(a, scene, channel, scale):
    # Use the local range to steepen transitions without adding a bright
    # outline against the dark room. Leave smooth glow and grain alone.
    near = max(.55, (1.9 if scene == 5 else 1.16) * scale)
    soft = cv.GaussianBlur(a, (0, 0), near)
    r = max(2, round((6 if scene == 5 else 4) * scale))
    box = cv.boxFilter(soft, -1, (r * 4 + 1,) * 2)
    kernel = np.ones((2 * r + 1,) * 2, np.uint8)
    floor = cv.erode(soft, kernel)
    ceiling = cv.dilate(soft, kernel)
    gain = 1.43 if scene == 5 else 1.15
    detail = cv.addWeighted(soft, gain, box, -gain, 0, dtype=cv.CV_16S)
    limit = 57 if channel == 0 else 40
    detail = cv.max(cv.min(detail, limit), -limit)
    detail = cv.max(cv.subtract(detail, 4), 0) + cv.min(cv.add(detail, 4), 0)
    candidate = cv.add(a, detail, dtype=cv.CV_16U)
    clipped = cv.max(floor, cv.min(candidate, ceiling))
    return cv.GaussianBlur(cv.subtract(clipped, a, dtype=cv.CV_16S), (5, 5), .86)


def closeup(frame, scene):
    if scene not in FOCUS:
        return frame
    for i, p in enumerate(frame):
        k = p.shape[1] / 768
        x, y, right, bottom = [round(v * k) for v in FOCUS[scene]]
        patch = p[y:bottom, x:right]
        detail = sharpen(patch, scene, i, k / 5)
        # Feather only the edges that are inside the image.
        m = round(25 * k)
        ramp = ease(np.arange(m, dtype=np.float32) / m)
        for block, alpha in ((detail[:, :m], ramp), (detail[:, -m:], ramp[::-1])):
            block[:] = np.rint(block * alpha)
        if y:
            detail[:m] = np.rint(detail[:m] * ramp[:, None])
        if bottom < len(p):
            detail[-m:] = np.rint(detail[-m:] * ramp[::-1, None])
        cv.add(patch, detail, dst=patch, dtype=cv.CV_16U)
        np.clip(patch, 64, 940 if i == 0 else 960, out=patch)
    return frame


def movie(folder, width, lengths):
    tail = []
    for scene, duration in enumerate(lengths, 1):
        incoming = DISSOLVES[scene - 1] // 2
        outgoing = DISSOLVES[scene] // 2
        count = incoming + duration + outgoing
        print("scene", scene, duration, "frames", flush=True)
        frames = (moon_window(folder, width, count) if scene == 5
                  else retimed(folder, scene, width, count))
        for i, frame in enumerate(frames):
            # Work after motion compensation but before dissolves and downsampling.
            frame = closeup(frame, scene)
            if i < incoming * 2:
                yield mix(tail.pop(0), frame, ease((i + 1) / (incoming * 2 + 1)))
            elif i >= count - outgoing * 2:
                tail.append(frame)
            else:
                yield frame
    assert not tail


def compact(source, output, height):
    """Use a full-film analysis pass so the fire sequence can use more bits."""
    output.mkdir(parents=True, exist_ok=True)
    name = f"intro-story-{height}.mp4"
    level, rate = {1080: ("4.0", "2000k"), 720: ("3.1", "700k")}[height]
    with tempfile.TemporaryDirectory() as tmp:
        command = [FF, "-v", "error", "-y", "-i", str(source / name), "-an",
                   "-c:v", "libx264", "-preset", "medium", "-profile:v", "high",
                   "-level", level, "-refs", "4", "-g", "60", "-pix_fmt", "yuv420p",
                   "-b:v", rate, "-passlogfile", str(Path(tmp) / "intro")]
        sp.run(command + ["-pass", "1", "-f", "null", "-"], check=True)
        sp.run(command + ["-pass", "2", "-movflags", "+faststart", str(output / name)],
               check=True)


def render(args):
    width = 1280 if args.preview else 3840
    args.output.mkdir(parents=True, exist_ok=True)
    command = [FF, "-v", "error", "-y", "-f", "rawvideo", "-framerate", "30",
               "-s", f"{width}x{width * 9 // 16}", "-pix_fmt", "yuv420p10le", "-i", "-",
               "-filter_threads", "2"]
    targets = [720] if args.preview else [2160, 1080, 720]
    for height in targets:
        name = "preview" if args.preview else ("2160-hevc" if height == 2160 else str(height))
        if height == 2160:
            options = ["-pix_fmt", "yuv420p10le", "-c:v", "libx265", "-tag:v", "hvc1",
                       "-preset", "fast", "-crf", "19.15", "-x265-params",
                       "log-level=error:pools=4:frame-threads=2:high-tier=0:level-idc=5.0:keyint=60:"
                       f"zones={sum(args.frames[:3])},{sum(args.frames)-1},b=1.06"]
        else:
            options = ["-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "medium",
                       "-threads", "3", "-profile:v", "high", "-g", "60",
                       "-level", "4.0" if height == 1080 else "3.1",
                       "-crf", "19.5" if height == 1080 else "20"]
        filters = [f"scale=-2:{height}:flags=lanczos", "unsharp=5:5:0.48"]
        command.extend(["-an", "-vf", ",".join(filters), *options, "-movflags", "+faststart",
                        str(args.output / f"intro-story-{name}.mp4")])
    with sp.Popen(command, stdin=sp.PIPE) as encoder:
        for index, frame in enumerate(movie(args.source, width, args.frames)):
            for plane in frame:
                encoder.stdin.write(plane)
        assert index + 1 == sum(args.frames), index + 1
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError("Encoding failed")
        print(index + 1, "frames")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--frames", nargs=6, type=int, default=LENGTHS)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--preview", action="store_true")
    modes.add_argument("--compact-1080", action="store_const", dest="compact", const=1080)
    modes.add_argument("--compact-720", action="store_const", dest="compact", const=720)
    args = parser.parse_args()
    if args.output.resolve() == args.source.resolve() or min(args.frames) < 30:
        parser.error("Use a separate output directory and at least one second per scene.")
    cv.setNumThreads(3)
    if args.compact:
        compact(args.source, args.output, args.compact)
    else:
        render(args)
