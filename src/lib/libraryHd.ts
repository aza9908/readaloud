/**
 * Sharp library pictures on large screens. The bundled pictures (src/assets/library, 960×640) stay the
 * base; Real-ESRGAN x4plus masters give 1600 and 2400 px wide WebPs in public/library-hd/ (workflow
 * bookser-sr, scripts/shyrak-media/library_hd.py). `librarySrcSet` turns a bundled picture URL into a
 * srcset, so phones keep downloading 960 or 1600 and only large screens take 2400.
 * The native app bundles 960 and 1600 only (scripts/build-ios.mjs drops the 2400 files).
 * Own-book photos are never matched: only the keys listed in the manifest are.
 */
import { isNativeApp } from "./platform";
import keys from "./libraryHd.json";

const HD = new Set<string>(keys);
const BASE = "/library-hd/";
// Dev: /src/assets/library/zhirenshe-06.webp; build: /assets/zhirenshe-06-BTtX__Gq.webp (8-char hash).
const NAME = /\/([a-z][a-z0-9-]*?-(?:\d{2}|cover))(?:-[\w-]{8})?\.webp(?:\?.*)?$/;

export function libraryKey(url: string | null | undefined): string | null {
  const key = url?.match(NAME)?.[1];
  return key && HD.has(key) ? key : null;
}

export function librarySrcSet(url: string | null | undefined): string | undefined {
  const key = libraryKey(url);
  if (!key) return undefined;
  const set = [`${url} 960w`, `${BASE}${key}-1600.webp 1600w`];
  if (!isNativeApp) set.push(`${BASE}${key}-2400.webp 2400w`);
  return set.join(", ");
}

/** The width the full-bleed reader picture is drawn at: object-fit cover of a 3:2 picture. */
export const SCENE_SIZES = "(orientation: portrait) 100vw, 150vh";
