/**
 * Bookser exactly as in the owner's recordings: real pixels, never a drawing. The animated loop is the
 * mascot cut from the forest clip (rec-c 20.6–23.5 s, seamless, transparent, public/shyrak/bookser/);
 * the still is its first frame at 1x/2x/3x. Small sizes and reduced motion get the still. Moods that
 * the footage does not have are CSS motion only (bob, lean, glow); a voice level drives the glow.
 */
import { useEffect, useRef } from "react";
import type { ShyraqMood } from "@/lib/shyraqMotion";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";

const BASE = "/shyrak/bookser/";
export const BOOKSER_STILL = BASE + "bookser-2x.webp";
const STILL_SET = `${BASE}bookser-1x.webp 184w, ${BASE}bookser-2x.webp 368w, ${BASE}bookser-3x.webp 550w`;
const LOOP = BASE + "bookser-idle.webp";

/** The front-facing Market pose (owner's screenshot 05, «Классика») and the happy singing pose (13). */
const FRONT = (pose: "classic" | "happy") => `${BASE}bookser-${pose}-1x.webp 96w, ${BASE}bookser-${pose}-2x.webp 192w, ${BASE}bookser-${pose}-3x.webp 288w`;
const HAPPY_MOODS = new Set(["celebrate", "excited", "fire", "cheerful", "proud", "laugh"]);

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Bookser({ size, mood = "hello", still = false, front, subscribeVoiceLevel, playing = false, className = "" }: {
  /** Rendered width in CSS px; omitted = fills its box (then the loop is used). */
  size?: number; mood?: ShyraqMood; still?: boolean;
  subscribeVoiceLevel?: SubscribeVoiceLevel; playing?: boolean; className?: string;
  /** The front-facing pose for avatars (default for sizes up to 160 px). */
  front?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => subscribeVoiceLevel?.((level: number) => {
    box.current?.style.setProperty("--voice-level", level.toFixed(2));
  }), [subscribeVoiceLevel]);
  if (front ?? (size !== undefined && size <= 160)) {
    const pose = HAPPY_MOODS.has(mood) ? "happy" : "classic";
    return <span ref={box} className={"bookser bookser-front " + className} data-mood={mood} data-speaking={playing || undefined}
      style={size ? { width: size } : undefined} aria-hidden="true">
      <img src={`${BASE}bookser-${pose}-2x.webp`} srcSet={FRONT(pose)} sizes={size ? `${size}px` : "120px"}
        width={288} height={288} alt="" decoding="async" draggable={false} />
    </span>;
  }
  const animated = !still && (size === undefined || size >= 96) && !reducedMotion();
  return <span ref={box} className={"bookser " + className} data-mood={mood} data-speaking={playing || undefined}
    style={size ? { width: size } : undefined} aria-hidden="true">
    <img src={animated ? LOOP : BOOKSER_STILL} srcSet={animated ? undefined : STILL_SET}
      sizes={size ? `${size}px` : "(min-width: 700px) 240px, 160px"} width={550} height={670} alt="" decoding="async" draggable={false} />
  </span>;
}
