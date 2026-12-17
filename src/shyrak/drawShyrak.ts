/**
 * Shyraq in the campfire shell: a cream flame with orange-rimmed round eyes, warm cheeks and a
 * bluish see-through base, drawn on a canvas from the same motion rig as the rest of the app
 * (`createMotion` in shyraqMotion.ts: breathing, glances, blinks, moods). Only the look differs.
 * Skins are colour sets of one drawing, so a bought flame never needs a new picture.
 */
import type { ShyraqFrame } from "@/lib/shyraqMotion";

export type SkinId = "classic" | "moon" | "emerald" | "amethyst" | "gold";
export interface Skin { id: SkinId; price: number; body: [string, string, string]; rim: string; cheek: string; base: string; glow: string; crown?: boolean }

export const SKINS: Skin[] = [
  { id: "classic", price: 0, body: ["#fffaf0", "#ffe6c2", "#f3b26a"], rim: "#ec8526", cheek: "#ff9548", base: "#a8c8ff", glow: "#ffb35a" },
  { id: "moon", price: 120, body: ["#f6f9ff", "#d5e2ff", "#8ea9ee"], rim: "#4a6fd4", cheek: "#9db3ff", base: "#c6d8ff", glow: "#8fb0ff" },
  { id: "emerald", price: 160, body: ["#effff6", "#b6f0d0", "#47c98c"], rim: "#1c9a5f", cheek: "#5fdc9f", base: "#a9f0d9", glow: "#5fe0a4" },
  { id: "amethyst", price: 200, body: ["#fbf3ff", "#dcc6ff", "#a27af0"], rim: "#7449d4", cheek: "#c48cff", base: "#c7b4ff", glow: "#b28cff" },
  { id: "gold", price: 300, body: ["#fffbe8", "#ffe589", "#f0b12c"], rim: "#d18210", cheek: "#ffb03a", base: "#ffe2a6", glow: "#ffc94a", crown: true },
];
/** Bought skins live in the profile's `unlockedAvatars` (same transaction as heroes) under this prefix. */
export const SKIN_PREFIX = "shyrak-skin-";
export const skinById = (id: string | null | undefined) => SKINS.find(s => s.id === id) ?? SKINS[0];

type Ctx = CanvasRenderingContext2D;
const S = 256;

/** The flame outline around (0,0), the centre of the round body; tips sway with `t`. */
function bodyPath(c: Ctx, t: number, sway: number) {
  const w1 = Math.sin(t * 3.1) * 5 * sway, w2 = Math.sin(t * 2.3 + 1) * 6 * sway, w3 = Math.sin(t * 3.7 + 2) * 4 * sway;
  c.beginPath();
  c.moveTo(0, 74);
  c.bezierCurveTo(-52, 74, -80, 44, -78, 6);
  c.bezierCurveTo(-77, -22, -64, -40, -52 + w3, -58);
  c.bezierCurveTo(-50, -40, -44, -34, -36, -32);
  c.bezierCurveTo(-36, -64, -14 + w2, -92, 6 + w1, -128);
  c.bezierCurveTo(12, -100, 26, -84, 28, -58);
  c.bezierCurveTo(36, -66, 46 - w3, -78, 54 - w3, -84);
  c.bezierCurveTo(56, -60, 74, -36, 78, 2);
  c.bezierCurveTo(80, 44, 52, 74, 0, 74);
  c.closePath();
}

function eye(c: Ctx, x: number, y: number, look: { x: number; y: number }, open: number, skin: Skin, happy: number) {
  // Big round eye with a thick orange rim, as on the recorded mascot.
  const rx = 17, ry = 21;
  c.save();
  c.translate(x, y);
  if (open < .2 || happy > .6) {
    // Closed or laughing: an arc in the rim colour.
    c.strokeStyle = skin.rim; c.lineWidth = 6; c.lineCap = "round";
    c.beginPath();
    if (happy > .6) c.arc(0, 6, 13, Math.PI * 1.15, Math.PI * 1.85); else { c.moveTo(-13, 2); c.quadraticCurveTo(0, 9, 13, 2); }
    c.stroke(); c.restore(); return;
  }
  const h = ry * Math.max(.15, open);
  c.fillStyle = skin.rim;
  c.beginPath(); c.ellipse(0, 0, rx + 5, h + 5, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#fffdf7";
  c.beginPath(); c.ellipse(0, 0, rx, h, 0, 0, Math.PI * 2); c.fill();
  c.save();
  c.beginPath(); c.ellipse(0, 0, rx, h, 0, 0, Math.PI * 2); c.clip();
  c.fillStyle = "#7a2f14";
  c.beginPath(); c.ellipse(look.x * 8, look.y * 8 + 3, 5.4, 7 * Math.min(1, open + .2), 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#fff";
  c.beginPath(); c.arc(look.x * 8 - 2, look.y * 8, 1.8, 0, Math.PI * 2); c.fill();
  c.restore();
  c.restore();
}

/** Mouth: a small smile, an open laugh (grin) or the speaking jaw from the voice. */
function mouth(c: Ctx, frame: ShyraqFrame) {
  const { p } = frame;
  const jaw = Math.max(0, Math.min(1, frame.jaw ?? 0));
  const shape = frame.shape ?? { round: 0, wide: 0, opening: 0, seal: 0 };
  const open = Math.max(jaw, p.grin * .55);
  c.save();
  c.translate(p.skew * 3, 34);
  if (open < .08) {
    const smile = Math.max(-.4, Math.min(1.2, p.smile));
    c.strokeStyle = "#8a3216"; c.lineWidth = 3.4; c.lineCap = "round";
    c.beginPath(); c.moveTo(-10, 0); c.quadraticCurveTo(0, 10 * smile, 10, 0); c.stroke();
  } else {
    const w = 11 + 5 * shape.wide - 4 * shape.round, h = 4 + 13 * open;
    c.fillStyle = "#a3341b";
    c.beginPath(); c.moveTo(-w, -2); c.quadraticCurveTo(0, -4 + (p.smile > .6 ? 3 : 0), w, -2); c.quadraticCurveTo(w * .7, h, 0, h); c.quadraticCurveTo(-w * .7, h, -w, -2); c.fill();
    c.fillStyle = "#ff8a74";
    c.beginPath(); c.ellipse(0, h * .72, w * .45, h * .25, 0, 0, Math.PI * 2); c.fill();
  }
  c.restore();
}

function crown(c: Ctx) {
  c.save();
  c.translate(0, -118);
  const g = c.createLinearGradient(0, -18, 0, 12);
  g.addColorStop(0, "#fff1a8"); g.addColorStop(1, "#d79312");
  c.fillStyle = g; c.strokeStyle = "#8a5208"; c.lineWidth = 2.5;
  c.beginPath();
  c.moveTo(-22, 10); c.lineTo(-26, -12); c.lineTo(-12, -2); c.lineTo(0, -20); c.lineTo(12, -2); c.lineTo(26, -12); c.lineTo(22, 10); c.closePath();
  c.fill(); c.stroke();
  c.restore();
}

/** One frame. `look` is where the eyes point (-1…1), `still` drops sway and sparks. */
export function drawShyrak(c: Ctx, frame: ShyraqFrame, skin: Skin, look: { x: number; y: number }, still = false) {
  const { p, blink, time } = frame;
  const t = still ? 0 : time;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.scale(c.canvas.width / S, c.canvas.height / S);
  // Glow behind the body.
  const glow = c.createRadialGradient(128, 150, 20, 128, 150, 128);
  glow.addColorStop(0, skin.glow + "cc"); glow.addColorStop(.45, skin.glow + "55"); glow.addColorStop(1, skin.glow + "00");
  c.fillStyle = glow;
  c.fillRect(0, 0, S, S);

  c.translate(128, 160 - p.lift * .8);
  c.rotate(p.tilt * Math.PI / 360);
  const squash = 1 + Math.sin(t * 2.2) * .015;
  c.scale(2 - squash, squash);
  bodyPath(c, t, still ? 0 : 1);
  const fill = c.createRadialGradient(-10, 4, 10, 0, 6, 104);
  fill.addColorStop(0, "#ffffff"); fill.addColorStop(.35, skin.body[0]); fill.addColorStop(.75, skin.body[1]); fill.addColorStop(1, skin.body[2]);
  c.save();
  c.shadowColor = skin.glow; c.shadowBlur = 28;
  c.fillStyle = fill;
  c.fill();
  c.restore();
  // The see-through cool base.
  c.save();
  c.clip();
  const base = c.createLinearGradient(0, 20, 0, 76);
  base.addColorStop(0, skin.base + "00"); base.addColorStop(1, skin.base + "cc");
  c.fillStyle = base;
  c.fillRect(-90, 20, 180, 60);
  // Warm tips.
  const tips = c.createLinearGradient(0, -130, 0, -30);
  tips.addColorStop(0, skin.rim + "aa"); tips.addColorStop(1, skin.rim + "00");
  c.fillStyle = tips;
  c.fillRect(-90, -130, 180, 100);
  c.restore();
  if (skin.crown) crown(c);

  // Cheeks: soft orange blush under the eyes.
  for (const side of [-1, 1]) {
    const cheek = c.createRadialGradient(side * 46, 26, 2, side * 46, 26, 22);
    cheek.addColorStop(0, skin.cheek + "d9"); cheek.addColorStop(1, skin.cheek + "00");
    c.globalAlpha = .55 + .45 * Math.min(1, p.blush);
    c.fillStyle = cheek;
    c.beginPath(); c.ellipse(side * 46, 26, 24, 16, 0, 0, Math.PI * 2); c.fill();
  }
  c.globalAlpha = 1;
  const open = (1 - Math.max(blink, p.lids * .9)) * Math.min(1.2, p.eyes);
  const gaze = { x: Math.max(-1, Math.min(1, look.x + p.x / 30)), y: Math.max(-1, Math.min(1, look.y + p.y / 30)) };
  const happy = p.lids > .5 && p.curve > 0 ? p.lids : 0;
  eye(c, -27, 2, gaze, open, skin, happy);
  eye(c, 27, 2, gaze, p.wink > .5 ? 0 : open, skin, happy);
  mouth(c, frame);
  c.restore();
  if (frame.sleep) {
    c.fillStyle = "#c9d6ff";
    for (let i = 0; i < 2; i++) {
      const t = (time * .45 + i * .5) % 1;
      c.globalAlpha = Math.sin(t * Math.PI);
      c.font = "bold " + (12 + t * 9) + "px system-ui, sans-serif";
      c.fillText("z", 176 + 30 * t, 70 - 50 * t);
    }
    c.globalAlpha = 1;
  }

  if (!still) {
    // A few sparks drifting up around him.
    for (let i = 0; i < 7; i++) {
      const k = (t * (.22 + i * .03) + i * .37) % 1;
      const x = 128 + Math.sin(i * 2.1 + t * .9) * (40 + i * 7) ;
      const y = 210 - k * 190;
      c.globalAlpha = Math.sin(k * Math.PI) * .9;
      c.fillStyle = i % 2 ? "#ffd27a" : "#ffad4d";
      c.beginPath(); c.arc(x, y, 1.6 + (i % 3) * .6, 0, Math.PI * 2); c.fill();
    }
    c.globalAlpha = 1;
  }
  c.restore();
}
