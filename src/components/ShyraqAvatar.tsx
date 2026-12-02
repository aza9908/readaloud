import { useEffect, useRef } from "react";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import flame from "@/assets/companions/shyraq-flame.webp";

type Mood = "hello" | "listen" | "think" | "encourage" | "celebrate";

const size = 384;
const poses = {
  hello: { lift: 1, stretch: 1, gaze: 0, eyes: 1, smile: 1 },
  listen: { lift: 0, stretch: 1.055, gaze: 0, eyes: 1.28, smile: .48 },
  think: { lift: -4, stretch: .96, gaze: 4, eyes: .84, smile: .27 },
  encourage: { lift: -2, stretch: .95, gaze: 0, eyes: .94, smile: .9 },
  celebrate: { lift: 9, stretch: 1.08, gaze: 0, eyes: .8, smile: 1.35 },
};

function drawFace(ctx: CanvasRenderingContext2D, pose: typeof poses.hello, level: number, blink: number, speaking: boolean) {
  ctx.lineCap = "round";
  ctx.strokeStyle = "#69321c";
  ctx.fillStyle = "#532716";
  for (const side of [-1, 1]) {
    const x = side * 25;
    ctx.beginPath();
    ctx.ellipse(x + pose.gaze, -12 - pose.gaze * .2, 8, Math.max(1.5, 10 * pose.eyes * blink), side * -.08, 0, Math.PI * 2);
    ctx.fill();
    if (blink > .54) {
      ctx.save();
      ctx.fillStyle = "#fff4cc";
      ctx.beginPath();
      ctx.arc(x + pose.gaze - 2, -15 - pose.gaze * .2, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.fillStyle = "#e471403d";
    ctx.beginPath();
    ctx.ellipse(side * 38, 5, 11, 5.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (pose.eyes > 1.12 || pose.gaze > 1) {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 7, -30 - side * pose.gaze * .5);
      ctx.quadraticCurveTo(x, -35, x + 6, -31);
      ctx.stroke();
    }
  }
  ctx.beginPath();
  if (speaking && level > .1) {
    ctx.ellipse(0, 10, 8 + 4 * level, 3 + 12 * level, 0, 0, Math.PI * 2);
    ctx.fill();
    if (level > .45) {
      ctx.fillStyle = "#f58966";
      ctx.beginPath();
      ctx.ellipse(0, 12 + 5 * level, 5 + level, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.lineWidth = 3.6;
    ctx.moveTo(-11, 7);
    ctx.quadraticCurveTo(0, 7 + 16 * pose.smile, 11, 7);
    ctx.stroke();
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
  const level = useRef(0);
  const state = useRef({ playing, mood });
  state.current = { playing, mood };

  useEffect(() => subscribeVoiceLevel(value => {
    level.current = value;
    rig.current?.style.setProperty("--voice-level", value.toFixed(2));
  }), [subscribeVoiceLevel]);

  useEffect(() => {
    const element = canvas.current;
    const texture = image.current;
    const ctx = element?.getContext("2d");
    if (!element || !texture || !ctx) return;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = true;
    let frame = 0;
    let lastDraw = -Infinity;
    let lastMood: Mood | undefined;
    let lastPlaying = false;
    const pose = { ...poses.hello };
    let motion = 0;

    function animate(now: number) {
      frame = requestAnimationFrame(animate);
      if (!ctx || !element || !texture?.naturalWidth || !visible || document.hidden || now - lastDraw < 33) return;
      const { playing, mood } = state.current;
      const reduce = reducedMotion.matches;
      if (reduce && !playing && !lastPlaying && mood === lastMood) return;
      lastDraw = now;
      lastMood = mood;
      lastPlaying = playing;
      const time = now / 1000;
      const target = poses[mood];
      for (const key of Object.keys(pose) as (keyof typeof pose)[]) {
        pose[key] += (target[key] - pose[key]) * (reduce ? 1 : .19);
      }
      motion += ((playing ? level.current : 0) - motion) * .51;
      const drift = reduce ? 0 : Math.sin(time * 2.2);
      const stretch = reduce ? 1 : pose.stretch + drift * .016 + motion * .055;
      const lift = reduce ? 0 : pose.lift + drift * 3 + motion * 6;
      const bend = reduce ? 0 : drift * 8 + Math.sin(time * 3.3) * 3 + motion * 11 - pose.gaze;
      ctx.clearRect(0, 0, size, size);
      // Warp only the flame. The facial features share its midsection's position.
      const rows = reduce ? 1 : 24;
      const rowHeight = size / rows;
      const sampleHeight = texture.naturalHeight / rows;
      for (let row = 0; row < rows; row++) {
        const y = row * rowHeight;
        const curve = (1 - y / size) ** 2;
        const sampleRows = Math.min(sampleHeight + 1, texture.naturalHeight - row * sampleHeight);
        ctx.drawImage(texture, 0, row * sampleHeight, texture.naturalWidth, sampleRows,
          bend * curve, size * .77 + (y - size * .77) * stretch - lift,
          size, rowHeight * stretch * sampleRows / sampleHeight);
      }
      ctx.save();
      const faceY = size * .63;
      ctx.translate(size * .502 + bend * (1 - faceY / size) ** 2, size * .77 + (faceY - size * .77) * stretch - lift);
      const blink = reduce ? 1 : Math.min(1, Math.abs((time % 5.6) - 2.9) * 10);
      drawFace(ctx, pose, motion, blink, playing);
      ctx.restore();
      if (!reduce && mood === "celebrate") {
        ctx.fillStyle = "#ffe19c";
        for (let i = 0; i < 3; i++) {
          const pulse = (time * .65 + i / 3) % 1;
          ctx.globalAlpha = Math.sin(pulse * Math.PI) * .77;
          ctx.beginPath();
          ctx.arc(i % 2 ? 302 + i * 7 : 73 - i * 4, 220 - 83 * pulse - i * 9, 2.4 + i * .65, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      element.dataset.ready = "true";
    }

    const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    observer?.observe(element);
    frame = requestAnimationFrame(animate);
    return () => { observer?.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  return <span className="shyraq-avatar" aria-hidden="true" data-speaking={playing} data-mood={mood}>
    <span className="shyraq-rig" ref={rig}>
      <img src={flame} ref={image} width={size} height={size} alt="" draggable="false" />
      <canvas ref={canvas} width={size} height={size} />
    </span>
  </span>;
}
