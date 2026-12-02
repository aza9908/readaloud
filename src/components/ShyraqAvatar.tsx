import { useEffect, useRef } from "react";
import type { SubscribeVoiceLevel, VoiceShape } from "@/hooks/useGuideVoice";
import { restingMouth } from "@/lib/guideArticulation";
import flame from "@/assets/companions/shyraq-flame.webp";

type Mood = "hello" | "listen" | "think" | "encourage" | "celebrate";

const size = 384;
const faceX = size * .502;
const faceY = size * .63;
const poses = {
  hello: { lift: 0, lean: 0, gazeX: 0, gazeY: 0, eyes: 1, brow: 0, smile: 1 },
  listen: { lift: 1, lean: -2, gazeX: -2, gazeY: 1, eyes: 1.15, brow: .66, smile: .53 },
  think: { lift: -1, lean: 2.6, gazeX: 5, gazeY: -3, eyes: .89, brow: .82, smile: .26 },
  encourage: { lift: -1, lean: -2.3, gazeX: -1, gazeY: .5, eyes: .93, brow: .43, smile: .87 },
  celebrate: { lift: 6, lean: 1.3, gazeX: 0, gazeY: -1.5, eyes: .64, brow: .48, smile: 1.28 },
};

type Pose = typeof poses.hello;
const poseKeys = Object.keys(poses.hello) as (keyof Pose)[];
const shapeKeys = Object.keys(restingMouth) as (keyof VoiceShape)[];
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const ease = (value: number, target: number, seconds: number, speed: number) =>
  value + (target - value) * (1 - Math.exp(-seconds * speed));

function drawEyes(ctx: CanvasRenderingContext2D, pose: Pose, blink: number, drift: number) {
  for (const side of [-1, 1]) {
    const x = side * 25 + pose.gazeX + drift;
    const y = -12 + pose.gazeY;
    const height = Math.max(1.25, 10 * pose.eyes * blink);
    ctx.fillStyle = "#e471403d";
    ctx.beginPath();
    ctx.ellipse(side * 38, 5, 11, 5.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#532716";
    ctx.beginPath();
    ctx.ellipse(x, y, 8, height, side * -.08, 0, Math.PI * 2);
    ctx.fill();
    if (height > 4) {
      ctx.fillStyle = "#fff4cc";
      ctx.beginPath();
      ctx.arc(x - 2, y - height * .31, 2.35, 0, Math.PI * 2);
      ctx.fill();
    }
    if (pose.brow > .04) {
      const raise = -28 - pose.brow * 3 + side * pose.gazeX * .43;
      ctx.globalAlpha = pose.brow;
      ctx.strokeStyle = "#69321c";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(x - 7.4, raise + side * .8);
      ctx.quadraticCurveTo(x, raise - 5.4, x + 7.4, raise - side * .8);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

function drawMouth(ctx: CanvasRenderingContext2D, pose: Pose, jaw: number, shape: VoiceShape) {
  const opening = jaw * (.23 + .77 * shape.opening) * (1 - shape.seal);
  const width = 11 + jaw * (shape.wide * 7 - shape.round * 5 - shape.seal * 3);
  const corner = 7;
  const smile = 16 * pose.smile * (1 - opening * .72) * (1 - jaw * shape.seal * .67);
  const upper = corner + smile - opening * 21;
  const lower = corner + smile + opening * 30;
  ctx.beginPath();
  ctx.moveTo(-width, corner);
  ctx.quadraticCurveTo(0, upper, width, corner);
  ctx.quadraticCurveTo(0, lower, -width, corner);
  ctx.closePath();
  ctx.fillStyle = "#532716";
  ctx.fill();
  ctx.strokeStyle = "#69321c";
  ctx.lineWidth = 3.6 - opening * 2.2;
  ctx.stroke();
  if (opening > .22) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "#f58966";
    ctx.beginPath();
    ctx.ellipse(0, corner + (lower - corner) * .53, width * .51, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function ShyraqAvatar({ subscribeVoiceLevel, playing, mood = "hello" }: {
  subscribeVoiceLevel: SubscribeVoiceLevel;
  playing: boolean;
  mood?: Mood;
}) {
  const rig = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const voice = useRef({ level: 0, shape: restingMouth });
  const state = useRef({ playing, mood });
  state.current = { playing, mood };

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
    const mouth = { ...restingMouth };
    const pose = { ...poses[lastMood] };

    function paint(now: number) {
      frame = requestAnimationFrame(paint);
      if (!ctx || !element || !texture?.naturalWidth || !visible || document.hidden || now - lastDraw < 14) return;
      const { playing, mood } = state.current;
      const reduce = preference.matches;
      if (reduce && !playing && !lastPlaying && lastMood === mood && lastReduced === reduce && element.dataset.ready) return;
      const dt = Math.min(.06, lastDraw < 0 ? .017 : (now - lastDraw) / 1000);
      const time = now / 1000;
      if (mood !== lastMood) moodAt = time;
      if (!nextBlink) nextBlink = time + 1.8 + Math.random() * 1.35;
      lastDraw = now;
      lastMood = mood;
      lastPlaying = playing;
      lastReduced = reduce;
      for (const key of poseKeys) pose[key] = reduce ? poses[mood][key] : ease(pose[key], poses[mood][key], dt, 11);

      const level = playing ? voice.current.level : 0;
      jaw = reduce && !playing ? 0 : ease(jaw, level, dt, level > jaw ? 40 : 29);
      const target = playing ? voice.current.shape : restingMouth;
      for (const key of shapeKeys) mouth[key] = ease(mouth[key], target[key], dt, key === "seal" ? 45 : 34);
      if (jaw < .015) jaw = 0;

      const phase = time - nextBlink;
      if (phase > .19) nextBlink = time + 2.5 + Math.random() * 2.6;
      const blink = reduce || phase < 0 || phase > .19 ? 1 : clamp(phase < .07 ? 1 - phase / .07 : (phase - .078) / .112);
      const age = time - moodAt;
      const nod = Math.sin(age * 12) * Math.exp(-age * 6);
      const drift = reduce ? 0 : Math.sin(time * .93) * .66;
      const lift = reduce ? 0 : pose.lift + Math.sin(time * 1.9) * 1.9 + nod * 2.4;
      const lean = reduce ? 0 : (pose.lean + drift + nod * 1.3) * Math.PI / 180;
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.translate(faceX, faceY - lift);
      ctx.rotate(lean);
      ctx.drawImage(texture, -faceX, -faceY, size, size);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      drawEyes(ctx, pose, blink, drift);
      drawMouth(ctx, pose, jaw, mouth);
      ctx.restore();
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
