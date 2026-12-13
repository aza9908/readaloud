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

  reset(at: number) {
    this.matchedAt = -Infinity;
    this.origin = at;
    this.goal = at;
    this.last = -Infinity;
    this.blocked = false;
  }

  cancel() { this.goal = 0; this.matchedAt = -Infinity; }

  fluent(now: number) { return now - this.matchedAt <= 1.2; }

  target(now: number) {
    return now - this.last <= 0.48 ? this.goal : 0;
  }

  observe(page: Pick<VerifiedReadingCursor, "wordAt" | "cursor" | "length">,
    text: string, final: boolean, time: number, voiced: boolean) {
    if (!Number.isFinite(time) || time <= this.last) return;
    this.last = time;
    this.matchedAt = -Infinity;
    this.goal = 0;
    const words = text.trim() ? text.trim().split(/\s+/u).map(clean) : [];
    const at = page.cursor;
    // After a disputed endpoint, wait for a verified anchor. A different
    // segmentation can only be rejoined behind the cursor, never ahead.
    let index = this.origin, used = 0;
    const word = (i: number) => clean(page.wordAt(i));
    if (this.blocked || index < at) {
      const pos = at - index;
      const exact = !this.blocked && pos <= words.length && pos >= 0 &&
        words.slice(0, pos).every((token, i) => token && token === word(index + i));
      if (exact) { index = at; used = pos; }
      else {
        const a = word(at - 2), b = word(at - 1);
        if (at < 2 || !a || !b || a === b || a.length + b.length < 6) return this.finish(final, at, false);
        let offset = -1;
        for (let i = 1; i < words.length; i++) {
          if (words[i - 1] !== a || words[i] !== b) continue;
          if (offset >= 0) return this.finish(final, at, false);
          offset = i + 1;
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
    let through = index;
    if ((!final || !complete) && used > 0) {
      // One short word may be part of a longer sound. Wait for another
      // token, an endpoint, or the independent verifier in that case.
      const last = words[used - 1];
      if (!complete || !voiced || last.length < 3 || last === word(index - 2)) through--;
    }
    // Even a clear run has bounded debt. ReadingMotion paints one word per
    // step and only the verifier can finish the last word of a page.
    if (through > at && used) this.goal = Math.min(through, at + 3, page.length - 1);
    this.finish(final, Math.max(index, at), complete);
  }

  private finish(final: boolean, next: number, complete: boolean) {
    if (!final) return;
    this.origin = next;
    this.blocked = !complete;
  }
}
