/** Pure helpers of «Добавить и слушать»: a title nobody has to type and a text that fits one book. */
import { countWords } from "./talePrep";

/** The text's own short first line, else its first words, as the book's title. */
export function titleFromText(text: string, fallback: string): string {
  const lines = text.split(/\n+/).map(line => line.replace(/\s+/gu, " ").trim()).filter(line => /\p{L}/u.test(line));
  const first = lines[0] ?? "";
  if (!first) return fallback;
  const tidy = (value: string) => value.replace(/[\s.,;:!?…—–-]+$/u, "");
  if (lines.length > 1 && first.length <= 60 && countWords(first) <= 8) return tidy(first) || fallback;
  const words = first.split(" ");
  let title = "";
  for (const word of words.slice(0, 5)) {
    if (title && (title + " " + word).length > 40) break;
    title = title ? title + " " + word : word.slice(0, 40);
  }
  title = tidy(title);
  return title ? title + (words.length > title.split(" ").length ? "…" : "") : fallback;
}

/** The beginning of a long text, ending on a whole sentence where one is near. */
export function firstWords(text: string, max: number): { text: string; cut: boolean } {
  const word = /\S+/gu;
  let end = 0, count = 0;
  for (let match = word.exec(text); match; match = word.exec(text)) {
    if (count === max) {
      const head = text.slice(0, end);
      const sentence = Math.max(...[". ", "! ", "? ", "… ", ".\n", "!\n", "?\n", "…\n"].map(mark => head.lastIndexOf(mark)));
      return { text: sentence > head.length * .8 ? head.slice(0, sentence + 1) : head, cut: true };
    }
    count++;
    end = match.index + match[0].length;
  }
  return { text, cut: false };
}
