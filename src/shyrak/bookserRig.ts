/**
 * Bookser's 2.5D rig: the owner's front-facing «Классика» picture (Market, screenshot 05, Real-ESRGAN x4plus)
 * brought to life from its own pixels. Layers cut by scripts/shyrak-media/rig_cut.py: the body with the
 * pupils and mouth painted out, the two pupils, the mouth and the real spark beside his head.
 *
 * He STANDS (owner, 2026-12-18): his position and size are fixed to the pixel in every mood; no hop,
 * breathing scale, squash or lean (test/bookserStill.browser.mjs checks the body box over 10 s). Per frame
 * (canvas 2D, no dependencies):
 *  1. the face: body, pupils drifting inside their eye whites, a blink (cream upper and lower lids meeting at
 *     a lash line in his eye-ring colour, eased 90/50/130 ms; every 4-7 s while he speaks), the mouth opening
 *     from its upper lip with the voice envelope;
 *  2. the flame: the face is drawn in horizontal strips, the top ones shifted a few pixels by a slow wave
 *     (the body below the eyes never moves);
 *  3. a soft warm glow (his own silhouette, blurred once) pulses gently; moods only change the face.
 * Frame rate is capped (30 fps, 20 for small sizes); the caller stops it off-screen and while the mic listens.
 */
import geo from "./bookserRig.json";
import { createGaze, pupilOffset, type GazeMood } from "./bookserGaze";
import type { VoiceShape } from "@/lib/guideArticulation";
import { mouthPose, stepPose, QUIET_MOUTH, REST_MOUTH, type MouthPose } from "./bookserMouth";

/** Without a viseme (a level only): a plain open vowel scaled by loudness. */
const LOUDNESS: VoiceShape = { round: 0.1, wide: 0.5, opening: 0.85, seal: 0 };

export type RigMood = GazeMood;
export interface RigHandle {
  lookAt(x: number, y: number): void;
  setMood(m: RigMood): void; setLevel(v: number, shape?: VoiceShape): void; celebrate(): void; start(): void; stop(): void; destroy(): void;
  /** Draw one frame at a given time (ms) with a fixed step: deterministic tests and captures. Resolves once the layers are in. */
  renderAt(now: number, dt?: number): Promise<void>;
}

/** Per-mood targets; every frame blends them by weights that ease toward the current mood (~300 ms). */
const MOODS: RigMood[] = ["idle", "speaking", "happy", "thinking", "sleepy"];
const LOOK: Record<RigMood, { mouth: number; sway: number; speed: number }> = {
  idle: { mouth: 1, sway: 0.027, speed: 0.67 },
  speaking: { mouth: 0.8, sway: 0.006, speed: 0.8 },
  happy: { mouth: 1.1, sway: 0.032, speed: 0.85 },
  thinking: { mouth: 0.6, sway: 0.006, speed: 0.8 },
  sleepy: { mouth: 0.4, sway: 0.005, speed: 0.6 },
};

const BASE = "/shyrak/bookser/rig/";
/** Two renditions of the same layers: full (geometry's own pixels) and small (3/8 of it) for avatars up to ~150 px. */
export type RigSize = "full" | "small";
const DIR: Record<RigSize, string> = { full: BASE, small: BASE + "s/" };
type Layers = { body: HTMLImageElement; pupilL: HTMLImageElement; pupilR: HTMLImageElement; mouth: HTMLImageElement; spark: HTMLImageElement };
const layers: Partial<Record<RigSize, Promise<Layers>>> = {};
const load = (dir: string, name: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image(); img.decoding = "async"; img.onload = () => resolve(img); img.onerror = reject; img.src = dir + name + ".webp";
});
export function loadRig(size: RigSize = "full") {
  const pending = layers[size] ??= Promise.all(["body", "pupil-l", "pupil-r", "mouth", "spark"].map(n => load(DIR[size], n)))
    .then(([body, pupilL, pupilR, mouth, spark]) => ({ body, pupilL, pupilR, mouth, spark }));
  pending.catch(() => { delete layers[size]; });
  return pending;
}
export const RIG_STILL = BASE + "still.webp";
export const RIG_STILL_SET = `${BASE}s/still.webp ${Math.round(geo.width * 0.375)}w, ${BASE}still.webp ${geo.width}w`;
export const RIG_W = geo.width, RIG_H = geo.height;
/** Margin around the rig in the canvas (glow, hop, sway), as a fraction of the rig height. */
export const RIG_PAD = 0.12;

const smooth = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export function createRig(canvas: HTMLCanvasElement, opts: { small?: boolean; onPaint?: () => void } = {}): RigHandle {
  let variant: RigSize | undefined;
  const ctx = canvas.getContext("2d")!;
  const face = document.createElement("canvas");
  const fctx = face.getContext("2d")!;
  const glow = document.createElement("canvas");
  const warp = document.createElement("canvas");
  const rim = document.createElement("canvas");   // a soft warm-brown edge for light pages, where cream on cream fades
  const wctx = warp.getContext("2d")!;
  let L: Layers | undefined;
  let mood: RigMood = "idle";
  let level = 0, levelS = 0;
  let voiceShape: VoiceShape | undefined;
  const pose: MouthPose = { ...REST_MOUTH }, target: MouthPose = { ...REST_MOUTH };
  const weight: Record<RigMood, number> = { idle: 1, speaking: 0, happy: 0, thinking: 0, sleepy: 0 };
  const blend = (key: keyof typeof LOOK.idle) => MOODS.reduce((sum, m) => sum + weight[m] * LOOK[m][key], 0);
  let swayPhase = 0;   // an integrated phase: changing the rate never jumps
  let raf = 0, running = false, last = 0, lastDraw = 0;
  const t0 = performance.now();
  // state
  const gaze = createGaze();
  let painted = false, destroyed = false;
  let blinkAt = performance.now() + rand(1500, 4000), blink = 0, lidRest = 0;
  let scale = 1;

  function size() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const h = Math.max(32, Math.round(r.height * dpr));
    const w = Math.max(32, Math.round(r.width * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; pick(); }
    scale = (h / (1 + 2 * RIG_PAD)) / RIG_H;
    const fw = Math.ceil(RIG_W * scale), fh = Math.ceil(RIG_H * scale);
    if (face.width !== fw || face.height !== fh) {
      face.width = fw; face.height = fh;
      warp.width = fw + 2 * Math.ceil(fw * 0.06); warp.height = fh;
      if (L) makeGlow();
    }
  }
  function makeGlow() {
    if (!L) return;
    const pad = Math.round(face.height * RIG_PAD * 0.9);
    glow.width = face.width + 2 * pad; glow.height = face.height + 2 * pad;
    const g = glow.getContext("2d")!;
    g.clearRect(0, 0, glow.width, glow.height);
    g.filter = `blur(${Math.max(3, face.height * 0.035)}px)`;
    g.drawImage(L.body, pad, pad, face.width, face.height);
    g.filter = "none";
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#ffa040";
    g.fillRect(0, 0, glow.width, glow.height);
    rim.width = glow.width; rim.height = glow.height;
    const r = rim.getContext("2d")!;
    r.clearRect(0, 0, rim.width, rim.height);
    r.filter = `blur(${Math.max(1.5, face.height * 0.012)}px)`;
    r.drawImage(L.body, pad, pad, face.width, face.height);
    r.filter = "none";
    r.globalCompositeOperation = "source-in";
    r.fillStyle = "#8a4514";
    r.fillRect(0, 0, rim.width, rim.height);
  }

  function drawFace(now: number, dt: number) {
    if (!L) return;
    const s = scale;
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, face.width, face.height);
    fctx.setTransform(s, 0, 0, s, 0, 0);
    fctx.drawImage(L.body, 0, 0, RIG_W, RIG_H);
    const pupil = gaze.advance(mood, dt);
    if (now > blinkAt) { blink = now; blinkAt = now + (mood === "speaking" ? rand(4000, 7000) : Math.random() < .2 ? 260 : rand(2800, 6000)); }
    const b = blink ? now - blink : Infinity;
    // eased: close 90 ms, hold 50, open 130 (5 + 3 + 8 frames at 60 Hz)
    const ease = (u: number) => u * u * (3 - 2 * u);
    const blinkClose = b < 90 ? ease(b / 90) : b < 140 ? 1 : b < 270 ? 1 - ease((b - 140) / 130) : 0;
    lidRest = smooth(lidRest, mood === "sleepy" ? 0.62 + 0.08 * Math.sin(now / 900) : 0, 3, dt);
    const lid = Math.max(blinkClose, lidRest);
    geo.eyes.forEach((e, i) => {
      const img = i === 0 ? L!.pupilL : L!.pupilR;
      fctx.save();
      fctx.beginPath();
      fctx.ellipse(e.cx, e.cy, e.rx * 1.02, e.ry * 1.02, (e.angle * Math.PI) / 180, 0, Math.PI * 2);
      fctx.clip();
      // Move the pupil centres, not the original inward-looking crop positions.
      const offset = pupilOffset(pupil.x, pupil.y, i === 1);
      const px = e.cx + e.rx * offset.x, py = e.cy + e.ry * offset.y;
      const w = e.pupil.w, h = e.pupil.h;
      fctx.drawImage(img, px - w / 2, py - h / 2, w, h);
      // A small fixed light source in both pupils, above the cheeks.
      fctx.beginPath();
      fctx.arc(px - w * .11, py - h * .19, w * .092, 0, Math.PI * 2);
      fctx.fillStyle = "#fffbe9";
      fctx.fill();
      if (lid > 0.01) {
        // the upper lid: his cream skin with a soft shade, sliding down over the eye; its lower edge is an
        // arc in the colour of his eye ring (a lash line), so a closed eye reads as a curved line, not a disc
        // the lids meet a little below the eye's middle: the closed eye is a downward-curved lash line
        const meet = e.cy + e.ry * 0.3, top = e.cy - e.ry * 1.05, edge = top + lid * (meet - top);
        const bottom = e.cy + e.ry * 1.05, low = bottom - lid * (bottom - meet);
        const [r, g, bl] = e.lid;
        const shade = fctx.createLinearGradient(0, top, 0, edge);
        shade.addColorStop(0, "rgb(248,232,208)"); shade.addColorStop(1, "rgb(238,212,178)");
        fctx.fillStyle = shade;
        fctx.beginPath();
        fctx.ellipse(e.cx, edge - e.ry * 1.6, e.rx * 1.6, e.ry * 1.6, 0, 0, Math.PI * 2);
        fctx.fill();
        // the lower lid rises to meet it (skin, no line)
        fctx.fillStyle = "rgb(240,216,184)";
        fctx.beginPath();
        fctx.ellipse(e.cx, low + e.ry * 1.6, e.rx * 1.6, e.ry * 1.6, 0, 0, Math.PI * 2);
        fctx.fill();
        fctx.strokeStyle = `rgba(${r},${Math.round(g * .85)},${Math.round(bl * .8)},${Math.min(1, lid * 3)})`;
        fctx.lineWidth = Math.max(2, e.rx * 0.13);
        fctx.lineCap = "round";
        fctx.beginPath();
        fctx.ellipse(e.cx, edge - e.ry * 1.6, e.rx * 1.6, e.ry * 1.6, 0, Math.PI * 0.2, Math.PI * 0.8);
        fctx.stroke();
      }
      fctx.restore();
    });
    // mouth: lip-sync. While he speaks the pose follows the guide's viseme (letters with timestamps, or the
    // audio's formants), blended over ~65 ms (lips close in ~35 ms; at most ~12 shapes a second); between words it
    // settles into a gentle closed smile; otherwise the mood's resting smile from the picture.
    levelS = smooth(levelS, Math.min(1, level), level > levelS ? 1 / 0.08 : 1 / 0.2, dt);
    const speakingNow = weight.speaking > 0.5;
    if (speakingNow && voiceShape && level > 0.035) mouthPose(voiceShape, level, target);
    else if (speakingNow && !voiceShape && level > 0.05) mouthPose(LOUDNESS, level, target);
    else if (speakingNow) { target.height = QUIET_MOUTH.height; target.width = QUIET_MOUTH.width; target.round = 0; }
    else { target.height = blend("mouth"); target.width = 1; target.round = 0; }
    stepPose(pose, target, dt, speakingNow);
    const m = geo.mouth;
    const w = m.w * pose.width, h = m.h * pose.height, x = m.x + (m.w - w) / 2, y = m.y + 2;
    if (pose.round < 0.98) {
      fctx.globalAlpha = 1 - pose.round;
      fctx.drawImage(L.mouth, x, y, w, h);
    }
    if (pose.round > 0.02) {
      // rounded lips (о, у): the same mouth pixels seen through an oval
      fctx.save();
      fctx.globalAlpha = pose.round;
      fctx.beginPath();
      fctx.ellipse(x + w / 2, y + h * 0.55, w * 0.42, h * 0.5, 0, 0, Math.PI * 2);
      fctx.clip();
      fctx.drawImage(L.mouth, x - w * 0.1, y, w * 1.2, h * 1.05);
      fctx.restore();
    }
    fctx.globalAlpha = 1;
  }

  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    // whole display frames: at 60 Hz every 2nd (or 3rd for small), never a 2-then-3 stutter
    const minGap = opts.small ? 46 : 29;
    if (now - lastDraw < minGap) return;
    const dt = Math.min(0.1, (now - (last || now)) / 1000);
    last = now; lastDraw = now;
    draw(now, dt);
  }

  function draw(now: number, dt: number) {
    if (!L) return;
    size();
    for (const m of MOODS) weight[m] = smooth(weight[m], m === mood ? 1 : 0, 1 / 0.1, dt);   // ~300 ms ease
    drawFace(now, dt);
    swayPhase += dt * blend("speed");
    const t = (now - t0) / 1000;
    const W = canvas.width, H = canvas.height;
    const fw = face.width, fh = face.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // He STANDS (owner): no translation, scale, squash, hop or lean in any mood; position and size are
    // fixed to the pixel. Only the face (blink, mouth), a few pixels of tip sway and the glow move.
    const baseX = Math.round(W / 2), baseY = Math.round(H - fh * RIG_PAD);
    ctx.translate(baseX, baseY);
    // glow behind him
    const pulse = 0.74 + 0.06 * Math.sin(t * 1.2) + 0.06 * levelS;   // a soft warm rim light
    const gp = (glow.width - fw) / 2;
    if (!document.documentElement.classList.contains("dark") && !canvas.closest(".shyraq-real")) {
      ctx.globalAlpha = 0.42;
      ctx.drawImage(rim, -fw / 2 - gp, -fh - gp + fh * 0.008);
    }
    ctx.globalAlpha = Math.min(0.9, pulse);
    ctx.drawImage(glow, -fw / 2 - gp, -fh - gp);
    ctx.globalAlpha = 1;
    // the flame in strips (into an untransformed canvas, so no seams): a wave rising up the flame,
    // stronger toward the tips
    const strip = opts.small ? 3 : 2;
    const still = fh * 0.56;               // below the eyes' tops nothing sways
    const amp = fw * blend("sway");   // a few pixels at the very top only
    const margin = (warp.width - fw) / 2;
    wctx.setTransform(1, 0, 0, 1, 0, 0);
    wctx.clearRect(0, 0, warp.width, warp.height);
    for (let y = 0; y < fh; y += strip) {
      const h = Math.min(strip, fh - y);
      const k = y < still ? Math.pow((still - y) / still, 1.8) : 0;
      if (k === 0) { wctx.drawImage(face, 0, y, fw, fh - y, margin, y, fw, fh - y); break; }
      const off = amp * k * (Math.sin(swayPhase * 2 * Math.PI * 0.55 + y / fh * 7) * 0.7 + Math.sin(swayPhase * 2 * Math.PI * 1.3 + y / fh * 15) * 0.3);
      wctx.drawImage(face, 0, y, fw, h, margin + off, y, fw, h);
    }
    ctx.drawImage(warp, -fw / 2 - margin, -fh);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!painted) { painted = true; opts.onPaint?.(); }
  }

  // The small layers while his face is at most 384 device px tall, the full ones above.
  function pick() {
    const want: RigSize = canvas.getBoundingClientRect().height * Math.min(window.devicePixelRatio || 1, 2.5) / (1 + 2 * RIG_PAD) <= RIG_H * 0.375 ? "small" : "full";
    if (want === variant) return;
    variant = want;
    void loadRig(want).then(l => { if (destroyed || variant !== want) return; L = l; size(); makeGlow(); if (!running) draw(performance.now(), 0); }).catch(() => {});
  }
  pick();

  return {
    lookAt(x, y) { gaze.target(x, y); },
    setMood(m) { mood = m; },
    setLevel(v, shape) { level = v; voiceShape = shape; },
    celebrate() { /* he stands: no hop (owner, 2026-12-18) */ },
    async renderAt(now, dt = 1 / 60) { await loadRig(variant ?? "full"); if (!L) L = await loadRig(variant ?? "full"); draw(now, dt); },
    start() { if (running) return; running = true; last = 0; lastDraw = 0; raf = requestAnimationFrame(frame); },   // dt restarts: no jump on resume
    stop() { running = false; cancelAnimationFrame(raf); },
    destroy() { destroyed = true; running = false; cancelAnimationFrame(raf); },
  };
}
