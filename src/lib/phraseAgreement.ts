// A long phrase can stall on a revised first word even while both
// decoders agree exactly on the following passage. Rejoin only the
// visible marker. There is no scoring, seeking or prediction here.
const literal = (s: string) => s === "[unk]" ? "" : s.normalize("NFC").toLowerCase()
  .replace(/[’ʼ]/gu, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

function unique(words: string[], phrase: string[]) {
  let found = -1;
  for (let i = words.indexOf(phrase[0]); i >= 0; i = words.indexOf(phrase[0], i + 1)) {
    if (!phrase.every((word, j) => word === words[i+j])) continue;
    if (found >= 0) return -1;
    found = i;
  }
  return found;
}

export class PhraseAgreement {
  private readonly page: string[];
  private stream: string[] = [];
  private live = -Infinity;
  private timed = -Infinity;
  private anchors: { at: number; phrase: string[]; prefix: number; limit: number; disputed?: string }[] = [];
  private through = 0;
  private conflict = Infinity;

  constructor(words: readonly string[]) { this.page = words.map(literal); }

  reset() {
    this.stream = [];
    this.anchors = [];
    this.through = 0;
    this.conflict = Infinity;
    this.live = this.timed = -Infinity;
  }

  hint(text: string, time: number) {
    if (time <= this.live) return;
    this.live = time;
    this.stream = text.trim().split(/\s+/u).map(literal);
    this.match();
  }

  // Only time-supported, uncommitted primary tokens, starting at cursor.
  // A disputed prefix needs its own sounds, not just a match further on.
  primary(tokens: string[], cursor: number, end: number) {
    this.anchors = [];
    this.timed = end;
    const words = tokens.map(literal);
    const page = this.page;
    let first = 0;
    while (first < words.length && words[first] && words[first] === page[cursor+first]) first++;
    this.conflict = first >= 3 && first < words.length ? cursor + first : Infinity;
    const save = (at: number, start: number, disputed?: string) => {
      let n = 0;
      while (words[start+n] && words[start+n] === page[at+n]) n++;
      if (n < 3) return;
      const phrase = words.slice(start, start+Math.min(5,n));
      if (new Set(phrase).size < 3 || phrase.join("").length < 8 ||
          !phrase.some(s => s.length >= 4) || unique(page, phrase) !== at || unique(words, phrase) !== start) return;
      this.anchors.push({at, phrase, prefix: at-cursor, limit: at+n, disputed});
    };
    // Also check a new suffix after a single substitution in the
    // independent stream (for example "knots" heard as "not").
    if (first >= 3) {
      save(cursor, 0);
      if (first > 5) save(cursor+first-5, first-5);
    }
    for (let loss = 1; loss <= 2 && first + loss + 3 <= words.length; loss++) {
      const at = cursor + first + loss;
      const before = page.slice(cursor+first,at);
      if (before.length !== loss || before.some(w => w.length < 3)) break;
      for (const extra of [0,1]) {
        const start = first + loss + extra;
        const disputed = words.slice(first,start);
        if (disputed.some(w => !w || before.includes(w)) ||
            !disputed[0].startsWith(before[0].slice(0, before[0].length >= 4 ? 3 : 1)) ||
            !disputed[disputed.length-1].startsWith(before[loss-1].slice(0, 3))) continue;
        save(at, start, disputed[disputed.length-1]);
      }
    }
    this.match();
  }

  private match() {
    this.through = 0;
    if (!this.stream.length || Math.abs(this.live-this.timed) > 3) return;
    for (const { at, phrase, prefix, limit, disputed } of this.anchors) {
      const start = unique(this.stream, phrase);
      if (start < prefix || this.stream.slice(start-prefix,start).some(w => !w)) continue;
      // Two identical substitutions are evidence of a misread, not a
      // disagreement between decoders. Leave it to the retry path.
      if (disputed && disputed === this.stream[start-1]) continue;
      let n = phrase.length;
      while (at+n < limit && this.stream[start+n] && this.stream[start+n] === this.page[at+n]) n++;
      // Hold the newest word until another word starts. A revision
      // cancels any remaining steps. Page completion always waits for ASR.
      const stop = Math.min(start+n, this.stream.length-1);
      this.through = Math.max(this.through, Math.min(at+stop-start, this.page.length-1));
    }
  }

  // While the same audio is under review, do not let a longer
  // live-only hypothesis overrule an explicit conflict at its boundary.
  // Already earned words and later timed recordings remain independent.
  limit(now: number) {
    return this.timed <= now && this.live <= now && now - this.live <= .44 &&
      Math.abs(this.live - this.timed) <= .44 ? this.conflict : Infinity;
  }

  target(now: number) {
    return this.timed <= now && this.live <= now && now - this.live <= .44 && now - this.timed <= 3
      ? Math.min(this.through, this.limit(now)) : 0;
  }
}
