/**
 * bookSources.ts — finds real, publicly-licensed stories online and prepares
 * them for the app.
 *
 * SOURCE POLICY (important):
 * Only Wikisource is queried. Its texts are public domain or freely licensed,
 * so importing them into a child's library is legitimate. We deliberately do
 * NOT scrape arbitrary websites — that would sweep in copyrighted books.
 *
 * Wikisource's API supports CORS via `origin=*`, so this works directly from
 * the browser with no proxy.
 */

import type { Language } from "./types";

const WIKI_HOST: Record<Language, string> = {
  ru: "https://ru.wikisource.org",
  kk: "https://kk.wikisource.org",
  en: "https://en.wikisource.org",
};

/** Wikisource pages that are indexes, author pages, etc. — not stories. */
const SKIP_PREFIXES = [
  "Автор:", "Категория:", "Индекс:", "Страница:", "Шаблон:", "Портал:",
  "Author:", "Category:", "Index:", "Page:", "Template:", "Portal:", "Wikisource:",
  "Санат:", "Бет:",
];

export function isStorySearchResult(title: string, snippet: string): boolean {
  if (SKIP_PREFIXES.some(prefix => title.startsWith(prefix))) return false;
  const heading = title.toLowerCase().replace(/<[^>]+>/g, "");
  const intro = snippet.toLowerCase().replace(/<[^>]+>/g, "");
  return !/(?:предисловие|оглавление|указатель|значения\)|disambiguation|table of contents|preface|мазмұны|алғысөз)/u.test(heading) &&
    !/(?:может означать|список (?:произведений|страниц)|бірнеше мағына|may refer to|table of contents)/u.test(intro);
}

/** A service result may be malformed or end halfway through a sentence. */
export function editedStoryResult(value: unknown): value is {title: string; pages: string[]} {
  if (!value || typeof value !== "object" || !("title" in value) || typeof value.title !== "string" ||
      !value.title.trim() || !("pages" in value) || !Array.isArray(value.pages)) return false;
  return value.pages.length >= 2 && value.pages.every((page: unknown) => typeof page === "string" &&
    /\p{L}/u.test(page) && /[.!?…][»”"']?$/u.test(page.trim()) && !/[—–]|(?:^|\s)-(?=\s)/u.test(page));
}

export interface FoundBook {
  title: string;
  snippet: string;
  sourceUrl: string;
  language: Language;
}

export interface PreparedBook {
  title: string;
  pages: string[];
  totalWords: number;
  sourceUrl?: string;
  origin: "wikisource" | "generated";
  adapted: boolean;
}

const countWords = (t: string) => t.split(/\s+/).filter(Boolean).length;

// ───────────────────────── Search ─────────────────────────

/**
 * Searches Wikisource. We bias the query toward children's material so the
 * results are age-appropriate rather than legal codes or poetry criticism.
 */
export async function searchOnline(
  topics: string,
  language: Language,
  signal?: AbortSignal,
): Promise<FoundBook[]> {
  const host = WIKI_HOST[language];
  const hint =
    language === "ru" ? "сказка" : language === "kk" ? "ертегі" : "fairy tale";
  const srsearch = `${topics} ${hint}`.trim().slice(0, 200);

  const url =
    `${host}/w/api.php?action=query&format=json&origin=*` +
    `&list=search&srlimit=8&srnamespace=0&srsearch=${encodeURIComponent(srsearch)}`;

  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Wikisource search failed: ${res.status}`);
  const data = (await res.json()) as {
    query?: { search?: { title: string; snippet: string }[] };
  };

  return (data.query?.search ?? [])
    .filter(r => isStorySearchResult(r.title, r.snippet))
    .map((r) => ({
      title: r.title,
      snippet: r.snippet.replace(/<[^>]+>/g, "").trim(),
      sourceUrl: `${host}/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
      language,
    }))
    .slice(0, 6);
}

// ───────────────────────── Fetch text ─────────────────────────

export async function fetchOnlineText(
  title: string,
  language: Language,
  signal?: AbortSignal,
): Promise<string> {
  const host = WIKI_HOST[language];
  const url =
    `${host}/w/api.php?action=query&format=json&origin=*` +
    `&prop=extracts&explaintext=1&redirects=1&titles=${encodeURIComponent(title)}`;

  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Wikisource fetch failed: ${res.status}`);
  const data = (await res.json()) as {
    query?: { pages?: Record<string, { extract?: string }> };
  };
  const pages = data.query?.pages ?? {};
  const first = Object.values(pages)[0];
  return (first?.extract ?? "").trim();
}

// ───────────────────── Clean + shorten ─────────────────────

/**
 * Wikisource extracts carry footnotes, editorial headers and section markers.
 * Strip them, then keep only as much as a child should read in one sitting.
 */
export function cleanWikiText(raw: string): string {
  return raw
    .replace(/={2,}[^=]+={2,}/g, "\n\n")        // == section headings ==
    .replace(/\[\d+\]/g, "")                    // footnote markers
    .replace(/\{\{[^}]*\}\}/g, "")              // leftover templates
    .replace(/^\s*(Примечания|Источник|Notes|References|Дереккөздер)[\s\S]*$/im, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Keeps whole paragraphs up to a word budget, so text never cuts mid-thought. */
export function trimToBudget(text: string, maxWords: number): string {
  if (countWords(text) <= maxWords) return text.trim();
  const kept: string[] = [];
  let total = 0;
  for (const paragraph of text.trim().split(/\n\s*\n/u)) {
    const sentences = paragraph.match(/[^.!?…]+(?:[.!?…]+[»”"']*|$)/gu) ?? [];
    const lines: string[] = [];
    for (const sentence of sentences) {
      const words = countWords(sentence);
      if (total && total + words > maxWords) return [...kept, lines.join(" ").trim()].filter(Boolean).join("\n\n");
      lines.push(sentence.trim());
      total += words;
    }
    if (lines.length) kept.push(lines.join(" "));
  }
  return kept.join("\n\n");
}

/** Word budget appropriate for the child's age. */
export function budgetForAge(age: number): number {
  return Math.round(140 + Math.max(0, age - 5) * 45); // 6y ≈ 185, 10y ≈ 365
}
