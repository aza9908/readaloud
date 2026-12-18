import starters from "./starterBooks.json";
import additional from "./editorialEditions.json";
import oldStarters from "./starterArtEditions.json";
import { storyPlans, planNames, tellPlan } from "./storyGen";
import { planCover } from "./planCovers";
import { storySequences } from "./storySequences";
import { titleKey, type StoryArt } from "./storyArt";
import { editionKey, passageWords, wordLength } from "./passageText";
import type { Language } from "./types";

const images = import.meta.glob<string>(["../assets/passage-plates/*.webp","!../assets/passage-plates/motif-*.webp"], { eager: true, import: "default" });
interface Moment { count: number; art?: StoryArt }
interface StoredEdition { key: string; language: Language; moments: [string, number, string][] }
const classicArt = new Map(Object.values(storySequences).flat().map(art => [art.id, art]));
const byContent = new Map<string, Moment[]>();
const starterEditions = new Set<string>();
const catalogue = new Map<string, { words: string; art: StoryArt }[]>();

for (const story of starters) {
  const key = titleKey(story.language as Language, story.title);
  const sequence = storySequences[key];
  const paragraphs = story.text.trim().split(/\n\s*\n/).map(passageWords);
  catalogue.set(key, paragraphs.map((words, i) => ({ words, art: sequence[i] })));
  const edition = story.language + ":" + editionKey(paragraphs.join(" "));
  starterEditions.add(edition);
  byContent.set(edition, paragraphs.map((p, i) => ({ count: wordLength(p), art: sequence[i] })));
}
for (const edition of additional as StoredEdition[]) {
  byContent.set(edition.language + ":" + edition.key, edition.moments.map(([id, count, alt]) => {
    const existing = classicArt.get(id);
    if (existing) return { count, art: existing };
    const page = images["../assets/passage-plates/" + id + ".webp"];
    return { count, art: { id, page, cover: page, language: edition.language, kind: "scene", alt } };
  }));
}

for (const { key, title, language, counts } of oldStarters) {
  const sequence = storySequences[titleKey(language as Language, title)];
  byContent.set(language + ":" + key, counts.map((count, i) => ({ count, art: sequence[i] })));
}

const indexedPlans = new Set<Language>();
function indexPlanArt(language: Language) {
  if (indexedPlans.has(language)) return;
  for (const plan of storyPlans) {
    // Only exact editions qualify. Painted plates have priority over the
    // short offline tales’ wordless diagrams, which can span several pages.
    const drawings = plan[language].slice(1).map((_, i) =>
      images["../assets/passage-plates/plate-" + plan.id + "-" + (i + 1) + ".webp"] ?? planCover(plan.id, i));
    for (const name of planNames(plan, language)) {
      const scenes = tellPlan(plan, language, name).slice(1);
      const moments = scenes.map((scene, i): Moment => {
        const id = "plate-" + plan.id + "-" + (i + 1);
        const page = drawings[i];
        const count = wordLength(passageWords(scene));
        if (!page) return { count };
        const alt = scene.match(/^.*?[.!?](?:[»”]|$|\s)/u)?.[0].trim() ?? scene;
        return { count, art: { id, page, cover: page, language, kind: "scene", alt } };
      });
      byContent.set(language + ":" + editionKey(passageWords(scenes.join(" "))), moments);
    }
  }
  indexedPlans.add(language);
}

export function illustrationsForEdition(pages: string[], language: Language, title: string): (StoryArt | undefined)[] {
  const key = language + ":" + editionKey(pages.filter(Boolean).join(" "));
  if (!byContent.has(key)) indexPlanArt(language);
  const edition = byContent.get(key);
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
        const drawing = edition[i].art;
        if (drawing) candidates.push(drawing);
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
    // The installer breaks long paragraphs into multiple reading pages. Only a
    // full text match may carry a scene over to the next part of that paragraph.
    const art = candidates.find(a => a.page && !used.has(a.id))
      ?? (starterEditions.has(key) ? candidates.find(a => a.page) : undefined);
    if (art) used.add(art.id);
    return art;
  });
}
