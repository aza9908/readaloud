/** Presentation only. The visible marker may lead or trail the recognizer.
 * Crossing a word, seeking or applying a bookmark never awards credit. */
export type WordDecision = "verified" | "saved" | "skipped";

export function paintWordMark(el: HTMLElement, index: number, visible: number, cursor: number, decision?: WordDecision, mistake = false) {
  const behind = index < visible;
  const current = index === visible;
  const word = /[\p{L}\p{N}]/u.test(el.textContent ?? "");
  // A returning reader can be at word zero of an already finished page.
  // Only NEW confirmations need to wait for the moving highlight.
  const verified = word && (decision === "verified" || decision === "saved");
  const read = verified && (behind || decision === "saved");
  const heard = behind && index >= cursor && !decision && word;
  el.classList.toggle("word-current", current);
  el.classList.toggle("word-read", read);
  el.classList.toggle("word-pending", !current && !read);
  el.classList.toggle("word-heard", heard);
  el.classList.toggle("word-verified", verified);
  el.classList.toggle("word-skipped", decision === "skipped");
  el.classList.toggle("word-mistake", word && mistake && !verified);
  if (current) el.setAttribute("aria-current", "true");
  else el.removeAttribute("aria-current");
}

/** Old sessions may only have a position or an aggregate count. Never infer
 * which words were read from either of those, or replay an award on resume. */
export function savedWordMarks(verified: readonly number[] | undefined, pageLength: number) {
  const marks = new Map<number, WordDecision>();
  for (const index of verified ?? []) {
    if (Number.isInteger(index) && index >= 0 && index < pageLength) marks.set(index, "saved");
  }
  return marks;
}

const key = (word: string) => word.toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{N}]/gu, "");

/** Display only. A gap, a manual skip, an unknown sound or one provisional
 * mismatch is not a reading error. A repeated, distinct word on a final
 * result must also have been passed as a struggle by the existing reader. */
export class ReadingMistakes {
  private readonly pages = new Map<string, Set<number>>();
  private page = new Set<number>();
  private previous?: { index: number; word: string };
  private words: string[] = [];

  open(pageKey: string, words: readonly string[]) {
    this.page = this.pages.get(pageKey) ?? new Set();
    this.pages.set(pageKey, this.page);
    this.previous = undefined;
    this.words = words.map(key);
  }

  has(index: number) { return this.page.has(index); }
  correct(index: number) { this.page.delete(index); }
  resetAttempt() { this.previous = undefined; }

  observe(before: number, after: number, text: string, final: boolean,
    result: { mismatch: string; skipped: readonly number[]; struggled: readonly number[] }) {
    if (!final) return;
    const first = key(text.trim().split(/\s+/u, 1)[0]);
    if (this.previous?.index === before && this.previous.word === first &&
        result.skipped.includes(before) && result.struggled.includes(before)) {
      this.page.add(before);
    }
    const mismatch = key(result.mismatch);
    const target = this.words[after];
    this.previous = target && result.mismatch !== "[unk]" && mismatch.length >= 3 &&
      !target.startsWith(mismatch) && !this.words.includes(mismatch)
      ? { index: after, word: mismatch } : undefined;
  }
}
