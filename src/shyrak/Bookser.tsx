/**
 * Bookser, the one mascot component of the campfire shell: real pixels from the owner's forest recording
 * (rec-c 20.7–23.5 s, eyes looking around, flame tips swaying), never a drawing. Cut and matted by
 * scripts/shyrak-media/bookser_loop.py into public/shyrak/bookser/.
 *
 * - First paint: a small still (the loop's first frame), so the page never waits for him.
 * - After the first paint and only while on screen: the living loop. VP9-alpha WebM where the browser
 *   decodes WebM alpha (Chrome, Android WebView, Firefox); everywhere else (Safari, the iOS app's
 *   WKWebView) the animated WebP. Small boxes get the 240 px rendition.
 * - Paused (still) off-screen, with prefers-reduced-motion, and while `paused` (the reader's microphone
 *   is listening: the cursor's smoothness comes first).
 * - Moods are motion on top of the real loop (hop, lean, sleepy dim); speech drives a glow and a soft
 *   pulse from the guide voice level (`subscribeVoiceLevel`, or a fixed `speakingLevel`).
 */
import { useEffect, useRef, useState } from "react";
import type { ShyraqMood } from "@/lib/shyraqMotion";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import { afterFirstPaint } from "./assets";
import "./bookser.css";

const BASE = "/shyrak/bookser/";
/** Width / height of every Bookser picture (the loop's tight crop). */
export const BOOKSER_ASPECT = 508 / 640;
export const BOOKSER_STILL = BASE + "bookser-2x.webp";
const STILL_SET = `${BASE}bookser-1x.webp 168w, ${BASE}bookser-2x.webp 338w, ${BASE}bookser-3x.webp 508w`;
const LOOP = { full: { webm: BASE + "bookser-loop.webm", webp: BASE + "bookser-loop.webp" },
  small: { webm: BASE + "bookser-loop-s.webm", webp: BASE + "bookser-loop-s.webp" } };
/** Device pixels wide up to which the 240 px rendition (190 px wide) is sharp enough. */
const SMALL_MAX_DEVICE_PX = 200;

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** WebM with an alpha channel decodes in Blink and Gecko; WebKit (Safari, every iOS browser, WKWebView) shows it on black. */
function webmAlpha() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const webkitOnly = /AppleWebKit/.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua) || /iPhone|iPad|iPod/.test(ua)
    || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (webkitOnly) return false;
  return document.createElement("video").canPlayType('video/webm; codecs="vp9"') !== "";
}

const HAPPY = new Set<ShyraqMood | string>(["celebrate", "excited", "fire", "cheerful", "proud", "laugh"]);
const THINK = new Set<ShyraqMood | string>(["think", "curious", "listen", "look"]);
const SLEEPY = new Set<ShyraqMood | string>(["sleep"]);
export type BookserMotion = "idle" | "speaking" | "happy" | "thinking" | "sleepy";
export function motionFor(mood: ShyraqMood | string | undefined, speaking: boolean): BookserMotion {
  if (speaking) return "speaking";
  if (mood && HAPPY.has(mood)) return "happy";
  if (mood && THINK.has(mood)) return "thinking";
  if (mood && SLEEPY.has(mood)) return "sleepy";
  return "idle";
}

export function Bookser({ size, mood = "hello", still = false, paused = false, subscribeVoiceLevel, speakingLevel, playing = false, className = "" }: {
  /** Rendered width in CSS px; omitted = fills its box. */
  size?: number;
  mood?: ShyraqMood;
  /** Always the still picture (e.g. a print-like thumbnail). */
  still?: boolean;
  /** Hold the loop on its still (the reader's microphone is listening). */
  paused?: boolean;
  subscribeVoiceLevel?: SubscribeVoiceLevel;
  /** A fixed speaking level 0..1 when there is no voice to subscribe to. */
  speakingLevel?: number;
  playing?: boolean;
  className?: string;
  /** @deprecated The front pose was replaced by the living loop everywhere. */
  front?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const [small, setSmall] = useState(() => size !== undefined && size * (typeof devicePixelRatio === "number" ? devicePixelRatio : 2) <= SMALL_MAX_DEVICE_PX);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => subscribeVoiceLevel?.((level: number) => {
    box.current?.style.setProperty("--voice-level", level.toFixed(2));
  }), [subscribeVoiceLevel]);
  useEffect(() => {
    if (speakingLevel !== undefined) box.current?.style.setProperty("--voice-level", speakingLevel.toFixed(2));
  }, [speakingLevel]);

  // Load the loop only after the first paint, and only while he is on screen.
  useEffect(() => afterFirstPaint(() => setReady(true)), []);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const watch = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "120px" });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const element = box.current;
    if (size !== undefined || !element || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([entry]) => setSmall(entry.contentRect.width * devicePixelRatio <= SMALL_MAX_DEVICE_PX));
    watch.observe(element);
    return () => watch.disconnect();
  }, [size]);

  const animate = !still && !failed && ready && visible && !reducedMotion();
  // Holding unmounts the loop, so nothing decodes (the browser already throttles hidden tabs).
  const hold = paused;
  const rendition = small ? LOOP.small : LOOP.full;
  const useVideo = animate && webmAlpha();
  useEffect(() => { setLoaded(false); }, [small, useVideo]);

  const speaking = playing || (speakingLevel ?? 0) > 0.05;
  const motion = motionFor(mood, speaking);
  return <span ref={box} className={"bookser " + className} data-mood={mood} data-motion={motion} data-speaking={speaking || undefined}
    data-live={(animate && loaded && !hold) || undefined} style={size ? { width: size } : undefined} aria-hidden="true">
    <span className="bookser-body">
      <img className="bookser-still" src={BOOKSER_STILL} srcSet={STILL_SET} sizes={size ? `${size}px` : "(min-width: 700px) 320px, 180px"}
        width={508} height={640} alt="" decoding="async" draggable={false} />
      {animate && !hold && (useVideo
        ? <video className="bookser-loop" src={rendition.webm} autoPlay loop muted playsInline disablePictureInPicture
            preload="auto" onPlaying={() => setLoaded(true)} onError={() => setFailed(true)} />
        : <img className="bookser-loop" src={rendition.webp} alt="" decoding="async" draggable={false}
            onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />)}
    </span>
  </span>;
}
