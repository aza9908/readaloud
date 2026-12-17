/**
 * The one place that names the original prototype assets. Drop the files into `public/shyrak/`
 * with these names and the shell picks them up; until a file is there (or if it fails to load) the
 * drawn fallback is used: the SVG forest, the canvas Shyraq, the synthesised crackle.
 * A file counts as present only if the server answers with the expected content type, because
 * the SPA fallback answers every missing path with index.html.
 */
const BASE = "/shyrak/";

export const SHYRAK_ASSETS = {
  /** Home scene: looping night forest with the campfire and Shyraq (video, then its poster). */
  sceneVideo: [BASE + "scene-forest.webm", BASE + "scene-forest.mp4"],
  scenePoster: BASE + "scene-forest.webp",
  /** Seamless campfire crackle loop. */
  fireAudio: [BASE + "fire-loop.m4a", BASE + "fire-loop.mp3", BASE + "fire-loop.ogg"],
  /** Intro story scenes 1–3 (video or still). */
  introVideo: [1, 2, 3].map(n => [BASE + `intro-${n}.webm`, BASE + `intro-${n}.mp4`]),
  introPoster: [1, 2, 3].map(n => BASE + `intro-${n}.webp`),
  /** Market pictures for Shyraq's flames and the parents' rewards presets, optional. */
  skinImage: (id: string) => BASE + `skin-${id}.webp`,
} as const;

const seen = new Map<string, Promise<boolean>>();

/** Whether `url` is really there (HEAD, content type checked). Cached per page load. */
export function assetPresent(url: string, kind: "video" | "audio" | "image"): Promise<boolean> {
  let known = seen.get(url);
  if (!known) {
    known = fetch(url, { method: "HEAD" })
      .then(r => r.ok && (r.headers.get("content-type") ?? "").startsWith(kind))
      .catch(() => false);
    seen.set(url, known);
  }
  return known;
}

/** The first present file of a list, or null. */
export async function firstPresent(urls: readonly string[], kind: "video" | "audio" | "image") {
  for (const url of urls) if (await assetPresent(url, kind)) return url;
  return null;
}
