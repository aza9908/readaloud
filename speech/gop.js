// Competitor-normalised verification of the word the cursor is about to credit (a GOP-SF-style
// ratio test, arXiv 2507.16838; the false-accept guard of CTC word spotting, arXiv 2406.07096).
//
// The reading decoder is biased towards the page, so a near miss («кит» for «кот») can come back
// spelled as the page word. The word's audio is scored with an independent character CTC model
// (speech/ctc-model.js) for the page word and for its likely misreadings (one letter changed,
// dropped or added, the first syllable only), each summed over ALL alignments (forward algorithm,
// not one best path). If a misreading fits the audio clearly better than the page word, the word
// is not credited: it is answered as "[unk]", which the cursor treats as "not heard, say it again",
// neither a credit nor a miss.
//
// This file is pure (no model): competitor spellings, the forward score and the decision.

const VOWELS = { ru: "аеиоуыэюя", kk: "аәеиоөуұүыіэюя", en: "aeiou" };
// Consonants children (and the recogniser) confuse: voicing pairs and close places of articulation.
const PARTNERS = {
  ru: { б: "п", п: "б", д: "т", т: "д", г: "к", к: "гх", з: "с", с: "зш", ж: "ш", ш: "жсщ", в: "ф", ф: "в", м: "н", н: "м", л: "р", р: "л", ч: "щц", щ: "шч", ц: "сч", х: "к" },
  kk: { б: "п", п: "б", д: "т", т: "д", г: "ғк", ғ: "гқ", к: "қг", қ: "кғ", з: "с", с: "зш", ж: "ш", ш: "жс", м: "н", н: "ңм", ң: "н", л: "р", р: "л", х: "қһ", һ: "х" },
  en: { b: "p", p: "b", d: "t", t: "d", g: "k", k: "g", c: "g", z: "s", s: "z", v: "fw", f: "v", m: "n", n: "m", l: "r", r: "l", w: "v", j: "g" },
};
// Endings a reader adds or swaps (case endings, plural, past).
const ENDINGS = { ru: ["а", "и", "ы", "у", "е", "о", "й", "м", "ь"], kk: ["ы", "і", "а", "е", "н", "ң", "м", "да", "ға"], en: ["s", "es", "ed", "y", "e", "ing"] };

/** Likely misreadings of `word`: one letter changed, dropped or added, a changed ending, the first syllable. */
function competitors(word, language) {
  const letters = [...word];
  const vowels = VOWELS[language] ?? VOWELS.ru;
  const partners = PARTNERS[language] ?? {};
  const out = new Set();
  letters.forEach((letter, i) => {
    const swap = other => { const next = [...letters]; next[i] = other; out.add(next.join("")); };
    if (vowels.includes(letter)) for (const other of vowels) { if (other !== letter) swap(other); }
    else for (const other of partners[letter] ?? "") swap(other);
    if (letters.length >= 3) out.add(letters.filter((_, j) => j !== i).join(""));
  });
  for (const ending of ENDINGS[language] ?? []) out.add(word + ending);
  // A changed last vowel or ending: «стол» / «стола», «бала» / «баланы».
  if (letters.length >= 4 && vowels.includes(letters.at(-1))) for (const ending of ENDINGS[language] ?? []) out.add(letters.slice(0, -1).join("") + ending);
  const firstVowel = letters.findIndex(letter => vowels.includes(letter));
  if (firstVowel >= 0 && letters.length >= 4) {
    const syllable = letters.slice(0, firstVowel + 1).join("");
    if ([...syllable].length >= 2) out.add(syllable);
  }
  out.delete(word);
  // Anything may precede the word in its stretch of audio, so a rival that is the end of the word
  // («от» for «кот») would always fit at least as well: such rivals are left out.
  return [...out].filter(rival => rival && !word.endsWith(rival));
}

const NEG = -1e30;
const logAdd = (a, b) => a < b ? (a < NEG / 2 ? b : b + Math.log1p(Math.exp(a - b))) : (b < NEG / 2 ? a : a + Math.log1p(Math.exp(b - a)));

/**
 * log P(word) on frames of CTC log-probabilities, summed over every alignment: anything may come
 * before the word (the previous word's tail, a breath), only blanks after it (the stretch ends where
 * the next word starts, so a word that stops early cannot hide the rest of what was said).
 * `logProbs`: Float32Array frames × vocabulary, already normalised per frame.
 */
function forwardScore(logProbs, frames, vocabulary, blank, ids) {
  const L = ids?.length ?? 0;
  if (!L || frames < L) return NEG;
  const row = t => logProbs.subarray(t * vocabulary, (t + 1) * vocabulary);
  // States: 0 = before (any token, log 1 per frame), 1..2L+1 = CTC states (odd blank, even letter).
  const S = 2 * L + 2;
  let score = new Float64Array(S).fill(NEG), next = new Float64Array(S);
  const token = s => (s % 2 === 0 ? ids[s / 2 - 1] : blank);
  score[0] = 0; score[1] = row(0)[blank]; score[2] = row(0)[ids[0]];
  for (let t = 1; t < frames; t++) {
    const r = row(t);
    next.fill(NEG);
    next[0] = score[0];
    for (let s = 1; s < S; s++) {
      let incoming = score[s];
      if (s === 1 || s === 2) incoming = logAdd(incoming, score[0]);
      if (s > 1) incoming = logAdd(incoming, score[s - 1]);
      if (s % 2 === 0 && s > 2 && ids[s / 2 - 1] !== ids[s / 2 - 2]) incoming = logAdd(incoming, score[s - 2]);
      if (incoming > NEG / 2) next[s] = incoming + r[token(s)];
    }
    [score, next] = [next, score];
  }
  return logAdd(score[2 * L], score[2 * L + 1]);
}

/**
 * The decision for one word. `target` = forwardScore of the page word, `rivals` = [{ word, score }].
 * Refuse when the best rival beats the page word by more than `margin` nats.
 */
function decide(target, rivals, margin) {
  let best;
  for (const rival of rivals) if (!best || rival.score > best.score) best = rival;
  const lead = best ? target - best.score : Infinity;
  return { refuse: Number.isFinite(lead) && lead < -margin, lead: Number.isFinite(lead) ? +lead.toFixed(2) : null, rival: best?.word };
}

/**
 * BOOKSER_GOP_VETO: off unless set. "1.5" is the margin in nats for every language; "ru=1.5;kk=1;en=2"
 * sets it per language (a language left out is not checked). BOOKSER_GOP_CONFIDENCE (0..1, default 1
 * = check every credited cursor word) skips words whose mean token probability from the reading
 * decoder is at least that high.
 */
function gopSetting(value = process.env.BOOKSER_GOP_VETO, confidence = process.env.BOOKSER_GOP_CONFIDENCE) {
  const text = String(value ?? "").trim();
  if (!text || text === "0" || text === "off") return undefined;
  const margins = {};
  if (/^\d+(\.\d+)?$/u.test(text)) for (const language of ["ru", "kk", "en"]) margins[language] = Number(text);
  else for (const pair of text.split(/[;,]/u)) {
    const match = /^\s*(ru|kk|en)\s*[=:]\s*(\d+(?:\.\d+)?)\s*$/u.exec(pair);
    if (match) margins[match[1]] = Number(match[2]);
  }
  const conf = Number(confidence);
  return Object.keys(margins).length ? { margins, confidence: Number.isFinite(conf) && conf > 0 && conf <= 1 ? conf : 1 } : undefined;
}

module.exports = { competitors, forwardScore, decide, gopSetting };
