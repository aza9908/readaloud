/**
 * Bookser, the one mascot component of the campfire shell: the owner's front-facing smiling «Классика»
 * (Market picture, screenshot 05), super-resolved with Real-ESRGAN x4plus and brought to life from its own
 * pixels by the 2.5D rig (bookserRig.ts): breathing, flame tips swaying, blinking, pupils drifting, the mouth
 * opening with the guide's voice, a hop when happy, real sparks drifting up. Never a drawing.
 *
 * First paint is the still; the rig's layers load after the first paint and only while he is on screen.
 * He holds still with prefers-reduced-motion, off-screen, and while `paused` (the reader's microphone is
 * listening: the cursor's smoothness comes first).
 */
import { useEffect, useRef, useState } from "react";
import type { ShyraqMood } from "@/lib/shyraqMotion";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { afterFirstPaint } from "./assets";
import { RIG_H, RIG_PAD, RIG_STILL, RIG_STILL_SET, RIG_W, createRig, type RigHandle, type RigMood } from "./bookserRig";
import "./bookser.css";

export const BOOKSER_STILL = RIG_STILL;
/** Width / height of his box (the rig plus its margin for glow, hop and sparks). */
export const BOOKSER_ASPECT = (RIG_W + 2 * RIG_PAD * RIG_H) / (RIG_H * (1 + 2 * RIG_PAD));

const HAPPY = new Set<string>(["celebrate", "excited", "fire", "cheerful", "proud", "laugh"]);
const THINK = new Set<string>(["think", "curious", "listen", "look", "oops"]);
export function rigMood(mood: ShyraqMood | string | undefined, speaking: boolean): RigMood {
  if (speaking) return "speaking";
  if (mood && HAPPY.has(mood)) return "happy";
  if (mood && THINK.has(mood)) return "thinking";
  if (mood === "sleep") return "sleepy";
  return "idle";
}

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Bookser({ size, mood = "hello", still = false, paused = false, subscribeVoiceLevel, speakingLevel, playing = false, className = "" }: {
  /** Rendered width in CSS px; omitted = fills its box. */
  size?: number;
  mood?: ShyraqMood;
  /** Always the still picture. */
  still?: boolean;
  /** Hold him still (the reader's microphone is listening). */
  paused?: boolean;
  subscribeVoiceLevel?: SubscribeVoiceLevel;
  /** A fixed speaking level 0..1 when there is no voice to subscribe to. */
  speakingLevel?: number;
  playing?: boolean;
  className?: string;
  /** @deprecated He is always the front-facing picture now. */
  front?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const rig = useRef<RigHandle>();
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const [live, setLive] = useState(false);
  const speaking = playing || (speakingLevel ?? 0) > 0.05;
  const motion = rigMood(mood, speaking);
  const animate = !still && ready && !reducedMotion();
  const small = size !== undefined && size <= 64;

  useEffect(() => afterFirstPaint(() => setReady(true)), []);
  useEffect(() => {
    const element = box.current;
    if (!element || typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const watch = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "80px" });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!animate || !canvas.current) return;
    const handle = createRig(canvas.current, { small });
    rig.current = handle;
    setLive(true);
    return () => { handle.destroy(); rig.current = undefined; setLive(false); };
  }, [animate, small]);
  // A celebration (a mood that turns happy while he is quiet) gets one small hop; speaking never hops.
  const lastMotion = useRef(motion);
  useEffect(() => {
    rig.current?.setMood(motion);
    if (motion === "happy" && lastMotion.current !== "happy" && !speaking) rig.current?.celebrate();
    lastMotion.current = motion;
  }, [motion, live, speaking]);
  useEffect(() => {
    if (!rig.current) return;
    if (visible && !paused && !document.hidden) rig.current.start(); else rig.current.stop();
  }, [visible, paused, live]);
  useEffect(() => {
    const onVisibility = () => { if (document.hidden) rig.current?.stop(); else if (visible && !paused) rig.current?.start(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [visible, paused]);
  useEffect(() => subscribeVoiceLevel?.((level, shape) => {
    rig.current?.setLevel(level, shape);
    box.current?.style.setProperty("--voice-level", level.toFixed(2));
  }), [subscribeVoiceLevel, live]);
  useEffect(() => { if (speakingLevel !== undefined) rig.current?.setLevel(speakingLevel); }, [speakingLevel, live]);

  return <span ref={box} className={"bookser " + className} data-mood={mood} data-motion={motion} data-speaking={speaking || undefined}
    data-live={live || undefined} style={size ? { width: size } : undefined} aria-hidden="true">
    <img className="bookser-still" src={RIG_STILL} srcSet={RIG_STILL_SET} sizes={size ? `${Math.round(size * 0.77)}px` : "(min-width: 700px) 300px, 120px"}
      width={RIG_W} height={RIG_H} alt="" decoding="async" draggable={false} />
    {animate && <canvas ref={canvas} className="bookser-canvas" />}
  </span>;
}
