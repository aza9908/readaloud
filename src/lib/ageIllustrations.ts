import { bandForAge, readerAge, type AgeBand } from "./readingLevel";
import type { StoryArt } from "./storyArt";

// The 4-5 editions were drawn for a band that no longer exists (2026-12-11); they stay out of the bundle.
const editions = import.meta.glob<string>(["../assets/age-plates/*.webp", "!../assets/age-plates/4-5--*.webp"], { eager: true, import: "default" });

/**
 * Which drawn edition a band uses. The plates were drawn for the bands before 2026-12-11
 * (4-5, 6-7, 8-9, 10-12): 6-7 keeps its own, 8-9 is the original diorama, 10-11 and 12-14 share
 * the 10-12 edition.
 */
export function plateEdition(band: AgeBand): "6-7" | "8-9" | "10-12" {
  return band === "6-7" ? "6-7" : band === "8-9" ? "8-9" : "10-12";
}

export function readerIllustrationBand(age?: number | string | null): AgeBand {
  const value = Number(age);
  return Number.isFinite(value) && value > 0 ? bandForAge(readerAge(value)) : "8-9";
}

/** Each file redraws the very same page. The original diorama is the 8–9 edition. */
export function agePicture(art: StoryArt, band: AgeBand): string {
  const edition = plateEdition(band);
  if (edition === "8-9") return art.page;
  return editions["../assets/age-plates/" + edition + "--" + art.id + ".webp"] ?? art.page;
}
