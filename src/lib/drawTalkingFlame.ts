import type { FlameFrame } from "./flameResponse";

type Ctx = CanvasRenderingContext2D;
type Swatch = readonly [number, number, number];

// In-between colours are blended on the actual contours, including the hands.
// The eyes, highlights and mouth never pass through a hue filter.
export function flamePaint({ heat, frost }: FlameFrame) {
  return (gold: Swatch, red: Swatch, ice: Swatch, alpha = 1) => {
    const channel = (i: number) => Math.round(gold[i] + (red[i] - gold[i]) * heat + (ice[i] - gold[i]) * frost);
    return 'rgba(' + channel(0) + ',' + channel(1) + ',' + channel(2) + ',' + alpha + ')';
  };
}
export type FlamePaint = ReturnType<typeof flamePaint>;

const tau = 2 * Math.PI;
function fleck(c: Ctx, x: number, y: number, w: number, h: number, angle: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, w, h, angle, 0, tau);
  c.fill();
}

function glint(c: Ctx, x: number, y: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x, y - r * 1.36);
  c.quadraticCurveTo(x + r * .09, y - r * .1, x + r, y);
  c.quadraticCurveTo(x + r * .09, y + r * .1, x, y + r * 1.36);
  c.quadraticCurveTo(x - r * .09, y + r * .1, x - r, y);
  c.quadraticCurveTo(x - r * .09, y - r * .1, x, y - r * 1.36);
  c.fill();
}

/** The contour is attached at the cheeks. Two secondary flames and the main tip
 * travel at different speeds. Wider at the base on a beat, then taller above it. */
export function talkingBody(c: Ctx, f: FlameFrame, paint: FlamePaint) {
  const { energy, plume, tilt, heat, frost, joy, wonder, pride, laugh, beat, phase: t, still } = f;
  const wave = (a: number) => still ? 0 : Math.sin(a);
  const active = .4 + .72 * plume + .43 * heat;
  const bend = active * (22 * wave(t) + 8 * wave(t * 1.8 - .8)) + tilt * 35;
  const chuckle = laugh * wave(4 * t - .55);
  const tipX = 5 + bend - frost * 42 - 21 * wonder - 23 * pride + 41 * chuckle;
  const tipY = Math.max(-211 + wonder * 8 + 49 * pride, 14 * laugh + beat * 17 - 12 * wonder - 193 - plume * 22 - heat * 14 + frost * 40 - joy * 7 + 6 * wave(t + .9) - tilt * 10);
  const sideX = -89 - wonder * 13 + 10 * chuckle - heat * 13 + 13 * active * wave(t * 1.3 + 2);
  const sideY = -111 - 22 * pride - 14 * wonder - 36 * laugh + 26 * chuckle - heat * 45 - plume * 23 + frost * 37 + 10 * wave(t * 1.5 + .9);
  const right = Math.min(1, .09 + heat * .94 + plume * .53 + joy * .19 + .68 * pride + .51 * wonder + .62 * laugh);
  const rx = 92 + 13 * right + 6 * wave(t * 1.6 - .7);
  const ry = -65 - 76 * right - 24 * chuckle + 5 * wave(t * 1.8);
  const arc = 6 * active * wave(t * 1.2 - .5);
  const edge = paint([228 + 18 * laugh, 69 - 17 * laugh, 9 + 69 * laugh], [182, 9, 44], [31, 85, 204]);
  const skin = paint([255, 126 + 27 * pride, 15 + 25 * laugh], [248, 24, 37], [36, 150, 255]);
  const light = paint([255, 209 + 13 * pride, 32 + 38 * wonder], [255, 50, 29], [72, 222, 255]);
  const gleam = paint([255, 250, 177], [255, 222, 174], [224, 255, 255]);
  const core = paint([255, 247, 157], [255, 111, 95], [176, 249, 255]);
  c.save();
  const inflate = 1 + energy * .117 + heat * .041 - frost * .048 + joy * .025 + .046 * wonder + .055 * pride + laugh * (.045 + .08 * beat) + .013 * wave(t - .38);
  c.scale(inflate, 1 - .056 * energy + .045 * plume - .047 * frost);

  // A rounded, asymmetric silhouette. Keep a curved return even at the tip,
  // so that the crest looks like a lick of fire rather than a pointed hat.
  c.beginPath();
  c.moveTo(-3, 116);
  c.bezierCurveTo(-81, 116, -136, 54, -124, -10);
  c.bezierCurveTo(-116, -58, sideX + 25, sideY + 42, sideX, sideY);
  c.bezierCurveTo(sideX - 7, sideY - 11, sideX + 28, sideY - 2, -64 + arc, -85 - 7 * heat + frost * 26);
  c.bezierCurveTo(-58 + arc, -122 + frost * 22, tipX + 62 - frost * 20, tipY + 50, tipX, tipY);
  c.bezierCurveTo(tipX - 14, tipY - 12, tipX + 35, tipY - 8, tipX + 56, tipY + 24);
  c.bezierCurveTo(102 + arc - 59 * frost, -125 + frost * 38, 52 + arc, -97 + 20 * frost, 83, -60 + frost * 10);
  c.bezierCurveTo(89 + 5 * right, -54 - 3 * right + frost * 9, rx + 5, ry + 14, rx, ry);
  c.bezierCurveTo(rx - 3, ry - 10, 130 + arc * .5, -50, 124, 4);
  c.bezierCurveTo(126, 64, 71, 116, -3, 116);
  c.closePath();
  const rim = c.createLinearGradient(-28, tipY, 18, 115);
  rim.addColorStop(0, light); rim.addColorStop(.12, skin);
  rim.addColorStop(.47, edge); rim.addColorStop(.72, skin); rim.addColorStop(1, edge);
  c.fillStyle = rim;
  c.fill();
  c.lineWidth = 2.4;
  c.strokeStyle = paint([244, 131, 20], [221, 27, 53], [67, 151, 251]);
  c.stroke();
  c.clip();

  // Light flows up through the middle of the flame. The tip and wisps lag
  // behind the lower body, while the area holding the face stays quiet.
  const pool = c.createRadialGradient(-7, 4, 12, 0, 5, 139);
  pool.addColorStop(0, gleam);
  pool.addColorStop(.44, core);
  pool.addColorStop(.68, light);
  pool.addColorStop(.83, skin);
  pool.addColorStop(1, paint([255, 112, 4], [255, 18, 56], [42, 103, 255], 0));
  c.fillStyle = pool;
  c.fillRect(-144, -144, 288, 269);

  const stream = c.createLinearGradient(0, tipY, 0, 40);
  stream.addColorStop(0, paint([255, 226, 41], [255, 99, 29], [91, 237, 255], .18));
  stream.addColorStop(.4, light);
  stream.addColorStop(.72, core);
  stream.addColorStop(1, paint([255, 250, 152], [255, 154, 94], [167, 249, 255], 0));
  c.fillStyle = stream;
  c.beginPath();
  c.moveTo(-99, 14);
  c.bezierCurveTo(-92, -92, tipX + 44, tipY + 100, tipX + 32, tipY + 28);
  c.bezierCurveTo(tipX + 83, tipY + 84, 9 + arc, -114, 60, -65);
  c.bezierCurveTo(83, -40, 97, -22, 93, 34);
  c.quadraticCurveTo(-4, 80, -99, 14);
  c.fill();

  // A moving reflection along the left edge and a smaller one inside the crest.
  c.fillStyle = paint([255, 235, 113], [255, 140, 76], [158, 248, 255], .67);
  c.beginPath();
  c.moveTo(-120, 7);
  c.bezierCurveTo(-123, -48, sideX + 22, sideY + 39, sideX + 5, sideY + 7);
  c.bezierCurveTo(sideX + 46, sideY + 41, -104, -54, -120, 7);
  c.fill();
  c.fillStyle = paint([255, 241, 116], [255, 157, 81], [205, 255, 255], .63);
  c.beginPath();
  c.moveTo(tipX + 6, tipY + 1);
  c.bezierCurveTo(tipX + 62, tipY + 36, -9 + arc, -131 + frost * 26, -48 + arc, -88 + frost * 20);
  c.bezierCurveTo(-35 + arc, -126 + frost * 20, tipX + 44, tipY + 41, tipX + 6, tipY + 1);
  c.fill();

  const bounce = c.createRadialGradient(-17, 6, 9, 0, 3, 103);
  bounce.addColorStop(0, paint([255, 253, 191], [255, 168, 141], [229, 255, 255], .95));
  bounce.addColorStop(.68, paint([255, 234, 81], [255, 105, 101], [117, 230, 255], .42));
  bounce.addColorStop(1, paint([255, 225, 46], [255, 101, 87], [117, 230, 255], 0));
  c.fillStyle = bounce;
  c.fillRect(-122, -106, 244, 230);
  c.fillStyle = paint([255, 161, 0], [245, 8, 48], [18, 108, 246], .46);
  c.beginPath();
  c.moveTo(-117, 32);
  c.bezierCurveTo(-82, 111, 54, 145, 117, 20);
  c.quadraticCurveTo(87, 136, -3, 131);
  c.quadraticCurveTo(-83, 136, -117, 32);
  c.fill();
  // A translucent rim on the shadow side curves back under the chin.
  const rimLight = c.createRadialGradient(-12, -6, 76, -4, -5, 133);
  rimLight.addColorStop(0, paint([255, 205, 54], [255, 57, 40], [65, 207, 255], 0));
  rimLight.addColorStop(.52, paint([255, 121, 21], [226, 2, 58], [28, 113, 244], .38));
  rimLight.addColorStop(.81, paint([250, 71, 13], [199, 4, 46], [42, 75, 204], .56));
  rimLight.addColorStop(1, paint([255, 183, 77], [255, 64, 33], [79, 219, 253], .23));
  c.fillStyle = rimLight;
  c.beginPath();
  c.moveTo(-136, -80);
  c.bezierCurveTo(-74, -42, -102, 75, 20, 85);
  c.bezierCurveTo(98, 78, 104, -21, 126, -72);
  c.lineTo(142, 120); c.lineTo(-140, 120);
  c.fill();
  c.fillStyle = paint([255, 234, 98], [255, 143, 84], [174, 247, 255], .56);
  c.beginPath();
  c.moveTo(-87, 66);
  c.bezierCurveTo(-36, 108, 15, 116, 65, 78);
  c.bezierCurveTo(22, 126, -56, 109, -87, 66);
  c.fill();
  fleck(c, -93, -32, 4.3, 12, .55, "#fffef8ad");
  fleck(c, -83, -47, 2.8, 4, .65, "#fffef8ab");
  fleck(c, 80, 53, 3.6, 11, .83, "#fffef869");
  fleck(c, 68, 64, 2.6, 2.6, 0, "#fffef878");
  if (frost > .01) {
    c.globalAlpha = frost;
    glint(c, 75, -40, 8, "#f8ffff");
    glint(c, 85, -48, 3, "#f8ffff");
    glint(c, -61, 55, 5, "#ffffffc9");
  }
  c.restore();
}

/** Small rising embers, bright four-point glints, or drifting six-point crystals. */
export function talkingSparks(c: Ctx, f: FlameFrame, paint: FlamePaint, opacity = 1) {
  const { heat, frost, joy, plume, phase, pride, wonder, laugh } = f;
  const strength = opacity * Math.min(1, .3 + Math.max(heat, frost, joy, pride, wonder, laugh) * .68 + plume * .6);
  c.save();
  // A small constellation of three gold stars for a proud moment.
  if (pride > .01) {
    c.globalAlpha = opacity * pride;
    for (let i = -1; i <= 1; i++) {
      c.save();
      c.translate(192 + 76 * i, 30 + Math.abs(i) * 20 + 4 * Math.sin(phase * 1.7 + i));
      c.rotate(i * .27 + .09 * Math.sin(phase * 1.1));
      const r = i === 0 ? 23 : 17;
      c.beginPath();
      for (let j = 0; j < 10; j++) {
        const a = j * Math.PI / 5, radius = j % 2 ? r * .54 : r;
        c.lineTo(radius * Math.sin(a), -radius * Math.cos(a));
      }
      const fill = c.createLinearGradient(0, -r, 0, r);
      fill.addColorStop(0, "#fff598"); fill.addColorStop(.53, "#ffce20"); fill.addColorStop(1, "#ff9324");
      c.fillStyle = fill;
      c.closePath(); c.fill(); c.strokeStyle = "#ec7b0e"; c.lineWidth = 3; c.stroke();
      glint(c, -r * .18, -r * .26, r * .27, "#fffce6");
      c.restore();
    }
  }
  if (wonder > .01 || laugh > .01) {
    c.globalAlpha = opacity * Math.max(wonder, laugh);
    for (const side of [-1, 1]) {
      c.save();
      c.translate(192 + side * (129 + 4 * Math.sin(phase * 2)), 102 + 78 * laugh);
      c.scale(side, 1);
      c.strokeStyle = laugh > wonder ? "#ff7341" : "#ec8120";
      c.lineWidth = 8;
      c.beginPath();
      c.moveTo(0, 0); c.lineTo(8, -24);
      c.moveTo(15, 10); c.lineTo(38, -5);
      c.moveTo(21, 27); c.lineTo(36, 29);
      c.stroke();
      c.restore();
    }
  }
  for (let i = 0; i < 13; i++) {
    const age = (phase * (.085 + .012 * (i % 4)) + i * .38196) % 1;
    const a = Math.sin(age * Math.PI);
    const side = i % 2 ? 1 : -1;
    const x = 192 + side * (121 + i * 19 % 48 + 9 * Math.sin(i + age * 4) - 43 * age);
    const y = 207 - 187 * age + (i % 3) * 10;
    const r = (4.2 + (i * 7 % 6)) * (.56 + strength * .5) * a;
    c.globalAlpha = strength * a * (1 - frost) * (1 - .73 * Math.max(pride, wonder, laugh));
    if (i % 3) {
      fleck(c, x, y, r * .63, r * 1.13, side * .37 * Math.sin(i + age * 6), paint([255, 172, 13], [255, 59, 32], [62, 187, 245]));
      fleck(c, x - .15 * r, y + .24 * r, r * .28, r * .55, 0, "#fff5a2");
    } else glint(c, x, y, r * 1.26, paint([255, 172, 18], [255, 89, 21], [161, 230, 242]));
    if (frost > .01) {
      c.save();
      c.translate(x, 237 - y + 12);
      c.rotate(i + age * 2);
      c.globalAlpha = strength * a * frost;
      c.strokeStyle = i % 2 ? "#3a9bee" : "#54ccef";
      c.lineWidth = 2.15;
      c.scale(1.4, 1.4);
      c.beginPath();
      for (let arm = 0; arm < 6; arm++) {
        c.moveTo(0, 0); c.lineTo(0, r);
        c.moveTo(-r * .25, r * .82); c.lineTo(0, r * .55); c.lineTo(r * .25, r * .82);
        c.rotate(tau / 6);
      }
      c.stroke();
      c.restore();
    }
  }
  c.restore();
}
