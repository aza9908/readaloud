import { bandForAge, type AgeBand } from "./readingLevel";
import type { StoryArt } from "./storyArt";

const editions = import.meta.glob<string>("../assets/age-plates/*.webp", { eager: true, import: "default" });

export function readerIllustrationBand(age?: number | string | null): AgeBand {
  const value = Number(age);
  return Number.isFinite(value) && value > 0 ? bandForAge(value) : "8-9";
}

/** Each file redraws the very same page. The original diorama is the 8–9 edition. */
export function agePicture(art: StoryArt, band: AgeBand): string {
  if (band === "8-9") return art.page;
  return editions["../assets/age-plates/" + band + "--" + art.id + ".webp"] ?? art.page;
}
