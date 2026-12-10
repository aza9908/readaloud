// A second opinion that can only add a credit (BOOKSER_GOP_ACCEPT, off by default), after the
// research report's ratio test (GOP-SF, arXiv 2507.16838; the false-accept guard of CTC word
// spotting, arXiv 2406.07096; OR fusion of two recognisers, arXiv 2605.28833).
//
// When the reading decoder hears a near miss of the word the cursor waits on («воку» for «волку»),
// that word's audio is scored with an independent character CTC model (speech/ctc-model.js) for the
// page word, for the spelling the decoder heard and for the page word's likely misreadings (one
// letter changed, a consonant dropped, a vowel slipped in), each summed over all alignments inside
// its best stretch of frames. The page word is credited only when it beats every rival by at least
// the language's margin. Margins come from public adult read speech and its child-like versions
// (speech/evaluation/gop-calibrate.cjs), not from synthetic speech.
//
// This file is pure (no model): competitor spellings, the forward score and the decision.

const VOWELS = { ru: "аеиоуыэюя", kk: "аәеиоөуұүыіэюя", en: "aeiou" };
// Consonants children (and the recogniser) confuse: voicing pairs and close places of articulation.
const PARTNERS = {
  ru: { б: "п", п: "б", д: "т", т: "д", г: "к", к: "гх", з: "с", с: "зш", ж: "ш", ш: "жсщ", в: "ф", ф: "в", м: "н", н: "м", л: "р", р: "л", ч: "щц", щ: "шч", ц: "сч", х: "к" },
  kk: { б: "п", п: "б", д: "т", т: "д", г: "ғк", ғ: "гқ", к: "қг", қ: "кғ", з: "с", с: "зш", ж: "ш", ш: "жс", м: "н", н: "ңм", ң: "н", л: "р", р: "л", х: "қһ", һ: "х" },
  en: { b: "p", p: "b", d: "t", t: "d", g: "k", k: "g", c: "g", z: "s", s: "z", v: "fw", f: "v", m: "n", n: "m", l: "r", r: "l", w: "v", j: "g" },
};
const REDUCED = { о: "а", а: "о", е: "иья", и: "ея", я: "еи" };
const VOICING = { б: "п", д: "т", г: "к", з: "с", ж: "ш", в: "ф", b: "p", d: "t", g: "k", z: "s", v: "f" };
// Endings a reader adds or swaps (case endings, plural, past).
const ENDINGS = { ru: ["а", "и", "ы", "у", "е", "о", "й", "м", "ь"], kk: ["ы", "і", "а", "е", "н", "ң", "м", "да", "ға"], en: ["s", "es", "ed", "y", "e", "ing"] };

/** Likely misreadings of `word`: one letter changed, dropped or added, a changed ending, the first syllable. */
function competitors(word, language) {
  const letters = [...word];
  const vowels = VOWELS[language] ?? VOWELS.ru;
  const partners = PARTNERS[language] ?? {};
  const out = new Set();
  const syllables = letters.filter(letter => vowels.includes(letter)).length;
  letters.forEach((letter, i) => {
    const swap = other => { const next = [...letters]; next[i] = other; out.add(next.join("")); };
    const last = i === letters.length - 1;
    if (vowels.includes(letter)) {
      for (const other of vowels) {
        if (other === letter) continue;
        // Russian unstressed vowels merge (о/а, е/и/я) and the stress is not known here, so in a
        // word of two or more syllables these pairs sound alike: not rivals.
        if (language === "ru" && syllables >= 2 && (REDUCED[letter] ?? "").includes(other)) continue;
        swap(other);
      }
    } else for (const other of partners[letter] ?? "") {
      // A final voiced consonant is devoiced (Russian, Kazakh «код» sounds as «кот»; English
      // "believed" ends in /t/): at the end of a word a voicing pair is not a rival.
      if (last && (VOICING[letter] === other || VOICING[other] === letter)) continue;
      swap(other);
    }
    // A dropped consonant. Not a vowel (an unstressed vowel is reduced in fluent speech, so «мн» would
    // fit «мен» as well as «мен» does) and not one of a doubled pair («occured», «канабис»).
    if (letters.length >= 3 && !vowels.includes(letter) && letters[i - 1] !== letter && letters[i + 1] !== letter) out.add(letters.filter((_, j) => j !== i).join(""));
  });
  // A vowel slipped in between two letters.
  for (let i = 1; i < letters.length; i++) for (const vowel of vowels) out.add([...letters.slice(0, i), vowel, ...letters.slice(i)].join(""));
  // A changed ending: «стола» / «столу», «баланы» / «балаға».
  if (letters.length >= 4 && vowels.includes(letters.at(-1))) for (const ending of ENDINGS[language] ?? []) out.add(letters.slice(0, -1).join("") + ending);
  out.delete(word);
  // Anything may come before and after the word in its stretch of audio (the word boundaries of
  // the reading decoder are a few frames off), so a rival that starts or ends the word, or that
  // the word starts or ends («ко», «от», «кота» for «кот»), cannot be told apart this way: left out.
  return [...out].filter(rival => rival && !word.startsWith(rival) && !word.endsWith(rival) && !rival.startsWith(word) && !rival.endsWith(word));
}

const NEG = -1e30;
const logAdd = (a, b) => a < b ? (a < NEG / 2 ? b : b + Math.log1p(Math.exp(a - b))) : (b < NEG / 2 ? a : a + Math.log1p(Math.exp(b - a)));

/**
 * log P(word) on frames of CTC log-probabilities: summed over every alignment of the word inside a
 * stretch of frames, maximised over where that stretch starts and ends (the frames outside it are
 * free: the previous word's tail, the next word's onset). The maximum, not a sum, over the stretch
 * keeps a word from scoring higher just because it could be placed in more ways.
 * `logProbs`: Float32Array frames × vocabulary, already normalised per frame.
 */
function forwardScore(logProbs, frames, vocabulary, blank, ids) {
  const L = ids?.length ?? 0;
  if (!L || frames < L) return NEG;
  const row = t => logProbs.subarray(t * vocabulary, (t + 1) * vocabulary);
  const token = s => (s % 2 === 0 ? ids[s / 2 - 1] : blank);
  // States 1..2L+1: CTC states of the word (odd blank, even letter); a stretch may begin with a blank.
  const S = 2 * L + 2;
  let best = NEG;
  let score = new Float64Array(S), next = new Float64Array(S);
  for (let start = 0; start + L <= frames; start++) {
    score.fill(NEG);
    const r0 = row(start);
    score[1] = r0[blank]; score[2] = r0[ids[0]];
    for (let t = start; ; t++) {
      // The stretch ends on the word's last letter (trailing blanks are free anyway).
      best = Math.max(best, score[2 * L]);
      if (t + 1 >= frames) break;
      const r = row(t + 1);
      next.fill(NEG);
      for (let s = 2; s < S; s++) {
        let incoming = score[s];
        incoming = logAdd(incoming, score[s - 1]);
        if (s % 2 === 0 && s > 2 && ids[s / 2 - 1] !== ids[s / 2 - 2]) incoming = logAdd(incoming, score[s - 2]);
        if (incoming > NEG / 2) next[s] = incoming + r[token(s)];
      }
      [score, next] = [next, score];
    }
  }
  return best;
}

/**
 * The ratio test for one word. `target` = forwardScore of the page word, `rivals` = [{ word, score }].
 * `lead` is how far the page word is ahead of its best rival (nats); `refuse` when a rival is ahead
 * by more than `margin`.
 */
function decide(target, rivals, margin) {
  let best;
  for (const rival of rivals) if (!best || rival.score > best.score) best = rival;
  const lead = best ? target - best.score : Infinity;
  return { refuse: Number.isFinite(lead) && lead < -margin, lead: Number.isFinite(lead) ? +lead.toFixed(2) : null, rival: best?.word };
}

/**
 * Margins by language: "3" for every language, "ru=3,kk=3,en=3" per language (a language left out
 * is not checked). The confidence part is kept for experiments and unused by the accept path.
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

/** BOOKSER_GOP_ACCEPT: the lead (nats) the page word needs over every rival to be credited, e.g. "ru=3,kk=3,en=3". */
function acceptSetting(value = process.env.BOOKSER_GOP_ACCEPT) {
  const setting = gopSetting(value, "1");
  return setting && { margins: setting.margins };
}

module.exports = { competitors, forwardScore, decide, gopSetting, acceptSetting };
