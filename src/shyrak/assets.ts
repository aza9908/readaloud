/**
 * The one place that names the scene videos, posters and sounds of the campfire shell (public/shyrak/).
 * Cut from the company's prototype recordings (scripts/shyrak-media.md); the original master files
 * replace them one-to-one under the same names. Every file is optional: a video or poster that fails
 * to load falls back to the drawn scene and the canvas Shyraq, a missing sound to the synthesised crackle.
 *
 * Since 2026-12-18 every frame is super-resolved (Real-ESRGAN x2plus on the Actions CPU, workflow
 * bookser-scenes-sr; no added flicker: frame-to-frame change stays within 0.3 of the source's) and the
 * renditions are: UHD (3840 px, HEVC Main10 hvc1) for the iOS app, Apple devices and screens of 2000+ device
 * px; HQ (1920 px, H.264 High) for other large screens; lite (1280 px, H.264) for phones and slow
 * connections. 30 fps for the intro and forest. Posters:
 * 1920 px for the first paint, 3840 px through srcset on large screens.
 */
import { isIOSApp, isNativeApp } from "@/lib/platform";

const BASE = "/shyrak/";

export interface SceneMedia { uhd: string[]; hq: string[]; lite: string[]; poster: string; posterSet?: string }
// The same versioned clips are used by the intro, the home screen and the reader.
// Capacitor reads the literal filenames from its bundle.
const revision = (name: string) => isNativeApp ? ""
  : name === "scene-forest" ? "?v=glow8"
  : name === "intro-story" ? "?v=story14c"
  : name === "narration-ru" ? "?v=voice-ru-9cad0768"
  : name === "narration" ? "?v=voice15a" : "";
const scene = (name: string, still = name): SceneMedia => ({
  uhd: [BASE + name + "-2160-hevc.mp4" + revision(name)],
  hq: [BASE + name + "-1080.mp4" + revision(name)],
  lite: [BASE + name + "-720.mp4" + revision(name)],
  poster: BASE + still + ".webp" + revision(still),
  posterSet: `${BASE}${still}.webp${revision(still)} 1920w, ${BASE}${still}-3840.webp${revision(still)} 3840w`,
});

export const SHYRAK_ASSETS = {
  /** Home and talk: the night forest with the campfire and the live Shyraq (8.2 s, 30 fps, 160° gaze sweep). */
  forest: scene("scene-forest"),
  /** The same picture timeline is shared by three complete, local narration tracks. */
  story: scene("intro-story", "intro-1"),
  narration: (lang: "ru" | "kk" | "en") => BASE + "intro-story-" + lang + ".m4a" + revision(lang === "ru" ? "narration-ru" : "narration"),
  /** Per-chapter posters for reduced motion, buffering or a missing decoder. */
  intro: [1, 2, 3, 4].map(n => scene("intro-" + n)),
  /** Intro line 5: the owner's screenshot 02 (Bookser at the moonlit window), a still. */
  introWindow: { uhd: [], hq: [], lite: [], poster: BASE + "intro-5.webp" } as SceneMedia,
  /** Clean campfire crackle, 24 s seamless loop at -23 LUFS (synthesised offline: the recording's crackle sat
   *  under music and hiss). Ogg first; the m4a is for Safari before 17. Fetched only after the first tap. */
  fireAudio: [BASE + "fire-loop.ogg", BASE + "fire-loop.m4a"],
  /** Market pictures of Shyraq's five flames (cut from the recording); the canvas rig draws a missing one. */
  skinImage: (id: string) => BASE + "skin-" + id + ".webp",
} as const;

type Connection = { saveData?: boolean; effectiveType?: string };

const connectionInfo = () => (globalThis.navigator as Navigator & { connection?: Connection } | undefined)?.connection;
const limited = (connection?: Connection) => !!connection?.saveData || /(^|-)(2g|3g)$/.test(connection?.effectiveType ?? "");

/** The native app reads its videos and posters from the local bundle. */
export function saveSceneData() {
  return !isNativeApp && (limited(connectionInfo()) || !!globalThis.matchMedia?.("(prefers-reduced-data: reduce)").matches);
}

/** HQ in the app (files are bundled), on iOS/iPadOS and on large screens; lite on slow or metered phones. */
export function preferHq() {
  if (isNativeApp) return true;
  if (saveSceneData()) return false;
  const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
  return apple || preferUhd() || window.matchMedia("(min-width: 1024px)").matches;
}

/** A screen that shows the 3840 px rendition: the app, or 2000+ device pixels across. */
export function preferUhd() {
  return isNativeApp || Math.max(screen.width, screen.height) * (devicePixelRatio || 1) >= 2000;
}

// Cover scales to the film *height* on a tall screen. A 1280x720 frame
// enlarged across a Retina phone can otherwise be only 400 source px wide.
export function storyProfile(height: number, dpr: number, connection?: Connection, native = false, width = 0) {
  if (native) return "ios";
  if (limited(connection)) return "lite";
  return height * dpr > 1080 || width * dpr > 1920 ? "uhd" : "hq";
}

export function storySources() {
  const height = window.innerWidth < window.innerHeight ? Math.min(window.innerHeight * .62, window.innerWidth * 1.18) : window.innerHeight;
  const profile = storyProfile(height, window.devicePixelRatio || 1, connectionInfo(), isIOSApp, window.innerWidth);
  return videoSources(SHYRAK_ASSETS.story, profile);
}

function videoProfile(hq = preferHq()) {
  return isIOSApp ? "ios" : !hq ? "lite" : preferUhd() ? "uhd" : "hq";
}

/** Ordered decoder candidates. A supported codec can still fail at playback time. */
export function videoSources(media: SceneMedia, profile = videoProfile(), probe: Pick<HTMLVideoElement, "canPlayType"> = document.createElement("video")): string[] {
  // The iOS bundle ships Main 10 and the 1080p fallback, never the 720p file.
  const list = profile === "ios" ? [...media.uhd, ...media.hq]
    : saveSceneData() ? media.lite
    : profile === "lite" ? [...media.lite, ...media.hq]
    : profile === "uhd" ? [...media.uhd, ...media.hq, ...media.lite]
    : [...media.hq, ...media.lite, ...media.uhd];
  return list.filter(url => {
    // WebKit can recognise just one of the Main 10 tier strings, or only
    // the sample entry. Keep the AVC fallback if actual decoding fails.
    const file = url.split("?", 1)[0];
    if (file.includes("-hevc")) {
      return ["hvc1.2.4.H150.90", "hvc1.2.4.L150.90", "hvc1"].some(codec => !!probe.canPlayType(`video/mp4; codecs="${codec}"`));
    }
    const codec = file.endsWith("-720.mp4") ? "avc1.64001F"
      : file.endsWith("scene-forest-1080.mp4") ? "avc1.640032" : "avc1.640028";
    return (profile === "ios" && media.hq.includes(url)) || !!probe.canPlayType(`video/mp4; codecs="${codec}"`);
  });
}

export function pickVideo(media: SceneMedia, hq = preferHq()): string | null {
  return videoSources(media, videoProfile(hq))[0] ?? null;
}

/** Seek on loadedmetadata, before exposing a replacement decoder's first frame. */
export function resumePicture(video: Pick<HTMLVideoElement, "duration" | "currentTime">, seconds: number) {
  if (Number.isFinite(seconds) && seconds > 0 && seconds < video.duration) video.currentTime = seconds;
}

/** Run after the first paint (two frames), so videos never compete with the first render. */
export function afterFirstPaint(run: () => void) {
  let cancelled = false;
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { if (!cancelled) run(); }, 0)));
  return () => { cancelled = true; };
}
