import { flamePaint, talkingBody, talkingSparks, type FlamePaint } from "./drawTalkingFlame";
import type { Pose, ShyraqFrame } from "./shyraqMotion";

type Ctx = CanvasRenderingContext2D;
const ink = "#421e21";
const gold = "#ffbb38";
const tau = Math.PI * 2;
const faceX = 192, faceY = 241;

function oval(c: Ctx, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient) {
  c.fillStyle = fill;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, tau);
  c.fill();
}

function eyes(c: Ctx, p: Pose, blink: number, paint?: FlamePaint) {
  for (const side of [-1, 1]) {
    const shut = Math.max(p.lids, blink, side > 0 ? p.wink : 0);
    const half = Math.min(1, shut);
    const x = side * 41 + p.x, y = -14 + p.y;
    const cheekX = side * 64 + p.x * .6;
    const cheekY = 11 + p.y - 4 * half;
    c.save();
    c.translate(cheekX, cheekY);
    c.scale(1, .59);
    const blush = c.createRadialGradient(0, 0, 2, 0, 0, 23);
    blush.addColorStop(0, paint?.([255, 103, 81], [255, 48, 46], [132, 127, 250]) ?? "#ff6751");
    blush.addColorStop(.57, paint?.([255, 112, 75], [254, 43, 55], [136, 145, 251], .65) ?? "#ff704baf");
    blush.addColorStop(1, "#ff7c3900");
    c.globalAlpha = .42 + .49 * p.blush;
    oval(c, 0, 0, 23, 23, blush);
    oval(c, -6, -5, 4, 2.35, "#fff4b489");
    oval(c, 3, -6, 1.8, 1.8, "#fff4b482");
    c.restore();

    c.save();
    c.translate(x, y);
    c.rotate(-side * .045);
    const h = 18.7 * p.eyes, w = 14.4 + (p.eyes - 1) * 9;
    if (half < .98) {
      c.save();
      c.globalAlpha = Math.min(1, (1 - half) * 4);
      c.scale(1, Math.max(.06, 1 - half));
      const iris = c.createLinearGradient(0, -h, 0, h);
      iris.addColorStop(0, "#2b1621");
      iris.addColorStop(.58, "#48202a");
      iris.addColorStop(1, paint?.([170, 71, 30], [194, 41, 56], [56, 98, 183]) ?? "#aa471e");
      oval(c, 0, 0, w, h, iris);
      c.strokeStyle = "#492124";
      c.lineWidth = 2.25;
      c.stroke();
      oval(c, p.x * .16, -h * .15 + p.y * .19, w * .85, h * .8, "#271523");
      oval(c, -w * .31, -h * .42, w * .35, w * .35, "#fffdf5");
      oval(c, w * .37, h * .24, w * .14, w * .14, "#ffeab1");
      oval(c, -.9, h * .79, w * .33, 1.5, "#ffc56579");
      c.restore();
    }
    if (half > .45) {
      c.globalAlpha = Math.min(1, (half - .45) * 2.7);
      const bend = p.curve * (1 - blink) * half;
      c.beginPath();
      c.moveTo(-14, bend * 6);
      c.quadraticCurveTo(0, -bend * 16, 14, bend * 6);
      c.lineWidth = 7;
      c.strokeStyle = ink;
      c.stroke();
    }
    c.restore();

    // Tapered brows tilt and lift independently, including in the middle of a word.
    c.save();
    c.translate(side * 42 + p.x * .65, -44 - p.brows * 7 - p.arch * side * 7 + p.y * .56);
    c.scale(side, 1);
    c.rotate(.09 + p.slope * .57);
    c.globalAlpha = Math.min(1, p.brows + .23);
    c.fillStyle = paint?.([115, 48, 26], [94, 15, 36], [19, 57, 112]) ?? "#73301a";
    c.beginPath();
    c.moveTo(-13, 1);
    c.bezierCurveTo(-9, -8, 6, -9, 14, 1);
    c.quadraticCurveTo(15, 4, 11, 3);
    c.quadraticCurveTo(1, -2.7, -9, 4);
    c.quadraticCurveTo(-14, 6, -13, 1);
    c.fill();
    c.restore();
  }
}

function mouth(c: Ctx, { p, jaw, shape }: ShyraqFrame) {
  // A single continuous contour, including the surprised O and closed M/B/P.
  const talk = Math.min(1, jaw * 2.6);
  const sound = (1 - shape.seal) * jaw;
  const round = p.round * (1 - talk) + shape.round * talk;
  const open = (1 - talk) * (p.grin * 23 + p.round * 23) + sound * (14 + 23 * shape.opening);
  const width = 19 + Math.max(0, p.smile - .7) * 7 + (1 - talk) * p.grin * 6
    + shape.wide * talk * 7 - round * 8 - shape.seal * talk * 2;
  const bend = p.smile * (1 - round) * (1 - talk * .55) * 15;
  const top = bend * (1 - Math.min(1, open / 18) * .8) - open * (.25 + .42 * round);
  const bottom = top + open * 1.34;
  const corner = 13 + round * 7;
  const skew = p.skew * 4 * (1 - round);
  c.save();
  c.translate(p.x * .85 + p.skew * 2, p.y * .74 + corner);
  c.fillStyle = ink;
  c.strokeStyle = ink;
  c.lineWidth = 5.8 - Math.min(2.7, open * .15);
  c.beginPath();
  c.moveTo(-width, skew);
  c.bezierCurveTo(-width * (.58 + .4 * round), top + skew, width * (.58 + .4 * round), top - skew, width, -skew);
  c.bezierCurveTo(width * (.65 + .35 * round), bottom - skew, -width * (.65 + .35 * round), bottom + skew, -width, skew);
  c.closePath();
  c.fill();
  c.stroke();
  if (open > 3) {
    c.clip();
    oval(c, 1, bottom * .75 + 2, width * .8, open * .47, "#f36b68");
    oval(c, -3, bottom * .75 - open * .21, width * .43, open * .12, "#ff9890");
    if (p.grin > .24 && round < .35 && open > 8) {
      oval(c, 0, .75 * top - 4, width * .78, 7.1, "#fff8dc");
    }
  }
  c.restore();
}

function arm(c: Ctx, side: number, x: number, y: number, palm: number, thumb: number, paint?: FlamePaint) {
  c.save();
  c.scale(side, 1);
  const raised = Math.max(0, Math.min(1, (54 - y) / 70));
  const elbowX = Math.max(88, (95 + x) * .5 + 24 - 7 * raised);
  const elbowY = 74 - 44 * raised;
  const skin = c.createLinearGradient(95, 30, x, y);
  const outlineColor = paint?.([200, 82, 25], [173, 16, 45], [25, 101, 185]) ?? "#c85219";
  skin.addColorStop(0, paint?.([255, 159, 36], [243, 43, 36], [60, 163, 249]) ?? "#ff9f24");
  skin.addColorStop(1, paint?.([255, 203, 76], [255, 91, 62], [97, 226, 255]) ?? "#ffcb4c");
  c.beginPath();
  c.moveTo(96, 32);
  c.quadraticCurveTo(elbowX, elbowY, x, y);
  c.lineWidth = 21;
  c.strokeStyle = outlineColor;
  c.stroke();
  c.lineWidth = 15.5;
  c.strokeStyle = skin;
  c.stroke();

  c.translate(x, y);
  c.rotate((x - 132) * .023 * raised);
  const glove = c.createLinearGradient(-4, -20, 6, 14);
  glove.addColorStop(0, paint?.([255, 237, 134], [255, 163, 112], [214, 254, 255]) ?? "#ffed86");
  glove.addColorStop(.55, paint?.([255, 213, 83], [255, 89, 65], [111, 226, 255]) ?? "#ffd553");
  glove.addColorStop(1, paint?.([255, 187, 56], [244, 47, 45], [55, 172, 254]) ?? gold);
  // Draw the contours together so the thumb flows into a single soft mitten.
  for (const outline of [true, false]) {
    c.fillStyle = glove;
    c.strokeStyle = outlineColor;
    c.lineWidth = 5.2;
    if (thumb > .03 || palm > .03) {
      const dx = -9 - 6 * palm;
      c.beginPath();
      c.ellipse(dx, -3 - 11 * thumb - 4 * palm, 5.6, 6 + 6 * thumb + 4 * palm, -.42 - .2 * palm, 0, tau);
      if (outline) c.stroke(); else c.fill();
    }
    c.beginPath();
    c.ellipse(0, -4 * palm, 13.1 + thumb, 13.5 + 5 * palm, 0, 0, tau);
    if (outline) c.stroke(); else c.fill();
  }
  oval(c, -3, -7 - 8 * palm, 5, 2.5, "#fff5ad");
  c.restore();
}

function sparkles(c: Ctx, time: number, amount: number) {
  if (amount < .015) return;
  c.save();
  for (let i = 0; i < 9; i++) {
    const phase = (time * .74 + i * .393) % 1;
    const size = (i % 3 === 0 ? 9 : 6) * Math.sin(phase * Math.PI);
    const x = 192 + (i % 2 ? 1 : -1) * (72 + (i * 31) % 90 + phase * 8);
    const y = 162 - phase * 123 + (i % 4) * 19;
    c.globalAlpha = Math.min(1, amount * 1.4) * Math.sin(phase * Math.PI);
    c.fillStyle = i % 2 ? "#ffb21d" : "#ffdf62";
    c.beginPath();
    c.moveTo(x, y - size * 1.5);
    c.quadraticCurveTo(x, y, x + size, y);
    c.quadraticCurveTo(x, y, x, y + size * 1.5);
    c.quadraticCurveTo(x, y, x - size, y);
    c.quadraticCurveTo(x, y, x, y - size * 1.5);
    c.fill();
  }
  c.restore();
}

// The animated flame contains several overlapping gradients. Fading each
// fill individually changes its colour and makes the centre flash. Blend the
// finished bodies with complementary weights on one reusable transparent layer.
const transitions = new WeakMap<Ctx, Ctx>();
function blendBody(c: Ctx, image: CanvasImageSource, f: NonNullable<ShyraqFrame["flame"]>, paint: FlamePaint) {
  let layer = transitions.get(c);
  if (!layer) {
    const canvas = c.canvas.ownerDocument?.createElement("canvas");
    const buffer = canvas?.getContext("2d");
    if (buffer) transitions.set(c, layer = buffer);
  }
  if (!layer) {
    c.drawImage(image, -faceX, -faceY, 384, 384);
    c.save();
    c.globalAlpha = f.amount;
    talkingBody(c, f, paint);
    c.restore();
    return;
  }
  const { width, height } = c.canvas;
  if (layer.canvas.width !== width) layer.canvas.width = width;
  if (layer.canvas.height !== height) layer.canvas.height = height;
  layer.clearRect(0, 0, width, height);
  layer.save();
  layer.setTransform(c.getTransform());
  layer.lineJoin = layer.lineCap = "round";
  talkingBody(layer, f, paint);
  layer.save();
  layer.resetTransform();
  layer.globalCompositeOperation = "destination-out";
  layer.globalAlpha = 1 - f.amount;
  layer.fillRect(0, 0, width, height);
  layer.restore();
  layer.globalCompositeOperation = "lighter";
  layer.globalAlpha = 1 - f.amount;
  layer.drawImage(image, -faceX, -faceY, 384, 384);
  layer.restore();
  c.save();
  c.resetTransform();
  c.drawImage(layer.canvas, 0, 0);
  c.restore();
}

export function drawShyraq(c: Ctx, flame: CanvasImageSource, frame: ShyraqFrame) {
  const { p, time, blink } = frame;
  const paint = frame.flame && flamePaint(frame.flame);
  c.save();
  c.scale(c.canvas.width / 384, c.canvas.height / 384);
  c.clearRect(0, 0, 384, 384);
  c.lineCap = "round";
  c.lineJoin = "round";
  const height = Math.max(0, p.lift);
  oval(c, faceX, 352, 82 - height * 1.5, 10 - height * .25, "#45182722");
  const glow = c.createRadialGradient(faceX, 198, 40, faceX, 198, 183);
  glow.addColorStop(0, paint?.([255, 172, 54], [253, 45, 34], [86, 201, 255], .69) ?? "#ffac36b0");
  glow.addColorStop(.65, paint?.([255, 184, 51], [255, 79, 45], [71, 178, 255], .39) ?? "#ffb83363");
  glow.addColorStop(1, "#ff942300");
  c.globalAlpha = Math.min(1, p.glow);
  oval(c, faceX, 198, 183, 183, glow);
  c.globalAlpha = 1;
  if (frame.flame && paint) talkingSparks(c, frame.flame, paint, frame.flame.amount);
  c.save();
  c.translate(faceX, faceY - p.lift);
  c.rotate(p.tilt * Math.PI / 180);
  c.scale(1 - p.stretch * .52, 1 + p.stretch);
  // Round both the resting and expressive flame around the same face.
  // Keep eyes, smile and arms independent of the body proportions.
  c.save();
  c.scale(1.12, .87);
  if (frame.flame && paint) {
    if (frame.flame.amount < 1) blendBody(c, flame, frame.flame, paint);
    else talkingBody(c, frame.flame, paint);
  }
  else c.drawImage(flame, -faceX, -faceY, 384, 384);
  c.restore();
  eyes(c, p, blink, paint);
  mouth(c, frame);
  arm(c, -1, p.lx, p.ly, 0, 0, paint);
  arm(c, 1, p.rx, p.ry, p.palm, p.thumb, paint);
  c.restore();
  sparkles(c, time, p.sparks * (1 - (frame.flame?.amount ?? 0)));
  if (frame.sleep) {
    c.fillStyle = "#9c88c5";
    for (let i = 0; i < 2; i++) {
      const t = (time * .45 + i * .5) % 1;
      c.globalAlpha = Math.sin(t * Math.PI);
      c.font = "bold " + (20 + t * 14) + "px system-ui, sans-serif";
      c.fillText("z", 258 + 47 * t, 155 - 82 * t);
    }
  }
  c.restore();
}
