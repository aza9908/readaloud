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
 *  3. breathing, hop, lean as one transform; a soft warm glow (his own silhouette, blurred once) pulses;
 *     a few copies of the real spark (its light cut from the card) drift up and fade.
 * Frame rate is capped (30 fps, 20 for small sizes); the caller stops it off-screen and while the mic listens.
 */
import geo from "./bookserRig.json";

export type RigMood = "idle" | "speaking" | "happy" | "thinking" | "sleepy";
export interface RigHandle { setMood(m: RigMood): void; setLevel(v: number): void; start(): void; stop(): void; destroy(): void }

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
    g.filter = `blur(${Math.max(3, face.height * 0.03)}px)`;
    g.drawImage(L.body, pad, pad, face.width, face.height);
    g.filter = "none";
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#ffb060";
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
    // mouth: opens from the upper lip with the voice; rests as in the picture
    levelS = smooth(levelS, level, 18, dt);
    const target = mood === "speaking" ? 0.28 + 1.0 * Math.min(1, levelS * 1.4)
      : mood === "happy" ? 1.12 : mood === "thinking" ? 0.55 : mood === "sleepy" ? 0.35 : 1;
    mouthOpen = smooth(mouthOpen, target, mood === "speaking" ? 22 : 5, dt);
    const m = geo.mouth;
    const sx = 0.94 + 0.08 * Math.min(mouthOpen, 1.2);
    fctx.drawImage(L.mouth, m.x + (m.w * (1 - sx)) / 2, m.y + 2, m.w * sx, m.h * mouthOpen);
  }

  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const minGap = opts.small ? 50 : 33;
    if (now - lastDraw < minGap) return;
    const dt = Math.min(0.1, (now - (last || now)) / 1000);
    last = now; lastDraw = now;
    draw(now, dt);
  }

  function draw(now: number, dt: number) {
    if (!L) return;
    size();
    drawFace(now, dt);
    const t = (now - t0) / 1000;
    const W = canvas.width, H = canvas.height;
    const fw = face.width, fh = face.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // body motion
    const period = mood === "sleepy" ? 5.5 : 3.6;
    const breathe = Math.sin((t / period) * Math.PI * 2);
    let sx = 1 + 0.012 * breathe, sy = 1 + 0.02 * breathe, dy = -0.008 * fh * (breathe + 1), rot = 0;
    if (mood === "speaking") { sy += 0.03 * levelS; sx += 0.015 * levelS; dy -= 0.025 * fh * levelS; }
    if (mood === "happy") {
      const p = (t % 1.15) / 1.15;
      const lift = p < 0.18 ? 0 : p < 0.75 ? Math.sin(((p - 0.18) / 0.57) * Math.PI) : 0;
      const squash = p < 0.18 ? Math.sin((p / 0.18) * Math.PI) : p > 0.75 ? Math.sin(((p - 0.75) / 0.25) * Math.PI) : 0;
      dy -= lift * 0.1 * fh; sx += 0.06 * squash - 0.03 * lift; sy += -0.06 * squash + 0.04 * lift;
    }
    if (mood === "thinking") rot = -0.05 * (0.5 + 0.5 * Math.sin(t * 1.4));
    const baseX = W / 2, baseY = H - fh * RIG_PAD;   // his base where the still's base is
    ctx.translate(baseX, baseY + dy);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    // glow behind him
    const pulse = 0.55 + 0.15 * Math.sin(t * 2.1) + 0.3 * levelS;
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
    const amp = fw * (mood === "happy" ? 0.03 : mood === "speaking" ? 0.024 : mood === "sleepy" ? 0.012 : 0.02);
    const speed = mood === "happy" ? 2.4 : mood === "sleepy" ? 0.9 : 1.6;
    const margin = (warp.width - fw) / 2;
    wctx.setTransform(1, 0, 0, 1, 0, 0);
    wctx.clearRect(0, 0, warp.width, warp.height);
    for (let y = 0; y < fh; y += strip) {
      const h = Math.min(strip, fh - y);
      const k = y < still ? Math.pow((still - y) / still, 1.8) : 0;
      if (k === 0) { wctx.drawImage(face, 0, y, fw, fh - y, margin, y, fw, fh - y); break; }
      const off = amp * k * (Math.sin(t * speed * 2 * Math.PI * 0.55 + y / fh * 7) * 0.7 + Math.sin(t * speed * 2 * Math.PI * 1.3 + y / fh * 15) * 0.3);
      const lift = Math.round(k * fh * 0.012 * Math.sin(t * speed * 2.2 + 1.3));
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
    start() { if (running) return; running = true; last = 0; raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); },
    destroy() { running = false; cancelAnimationFrame(raf); },
  };
}
