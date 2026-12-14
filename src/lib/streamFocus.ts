import { kazakhSplitWidth } from "./kazakhWord";
import type { VerifiedReadingCursor } from "./verifiedReading";

// Deliberately narrower than the verifier. Preserve Kazakh letters, hyphens
// and apostrophes. A clipped word or [unk] can never match a page word.
const clean = (word: string) => word === "[unk]" ? "" :
  word.normalize("NFC").toLowerCase().replace(/[’ʼ]/gu, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** The two decoders split utterances at different times. Keep a fixed
 * origin for the cumulative Vosk result. In particular, "да" heard once
 * must never become the second "да" when verification catches up. */
export class StreamFocus {
  private origin = 0;
  private last = -Infinity;
  private goal = 0;
  private matchedAt = -Infinity;
  private blocked = false;
  private ended = false;
  private conflict = Infinity;

  reset(at: number) {
    this.conflict = Infinity;
    this.matchedAt = -Infinity;
    this.origin = at;
    this.goal = at;
    this.last = -Infinity;
    this.blocked = this.ended = false;
  }

  // Realign after a failed attempt only between distinct streaming
  // utterances. A cumulative partial still belongs to its old origin.
  retryBoundary(at: number) {
    this.cancel();
    if (this.ended) {
      this.origin = at;
      this.blocked = false;
    }
  }

  cancel() { this.conflict = Infinity; this.goal = 0; this.matchedAt = -Infinity; }

  fluent(now: number) { return now - this.matchedAt <= 1.2; }

  limit(now: number) {
    return now - this.last <= 0.42 ? this.conflict : Infinity;
  }

  target(now: number) {
    return now - this.last <= 0.48 ? this.goal : 0;
  }

  observe(page: Pick<VerifiedReadingCursor, "wordAt" | "cursor" | "length"> & { isKazakh?: boolean },
    text: string, final: boolean, time: number, voiced: boolean, supported = page.cursor) {
    if (!Number.isFinite(time) || time <= this.last) return;
    this.last = time;
    this.ended = final;
    this.conflict = Infinity;
    this.matchedAt = -Infinity;
    this.goal = 0;
    const words = text.trim() ? text.trim().split(/\s+/u).map(clean) : [];
    // The verifier can already have acoustic support for several words
    // while it waits for a second look. Rejoin only inside that prefix,
    // never by searching the upcoming page for a similar word.
    const at = this.blocked ? page.cursor : Math.max(page.cursor, supported);
    let index = this.origin, used = 0;
    const word = (i: number) => clean(page.wordAt(i));
    // Combine fragments only along the contiguous path from the fixed
    // origin. Neither a clipped ending nor a revised prefix buys a step.
    if (page.isKazakh && !this.blocked) {
      for (let p = 0; p < words.length && index + p < page.length; p++) {
        const target = word(index + p);
        if (words[p] === target) continue;
        // The instrumental ending may also be the conjunction on
        // the page. Only follow it visually after two more exact words.
        const joiner = word(index + p + 1);
        if (target.length >= 3 && /^(мен|бен|пен)$/u.test(joiner) && words[p] === target + joiner &&
            words[p + 1] && words[p + 2] && words[p + 1] !== words[p + 2] &&
            words[p + 1].length + words[p + 2].length >= 7 &&
            words[p + 1] === word(index + p + 2) && words[p + 2] === word(index + p + 3)) {
          words.splice(p, 1, target, joiner);
          continue;
        }
        const width = kazakhSplitWidth(target, words, p);
        if (!width) break;
        words.splice(p, width, target);
      }
    }
    if (this.blocked || index < at) {
      const pos = at - index;
      const exact = !this.blocked && pos <= words.length && pos >= 0 &&
        words.slice(0, pos).every((token, i) => token && token === word(index + i));
      if (exact) { index = at; used = pos; }
      else {
        const a = word(at - 2), b = word(at - 1);
        let offset = -1;
        if (at >= 2 && a && b && a !== b && a.length + b.length >= 6) {
          for (let i = 1; i < words.length; i++) {
            if (words[i - 1] !== a || words[i] !== b) continue;
            if (offset >= 0) return this.finish(final, at, false);
            offset = i + 1;
          }
        }
        // A new Vosk utterance can omit the preceding pair entirely.
        // Rejoin only AT the verified word, never after it. Require a
        // unique literal run so a repeated line cannot spend old audio.
        if (offset < 0 && page.isKazakh && voiced && at === page.cursor && at > 0 &&
            at + 2 < page.length && words.length >= 3) {
          const triple = [word(at), word(at + 1), word(at + 2)];
          const matches = (get: (i: number) => string, pos: number) =>
            triple.every((token, j) => token === get(pos + j));
          if (new Set(triple).size === 3 && triple.every(t => t.length >= 2) && triple.join("").length >= 11) {
            for (let i = 0; i <= page.length - 3; i++) {
              if (i !== at && matches(word, i)) return this.finish(final, at, false);
            }
            for (let i = 0; i <= words.length - 3; i++) {
              if (!matches(j => words[j], i)) continue;
              if (offset >= 0) return this.finish(final, at, false);
              offset = i;
            }
          }
        }
        if (offset < 0) return this.finish(final, at, false);
        index = at;
        used = offset;
      }
    }
    while (used < words.length && index < page.length && words[used] && words[used] === word(index)) {
      used++;
      index++;
    }
    const complete = used === words.length;
    // A recent, continuous, literal pair allows a quicker local boundary
    // check. A revision, hesitation or endpoint clears that permission.
    if (complete && voiced && !final && index > at && used > 1 &&
        words[used - 1] !== words[used - 2] && words[used - 1].length + words[used - 2].length > 5) {
      this.matchedAt = time;
    }
    // In «старик ко старухе» the recognizer can drop «ко». Do not
    // spend another acoustic step on «старухе» using that same sound.
    if (!complete && index >= at && index < page.length && word(index).length <= 2 && used >= 2 &&
        words[used - 1].length + words[used - 2].length > 5 &&
        words[used] && !word(index).startsWith(words[used])) {
      this.conflict = index + 1;
    }
    let through = index;
    if ((!final || !complete) && used > 0) {
      // One short word may be part of a longer sound. Wait for another
      // token, an endpoint, or the independent verifier in that case.
      const last = words[used - 1];
      if (!complete || !voiced || last.length < (at > page.cursor ? 4 : 3) || last === word(index - 2)) through--;
    }
    // Even a clear run has bounded debt. ReadingMotion paints one word per
    // step and only the verifier can finish the last word of a page.
    const clearRun = complete && voiced && used >= 4 && words[used - 1].length >= 4;
    if (through > at && used) this.goal = Math.min(through, at + (clearRun ? 5 : 3), page.length - 1);
    this.finish(final, Math.max(index, at), complete);
  }

  private finish(final: boolean, next: number, complete: boolean) {
    if (!final) return;
    this.origin = next;
    this.blocked = !complete;
  }
}
