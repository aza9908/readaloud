import type { Book } from "./types";

export type ShelfTopic = "science" | "adventure" | "games" | "tales";

const curated: Record<string, ShelfTopic> = {
  "stars and rockets": "science",
  "friends under the sea": "science",
  "откуда берётся радуга": "science",
  "кемпірқосақ қалай пайда болады": "science",
  "bunny's big adventure": "adventure",
  "the bear who loved books": "adventure",
  "ер төстік": "adventure",
  "маша и медведь": "adventure",
  "dragon's reading quest": "games",
  "ақылды қыз": "games",
  "алдар көсе": "games",
  "теремок": "games",
};

export function topicForBook(book: Pick<Book, "title" | "sourceTitle" | "readingCategory">): ShelfTopic {
  if (book.readingCategory === "reference") return "science";
  const title = (book.sourceTitle || book.title).normalize("NFKC").trim().toLowerCase()
    .replace(/[’‘]/gu, "'").replace(/[?!]+$/u, "");
  return curated[title] ?? "tales";
}
