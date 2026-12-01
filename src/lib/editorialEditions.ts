import starters from "./starterBooks.json";
import additional from "./editorialEditions.json";
import { storySequences } from "./storySequences";
import { titleKey, type StoryArt } from "./storyArt";
import { editionKey, passageWords, wordLength } from "./passageText";
import type { Language } from "./types";

const images = import.meta.glob<string>(["../assets/passage-plates/*.webp","!../assets/passage-plates/motif-*.webp"], { eager: true, import: "default" });
interface Moment { count: number; art: StoryArt }
interface StoredEdition { key: string; language: Language; moments: [string, number, string][] }
const classicArt = new Map(Object.values(storySequences).flat().map(art => [art.id, art]));
const byContent = new Map<string, Moment[]>();
const catalogue = new Map<string, { words: string; art: StoryArt }[]>();

for (const story of starters) {
  const key = titleKey(story.language as Language, story.title);
  const sequence = storySequences[key];
  const paragraphs = story.text.trim().split(/\n\s*\n/).map(passageWords);
  catalogue.set(key, paragraphs.map((words, i) => ({ words, art: sequence[i] })));
  byContent.set(story.language + ":" + editionKey(paragraphs.join(" ")),
    paragraphs.map((p, i) => ({ count: wordLength(p), art: sequence[i] })));
}
for (const edition of additional as StoredEdition[]) {
  byContent.set(edition.language + ":" + edition.key, edition.moments.map(([id, count, alt]) => {
    const existing = classicArt.get(id);
    if (existing) return { count, art: existing };
    const page = images["../assets/passage-plates/" + id + ".webp"];
    return { count, art: { id, page, cover: page, language: edition.language, kind: "scene", alt } };
  }));
}

export function illustrationsForEdition(pages: string[], language: Language, title: string): (StoryArt | undefined)[] {
  const edition = byContent.get(language + ":" + editionKey(pages.filter(Boolean).join(" ")));
  const excerpts = catalogue.get(titleKey(language, title));
  const used = new Set<string>();
  let pageStart = 0, moment = 0, momentStart = 0;
  return pages.map((text, page) => {
    let candidates: StoryArt[] = [];
    if (edition) {
      const end = pageStart + wordLength(text);
      while (moment < edition.length && momentStart + edition[moment].count <= pageStart) {
        momentStart += edition[moment++].count;
      }
      let cursor = momentStart;
      for (let i = moment; i < edition.length && cursor < end; i++) {
        candidates.push(edition[i].art);
        cursor += edition[i].count;
      }
      if (page > 0 && page === pages.length - 1) candidates.reverse();
      pageStart = end;
    } else if (excerpts && text) {
      // A title can belong to a different adaptation. Require the actual words.
      const framed = " " + text + " ";
      candidates = excerpts.filter(p => framed.includes(" " + p.words + " ") ||
        (wordLength(text) >= 5 && (" " + p.words + " ").includes(framed))).map(p => p.art);
    }
    const art = candidates.find(a => a.page && !used.has(a.id));
    if (art) used.add(art.id);
    return art;
  });
}
