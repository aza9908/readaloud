/**
 * The one place that names the scene videos, posters and sounds of the campfire shell (public/shyrak/).
 * Cut from the company's prototype recordings (scripts/shyrak-media.md); the original master files
 * replace them one-to-one under the same names. Every file is optional: a video or poster that fails
 * to load falls back to the drawn scene and the canvas Shyraq, a missing sound to the synthesised crackle.
 *
 * Two renditions per video: HQ (1920 px, HEVC first, then H.264 High) for the iOS app, iPhone/iPad
 * Safari, tablets and desktops; lite (1280 px, H.264) for phones on slow or metered connections.
 */
import { isNativeApp } from "@/lib/platform";

const BASE = "/shyrak/";

export interface SceneMedia { hq: string[]; lite: string[]; poster: string }
const scene = (name: string): SceneMedia => ({
  hq: [BASE + name + "-hq-hevc.mp4", BASE + name + "-hq.mp4"],
  lite: [BASE + name + "-lite.mp4"],
  poster: BASE + name + ".webp",
});

export const SHYRAK_ASSETS = {
  /** Home and talk: the night forest with the campfire and the live Shyraq (2.9 s seamless loop, 60 fps). */
  forest: scene("scene-forest"),
  /** Intro story scenes (played once, then held on the last frame): cabin, grandmother, fire tales, the spark wakes. */
  intro: [1, 2, 3, 4].map(n => scene("intro-" + n)),
  /** Intro line 5: the owner's screenshot 02 (Bookser at the moonlit window), a still. */
  introWindow: { hq: [], lite: [], poster: BASE + "intro-5.webp" } as SceneMedia,
  /** Clean campfire crackle, 24 s seamless loop at -23 LUFS (synthesised offline: the recording's crackle sat
   *  under music and hiss). Ogg first; the m4a is for Safari before 17. Fetched only after the first tap. */
  fireAudio: [BASE + "fire-loop.ogg", BASE + "fire-loop.m4a"],
  /** Market pictures of Shyraq's five flames (cut from the recording); the canvas rig draws a missing one. */
  skinImage: (id: string) => BASE + "skin-" + id + ".webp",
} as const;

type Connection = { saveData?: boolean; effectiveType?: string };

/** HQ in the app (files are bundled), on iOS/iPadOS and on large screens; lite on slow or metered phones. */
export function preferHq() {
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  if (isNativeApp) return true;
  if (connection?.saveData || /(^|-)(2g|3g)$/.test(connection?.effectiveType ?? "")) return false;
  const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
  return apple || window.matchMedia("(min-width: 1024px)").matches;
}

/** The first rendition this browser can play, or null. */
export function pickVideo(media: SceneMedia, hq = preferHq()): string | null {
  const probe = document.createElement("video");
  const list = hq ? [...media.hq, ...media.lite] : [...media.lite, ...media.hq];
  for (const url of list) {
    const type = url.includes("-hevc") ? 'video/mp4; codecs="hvc1"' : 'video/mp4; codecs="avc1.640028"';
    if (probe.canPlayType(type)) return url;
  }
  return null;
}

/** Run after the first paint (two frames), so videos never compete with the first render. */
export function afterFirstPaint(run: () => void) {
  let cancelled = false;
  requestAnimationFrame(() => requestAnimationFrame(() => { if (!cancelled) setTimeout(run, 0); }));
  return () => { cancelled = true; };
}
