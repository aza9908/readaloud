/** Presentation only. The visible marker may lead or trail the recognizer.
 * Crossing a word, seeking or applying a bookmark never awards credit. */
export type WordDecision = "verified" | "skipped";

export function paintWordMark(el: HTMLElement, index: number, visible: number, cursor: number, decision?: WordDecision) {
  const behind = index < visible;
  const current = index === visible;
  const read = behind && decision === "verified";
  const heard = behind && index >= cursor && !decision && /[\p{L}\p{N}]/u.test(el.textContent ?? "");
  el.classList.toggle("word-current", current);
  el.classList.toggle("word-read", read);
  el.classList.toggle("word-pending", !current && !read);
  el.classList.toggle("word-heard", heard);
  el.classList.toggle("word-verified", decision === "verified");
  el.classList.toggle("word-skipped", decision === "skipped");
  if (current) el.setAttribute("aria-current", "true");
  else el.removeAttribute("aria-current");
}

/** Old sessions may only have a position or an aggregate count. Never infer
 * which words were read from either of those, or replay an award on resume. */
export function savedWordMarks(verified: readonly number[] | undefined, cursor: number) {
  const marks = new Map<number, WordDecision>();
  for (const index of verified ?? []) {
    if (Number.isInteger(index) && index >= 0 && index < cursor) marks.set(index, "verified");
  }
  return marks;
}
