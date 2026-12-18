/**
 * Sharp library pictures on large screens. The bundled pictures (src/assets/library, 960×640) stay the
 * base; Real-ESRGAN x4plus masters give 1600 and 2400 px wide WebPs in public/library-hd/ (workflow
 * bookser-sr, scripts/shyrak-media/library_hd.py). `librarySrcSet` turns a bundled picture URL into a
 * srcset, so phones keep downloading 960 or 1600 and only large screens take 2400.
 * The native app bundles only the 960 px pictures (scripts/build-ios.mjs drops public/library-hd): on a wide
 * screen (over 700 CSS px, or more than 1200 device px across) `useLibraryHd` loads the 1600 px version from
 * bookser.airl.kz, decodes it off the main thread and only then swaps it in (same box, no flash; the HTTP
 * cache keeps it). The swap is a src change of an already decoded picture, so it costs no reader frames.
 * Own-book photos are never matched: only the keys listed in the manifest are.
 */
import { useEffect, useState } from "react";
import { bookserOrigin } from "./appAddress";
import { isNativeApp } from "./platform";
import keys from "./libraryHd.json";

const HD = new Set<string>(keys);
const BASE = "/library-hd/";
// Static HD files keep their names across releases. Give a changed cover a new cache key.
const hdUrl = (key: string, width: number) =>
  `${BASE}${key}-${width}.webp${key === "turgenev-prose-cover" ? "?v=butterfly" : ""}`;
// Dev: /src/assets/library/zhirenshe-06.webp; build: /assets/zhirenshe-06-BTtX__Gq.webp (8-char hash).
const NAME = /\/([a-z][a-z0-9-]*?-(?:\d{2}|cover))(?:-[\w-]{8})?\.webp(?:\?.*)?$/;

export function libraryKey(url: string | null | undefined): string | null {
  const key = url?.match(NAME)?.[1];
  return key && HD.has(key) ? key : null;
}

/** Web: 960 (bundled) / 1600 / 2400 by the drawn width. The app: none (see useLibraryHd). */
export function librarySrcSet(url: string | null | undefined): string | undefined {
  const key = libraryKey(url);
  if (!key || isNativeApp) return undefined;
  const baseWidth = key === "turgenev-prose-cover" ? 720 : 960;
  return `${url} ${baseWidth}w, ${hdUrl(key, 1600)} 1600w, ${hdUrl(key, 2400)} 2400w`;
}

const wide = () => typeof window !== "undefined" && (window.innerWidth > 700 || window.innerWidth * (window.devicePixelRatio || 1) > 1200);
const ready = new Set<string>();

/** The app only: the bundled picture first, the decoded 1600 px version from the server once it is ready. */
export function useLibraryHd(url: string | null | undefined): string | null | undefined {
  const key = isNativeApp ? libraryKey(url) : null;
  const hd = key ? `${bookserOrigin}${hdUrl(key, 1600)}` : null;
  const [shown, setShown] = useState(() => (hd && ready.has(hd) ? hd : url));
  useEffect(() => {
    setShown(hd && ready.has(hd) ? hd : url);
    if (!hd || ready.has(hd) || !wide()) return;
    let live = true;
    const img = new Image();
    img.src = hd;
    img.decode().then(() => { ready.add(hd); if (live) setShown(hd); }, () => { /* offline: keep the bundled picture */ });
    return () => { live = false; };
  }, [url, hd]);
  return shown;
}

/** The width the full-bleed reader picture is drawn at: object-fit cover of a 3:2 picture. */
export const SCENE_SIZES = "(orientation: portrait) 100vw, 150vh";
