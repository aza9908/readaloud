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

const resting: FlameFrame = {
  heat: 0, frost: 0, joy: 0, wonder: 0, pride: 0, laugh: 0, beat: 0, side: 1,
  energy: 0, plume: 0, tilt: 0, phase: 0, still: true,
};

// One contour for the welcome card, reader and conversation. Ease its controls
// from rest instead of cross-fading two different silhouettes on a tickle.
export function bodyMotion(f?: FlameFrame & { amount: number }): FlameFrame {
  if (!f || f.amount <= 0) return resting;
  const a = f.amount;
  if (a >= 1) return f;
  return {
    ...f, energy: f.energy * a, plume: f.plume * a, tilt: f.tilt * a,
    heat: f.heat * a, frost: f.frost * a, joy: f.joy * a, wonder: f.wonder * a,
    pride: f.pride * a, laugh: f.laugh * a, beat: f.beat * a,
  };
}

// Keep the round cheeks and chin anchored to the face. Most of the
// movement belongs to the short curl, with a little lift at the sides.
export function bodyShape(f: FlameFrame) {
  const { energy, plume, tilt, heat, frost, joy, wonder, pride, laugh, beat, phase: t, still } = f;
  const wave = (a: number) => still ? 0 : Math.sin(a);
  const active = Math.min(1, plume + heat + frost + joy + wonder + pride + laugh);
  const chuckle = laugh * wave(4 * t - .55);
  const tipX = 3 + active * (12 * wave(t) + 5 * wave(t * 1.8 - .8))
    + tilt * 17 - frost * 20 - 10 * wonder - 12 * pride + 18 * chuckle;
  const tipY = Math.max(-207, -193 - plume * 7 - heat * 6 + frost * 9 - joy * 3
    + 17 * pride + 5 * beat + active * 3 * wave(t + .9));
  const sideX = -84 - wonder * 5 + 6 * chuckle - heat * 5 + 5 * active * wave(t * 1.3 + 2);
  const sideY = -104 - 8 * pride - 6 * wonder - 13 * laugh + 8 * chuckle
    - heat * 20 - plume * 9 + frost * 8 + 5 * active * wave(t * 1.5 + .9);
  const right = Math.min(1, heat + plume * .36 + joy * .16 + .55 * pride + .43 * wonder + .72 * laugh);
  const arc = 4 * active * wave(t * 1.2 - .5);
  // A breath adds volume in both axes, including at the peak of a laugh.
  const breath = .032 * energy + .009 * heat - .017 * frost + .008 * joy
    + .013 * wonder + .011 * pride + laugh * (.012 + .022 * beat) + .005 * active * wave(t - .38);
  return { tipX, tipY, sideX, sideY, right, arc, scaleX: 1.10 * (1 + breath), scaleY: .92 * (1 + breath) };
}

export function talkingBody(c: Ctx, f: FlameFrame, paint: FlamePaint) {
  const { frost } = f;
  const { tipX, tipY, sideX, sideY, right, arc, scaleX, scaleY } = bodyShape(f);
  const edge = paint([234, 73, 14], [182, 9, 44], [31, 85, 204]);
  const skin = paint([255, 130, 12], [248, 24, 37], [36, 150, 255]);
  const light = paint([255, 206, 33], [255, 50, 29], [72, 222, 255]);
  const gleam = paint([255, 250, 177], [255, 222, 174], [224, 255, 255]);
  const core = paint([255, 242, 133], [255, 111, 95], [176, 249, 255]);
  c.save();
  c.scale(scaleX, scaleY);
  c.beginPath();
  c.moveTo(-3, 116);
  c.bezierCurveTo(-76, 116, -125, 64, -125, -2);
  c.bezierCurveTo(-125, -64, sideX + 26, sideY + 38, sideX, sideY);
  c.bezierCurveTo(sideX - 6, sideY - 9, sideX + 19, sideY - 4, -63 + arc, -95);
  c.bezierCurveTo(-51 + arc, -127, tipX + 55, tipY + 54, tipX, tipY);
  c.bezierCurveTo(tipX - 10, tipY - 9, tipX + 21, tipY - 5, tipX + 42, tipY + 16);
  c.bezierCurveTo(tipX + 80, tipY + 54, 58 + arc, -110, 81, -88);
  c.bezierCurveTo(86, -83, 90 + arc, -81 - 9 * right, 95 + arc, -76 - 42 * right);
  c.bezierCurveTo(109 + arc, -62 - 30 * right, 125, -37, 125, -2);
  c.bezierCurveTo(125, 66, 73, 116, -3, 116);
  c.closePath();
  const rim = c.createLinearGradient(-28, tipY, 18, 115);
  rim.addColorStop(0, light); rim.addColorStop(.12, skin);
  rim.addColorStop(.47, edge); rim.addColorStop(.72, skin); rim.addColorStop(1, edge);
  c.fillStyle = rim;
  c.fill();
  c.lineWidth = 1.4;
  c.strokeStyle = paint([244, 131, 20], [221, 27, 53], [67, 151, 251]);
  c.stroke();
  c.clip();

  // Light flows up through the middle of the flame. The tip and wisps lag
  // behind the lower body, while the area holding the face stays quiet.
  const pool = c.createRadialGradient(-8, -6, 12, 0, 1, 134);
  pool.addColorStop(0, gleam);
  pool.addColorStop(.36, core);
  pool.addColorStop(.64, light);
  pool.addColorStop(.84, skin);
  pool.addColorStop(1, paint([255, 112, 4], [255, 18, 56], [42, 103, 255], 0));
  c.fillStyle = pool;
  c.fillRect(-144, -144, 288, 269);

  const stream = c.createLinearGradient(0, tipY, 0, 40);
  stream.addColorStop(0, paint([255, 226, 41], [255, 99, 29], [91, 237, 255], .18));
  stream.addColorStop(.4, light);
  stream.addColorStop(.72, core);
  stream.addColorStop(1, paint([255, 250, 152], [255, 154, 94], [167, 249, 255], 0));
  c.globalAlpha = .63;
  c.fillStyle = stream;
  c.beginPath();
  c.moveTo(-99, 14);
  c.bezierCurveTo(-92, -92, tipX + 44, tipY + 100, tipX + 32, tipY + 28);
  c.bezierCurveTo(tipX + 83, tipY + 84, 9 + arc, -114, 60, -65);
  c.bezierCurveTo(83, -40, 97, -22, 93, 34);
  c.quadraticCurveTo(-4, 80, -99, 14);
  c.fill();

  c.globalAlpha = 1;
  // A soft band of light follows the curl down to the brow.
  c.save();
  c.translate(tipX * .55 + 12, tipY + 72);
  c.rotate(-.68);
  c.scale(1, .47);
  const crown = c.createRadialGradient(0, 0, 1, 0, 0, 73);
  crown.addColorStop(0, paint([255, 217, 47], [255, 85, 55], [106, 236, 255], .82));
  crown.addColorStop(1, paint([255, 183, 14], [255, 74, 44], [80, 208, 255], 0));
  c.fillStyle = crown;
  c.fillRect(-74, -74, 148, 148);
  c.restore();

  // A moving reflection along the left edge and a smaller one inside the crest.
  c.fillStyle = paint([255, 235, 113], [255, 140, 76], [158, 248, 255], .41);
  c.beginPath();
  c.moveTo(-120, 7);
  c.bezierCurveTo(-123, -48, sideX + 22, sideY + 39, sideX + 5, sideY + 7);
  c.bezierCurveTo(sideX + 46, sideY + 41, -104, -54, -120, 7);
  c.fill();
  c.fillStyle = paint([255, 241, 116], [255, 157, 81], [205, 255, 255], .51);
  c.beginPath();
  c.moveTo(tipX + 6, tipY + 1);
  c.bezierCurveTo(tipX + 62, tipY + 36, -9 + arc, -131 + frost * 26, -48 + arc, -88 + frost * 20);
  c.bezierCurveTo(-35 + arc, -126 + frost * 20, tipX + 44, tipY + 41, tipX + 6, tipY + 1);
  c.fill();

  const bounce = c.createRadialGradient(-11, 14, 10, 0, 3, 98);
  bounce.addColorStop(0, paint([255, 253, 211], [255, 168, 141], [229, 255, 255], .95));
  bounce.addColorStop(.68, paint([255, 234, 81], [255, 105, 101], [117, 230, 255], .42));
  bounce.addColorStop(1, paint([255, 225, 46], [255, 101, 87], [117, 230, 255], 0));
  c.fillStyle = bounce;
  c.fillRect(-122, -106, 244, 230);
  c.fillStyle = paint([255, 161, 0], [245, 8, 48], [18, 108, 246], .28);
  c.beginPath();
  c.moveTo(-117, 32);
  c.bezierCurveTo(-82, 111, 54, 145, 117, 20);
  c.quadraticCurveTo(87, 136, -3, 131);
  c.quadraticCurveTo(-83, 136, -117, 32);
  c.fill();
  // A translucent rim on the shadow side curves back under the chin.
  const rimLight = c.createRadialGradient(-12, -6, 76, -4, -5, 133);
  rimLight.addColorStop(0, paint([255, 205, 54], [255, 57, 40], [65, 207, 255], 0));
  rimLight.addColorStop(.52, paint([255, 121, 21], [226, 2, 58], [28, 113, 244], .25));
  rimLight.addColorStop(.81, paint([250, 71, 13], [199, 4, 46], [42, 75, 204], .50));
  rimLight.addColorStop(1, paint([255, 183, 77], [255, 64, 33], [79, 219, 253], .23));
  c.fillStyle = rimLight;
  c.beginPath();
  c.moveTo(-136, -80);
  c.bezierCurveTo(-74, -42, -102, 75, 20, 85);
  c.bezierCurveTo(98, 78, 104, -21, 126, -72);
  c.lineTo(142, 120); c.lineTo(-140, 120);
  c.fill();
  c.fillStyle = paint([255, 234, 98], [255, 143, 84], [174, 247, 255], .38);
  c.beginPath();
  c.moveTo(-87, 66);
  c.bezierCurveTo(-36, 108, 15, 116, 65, 78);
  c.bezierCurveTo(22, 126, -56, 109, -87, 66);
  c.fill();
  c.globalAlpha = .75;
  fleck(c, -93, -32, 4.3, 12, .55, "#fffef8ad");
  fleck(c, -83, -47, 2.8, 4, .65, "#fffef8ab");
  fleck(c, 80, 53, 3.6, 11, .83, "#fffef869");
  fleck(c, 68, 64, 2.6, 2.6, 0, "#fffef878");
  c.globalAlpha = 1;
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
