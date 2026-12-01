/**
 * alignment.ts — aligns what the child actually said to the words on the page.
 *
 * This is the piece that makes karaoke reading feel correct. It is kept pure
 * (no React, no DOM, no Web Speech types) so it can be tested exhaustively.
 *
 * WHY A REWRITE WAS NEEDED — four real defects in the previous approach:
 *
 *  1. It re-processed the tail of the transcript on every event
 *     (`transcript.split(...).slice(-6)`). The same spoken words were matched
 *     again and again, so the cursor ran ahead of the child.
 *  2. After a page turn, that same tail — words spoken on the *previous* page —
 *     was matched against the *new* page, so the cursor jumped before the
 *     child had read anything.
 *  3. A 3-word lookahead let a single spoken word skip up to three page words.
 *  4. The visible "read this word" prompt came from React state that only
 *     synced once per second, so it lagged behind the highlight.
 *
 * Interim hypotheses may lose an opening filler, gain a word or correct a spelling.
 * Keep credit attached to the corresponding spoken tokens when that happens.
 */

// ───────────────────────── Normalisation (MATCH-01) ─────────────────────────

const NON_WORD = /[^\p{L}\p{N}]+/gu;

/**
 * Казахские буквы и их русские приближения.
 *
 * ЗАЧЕМ. Браузерное распознавание kk-KZ часто возвращает казахские слова
 * русскими буквами: «бүркітші» приходит как «буркитши», «өмір» как «омир».
 * Матчер допускает лишь одну правку, а таких замен в слове бывает три-четыре,
 * поэтому совпадения не происходило вовсе — курсор застревал, и казахский
 * фактически не работал. Это была главная причина низкой точности на казахском,
 * а вовсе не качество распознавателя.
 *
 * Сворачиваем ОБЕ стороны сравнения к одному виду. Для выравнивания чтения
 * потеря различия между «қар» и «кар» безвредна: мы сопоставляем речь с уже
 * известным текстом страницы, а не разбираем смысл. Пропущенное совпадение
 * стоит гораздо дороже, чем лишнее.
 */
const KAZAKH_FOLD: Record<string, string> = {
  "ә": "а", "ғ": "г", "қ": "к", "ң": "н", "ө": "о",
  "ұ": "у", "ү": "у", "һ": "х", "і": "и",
};

function foldKazakh(s: string): string {
  let out = "";
  for (const ch of s) out += KAZAKH_FOLD[ch] ?? ch;
  return out;
}

/** Normalisation before applying the live recogniser's Kazakh spelling tolerance. */
export function normalizeWrittenWord(raw: string): string {
  return raw.normalize("NFKC").toLowerCase().replace(/ё/g, "е").replace(NON_WORD, "");
}

export function normalizeWord(raw: string): string {
  return foldKazakh(normalizeWrittenWord(raw));
}

/** MATCH-06: a hyphenated word may be read as its parts. */
export function expandHyphens(raw: string): string[] {
  if (/[-‐‑]/u.test(raw)) {
    const parts = raw.split(/[-‐‑]/u).map(normalizeWord).filter(Boolean);
    if (parts.length > 1) return [parts.join(""), ...parts];
  }
  const n = normalizeWord(raw);
  return n ? [n] : [];
}

export function tokenize(text: string): string[] {
  return text.split(/\s+/).map(word => word === "[unk]" ? word : normalizeWord(word)).filter(Boolean);
}

/** Reading pace for a measured interval; callers select the words they credited. */
export function wordsPerMinute(creditedWords: number, seconds: number): number {
  return seconds > 0 ? Math.round(creditedWords / (seconds / 60)) : 0;
}

// ───────────────────────── Similarity ─────────────────────────

/** Levenshtein distance capped at 1 — O(n), all MATCH-05 requires. */
export function withinDistanceOne(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (la === lb) {
      i++;
      j++;
    } else if (la > lb) {
      i++;
    } else {
      j++;
    }
  }
  return edits + (la - i) + (lb - j) <= 1;
}

export type MatchStrength = "none" | "weak" | "strong";

/**
 * How confidently `spoken` corresponds to `target`.
 *  - strong: exact, or one edit away — safe to act on, including skips
 *  - weak:   a long-enough prefix — accept in place, but never skip on it
 *
 * Short words demand exactness (MATCH-03): "и" vs "в" must not match, or the
 * cursor drifts constantly on Russian and Kazakh text.
 */
export function matchStrength(target: string, spoken: string): MatchStrength {
  if (!target || !spoken) return "none";
  if (target === spoken) return "strong";
  if (target.length <= 2) return "none";
  if (withinDistanceOne(target, spoken)) return "strong";
  if (target.length >= 4) {
    const need = Math.ceil(target.length * 0.75);
    if (spoken.length >= need && (target.startsWith(spoken) || spoken.startsWith(target))) {
      return "weak";
    }
  }
  return "none";
}

/** Best strength across a target's variants (hyphen parts). */
function strengthAgainst(variants: string[], spoken: string): MatchStrength {
  let best: MatchStrength = "none";
  for (const v of variants) {
    const s = matchStrength(v, spoken);
    if (s === "strong") return "strong";
    if (s === "weak") best = "weak";
  }
  return best;
}

// ───────────────────────── The aligner ─────────────────────────

export interface AlignerOptions {
  /**
   * Allow moving past a single word the child skipped or mumbled, but only
   * when the NEXT word matches strongly. Default true.
   */
  allowSingleSkip?: boolean;
  /**
   * After this many consecutive unmatched tokens the aligner enters recovery
   * and searches a wider window to resync. Default 1.
   *
   * Rationale: strict matching alone never runs ahead, but on poor recognition
   * (noisy room, weaker Kazakh models) it can stall — the child keeps reading
   * while the cursor sits still. Recovery trades a little strictness for the
   * ability to catch up.
   *
   * Was 3, back when `feed()` re-fed the whole growing interim tail on every
   * tick (see the `stream.length` comment there): a "miss" was often just an
   * already-matched token being replayed against a cursor that had moved on,
   * so 3 was a noise filter, not a confidence threshold. With that fixed,
   * every miss is a genuinely new spoken token, and `test/accuracy.sim.mjs`
   * confirms 1 wins outright — better on both accuracy AND page-completion,
   * on every simulated profile, with no trade-off to weigh.
   */
  recoveryAfterMisses?: number;
  /**
   * Насколько далеко вперёд смотрит восстановление. По умолчанию 4.
   *
   * Было 6, и курсор мог перескочить сразу через пять слов — ребёнок терял
   * место в строке. Замер на реальных книгах: окно 6 даёт максимальный
   * прыжок в 6 слов при 82% дочитанных страниц, окно 4 — прыжок 4 при 81%.
   * То есть треть прыжка убирается ценой одного процента. Окно 3 стоило бы
   * уже десяти процентов дочитывания — это слишком дорого.
   */
  recoveryWindow?: number;
}

export interface FeedResult {
  /** Cursor position after this batch. */
  index: number;
  /** How many words the cursor moved. */
  advanced: number;
  matched: number;
  /**
   * Ребёнок произнёс что-то, не совпавшее с текущим словом. Нужен, чтобы
   * подсветить слово красным: без обратной связи ребёнок не понимает,
   * почему курсор стоит на месте, и просто читает дальше в пустоту.
   */
  missed: boolean;
  /**
   * Page indices the child clearly struggled on in this batch — a word the
   * cursor sat on while several spoken tokens failed to match it. Used by the
   * parent report; empty in the common case.
   */
  struggled: number[];
}

interface HeardWord { token: string; credited: boolean }

/** Reconcile the mutable tail. A replacement occupies the same sound; an insertion or deletion moves neighbouring words. */
function previousPositions(old: HeardWord[], next: string[], prefix: number): (HeardWord | undefined)[] {
  const map: (HeardWord | undefined)[] = Array(next.length);
  let m = old.length, n = next.length;
  while (m > prefix && n > prefix && old[m - 1].token === next[n - 1]) map[--n] = old[--m];
  const rows = m - prefix, cols = n - prefix;
  if (!rows || !cols) return map;
  // A recognizer may reset an unusually long transcript. Bound work on the UI thread.
  if (rows * cols > 16384) {
    for (let k = 0; k < Math.min(rows, cols); k++) map[prefix + k] = old[prefix + k];
    return map;
  }
  const cost = Array.from({length: rows + 1}, () => new Uint16Array(cols + 1));
  for (let i = 0; i <= rows; i++) cost[i][cols] = rows - i;
  for (let j = 0; j <= cols; j++) cost[rows][j] = cols - j;
  for (let i = rows - 1; i >= 0; i--) for (let j = cols - 1; j >= 0; j--) {
    const same = old[prefix + i].token === next[prefix + j];
    cost[i][j] = Math.min(cost[i + 1][j] + 1, cost[i][j + 1] + 1, cost[i + 1][j + 1] + (same ? 0 : 2));
  }
  // If the recognizer replaces its last word and appends several more, the replacement
  // belongs to the first new position. Do not transfer its credit to the end of the phrase.
  let i = 0, j = 0;
  while (i < rows && j < cols) {
    const prior = old[prefix + i];
    if (prior.token === next[prefix + j] || cost[i][j] === cost[i + 1][j + 1] + 2) {
      map[prefix + j++] = old[prefix + i++];
    } else if (cost[i][j] === cost[i + 1][j] + 1) i++;
    else j++;
  }
  return map;
}

export class ReadingAligner {
  /** Normalised variants for each word on the current page. */
  private targets: string[][] = [];
  /** Index of the word the child should read next. */
  private index = 0;
  private heard: HeardWord[] = [];
  private lastUnmatched = "";
  private finalCount = 0;
  private readonly allowSingleSkip: boolean;
  private readonly recoveryAfterMisses: number;
  private readonly recoveryWindow: number;
  /** Consecutive spoken tokens that matched nothing — drives recovery. */
  private misses = 0;
  /** Original page words, for reporting the struggled word as written. */
  private rawWords: string[] = [];
  /** Misses accumulated against the CURRENT cursor word specifically. */
  private missesOnCurrent = 0;
  /** Cursor indices already reported as struggled this page (report once). */
  private reportedStruggles = new Set<number>();
  /** Struggles found during the current feed() call. */
  private pendingStruggles: number[] = [];
  /** Был ли в этой порции явный промах — для красной подсветки. */
  private missedThisBatch = false;

  constructor(opts: AlignerOptions = {}) {
    this.allowSingleSkip = opts.allowSingleSkip ?? true;
    this.recoveryAfterMisses = opts.recoveryAfterMisses ?? 1;
    this.recoveryWindow = opts.recoveryWindow ?? 4;
  }

  /**
   * Load a new page. Everything spoken so far is discarded from alignment —
   * this is the barrier that stops the previous page's speech from advancing
   * the new page (bug 1).
   */
  setPage(words: string[], startIndex = 0): void {
    this.rawWords = words.slice();
    this.targets = words.map(expandHyphens);
    this.missesOnCurrent = 0;
    this.reportedStruggles = new Set<number>();
    this.index = Math.max(0, Math.min(startIndex, Math.max(words.length - 1, 0)));
    this.misses = 0;
    this.dropPendingSpeech();
  }

  /** Forget any speech not yet aligned (page turn, resume, manual seek). */
  dropPendingSpeech(): void {
    this.lastUnmatched = "";
    for (const entry of this.heard) entry.credited = true;
  }

  beginRecognition(): void {
    this.heard = [];
    this.lastUnmatched = "";
    this.finalCount = 0;
  }

  /** Move the cursor without consuming speech (skip button, restore). */
  seek(index: number): void {
    this.index = Math.max(0, Math.min(index, this.targets.length));
    this.lastUnmatched = "";
    this.misses = 0;
  }

  get cursor(): number {
    return this.index;
  }

  get pageLength(): number {
    return this.targets.length;
  }

  get isPageComplete(): boolean {
    return this.index >= this.targets.length;
  }

  /**
   * Feed the recogniser's current view of the utterance.
   *
   * @param finalText  concatenated transcript of all results marked final
   * @param interimText transcript of the trailing interim result ("" if none)
   */
  feed(finalText: string, interimText: string, contextual = false): FeedResult {
    const finals = tokenize(finalText);
    const tokens = finals.concat(tokenize(interimText));
    if (finals.length < this.finalCount) this.beginRecognition();
    this.finalCount = finals.length;
    const result: FeedResult = { index: this.index, advanced: 0, matched: 0, struggled: [], missed: false };
    let prefix = 0;
    while (prefix < tokens.length && this.heard[prefix]?.token === tokens[prefix]) prefix++;
    // A shorter provisional prefix often grows back on the next audio frame.
    if (prefix === tokens.length) return result;
    const previous = this.heard;
    const mapping = prefix < previous.length ? previousPositions(previous, tokens, prefix) : [];
    let lastCredit = prefix - 1;
    for (let i = prefix; i < tokens.length; i++) if (mapping[i]?.credited) lastCredit = i;
    this.heard = previous.slice(0, prefix);
    if (prefix < previous.length) this.lastUnmatched = "";
    for (let i = prefix; i < tokens.length; i++) {
      const old = mapping[i];
      const held = i <= lastCredit || old?.credited === true;
      if (held || (old?.token === tokens[i] && !result.advanced)) {
        this.heard.push({token: tokens[i], credited: held});
        continue;
      }
      const step = this.alignTokens([tokens[i]], contextual);
      this.heard.push({token: tokens[i], credited: step.matched > 0});
      result.advanced += step.advanced;
      result.matched += step.matched;
      result.missed ||= step.missed;
      result.struggled.push(...step.struggled);
    }
    result.index = this.index;
    return result;
  }

  /** A standalone clip has its own transcript and does not revise the browser's results. */
  feedSegment(text: string): FeedResult {
    return this.alignTokens(tokenize(text));
  }

  private alignTokens(fresh: string[], contextual = false): FeedResult {
    if (fresh.length === 0) return { index: this.index, advanced: 0, matched: 0, struggled: [], missed: false };

    const before = this.index;
    this.pendingStruggles = [];
    this.missedThisBatch = false;

    let matched = 0;
    for (const spoken of fresh) {
      if (this.index >= this.targets.length) break;
      if (spoken === "[unk]") { this.lastUnmatched = ""; continue; }
      const previous = this.index;
      this.consumeToken(spoken, contextual);
      if (this.index > previous) {
        matched++;
        this.lastUnmatched = "";
      } else if (this.misses && this.lastUnmatched && this.rejoinPhrase(this.lastUnmatched, spoken, contextual)) {
        matched += 2;
        this.misses = this.missesOnCurrent = 0;
        this.lastUnmatched = "";
      } else {
        this.lastUnmatched = spoken;
      }
    }


    return {
      index: this.index,
      advanced: this.index - before,
      matched,
      struggled: this.pendingStruggles,
      missed: this.missedThisBatch,
    };
  }

  /** After the reader gets several words ahead, two adjacent, unambiguous words can restore their place. */
  private rejoinPhrase(first: string, second: string, contextual: boolean): boolean {
    if (Math.max(first.length, second.length) < 4) return false;
    const end = Math.min(this.index + 12, this.targets.length - 1);
    let at = -1;
    for (let i = this.index + (contextual ? 1 : 2); i < end; i++) {
      if (this.targets[i][0] !== first || this.targets[i + 1][0] !== second) continue;
      if (at !== -1) return false;
      at = i;
    }
    if (at === -1) return false;
    this.index = at + 2;
    return true;
  }

  /** The page word at an index, as originally written (for reporting). */
  wordAt(index: number): string {
    return this.rawWords[index] ?? "";
  }

  /**
   * Align one spoken token against the cursor.
   *
   * Normal path is deliberately strict: match the current word, or skip at
   * most one on a strong match. That is what keeps the cursor from running
   * ahead of the child.
   *
   * If several tokens in a row match nothing, the strict path has lost the
   * thread (badly mangled recognition, or the child read on while we stalled).
   * Recovery then searches a wider window so the cursor can catch up instead
   * of freezing until the child presses "skip".
   */
  private consumeToken(spoken: string, contextual: boolean): void {
    const cur = this.targets[this.index];

    if (strengthAgainst(cur, spoken) !== "none") {
      this.index += 1;
      this.misses = 0;
      this.missesOnCurrent = 0;
      return;
    }

    // The child repeated the word just read — very common. Not a miss.
    if (this.index > 0 && strengthAgainst(this.targets[this.index - 1], spoken) === "strong") {
      return;
    }

    // Skipped or mumbled exactly one word.
    if (!contextual && this.allowSingleSkip && this.index + 1 < this.targets.length) {
      if (strengthAgainst(this.targets[this.index + 1], spoken) === "strong") {
        this.index += 2;
        this.misses = 0;
        this.missesOnCurrent = 0;
        return;
      }
    }

    this.misses += 1;
    this.missesOnCurrent += 1;
    // Отмечаем промах только если сказано что-то похожее на слово: на шум
    // вроде «ммм» краснить не нужно, ребёнок просто задумался.
    if (spoken.length >= 3) this.missedThisBatch = true;

    // A word that needed several attempts before the child got past it is a
    // genuine struggle — record it once for the parent report. The threshold
    // is deliberately higher than recovery's, so a single mis-recognition or
    // a bit of background noise does not count as "hard for the child".
    if (
      this.missesOnCurrent >= 3 &&
      !this.reportedStruggles.has(this.index) &&
      cur.some((v) => v.length >= 4) // ignore tiny function words
    ) {
      this.reportedStruggles.add(this.index);
      this.pendingStruggles.push(this.index);
    }

    // ── Recovery ──
    if (!contextual && this.misses >= this.recoveryAfterMisses) {
      const end = Math.min(this.index + this.recoveryWindow, this.targets.length);
      for (let w = this.index + 2; w < end; w++) {
        if (strengthAgainst(this.targets[w], spoken) === "strong") {
          this.index = w + 1;
          this.misses = 0;
          this.missesOnCurrent = 0;
          return;
        }
      }
    }
    // Otherwise hold position — unrecognised noise must not move the cursor.
  }
}
