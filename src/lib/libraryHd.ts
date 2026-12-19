/**
 * Sharp library pictures on large screens. The bundled pictures (mostly 960×640) stay the
 * base; Real-ESRGAN x4plus masters give 1600 and 2400 px wide WebPs in public/library-hd/ (workflow
 * bookser-sr, scripts/shyrak-media/library_hd.py). `librarySrcSet` turns a bundled picture URL into a
 * srcset, so phones keep downloading 960 or 1600 and only large screens take 2400.
 * For the original upscaled collection the native app bundles only the base pictures (scripts/build-ios.mjs drops public/library-hd): on a wide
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
const NAME = /^\/(?:src\/assets\/library|assets)\/([a-z][a-z0-9-]*?-(?:\d{2}|cover))(?:-[\w-]{8})?\.webp(?:\?.*)?$/;
const medium = new Set(["rybak-11", "emperor-09", "emperor-10", "emperor-15", "emperor-16", "aldar-shygaybai-01"]);

export function libraryKey(url: string | null | undefined): string | null {
  const key = url?.match(NAME)?.[1];
  return key && HD.has(key) ? key : null;
}

// Redrawn pages ship with their own full-size artwork, including offline on iOS.
// Each width has a content hash. An older cached enlargement cannot replace it.
const details = import.meta.glob<string>("../assets/library-detail/*-detail.webp", { eager: true, import: "default" });

export function librarySrcSet(url: string | null | undefined): string | undefined {
  const name = url?.match(NAME)?.[1];
  const detail = name && details[`../assets/library-detail/${name}-detail.webp`];
  if (detail) return `${url} 768w, ${detail} 1536w`;
  const key = libraryKey(url);
  if (!key || isNativeApp) return undefined;
  const baseWidth = key === "turgenev-prose-cover" ? 720 : medium.has(key) ? 864 : 960;
  return `${url} ${baseWidth}w, ${hdUrl(key, 1600)} 1600w, ${hdUrl(key, 2400)} 2400w`;
}

const wide = () => typeof window !== "undefined" && (window.innerWidth > 700 || window.innerWidth * (window.devicePixelRatio || 1) > 1200);
/** A failed responsive candidate must not disqualify the bundled original.
 * Recheck the native upgrade on each visit. WebKit can discard its cache while
 * a book is open and the next visit may be offline. */
export function useLibraryHd(url: string | undefined, onFailure: (url: string) => void, variants?: string) {
  const [failedUpgrade, setFailedUpgrade] = useState<string>();
  const key = isNativeApp && failedUpgrade !== url ? libraryKey(url) : null;
  const hd = key ? `${bookserOrigin}${hdUrl(key, 1600)}` : null;
  const [decoded, setDecoded] = useState<string>();
  useEffect(() => {
    setDecoded(undefined);
    if (!hd || !wide()) return;
    let live = true;
    const img = new Image();
    img.src = hd;
    img.decode().then(() => { if (live) setDecoded(hd); }, () => { /* offline: keep the bundled picture */ });
    return () => { live = false; };
  }, [hd]);
  // Never render the preceding page's picture for a frame on navigation.
  const src = hd && hd === decoded ? hd : url;
  const srcSet = failedUpgrade === url ? undefined : variants ?? librarySrcSet(url);
  const onError = () => {
    if (!url) return;
    if (srcSet || src !== url) setFailedUpgrade(url);
    else onFailure(url);
  };
  return { srcSet, src, onError };
}

/** Full-width on phones, inside the illustrated left column on a spread. */
export const SCENE_SIZES = "(orientation: portrait) 100vw, (max-width: 559px) 100vw, 58vw";
