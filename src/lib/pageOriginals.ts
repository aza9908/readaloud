import type { JacketBook } from "./storyArt";

export function assignedImage(book: JacketBook, url?: string | null): string | undefined {
  const source = url?.trim();
  if (!source || book.origin === "generated" || book.origin === "wikisource") return;
  // Older discoveries sometimes have only the generic import symbol and a Commons URL.
  if ((book.coverEmoji === "✨" || book.coverEmoji === "🌐") &&
      /^https?:\/\/(?:[^/]+\.)?(?:wikimedia\.org|wikisource\.org)\//i.test(source)) return;
  return source;
}
