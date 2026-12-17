/**
 * The animated mascot of the campfire shell. One canvas, one rAF loop capped at `fps` (30 by
 * default), paused when off screen or in a hidden tab, and a single still frame under
 * prefers-reduced-motion. Eyes follow the last pointer position. No React state per frame.
 */
import { useEffect, useRef } from "react";
import { createMotion, type ShyraqMood } from "@/lib/shyraqMotion";
import { restingMouth } from "@/lib/guideArticulation";
import { drawShyrak, skinById } from "./drawShyrak";

export function ShyrakSprite({ skin = "classic", mood = "hello", fps = 30, still = false, size = 256, className }: {
  skin?: string; mood?: ShyraqMood; fps?: number; still?: boolean; size?: number; className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({ skin, mood, fps, still });
  state.current = { skin, mood, fps, still };

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const step = createMotion();
    const look = { x: 0, y: 0 }, aim = { x: 0, y: 0 };
    let frame = 0, last = -1e9, visible = true, lastTime = performance.now();
    const draw = (now: number, still: boolean) => {
      const { skin, mood } = state.current;
      const pose = step(now / 1000, { mood, level: 0, shape: restingMouth, listening: 0, hit: -10, miss: -10, reduce: still });
      const dt = Math.min(.1, (now - lastTime) / 1000);
      lastTime = now;
      look.x += (aim.x - look.x) * Math.min(1, dt * 6);
      look.y += (aim.y - look.y) * Math.min(1, dt * 6);
      drawShyrak(ctx, pose, skinById(skin), look, still);
    };
    const loop = (now: number) => {
      frame = 0;
      if (!visible || document.hidden) return;
      const { fps, still } = state.current;
      if (still || reduce.matches) { draw(now, true); return; }
      frame = requestAnimationFrame(loop);
      if (now - last < 1000 / fps - 2) return;
      last = now;
      draw(now, false);
    };
    const kick = () => { if (!frame) frame = requestAnimationFrame(loop); };
    const pointer = (event: PointerEvent) => {
      const r = element.getBoundingClientRect();
      if (!r.width) return;
      aim.x = Math.max(-1, Math.min(1, (event.clientX - (r.left + r.width / 2)) / (r.width * 1.5)));
      aim.y = Math.max(-1, Math.min(1, (event.clientY - (r.top + r.height * .6)) / (r.height * 1.5)));
    };
    const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) kick();
    });
    observer?.observe(element);
    const onVisibility = () => { if (!document.hidden) kick(); };
    document.addEventListener("visibilitychange", onVisibility);
    reduce.addEventListener?.("change", kick);
    if (!state.current.still) window.addEventListener("pointermove", pointer, { passive: true });
    kick();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      reduce.removeEventListener?.("change", kick);
      window.removeEventListener("pointermove", pointer);
    };
  }, []);

  // A still sprite (market cards) redraws when its skin changes.
  useEffect(() => {
    if (!still) return;
    const ctx = canvas.current?.getContext("2d");
    if (ctx) drawShyrak(ctx, createMotion()(0, { mood, level: 0, shape: restingMouth, listening: 0, hit: -10, miss: -10, reduce: true }), skinById(skin), { x: 0, y: 0 }, true);
  }, [still, skin, mood]);

  return <canvas ref={canvas} className={className ?? "shyrak-sprite"} width={size} height={size} aria-hidden="true" />;
}
