/**
 * Bookser's 2.5D rig: the owner's front-facing «Классика» picture (Market, screenshot 05, Real-ESRGAN x4plus)
 * brought to life from its own pixels. Layers cut by scripts/shyrak-media/rig_cut.py: the body with the
 * pupils and mouth painted out, the two pupils, the mouth and the real spark beside his head.
 *
 * Per frame (canvas 2D, no dependencies):
 *  1. the face: body, pupils drifting inside their eye whites, eyelids (filled with the colour of his own
 *     eye ring) closing for a blink, the mouth opening from its upper lip with the voice level;
 *  2. the flame: the face is drawn in horizontal strips, each shifted by a wave that rises up the flame and
 *     grows toward the tips (the body below the eyes stays still), so the tips sway without seams;
 *  3. breathing (no bounce while he speaks), one small eased hop on a celebration, lean, as one transform;
 *     moods blend over ~300 ms; a soft warm glow (his own silhouette, blurred once) pulses;
 *     a few copies of the real spark (its light cut from the card) drift up and fade.
 * Frame rate is capped (30 fps, 20 for small sizes); the caller stops it off-screen and while the mic listens.
 */
import geo from "./bookserRig.json";

export type RigMood = "idle" | "speaking" | "happy" | "thinking" | "sleepy";
export interface RigHandle { setMood(m: RigMood): void; setLevel(v: number): void; celebrate(): void; start(): void; stop(): void; destroy(): void }

/** Per-mood targets; every frame blends them by weights that ease toward the current mood (~300 ms). */
const MOODS: RigMood[] = ["idle", "speaking", "happy", "thinking", "sleepy"];
const LOOK: Record<RigMood, { mouth: number; sway: number; speed: number; breathe: number; lean: number }> = {
  idle: { mouth: 1, sway: 0.02, speed: 1.6, breathe: 3.6, lean: 0 },
  speaking: { mouth: 0.8, sway: 0.014, speed: 1.1, breathe: 4.2, lean: 0 },   // calm: slow sway, no bounce
  happy: { mouth: 1.1, sway: 0.024, speed: 1.9, breathe: 3.2, lean: 0 },
  thinking: { mouth: 0.6, sway: 0.016, speed: 1.3, breathe: 4, lean: -0.04 },
  sleepy: { mouth: 0.4, sway: 0.01, speed: 0.9, breathe: 5.5, lean: 0 },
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

export function createRig(canvas: HTMLCanvasElement, opts: { small?: boolean } = {}): RigHandle {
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
  const weight: Record<RigMood, number> = { idle: 1, speaking: 0, happy: 0, thinking: 0, sleepy: 0 };
  const blend = (key: keyof typeof LOOK.idle) => MOODS.reduce((sum, m) => sum + weight[m] * LOOK[m][key], 0);
  let phase = 0, swayPhase = 0, leanPhase = 0;   // integrated phases: changing a rate never jumps
  let hopAt = -1;
  let raf = 0, running = false, last = 0, lastDraw = 0;
  const t0 = performance.now();
  // state
  const pupil = { x: 0, y: 0, tx: 0, ty: 0, next: 0 };
  let blinkAt = performance.now() + rand(1500, 4000), blink = 0, lidRest = 0, mouthOpen = 1;
  const sparks: { born: number; x: number; drift: number; life: number; size: number }[] = [];
  let nextSpark = 0;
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
    // pupils wander a little around their rest; thinking looks up and aside
    if (now > pupil.next) {
      pupil.next = now + rand(1200, 3200);
      pupil.tx = mood === "thinking" ? -0.22 : rand(-0.2, 0.2);
      pupil.ty = mood === "thinking" ? -0.3 : mood === "sleepy" ? 0.08 : rand(-0.14, 0.08);
    }
    pupil.x = smooth(pupil.x, pupil.tx, 6, dt); pupil.y = smooth(pupil.y, pupil.ty, 6, dt);
    // blink: close 70 ms, hold 40, open 90; sometimes twice
    if (now > blinkAt) { blink = now; blinkAt = now + (Math.random() < .2 ? 260 : rand(2800, 6000)); }
    const b = now - blink;
    const blinkClose = b < 70 ? b / 70 : b < 110 ? 1 : b < 200 ? 1 - (b - 110) / 90 : 0;
    lidRest = smooth(lidRest, mood === "sleepy" ? 0.62 + 0.08 * Math.sin(now / 900) : 0, 3, dt);
    const lid = Math.max(blinkClose, lidRest);
    geo.eyes.forEach((e, i) => {
      const img = i === 0 ? L!.pupilL : L!.pupilR;
      fctx.save();
      fctx.beginPath();
      fctx.ellipse(e.cx, e.cy, e.rx * 1.02, e.ry * 1.02, (e.angle * Math.PI) / 180, 0, Math.PI * 2);
      fctx.clip();
      fctx.drawImage(img, e.pupil.x + pupil.x * e.rx, e.pupil.y + pupil.y * e.ry, e.pupil.w, e.pupil.h);
      if (lid > 0.01) {
        // the lid: his eye-ring colour, its lower edge an arc that sweeps down over the eye
        const top = e.cy - e.ry * 1.05, edge = top + lid * e.ry * 2.15;
        const [r, g, bl] = e.lid;
        fctx.fillStyle = `rgb(${r},${g},${bl})`;
        fctx.beginPath();
        fctx.ellipse(e.cx, edge - e.ry * 1.6, e.rx * 1.6, e.ry * 1.6, 0, 0, Math.PI * 2);
        fctx.fill();
        fctx.strokeStyle = `rgba(${Math.round(r * .62)},${Math.round(g * .5)},${Math.round(bl * .45)},${Math.min(1, lid * 2.5) * .85})`;
        fctx.lineWidth = Math.max(2, e.rx * 0.07);
        fctx.beginPath();
        fctx.ellipse(e.cx, edge - e.ry * 1.6, e.rx * 1.6, e.ry * 1.6, 0, Math.PI * 0.18, Math.PI * 0.82);
        fctx.stroke();
      }
      fctx.restore();
    });
    // mouth: opens from the upper lip with the voice (envelope: attack 80 ms, release 200 ms, limited range)
    levelS = smooth(levelS, Math.min(1, level), level > levelS ? 1 / 0.08 : 1 / 0.2, dt);
    const speakOpen = 0.55 + 0.5 * Math.min(1, levelS * 1.3);
    const target = blend("mouth") + weight.speaking * (speakOpen - LOOK.speaking.mouth);
    mouthOpen = smooth(mouthOpen, target, 1 / 0.07, dt);
    const m = geo.mouth;
    const sx = 0.94 + 0.08 * Math.min(mouthOpen, 1.2);
    fctx.drawImage(L.mouth, m.x + (m.w * (1 - sx)) / 2, m.y + 2, m.w * sx, m.h * mouthOpen);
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
    phase += dt / blend("breathe");
    swayPhase += dt * blend("speed");
    leanPhase += dt * 1.4;
    const t = (now - t0) / 1000;
    const W = canvas.width, H = canvas.height;
    const fw = face.width, fh = face.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // body motion
    // gentle breathing only; no bounce with the voice
    const breathe = Math.sin(phase * Math.PI * 2);
    let sx = 1 + 0.008 * breathe, sy = 1 + 0.014 * breathe, dy = -0.005 * fh * (breathe + 1);
    const rot = blend("lean") * (0.5 + 0.5 * Math.sin(leanPhase));
    // one small eased hop on a celebration, never while he speaks
    if (hopAt >= 0) {
      const u = (now - hopAt) / 700;
      if (u >= 1 || weight.speaking > 0.3) hopAt = -1;
      else {
        const lift = Math.sin(Math.PI * u) ** 2;
        dy -= 0.045 * fh * lift;
        sx += 0.012 * lift; sy += 0.018 * lift;
      }
    }
    const baseX = W / 2, baseY = H - fh * RIG_PAD;   // his base where the still's base is
    ctx.translate(baseX, baseY + dy);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    // glow behind him
    const pulse = 0.74 + 0.08 * Math.sin(t * 1.6) + 0.1 * levelS;   // a warm rim light that breathes
    const gp = (glow.width - fw) / 2;
    if (!document.documentElement.classList.contains("dark") && !canvas.closest(".shyraq-real")) {
      ctx.globalAlpha = 0.42;
      ctx.drawImage(rim, -fw / 2 - gp, -fh - gp + fh * 0.008);
    }
    ctx.globalAlpha = Math.min(0.9, pulse);
    ctx.drawImage(glow, -fw / 2 - gp, -fh - gp);
    ctx.globalAlpha = 1;
    // the flame in strips (into an untransformed canvas, so no seams): a wave rising up the flame,
    // stronger toward the tips; the tips also lift a little (a source offset, destinations stay whole pixels)
    const strip = opts.small ? 3 : 2;
    const still = fh * 0.56;               // below the eyes' tops nothing sways
    const amp = fw * blend("sway");
    const margin = (warp.width - fw) / 2;
    wctx.setTransform(1, 0, 0, 1, 0, 0);
    wctx.clearRect(0, 0, warp.width, warp.height);
    for (let y = 0; y < fh; y += strip) {
      const h = Math.min(strip, fh - y);
      const k = y < still ? Math.pow((still - y) / still, 1.8) : 0;
      if (k === 0) { wctx.drawImage(face, 0, y, fw, fh - y, margin, y, fw, fh - y); break; }
      const off = amp * k * (Math.sin(swayPhase * 2 * Math.PI * 0.55 + y / fh * 7) * 0.7 + Math.sin(swayPhase * 2 * Math.PI * 1.3 + y / fh * 15) * 0.3);
      const lift = Math.round(k * fh * 0.012 * Math.sin(swayPhase * 2.2 + 1.3));
      const sy = Math.min(fh - h, Math.max(0, y + lift));
      wctx.drawImage(face, 0, sy, fw, h, margin + off, y, fw, h);
    }
    ctx.drawImage(warp, -fw / 2 - margin, -fh);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // sparks: copies of his real spark, drifting up from his shoulders
    if (geo.spark) {
      const ms = now;
      if (ms > nextSpark && sparks.length < (opts.small ? 1 : 3)) {
        nextSpark = ms + rand(900, 2200);
        sparks.push({ born: ms, x: rand(-0.42, 0.42), drift: rand(-0.06, 0.06), life: rand(1800, 2800), size: rand(0.45, 0.9) });
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        const u = (ms - p.born) / p.life;
        if (u >= 1) { sparks.splice(i, 1); continue; }
        const size = geo.spark.size * scale * p.size;
        const x = baseX + (p.x + p.drift * u) * fw - size / 2;
        const y = baseY - fh * (0.45 + 0.75 * u) - size / 2;
        ctx.globalAlpha = Math.sin(u * Math.PI) * 0.9;
        ctx.drawImage(L.spark, x, y, size, size);
      }
      ctx.globalAlpha = 1;
    }
  }

  // The small layers while his face is at most 384 device px tall, the full ones above.
  function pick() {
    const want: RigSize = canvas.getBoundingClientRect().height * Math.min(window.devicePixelRatio || 1, 2.5) / (1 + 2 * RIG_PAD) <= RIG_H * 0.375 ? "small" : "full";
    if (want === variant) return;
    variant = want;
    void loadRig(want).then(l => { if (variant !== want) return; L = l; size(); makeGlow(); if (!running) draw(performance.now(), 0); }).catch(() => {});
  }
  pick();

  return {
    setMood(m) { if (m !== mood) { mood = m; pupil.next = 0; } },
    setLevel(v) { level = v; },
    celebrate() { if (weight.speaking < 0.3 && mood !== "speaking") hopAt = performance.now(); },
    start() { if (running) return; running = true; last = 0; raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); },
    destroy() { running = false; cancelAnimationFrame(raf); },
  };
}
