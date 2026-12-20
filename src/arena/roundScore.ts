import type { Passage, RoundScore } from "./passages";

/** One attempt at a fixed passage. Neither positions reached by skipping nor
 * the predictive focus are evidence, and a late confirmation counts only once. */
export class RoundReading {
  private readonly confirmed = new Set<number>();
  constructor(private readonly length: number) {}

  accept(indices: readonly number[]) {
    const before = this.confirmed.size;
    for (const index of indices) {
      if (Number.isInteger(index) && index >= 0 && index < this.length) this.confirmed.add(index);
    }
    return this.confirmed.size - before;
  }

  score(elapsedMs: number): Omit<RoundScore, "retell"> | null {
    const n = this.confirmed.size;
    if (n < Math.max(3, this.length / 2) || !Number.isFinite(elapsedMs) || elapsedMs < 1000) return null;
    return {
      accuracy: Math.round(100 * n / this.length),
      wpm: Math.min(250, Math.round(60_000 * n / elapsedMs)),
    };
  }
}

function matches(alternatives: string, word: string) {
  return alternatives.split(" ").some(stem =>
    stem.startsWith("=") ? word === stem.slice(1) : word.startsWith(stem));
}

/** Local, approximate story coverage. An event requires *two different*
 * words near one another (an action and its detail), in either word order.
 * Reduce each spoken turn to flags immediately. Never join unrelated snippets,
 * save a transcript, send it for grading or award a repeated event twice. */
export function storyEvidence(passage: Passage, phrase: string): number | null {
  const words = phrase.toLowerCase().replace(/ё/gu, "е")
    .replace(/n['’]t\b/gu, " not").match(/\p{L}+/gu);
  if (!words || new Set(words).size < 2) return null;
  // Catch direct negation, including the ant's *failed* first crossing.
  // This remains a story-specific check, not open-ended semantic grading.
  const actions = words.map((word, i) => {
    if (words[i - 1] === "не") return "не_" + word;
    if (words[i - 1] === "not" || words[i - 1] === "never") return "";
    if (word !== "алмады" && word !== "алмай" && word !== "алмаған"
      && /[мбп](?:ады|еді|ай|ей|аған|еген)$/u.test(word)) return "";
    return word;
  });
  return passage.beats.reduce((mask, [detail, action], i) => {
    const covered = words.some((word, at) =>
      matches(action, actions[at]) && words.some((other, j) =>
        other !== word && Math.abs(at - j) <= 7 && matches(detail, other)));
    return covered ? mask | (1 << i) : mask;
  }, 0);
}

export function retellCoverage(passage: Passage, evidence: number) {
  const count = passage.beats.filter((_, i) => evidence & (1 << i)).length;
  return Math.round(100 * count / passage.beats.length);
}
