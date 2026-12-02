import { useEffect, useRef } from "react";
import type { SubscribeVoiceLevel, VoiceShape } from "@/hooks/useGuideVoice";
import flame from "@/assets/companions/shyraq-flame.webp";

type Mood = "hello" | "listen" | "think" | "encourage" | "celebrate";

const size = 384;
const face = {
  x: size * .487,
  y: size * .648,
  eyeOffset: 28.5,
  eyeY: -12.5,
  eyeHalfWidth: 14.25,
  mouthY: 17.5,
};
const silent = { round: .3, wide: .45 };
const poses = {
  hello: { lookX: 0, lookY: 0, open: .89, brow: .6, asymmetry: .22, smile: .69, lean: 0, lift: 0 },
  listen: { lookX: -3.8, lookY: 1.8, open: 1.08, brow: 1.6, asymmetry: -.35, smile: .26, lean: -1.3, lift: .4 },
  think: { lookX: 4.5, lookY: -3.9, open: .78, brow: .8, asymmetry: 2.7, smile: .08, lean: 2.2, lift: -1.7 },
  encourage: { lookX: -1.2, lookY: .7, open: .81, brow: 2.2, asymmetry: .45, smile: .83, lean: -1.8, lift: -.7 },
  celebrate: { lookX: .5, lookY: -1.5, open: .67, brow: 2.6, asymmetry: .45, smile: 1.28, lean: .7, lift: 4.5 },
};
type Pose = typeof poses.hello;
const poseKeys = Object.keys(poses.hello) as (keyof Pose)[];
const between = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const ease = (value: number, target: number, seconds: number, speed: number) =>
  value + (target - value) * (1 - Math.exp(-seconds * speed));

function cheek(ctx: CanvasRenderingContext2D, x: number, y: number, smile: number) {
  const flush = ctx.createRadialGradient(x, y, .5, x + 1, y + 1, 14);
  flush.addColorStop(0, `rgba(205,77,32,${.13 + smile * .09})`);
  flush.addColorStop(1, "rgba(205,77,32,0)");
  ctx.fillStyle = flush;
  ctx.fillRect(x - 16, y - 16, 33, 33);
}

function eye(ctx: CanvasRenderingContext2D, side: number, pose: Pose, blink: number, browAccent: number, gazeDrift: number) {
  ctx.save();
  ctx.translate(side * face.eyeOffset, face.eyeY + side * pose.asymmetry * .24);
  ctx.rotate(side * -.045);
  const w = face.eyeHalfWidth;
  const lid = Math.max(.04, pose.open * blink - pose.smile * .1);
  const bottom = 6.4 * lid;
  const top = 11.7 * lid;
  const corner = side * pose.smile * .65;

  ctx.beginPath();
  ctx.moveTo(-w, corner);
  ctx.bezierCurveTo(-w * .64, -top, w * .39, -top * 1.37, w, -corner);
  ctx.bezierCurveTo(w * .68, bottom, -w * .59, bottom * 1.28, -w, corner);
  ctx.closePath();
  ctx.save();
  ctx.clip();
  const white = ctx.createLinearGradient(0, -top, 0, bottom + 2);
  white.addColorStop(0, "#a85229");
  white.addColorStop(.4, "#f5c779");
  white.addColorStop(1, "#fff0be");
  ctx.fillStyle = white;
  ctx.fillRect(-w - 1, -top * 2, w * 2 + 2, top * 2 + bottom * 2 + 5);

  const x = between(pose.lookX + gazeDrift, -5, 5);
  const y = between(-1.3 + pose.lookY, -5, 1.8);
  const iris = ctx.createRadialGradient(x + .7, y + 2.3, 1, x, y + .4, 10.7);
  iris.addColorStop(0, "#d89137");
  iris.addColorStop(.54, "#80401f");
  iris.addColorStop(1, "#44201b");
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.ellipse(x, y, 9.15, 10.45, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2b1718";
  ctx.beginPath();
  ctx.ellipse(x, y - .35, 5.8, 7.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff7dc";
  ctx.beginPath();
  ctx.ellipse(x - 2.7, y - 3.5, 2.35, 1.85, -.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffd68e9c";
  ctx.beginPath();
  ctx.arc(x + 3.05, y + 3.4, .9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.lineCap = "round";
  ctx.strokeStyle = "#713620";
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.moveTo(-w + .6, corner);
  ctx.bezierCurveTo(-w * .61, -top, w * .38, -top * 1.33, w - .6, -corner);
  ctx.stroke();

  const browY = -18 - pose.brow - browAccent - side * pose.asymmetry;
  const browHalfWidth = w * .81;
  ctx.strokeStyle = "#813b25";
  ctx.globalAlpha = .82;
  ctx.lineWidth = 2.85;
  ctx.beginPath();
  ctx.moveTo(-browHalfWidth, browY + side * 1.15);
  ctx.quadraticCurveTo(0, browY - 6.1 - pose.asymmetry * side * .35, browHalfWidth, browY - side * 1.15);
  ctx.stroke();
  ctx.restore();
}

function mouth(ctx: CanvasRenderingContext2D, pose: Pose, jaw: number, round: number, wide: number) {
  const half = 11.5 + pose.smile * 5.6 + jaw * (wide * 6.8 - round * 5.2);
  const corner = face.mouthY - pose.smile * 2.5;
  const upper = corner + pose.smile * 4.2 - jaw * (2.2 + round * 5.3);
  const lower = corner + 2.4 + pose.smile * 7.6 + jaw * (7.5 + round * 13);
  ctx.lineCap = "round";
  const lip = ctx.createLinearGradient(0, upper - 2, 0, lower + 1);
  lip.addColorStop(0, "#55231c");
  lip.addColorStop(1, "#96472a");
  ctx.fillStyle = lip;
  ctx.beginPath();
  ctx.moveTo(-half, corner + pose.asymmetry * .3);
  ctx.bezierCurveTo(-half * .47, upper, half * .51, upper, half, corner - pose.asymmetry * .3);
  ctx.bezierCurveTo(half * .65, lower, -half * .64, lower, -half, corner + pose.asymmetry * .3);
  ctx.fill();

  if (jaw > .17) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "#ba6555";
    ctx.beginPath();
    ctx.ellipse(1, lower + .35, half * .63, Math.max(3.6, jaw * 7.6), .13, 0, Math.PI * 2);
    ctx.fill();
    if (wide > .42) {
      ctx.fillStyle = "#ffe8b9";
      ctx.beginPath();
      ctx.ellipse(0, upper - .7, half * .78, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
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
  const voice = useRef({ level: 0, ...silent });
  const state = useRef({ playing, mood });
  state.current = { playing, mood };

  useEffect(() => subscribeVoiceLevel((level, shape: VoiceShape = silent) => {
    voice.current = { level, ...shape };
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
    let moodAt = 0;
    let jaw = 0, round = silent.round, wide = silent.wide;
    const pose = { ...poses[lastMood] };

    function paint(now: number) {
      frame = requestAnimationFrame(paint);
      if (!ctx || !element || !texture?.naturalWidth || !visible || document.hidden || now - lastDraw < 30) return;
      const { playing, mood } = state.current;
      const reduce = preference.matches;
      if (reduce && !playing && !lastPlaying && lastMood === mood && lastReduced === reduce && element.dataset.ready) return;
      const seconds = Math.min(.07, lastDraw < 0 ? .033 : (now - lastDraw) / 1000);
      const time = now / 1000;
      if (mood !== lastMood) moodAt = time;
      if (!nextBlink) nextBlink = time + 1.6 + Math.random() * 1.2;
      lastDraw = now;
      lastMood = mood;
      lastPlaying = playing;
      lastReduced = reduce;
      const target = poses[mood];
      for (const key of poseKeys) pose[key] = reduce ? target[key] : ease(pose[key], target[key], seconds, 12);
      const speech = playing ? voice.current.level : 0;
      jaw = reduce && !playing ? 0 : ease(jaw, speech, seconds, speech > jaw ? 32 : 20);
      round = ease(round, voice.current.round, seconds, 22);
      wide = ease(wide, voice.current.wide, seconds, 22);

      const phase = time - nextBlink;
      if (phase > .205) nextBlink = time + 2.8 + Math.random() * 2.45;
      let blink = 1;
      if (!reduce && phase >= 0 && phase <= .205) {
        blink = phase < .064 ? 1 - phase / .064 : between((phase - .083) / .122, .035, 1);
      }
      const age = time - moodAt;
      const reaction = Math.sin(Math.min(.7, age) * 10) * Math.exp(-age * 6);
      const sway = reduce ? 0 : Math.sin(time * 1.28) * .66 + Math.sin(time * 2.2) * .27;
      const lift = reduce ? 0 : pose.lift + Math.sin(time * 1.52) * 1.9 + reaction * 1.9;
      const tilt = reduce ? 0 : (pose.lean + sway + reaction * 1.35) * Math.PI / 180;
      const gaze = reduce ? 0 : Math.sin(time * .87) * .92 + Math.sin(time * 2.3) * .36;
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.translate(face.x, face.y - lift);
      ctx.rotate(tilt);
      ctx.drawImage(texture, -face.x, -face.y, size, size);
      const cheekOffset = face.eyeOffset + 13;
      cheek(ctx, -cheekOffset, 6, pose.smile);
      cheek(ctx, cheekOffset, 6, pose.smile);
      eye(ctx, -1, pose, blink, jaw * 1.6, gaze);
      eye(ctx, 1, pose, blink, jaw * 1.6, gaze);
      mouth(ctx, pose, jaw, round, wide);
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
      <img src={flame} ref={image} width={size} height={size} alt="" draggable="false" />
      <canvas ref={canvas} width={size} height={size} />
    </span>
  </span>;
}
