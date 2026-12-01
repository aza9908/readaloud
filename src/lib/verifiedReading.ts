// The cursor and parent metrics commit only the uninterrupted, exact prefix of a final utterance.
// Some ASR vocabularies write е in common words whose only standard pronunciation contains ё.
// Keep contrasts such as все/всё, осел/осёл and небо/нёбо distinct.
const optionalDots = new Set(("ёж ежа ёжик ёжика ёжику ёжики ёлка ёлку ёлки ёлке ёлкой " +
  "утёнок утёнка утёнку утёнком поросёнок поросёнка мёд мёда плывёт даёт пьёт " +
  "живёт идёт идём идёшь ждёт ещё её жёлтый жёлтая жёлтые звёзды пенёк").split(" "));
// Some Kazakh recognizers join a name or split a compound without changing its sounds.
const kazakhWordBreaks = new Map([
  ["ертөстік", ["ер", "төстік"]],
  ["ержеткенде", ["ер", "жеткенде"]],
]);
const lexicalParts = (word: string) => (word.normalize("NFKC").toLowerCase().replace(/[’‘]/gu, "'")
  .match(/[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*/gu) ?? [])
  .flatMap(part => kazakhWordBreaks.get(part) ?? [optionalDots.has(part) ? part.replace(/ё/gu, "е") : part]);

export const UNKNOWN_WORD = "[unk]";
export const MIN_WORD_CONFIDENCE = 0.82;

export class VerifiedReadingCursor {
  private words: string[] = [];
  private parts: string[][] = [];
  private index = 0;
  private verifiedSince = 0;
  private pending = false;
  private discardPending = false;
  private misses = 0;
  private phrase?: { start: number; matched: number };

  get cursor() { return this.index; }
  get isPageComplete() { return this.index >= this.words.length; }
  wordAt(index: number) { return this.words[index] ?? ""; }

  private nextWord(index: number) {
    while (index < this.parts.length && !this.parts[index].length) index++;
    return index;
  }

  setPage(words: string[], start = 0) {
    this.words = words;
    this.parts = words.map(lexicalParts);
    this.seek(start);
  }

  seek(index: number) {
    this.dropPendingSpeech();
    this.index = this.nextWord(Math.min(this.words.length, Math.max(0, index)));
    this.verifiedSince = this.index;
    this.misses = 0;
  }

  dropPendingSpeech() { if (this.pending) this.discardPending = true; }
  beginRecognition() { this.pending = false; this.discardPending = false; this.phrase = undefined; }

  private wordWidth(index: number, heard: string[], offset: number) {
    const parts = this.parts[index];
    if (!parts?.length) return 0;
    if (parts.join("") === heard[offset]) return 1;
    return parts.every((part,i) => part === heard[offset+i]) ? parts.length : 0;
  }

  // Children often repeat the start of a line after a correction. Consume only a suffix
  // they have already read. The first unconfirmed word must still be spoken.
  private repeatedPrefix(heard: string[], at: number) {
    if (this.wordWidth(at, heard, 0)) return 0;
    for (let from = Math.max(this.verifiedSince, at - 8); from < at; from++) {
      let i = this.nextWord(from), offset = 0;
      while (i < at) {
        const width = this.wordWidth(i, heard, offset);
        if (!width) break;
        offset += width;
        i = this.nextWord(i+1);
      }
      if (i === at && offset) return offset;
    }
    return 0;
  }

  private compare(text: string, at = this.index) {
    const heard = text.trim().split(/\s+/u).flatMap(word => word === UNKNOWN_WORD ? [word] : lexicalParts(word));
    let next = at, matched = 0, offset = this.repeatedPrefix(heard, at);
    while (offset < heard.length && next < this.parts.length) {
      const width = this.wordWidth(next, heard, offset);
      if (!width) break;
      offset += width;
      matched++;
      next = this.nextWord(next+1);
    }
    const mismatch = offset < heard.length && next < this.parts.length ? heard[offset] : "";
    return { next, matched, mismatch };
  }

  preview(text: string) {
    this.pending ||= !!text.trim();
    return this.discardPending ? this.index : this.compare(text).next;
  }

  /** Streaming decoders send the cumulative closed words of one utterance, followed by its endpoint. */
  confirm(text: string, final = true) {
    const before = this.index;
    const phrase = this.phrase ?? {start: before, matched: 0};
    const result = this.discardPending ? {next: before, matched: phrase.matched, mismatch: ""} : this.compare(text, phrase.start);
    const accepted = !this.discardPending && !result.mismatch && result.next >= before;
    const advanced = Math.max(0, result.next - before);
    const matched = advanced ? result.matched - phrase.matched : 0;
    this.index += advanced;
    if (matched) this.misses = 0;
    const mismatch = final && result.next >= this.index ? result.mismatch : "";
    const struggled = mismatch && mismatch !== UNKNOWN_WORD && ++this.misses === 2 ? [this.index] : [];
    if (final) this.beginRecognition();
    else {
      this.pending ||= !!text.trim();
      this.phrase = {start: phrase.start, matched: phrase.matched + matched};
    }
    return {advanced, matched, mismatch, struggled, accepted};
  }
}
