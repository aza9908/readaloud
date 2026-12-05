import { useEffect, useRef } from "react";
import type { SubscribeVoiceLevel, VoiceShape } from "@/hooks/useGuideVoice";
import { restingMouth } from "@/lib/guideArticulation";
import flame from "@/assets/companions/shyraq-flame.webp";

export type ShyraqMood = "hello" | "listen" | "think" | "encourage" | "celebrate"
  | "surprised" | "sleep" | "oops" | "fire" | "look";
type Mood = ShyraqMood;
/** A reaction pushed from outside: the child read a word, or missed one. */
export type ShyraqBeat = "hit" | "miss";
export type SubscribeBeat = (listener: (beat: ShyraqBeat) => void) => () => void;

const size = 384;
const faceX = size * .502;
const faceY = size * .63;
// Eye styles: 0 open ovals, 1 happy arcs ^ ^, 2 closed sleepy arcs, 3 big round surprised eyes.
// tilt > 0 lifts the inner brow ends (worried), tilt < 0 lowers them (determined).
const poses = {
  hello: { lift: 0, lean: 0, gazeX: 0, gazeY: 0, eyes: 1, brow: 0, tilt: 0, smile: 1, o: 0, glow: .25, style: 0, la: .85, lb: -.35, ra: 2.45, rb: 0.35, squash: 0, sway: 0 },
  listen: { lift: 1, lean: -2, gazeX: -2, gazeY: 1, eyes: 1.12, brow: .5, tilt: .1, smile: .55, o: 0, glow: .55, style: 0, la: .85, lb: -.35, ra: 2.3, rb: 1.8, squash: 0.02, sway: -3 },
  look: { lift: 1, lean: 4, gazeX: 8, gazeY: 2, eyes: 1.05, brow: .55, tilt: .15, smile: .6, o: 0, glow: .4, style: 0, la: .85, lb: -.35, ra: 1.5, rb: 0.05, squash: 0.01, sway: 4 },
  think: { lift: -1, lean: 2.6, gazeX: 6, gazeY: -4, eyes: .85, brow: .82, tilt: -.25, smile: .15, o: 0, glow: .3, style: 0, la: .85, lb: -.35, ra: .95, rb: 2.65, squash: -0.04, sway: 8 },
  encourage: { lift: -1, lean: -2.3, gazeX: -1, gazeY: .5, eyes: .95, brow: .5, tilt: .55, smile: .85, o: 0, glow: .35, style: 0, la: .85, lb: -.35, ra: 2.05, rb: .55, squash: 0.02, sway: -2 },
  oops: { lift: -3, lean: -3, gazeX: -1, gazeY: 2, eyes: 1.12, brow: .9, tilt: 1, smile: -.35, o: 0, glow: .2, style: 0, la: 1.15, lb: 2.6, ra: 1.15, rb: 2.6, squash: -0.07, sway: 0 },
  surprised: { lift: 5, lean: 0, gazeX: 0, gazeY: -1, eyes: 1.25, brow: .9, tilt: .3, smile: 0, o: 1, glow: .7, style: 3, la: 2.55, lb: -0.35, ra: 2.55, rb: -0.35, squash: 0.1, sway: 0 },
  celebrate: { lift: 6, lean: 1.3, gazeX: 0, gazeY: -1.5, eyes: 1, brow: .45, tilt: .2, smile: 1.35, o: 0, glow: .8, style: 1, la: 2.75, lb: 0.15, ra: 2.75, rb: 0.15, squash: 0.06, sway: 0 },
  fire: { lift: 4, lean: 0, gazeX: 0, gazeY: 0, eyes: 1.08, brow: .9, tilt: -.55, smile: 1.15, o: 0, glow: 1, style: 0, la: 2.15, lb: 0.7, ra: 2.15, rb: 0.7, squash: 0.04, sway: 0 },
  sleep: { lift: -4, lean: -4, gazeX: 0, gazeY: 3, eyes: 1, brow: 0, tilt: 0, smile: .35, o: 0, glow: .05, style: 2, la: 0.15, lb: 0.55, ra: 0.15, rb: 0.55, squash: -0.06, sway: -4 },
};

type Pose = typeof poses.hello;
const poseKeys = (Object.keys(poses.hello) as (keyof Pose)[]).filter(key => key !== "style");
const shapeKeys = Object.keys(restingMouth) as (keyof VoiceShape)[];
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const ease = (value: number, target: number, seconds: number, speed: number) =>
  value + (target - value) * (1 - Math.exp(-seconds * speed));
const INK = "#4a2213";
const BROW = "#62301b";

function drawEyes(ctx: CanvasRenderingContext2D, pose: Pose, style: number, blink: number, drift: number) {
  for (const side of [-1, 1]) {
    const x = side * 29 + pose.gazeX + drift;
    const y = -13 + pose.gazeY;
    // Cheeks.
    ctx.fillStyle = style === 1 ? "#ec5f3a5c" : "#e471403d";
    ctx.beginPath();
    ctx.ellipse(side * 45, 7, 12.5, 6.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    if (style === 1 || style === 2) {
      // ^ for joy, a soft downward curve for sleep.
      ctx.lineWidth = 5.2;
      ctx.beginPath();
      if (style === 1) { ctx.moveTo(x - 10, y + 4); ctx.quadraticCurveTo(x, y - 11, x + 10, y + 4); }
      else { ctx.moveTo(x - 10, y); ctx.quadraticCurveTo(x, y + 8, x + 10, y); }
      ctx.stroke();
    } else {
      const round = style === 3;
      const w = round ? 11.5 : 9.6;
      const h = Math.max(1.4, (round ? 13.5 : 12.6) * pose.eyes * blink);
      ctx.beginPath();
      ctx.ellipse(x, y, w, h, side * -.08, 0, Math.PI * 2);
      ctx.fill();
      if (h > 4.5) {
        ctx.fillStyle = "#fff6d6";
        ctx.beginPath();
        ctx.arc(x - w * .3, y - h * .36, round ? 3.8 : 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + w * .32, y + h * .3, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (pose.brow > .04 && style !== 2) {
      const base = -33 - pose.brow * 4 + side * pose.gazeX * .4 - (style === 3 ? 4 : 0);
      const inner = -side * 9; // inner end is toward the centre
      const tilt = pose.tilt * 5.5;
      ctx.globalAlpha = Math.min(1, pose.brow);
      ctx.strokeStyle = BROW;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(x + inner, base - tilt);
      ctx.quadraticCurveTo(x, base - 5.5, x - inner, base + tilt * .6);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

function drawMouth(ctx: CanvasRenderingContext2D, pose: Pose, jaw: number, shape: VoiceShape) {
  const opening = jaw * (.23 + .77 * shape.opening) * (1 - shape.seal);
  if (pose.o > .05 && jaw < .05) {
    // A small round "o" for surprise and oops.
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(0, 11, 6 + 3 * pose.o, 4 + 6.5 * pose.o, 0, 0, Math.PI * 2);
    ctx.fill();
    if (pose.o > .5) {
      ctx.fillStyle = "#f58966";
      ctx.beginPath();
      ctx.ellipse(0, 14 + 2 * pose.o, 4.2, 2.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (pose.o > .95) return;
  }
  const width = 14 + jaw * (shape.wide * 8 - shape.round * 6 - shape.seal * 3) + Math.max(0, pose.smile - 1) * 6;
  const corner = 9;
  const smile = 19 * pose.smile * (1 - opening * .72) * (1 - jaw * shape.seal * .67);
  const upper = corner + smile - opening * 24;
  const lower = corner + smile + opening * 34;
  const grin = pose.smile > 1.1 && jaw < .05 ? (pose.smile - 1.1) * 30 : 0; // open laugh when happy
  ctx.globalAlpha = 1 - pose.o * .9;
  ctx.beginPath();
  ctx.moveTo(-width, corner);
  ctx.quadraticCurveTo(0, upper - grin * .2, width, corner);
  ctx.quadraticCurveTo(0, lower + grin, -width, corner);
  ctx.closePath();
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.strokeStyle = BROW;
  ctx.lineWidth = 4.2 - opening * 2.4;
  ctx.stroke();
  if (opening > .22 || grin > 3) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "#f58966";
    ctx.beginPath();
    ctx.ellipse(0, corner + (lower + grin - corner) * .62, width * .55, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// Arms are part of the emotion: a wave hello, a hand cupped at the ear while listening,
// pointing at the text, a hand on the chin, thumbs up, hands on cheeks for "oops", both
// arms up to celebrate. Angles: 0 points straight down, PI/2 sideways out, PI straight up;
// beyond PI the forearm turns in toward the face.
function drawArm(ctx: CanvasRenderingContext2D, side: -1 | 1, upper: number, fore: number, thumb: boolean) {
  const dir = (angle: number) => [side * Math.sin(angle), Math.cos(angle)] as const;
  const sx = side * 76, sy = 30;
  const [ux, uy] = dir(upper);
  const ex = sx + ux * 40, ey = sy + uy * 40;
  const [fx, fy] = dir(upper + fore);
  const hx = ex + fx * 36, hy = ey + fy * 36;
  const fill = ctx.createLinearGradient(sx, sy, hx, hy);
  fill.addColorStop(0, "#ff8a2a");
  fill.addColorStop(1, "#ffc94f");
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#c4561e";
  ctx.lineWidth = 19;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(ex, ey, hx, hy); ctx.stroke();
  ctx.strokeStyle = fill;
  ctx.lineWidth = 13.5;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(ex, ey, hx, hy); ctx.stroke();
  ctx.fillStyle = "#ffd36a";
  ctx.strokeStyle = "#c4561e";
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(hx, hy, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  if (thumb) {
    ctx.beginPath(); ctx.ellipse(hx + side * 2, hy - 11, 3.6, 6.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
}

type Spark = { x: number; y: number; vx: number; vy: number; life: number; hue: number };

export function ShyraqAvatar({ subscribeVoiceLevel, playing, mood = "hello", subscribeBeat }: {
  subscribeVoiceLevel: SubscribeVoiceLevel;
  playing: boolean;
  mood?: Mood;
  /** Optional: makes Shyraq hop when a word is read and flinch on a miss. */
  subscribeBeat?: SubscribeBeat;
}) {
  const rig = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const voice = useRef({ level: 0, shape: restingMouth });
  const state = useRef({ playing, mood });
  state.current = { playing, mood };
  const beats = useRef<{ hit: number; miss: number }>({ hit: -10, miss: -10 });

  useEffect(() => subscribeBeat?.(beat => { beats.current[beat] = performance.now() / 1000; }), [subscribeBeat]);

  useEffect(() => subscribeVoiceLevel((level, shape = restingMouth) => {
    voice.current = { level, shape };
    rig.current?.style.setProperty("--voice-level", level.toFixed(2));
  }), [subscribeVoiceLevel]);

  useEffect(() => {
    const element = canvas.current;
    const texture = image.current;
    const ctx = element?.getContext("2d");
    if (!element || !texture || !ctx) return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let visible = true;
    let lastDraw = -1;
    let lastMood = state.current.mood;
    let lastPlaying = false;
    let lastReduced = !preference.matches;
    let nextBlink = 0;
    let moodAt = -10;
    let jaw = 0;
    let surpriseUntil = 0;
    let style = poses[lastMood].style;
    const sparks: Spark[] = [];
    const mouth = { ...restingMouth };
    const pose = { ...poses[lastMood] };

    function paint(now: number) {
      frame = requestAnimationFrame(paint);
      if (!ctx || !element || !texture?.naturalWidth || !visible || document.hidden || now - lastDraw < 14) return;
      const { playing, mood } = state.current;
      const reduce = preference.matches;
      if (reduce && !playing && !lastPlaying && lastMood === mood && lastReduced === reduce && element.dataset.ready) return;
      const level = playing ? voice.current.level : 0;
      const dt = Math.min(.06, lastDraw < 0 ? .017 : (now - lastDraw) / 1000);
      const time = now / 1000;
      if (mood !== lastMood) {
        moodAt = time;
        // Waking up to listen: a short surprised "oh!" before settling, like the reference companion.
        if (mood === "listen" && (lastMood === "hello" || lastMood === "sleep")) surpriseUntil = time + .75;
      }
      if (!nextBlink) nextBlink = time + 1.8 + Math.random() * 1.35;
      lastDraw = now;
      lastMood = mood;
      lastPlaying = playing;
      lastReduced = reduce;
      const shown: Mood = time < surpriseUntil ? "surprised" : mood;
      style = poses[shown].style;
      for (const key of poseKeys) pose[key] = reduce ? poses[shown][key] : ease(pose[key], poses[shown][key], dt, 11);

      jaw = reduce && !playing ? 0 : ease(jaw, level, dt, level > jaw ? 40 : 29);
      const target = playing ? voice.current.shape : restingMouth;
      for (const key of shapeKeys) mouth[key] = ease(mouth[key], target[key], dt, key === "seal" ? 45 : 34);
      if (jaw < .015) jaw = 0;

      const phase = time - nextBlink;
      if (phase > .19) nextBlink = time + 2.5 + Math.random() * 2.6;
      const blink = reduce || phase < 0 || phase > .19 ? 1 : clamp(phase < .07 ? 1 - phase / .07 : (phase - .078) / .112);
      const age = time - moodAt;
      const nod = Math.sin(age * 12) * Math.exp(-age * 6);
      const hitAge = time - beats.current.hit;
      const missAge = time - beats.current.miss;
      const hop = hitAge < 0 || reduce ? 0 : Math.sin(Math.min(hitAge, .45) / .45 * Math.PI) * 6 * (hitAge < .45 ? 1 : 0);
      const shake = missAge < 0 || reduce ? 0 : Math.sin(missAge * 38) * Math.exp(-missAge * 7) * 4.5;
      const breathe = mood === "sleep" ? Math.sin(time * 1.4) * 1.6 : Math.sin(time * 1.9) * 1.9;
      const drift = reduce ? 0 : Math.sin(time * .93) * .66;
      const lift = reduce ? 0 : pose.lift + breathe + nod * 2.4 + hop;
      const lean = reduce ? 0 : (pose.lean + drift + nod * 1.3 + shake) * Math.PI / 180;
      // Squash and stretch: the body stretches as it speaks and squashes on a hop.
      const stretch = (reduce ? 0 : jaw * .06 + hop * .006) + pose.squash;
      ctx.clearRect(0, 0, size, size);

      // Ground shadow: shrinks and fades as Shyraq jumps, like the reference companion.
      const height = Math.max(0, lift);
      ctx.fillStyle = `rgba(90,60,40,${.16 - Math.min(.1, height * .008)})`;
      ctx.beginPath();
      ctx.ellipse(faceX, size * .93, 62 - Math.min(26, height * 2.2), 9 - Math.min(4, height * .3), 0, 0, Math.PI * 2);
      ctx.fill();

      // Aura behind the flame. It breathes while listening and swells with voice and streaks.
      const glow = clamp(pose.glow + level * .5 + (mood === "listen" ? Math.sin(time * 3.2) * .12 : 0));
      if (glow > .02) {
        const aura = ctx.createRadialGradient(faceX, faceY - 30, 20, faceX, faceY - 30, size * (.3 + glow * .18));
        aura.addColorStop(0, `rgba(255,170,70,${.42 * glow})`);
        aura.addColorStop(.55, `rgba(255,120,60,${.2 * glow})`);
        aura.addColorStop(1, "rgba(255,120,60,0)");
        ctx.fillStyle = aura;
        ctx.fillRect(0, 0, size, size);
      }

      ctx.save();
      ctx.translate(faceX, faceY - lift);
      ctx.rotate(lean + (reduce ? 0 : pose.sway * Math.PI / 180));
      ctx.scale(1 - stretch * .55, 1 + stretch);
      // Arm motion on top of the pose: waving, fist pumps, gestures while talking.
      const wave = mood === "hello" && !reduce ? Math.sin(time * 9) * .38 : 0;
      const pump = mood === "fire" && !reduce ? Math.sin(time * 10) * .28 : 0;
      const bounce = mood === "celebrate" && !reduce ? Math.sin(time * 7) * .12 : 0;
      const talk = reduce ? 0 : jaw * .45;
      const left: [number, number] = [pose.la + pump + bounce + talk * .3, pose.lb];
      const right: [number, number] = [pose.ra - pump * .7 + bounce + talk, pose.rb + wave];
      if (mood === "sleep") ctx.filter = "saturate(.72) brightness(1.03)";
      ctx.drawImage(texture, -faceX, -faceY, size, size);
      ctx.filter = "none";
      // Arms grow from the edge of the flame and are drawn in front, so every gesture reads.
      drawArm(ctx, -1, ...left, false);
      drawArm(ctx, 1, ...right, mood === "encourage");
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.scale(1.3, 1.3); // a bold, readable face, like the reference companion
      drawEyes(ctx, pose, style, style === 0 ? blink : 1, drift);
      drawMouth(ctx, pose, jaw, mouth);
      ctx.restore();

      // Sparks fly up when Shyraq is excited; "z" floats when asleep.
      if (!reduce && (mood === "fire" || mood === "celebrate" || hitAge < .3) && sparks.length < 26 && Math.random() < (mood === "fire" ? .5 : .22)) {
        sparks.push({ x: faceX + (Math.random() - .5) * 120, y: faceY - 120 - Math.random() * 40,
          vx: (Math.random() - .5) * 30, vy: -60 - Math.random() * 70, life: 1, hue: 28 + Math.random() * 25 });
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const spark = sparks[i];
        spark.life -= dt * 1.25;
        if (spark.life <= 0) { sparks.splice(i, 1); continue; }
        spark.x += spark.vx * dt; spark.y += spark.vy * dt;
        ctx.fillStyle = `hsla(${spark.hue},100%,${55 + spark.life * 20}%,${spark.life})`;
        ctx.beginPath();
        ctx.arc(spark.x, spark.y, 2.2 + spark.life * 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
      if (mood === "sleep" && !reduce) {
        ctx.fillStyle = "#8a7a9e";
        for (let k = 0; k < 2; k++) {
          const t = (time * .45 + k * .5) % 1;
          ctx.globalAlpha = Math.sin(t * Math.PI);
          ctx.font = `700 ${22 + t * 16}px system-ui, sans-serif`;
          ctx.fillText("z", faceX + 70 + t * 40, faceY - 110 - t * 70);
        }
        ctx.globalAlpha = 1;
      }
      if (!element.dataset.ready) element.dataset.ready = "true";
    }

    const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    observer?.observe(element);
    frame = requestAnimationFrame(paint);
    return () => { observer?.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  return <span className="shyraq-avatar" aria-hidden="true" data-speaking={playing} data-mood={mood}>
    <span className="shyraq-rig" ref={rig}>
      <img src={flame} ref={image} width={size} height={size} alt="" draggable={false} />
      <canvas ref={canvas} width={size} height={size} />
    </span>
  </span>;
}
