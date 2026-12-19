/**
 * Bookser, the one mascot component of the campfire shell: the owner's front-facing smiling «Классика»
 * (Market picture, screenshot 05), super-resolved with Real-ESRGAN x4plus and brought to life from its own
 * pixels by the 2.5D rig (bookserRig.ts): flame tips swaying, blinking, coordinated gaze and the mouth
 * opening with the guide's voice.
 *
 * First paint is the still; the rig's layers load after the first paint and only while he is on screen.
 * He holds still with prefers-reduced-motion, off-screen, and while `paused` (the reader's microphone is
 * listening: the cursor's smoothness comes first).
 */
import { useEffect, useRef, useState } from "react";
import type { ShyraqMood } from "@/lib/shyraqMotion";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { afterFirstPaint } from "./assets";
import { expressionCue, unitLight, type ExpressionInput } from "./bookserExpression";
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

export function Bookser({ size, mood = "hello", cue, tickle, conversation, listeningLevel, readingLight, still = false, paused = false, subscribeVoiceLevel, speakingLevel, playing = false, className = "" }: ExpressionInput & {
  /** Rendered width in CSS px; omitted = fills its box. */
  size?: number;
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
  const [reduce, setReduce] = useState(reducedMotion);
  const animate = !still && ready && !reduce;
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduce(media.matches);
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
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
    const handle = createRig(canvas.current, { small, onPaint: () => setLive(true) });
    rig.current = handle;
    return () => { handle.destroy(); rig.current = undefined; setLive(false); };
  }, [animate, small]);
  // Track only the nearby character or the active home scene. Never block a tap or scroll.
  useEffect(() => {
    const node = box.current;
    if (!node || !live || !visible || paused || small) return;
    const surface = node.closest<HTMLElement>(".sh-scene, .shyraq-real, .sh-shelf-mascot") ?? node;
    let frame = 0, x = 0, y = 0;
    const move = (event: PointerEvent) => {
      x = event.clientX; y = event.clientY;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const r = node.getBoundingClientRect();
        if (r.width && r.height) rig.current?.lookAt((x - r.left - r.width * .56) / (r.width * .55),
          (y - r.top - r.height * .6) / (r.height * .5));
      });
    };
    surface.addEventListener("pointermove", move, { passive: true });
    surface.addEventListener("pointerdown", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerdown", move);
    };
  }, [live, visible, paused, small]);
  const light = unitLight(readingLight);
  const expression = expressionCue({ cue, conversation, mood });
  useEffect(() => {
    rig.current?.setExpression({ mood, cue, tickle, conversation, listeningLevel, readingLight: light });
  }, [mood, cue, tickle, conversation, listeningLevel, light, animate, small]);
  const lastMotion = useRef(motion);
  useEffect(() => {
    rig.current?.setMood(motion);
    if (motion === "happy" && lastMotion.current !== "happy" && !speaking) rig.current?.celebrate();
    lastMotion.current = motion;
  }, [motion, animate, small, speaking]);
  useEffect(() => {
    if (!rig.current) return;
    if (visible && !paused && !document.hidden) rig.current.start(); else rig.current.stop();
  }, [visible, paused, animate, small]);
  useEffect(() => {
    const onVisibility = () => { if (document.hidden) rig.current?.stop(); else if (visible && !paused) rig.current?.start(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [visible, paused]);
  useEffect(() => subscribeVoiceLevel?.((level, shape, tone) => {
    rig.current?.setLevel(level, shape, tone);
    box.current?.style.setProperty("--voice-level", level.toFixed(2));
  }), [subscribeVoiceLevel, animate, small]);
  useEffect(() => { if (speakingLevel !== undefined) rig.current?.setLevel(speakingLevel); }, [speakingLevel, animate, small]);

  return <span ref={box} className={"bookser " + className} data-mood={mood} data-motion={motion} data-speaking={speaking || undefined}
    data-live={live || undefined} data-expression={expression}
    style={{ width: size, ["--reading-light" as string]: light }} aria-hidden="true">
    <img className="bookser-still" src={RIG_STILL} srcSet={RIG_STILL_SET} sizes={size ? `${Math.round(size * 0.77)}px` : "(min-width: 700px) 300px, 120px"}
      width={RIG_W} height={RIG_H} alt="" decoding="async" draggable={false} />
    {animate && <canvas ref={canvas} className="bookser-canvas" />}
  </span>;
}
