import { agePicture, plateEdition } from "./ageIllustrations";
import { librarySrcSet } from "./libraryHd";
import { normaliseTitle } from "./libraryDedupe";
import covers from "./libraryCovers.json";
import { pageIllustrations } from "./pageIllustrations";
import { assignedImage } from "./pageOriginals";
import { planCover } from "./planCovers";
import type { AgeBand } from "./readingLevel";
import { scienceShelf } from "./scienceShelf";
import { coverKey, genericCover, matchesStarterCover, jacketArt, patternCover, type JacketBook } from "./storyArt";
import { storyPlans } from "./storyGen";
import { storySequences } from "./storySequences";

const originals = import.meta.glob<string>("../assets/library/*-cover.webp", { eager: true, import: "default" });
const openings = import.meta.glob<string>("../assets/passage-plates/plate-*-1.webp", { eager: true, import: "default" });
const library = new Map(covers.map(([language, title, symbol, name]) =>
  [language + ":" + normaliseTitle(title), { symbol, src: originals["../assets/library/" + name + ".webp"] }]));
for (const book of scienceShelf) {
  if (book.coverUrl) library.set(book.language + ":" + normaliseTitle(book.title), { symbol: book.coverEmoji, src: book.coverUrl });
}
const plans = new Map(storyPlans.flatMap(plan => (["ru", "kk", "en"] as const).map(language =>
  [language + ":" + normaliseTitle(plan[language][0]), plan.id] as const)));

export interface JacketSource {
  id: string;
  kind: "photo" | "scene" | "model";
  src: string;
  srcSet?: string;
}

/**
 * A bookmark may still point to a pre-catalogue copy. Resolve its cover at display time,
 * leaving the saved text, page order, id, uploaded pictures and progress untouched.
 * If a responsive source fails, try the bundled original before changing the picture.
 */
export function selectJacket(book: JacketBook, band: AgeBand, failed: readonly string[]): JacketSource {
  const available = (url?: string): url is string => !!url && !failed.includes(url);
  const key = book.language + ":" + normaliseTitle(book.title);
  const stored = library.get(key) ?? (book.sourceTitle ? library.get(book.language + ":" + normaliseTitle(book.sourceTitle)) : undefined);
  const automatic = !book.isCustom || genericCover(book);
  const restored = automatic || book.coverEmoji === stored?.symbol || book.coverEmoji === "🦋" ? stored?.src : undefined;
  const assigned = assignedImage(book, book.coverUrl);
  const page = () => book.pageImages?.map(url => assignedImage(book, url)).find(available);
  const painted = available(restored) ? restored : undefined;
  const photo = available(assigned) ? assigned : book.isCustom ? page() ?? painted : painted ?? page();
  if (photo) {
    const srcSet = librarySrcSet(photo);
    return { id: "original", kind: "photo", src: photo, srcSet: available(srcSet) ? srcSet : undefined };
  }

  // Plans share the same scene across the three languages. Some predate the painted editions.
  const plan = automatic && plans.get(key);
  if (plan) {
    const id = "plate-" + plan + "-1";
    const plate = openings["../assets/passage-plates/" + id + ".webp"];
    if (plate) {
      const edition = agePicture({ id, page: plate, cover: plate, kind: "scene", language: book.language, alt: book.title }, band);
      const src = [edition, plate].find(available);
      if (src) return { id, kind: "scene", src };
    }
    const scene = planCover(plan);
    if (available(scene)) return { id: "plan-" + plan, kind: "scene", src: scene };
  }

  const first = matchesStarterCover(book) ? storySequences[coverKey(book)]?.[0] : undefined;
  const opening = book.pages?.length && !first
    ? pageIllustrations({ ...book, pages: book.pages })[0]?.art : undefined;
  const choice = jacketArt(book);
  const story = first ?? (opening?.kind === "scene" && automatic ? opening : undefined);
  for (const art of [story, choice]) {
    if (!art) continue;
    const edition = plateEdition(band) !== "8-9" && art.kind === "scene" ? agePicture(art, band) : undefined;
    const src = [edition, art.cover, art.page].find(available);
    if (!src) continue;
    const srcSet = src === art.cover && art.cover !== art.page && art.kind === "scene" ? `${art.cover} 360w, ${art.page} 840w` : undefined;
    return { id: art.id, kind: art.kind, src, srcSet: available(srcSet) ? srcSet : undefined };
  }
  const offline = patternCover(book);
  return { id: offline.id, kind: offline.kind, src: offline.cover };
}
