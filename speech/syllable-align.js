/**
 * syllable-align.js — where each syllable of a word sits in one recording of the whole word.
 *
 * Saying each syllable as its own request gave every syllable its own word stress and the rising
 * "lonely foreign syllable" tune: "по-СА-ДИЛ" with an accent. Now the word is said once, slowly,
 * with the stress in the right place, and cut at the syllable boundaries. ElevenLabs'
 * with-timestamps endpoint gives a start and end time for every character of the text it spoke;
 * the syllables from pronunciation.ts are matched against those characters letter by letter.
 *
 * Only letters take part. The stress mark (U+0301), any other combining mark, hyphens and spaces
 * are skipped on both sides, so "корзи́нка" aligns with ["кор", "зи́н", "ка"] and Kazakh letters
 * (ә ғ қ ң ө ұ ү һ і) are single letters like any other. A mismatch returns null and the caller
 * plays the whole slow word instead: never a cut in the wrong place.
 *
 * Pure, covered by test/syllables.test.js.
 */

const { kazakhStressVowel } = require("./kk-stress.mjs");
const MARK = /\p{M}/u;
const LETTER = /\p{L}/u;
/** Vowel letters of Russian, Kazakh and English, for the vowel of each syllable. */

/** Letters of a text for comparison: NFC, lower case, ё as е, marks and non-letters dropped. */
function letters(text) {
  const out = [];
  for (const ch of String(text ?? "").normalize("NFC")) {
    if (MARK.test(ch) || !LETTER.test(ch)) continue;
    out.push(ch.toLowerCase() === "ё" ? "е" : ch.toLowerCase());
  }
  return out;
}

/** The character alignment as given by ElevenLabs, or null when it is missing or malformed. */
function validAlignment(alignment) {
  const chars = alignment?.characters;
  const starts = alignment?.character_start_times_seconds;
  const ends = alignment?.character_end_times_seconds;
  if (!Array.isArray(chars) || !chars.length || !Array.isArray(starts) || !Array.isArray(ends) ||
      starts.length !== chars.length || ends.length !== chars.length) return null;
  for (let i = 0; i < chars.length; i++) {
    if (typeof chars[i] !== "string" || !Number.isFinite(starts[i]) || !Number.isFinite(ends[i]) || starts[i] < 0 || ends[i] < starts[i]) return null;
  }
  return { chars, starts, ends };
}

/** The spoken letters with their times, or null when the alignment is missing or malformed. */
function spokenLetters(alignment) {
  const timing = validAlignment(alignment);
  if (!timing) return null;
  const spoken = [];
  timing.chars.forEach((char, i) => {
    for (const letter of letters(char)) spoken.push({ letter, start: timing.starts[i], end: timing.ends[i] });
  });
  return spoken;
}

/** For each syllable, its letters as spoken, or null when the syllables do not spell exactly the spoken letters. */
function syllableLetters(syllables, alignment) {
  const spoken = spokenLetters(alignment);
  if (!spoken || !Array.isArray(syllables) || !syllables.length) return null;
  const out = [];
  let at = 0;
  for (const syllable of syllables) {
    const wanted = letters(syllable);
    if (!wanted.length) return null;
    const first = at;
    for (const letter of wanted) {
      if (at >= spoken.length || spoken[at].letter !== letter) return null;
      at++;
    }
    out.push(spoken.slice(first, at));
  }
  return at === spoken.length ? out : null;
}

/**
 * Time span of each syllable: [{ start, end, lastStart }] in seconds, from the first letter's
 * start to the last letter's end (lastStart: when its last letter begins). null when the
 * syllables do not spell exactly the letters that were spoken.
 */
function syllableSpans(syllables, alignment) {
  const groups = syllableLetters(syllables, alignment);
  return groups && groups.map(group => ({ start: group[0].start, end: group.at(-1).end, lastStart: group.at(-1).start }));
}

/**
 * How long the vowel of each piece sounds, in seconds, measured on the audio itself: ElevenLabs'
 * character timings are an estimate (most vowels came back as exactly 81 ms, the last letter of a
 * word as up to 0.6 s), so they cannot say that a vowel is short. `samples` is mono 16-bit PCM
 * (Int16Array) at `rate`; for each syllable { start, end } (its letters as ElevenLabs timed them,
 * not the cut piece, which overlaps the vowels next to it) the loudest voiced 10 ms frame is found
 * (voiced: low zero-crossing rate, not quieter than the word by more than 35 dB), and the vowel is
 * the run of voiced frames around it within 6 dB of it, which may reach 50 ms past the timed
 * letters. A loud sonorant next to the vowel (м, н, л) can count as part of it, so the length errs
 * long and the vowel is slowed less, never more. Each piece gives { seconds, db } (db: the
 * loudest frame, relative to full scale), or null when it has no voiced frame.
 */
function vowelNuclei(samples, rate, pieces, { reach = 0.05 } = {}) {
  if (!samples?.length || !rate || !Array.isArray(pieces)) return null;
  const hop = Math.round(rate * 0.01);
  const frames = Math.floor(samples.length / hop);
  const db = new Float64Array(frames), voiced = new Uint8Array(frames);
  let loudest = -Infinity;
  for (let f = 0; f < frames; f++) {
    let energy = 0, crossings = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      energy += samples[i] * samples[i];
      if (i > f * hop && (samples[i] >= 0) !== (samples[i - 1] >= 0)) crossings++;
    }
    db[f] = 10 * Math.log10(energy / hop + 1e-9);
    voiced[f] = crossings / hop < 0.25 ? 1 : 0;
    loudest = Math.max(loudest, db[f]);
  }
  for (let f = 0; f < frames; f++) if (db[f] < loudest - 35) voiced[f] = 0;
  const full = 10 * Math.log10(32768 * 32768);
  return pieces.map(({ start, end }) => {
    const from = Math.max(0, Math.floor(start * 100)), to = Math.min(frames - 1, Math.ceil(end * 100) - 1);
    let peak = -1;
    for (let f = from; f <= to; f++) if (voiced[f] && (peak < 0 || db[f] > db[peak])) peak = f;
    if (peak < 0) return null;
    // The vowel may run a little past its timed letters, never far into the next syllable.
    const first = Math.max(0, from - Math.round(reach * 100)), last = Math.min(frames - 1, to + Math.round(reach * 100));
    let lo = peak, hi = peak;
    while (lo > first && voiced[lo - 1] && db[lo - 1] > db[peak] - 6) lo--;
    while (hi < last && voiced[hi + 1] && db[hi + 1] > db[peak] - 6) hi++;
    return { seconds: (hi - lo + 1) / 100, start: lo / 100, end: (hi + 1) / 100, db: db[peak] - full };
  });
}

/**
 * An unstressed vowel in a slow word can be very short: «при» of «прибежа́ла» sounded 40 to 70 ms,
 * «при» of «пришла», «пригожий», «приветливо» 20 to 30 ms (Praat on real renders, 10 Dec 2026). Inside
 * the word that is ordinary Russian reduction; cut out and played alone, so short an «и» after «р»
 * is heard as «ы» («пры-бе-жа-ла», owner review). Its colour is right (F2 2000 to 2800 Hz, the и
 * range), only its length is not. So each piece gets a tempo and a gain:
 *  - a vowel shorter than MIN_VOWEL is slowed (ffmpeg atempo keeps pitch and vowel colour) to reach
 *    it, at most MAX_STRETCH times;
 *  - the stressed vowel stays the longest: it is slowed to at least MIN_VOWEL / STRESS_SHARE and to
 *    outlast every other vowel, and an unstressed vowel is kept to STRESS_SHARE of it (sped up at most
 *    MAX_SQUEEZE times when the voice drew it out, as it does with the last syllable);
 *  - the stressed vowel stays the loudest: an unstressed piece that is not STRESS_LEAD dB quieter is
 *    turned down to that, by at most MAX_CUT dB.
 * Without a known stress only the first rule applies.
 */
const MIN_VOWEL = 0.12;
const MAX_STRETCH = 3;
const MAX_SQUEEZE = 1.3;
const STRESS_SHARE = 0.7;
const STRESS_LEAD = 1.5;
const MAX_CUT = 9;

/**
 * { tempo, gain } for each piece: the atempo factor and the volume change in dB. `base` is the tempo
 * every piece gets anyway (1, or the eleven_v3 slow-down), `nuclei` come from vowelNuclei,
 * `stressed` is the index of the stressed syllable or -1. null without nuclei.
 */
function syllableShaping(nuclei, { base = 1, stressed = -1, minVowel = MIN_VOWEL, maxStretch = MAX_STRETCH, maxSqueeze = MAX_SQUEEZE,
  stressShare = STRESS_SHARE, stressLead = STRESS_LEAD, maxCut = MAX_CUT } = {}) {
  if (!Array.isArray(nuclei)) return null;
  const played = nuclei.map(nucleus => nucleus && nucleus.seconds > 0 ? nucleus.seconds / base : null);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const stretch = played.map(seconds => seconds === null ? 1 : clamp(minVowel / seconds, 1, maxStretch));
  const main = stressed >= 0 && played[stressed] !== null ? stressed : -1;
  if (main >= 0) {
    const others = played.filter((seconds, i) => i !== main && seconds !== null);
    const longest = others.length ? Math.max(...others) : 0;
    stretch[main] = clamp(Math.max(minVowel, longest) / stressShare / played[main], 1, maxStretch);
    const ceiling = stressShare * played[main] * stretch[main];
    played.forEach((seconds, i) => {
      if (i === main || seconds === null) return;
      stretch[i] = clamp(Math.min(minVowel, ceiling) / seconds, 1 / maxSqueeze, maxStretch);
      if (seconds > ceiling) stretch[i] = clamp(ceiling / seconds, 1 / maxSqueeze, 1);
    });
  }
  const loudest = main >= 0 && nuclei[main] ? nuclei[main].db : null;
  return nuclei.map((nucleus, i) => {
    let gain = 0;
    if (loudest !== null && i !== main && nucleus && nucleus.db > loudest - stressLead) gain = Math.max(-maxCut, loudest - stressLead - nucleus.db);
    return { tempo: round(base / stretch[i]), gain: round(gain) };
  });
}

/**
 * Each half of a compound has its own stress. Comparing all vowels with just
 * the first accent made the second half of «жи́ли-бы́ли» quieter and shorter.
 */
function practiceShaping(language, parts, nuclei, base) {
  if (language === "kk") {
    const index = kazakhStressVowel(parts.join(""));
    if (index !== undefined) {
      if (!Array.isArray(nuclei) || parts.length !== nuclei.length) return null;
      // The component sends native letters, without an acute. Accentuate
      // the same syllable as the card, gently, only in separated replay.
      let end = 0;
      const stressed = parts.findIndex(part => (end += part.length) > index);
      return syllableShaping(nuclei, { base, stressed, stressShare: 0.88, stressLead: 1, maxCut: 3 });
    }
  }
  if (language !== "ru") {
    return syllableShaping(nuclei, { base, stressed: parts.findIndex(part => /\u0301/u.test(part)) });
  }
  if (!Array.isArray(nuclei) || parts.length !== nuclei.length) return null;
  const result = [];
  let start = 0;
  for (let i = 0; i < parts.length; i++) {
    if (i + 1 < parts.length && !/[-‐‑]$/u.test(parts[i])) continue;
    const stressed = parts.slice(start, i + 1).findIndex(part => /[ёЁ\u0301]/u.test(part));
    result.push(...syllableShaping(nuclei.slice(start, i + 1), { base, stressed }));
    start = i + 1;
  }
  return result;
}

/**
 * The last letter of a word is kept for at most LONGEST_LETTER seconds, then TAIL more for the voice
 * to fade. At 0.45 s a slow final vowel or a soft final consonant («ма-ма», «тұз») was clipped:
 * Shyraq did not finish the word (owner review 2026-12-10). The silence after it is trimmed later
 * anyway (TRIM_END), so a longer window costs nothing.
 */
const LONGEST_LETTER = 0.8;
const TAIL = 0.3;
/** Quiet put after the word once it is trimmed, so its last sound never ends the audio. */
const END_PAD = 0.25;

/**
 * Where to cut: each syllable from the midpoint before it to the midpoint after it, with `pad`
 * seconds of overlap on inner edges (a consonant at the seam is kept whole) and some room before
 * the first and after the last syllable for the onset and the fade of the voice. null when a
 * piece would be shorter than `min` (the timings cannot be trusted then).
 */
function syllableSegments(spans, { pad = 0.012, lead = 0.06, tail = TAIL, min = 0.05, duration = Infinity, longestLetter = LONGEST_LETTER } = {}) {
  if (!Array.isArray(spans) || !spans.length) return null;
  const cuts = [];
  for (let i = 0; i < spans.length - 1; i++) {
    const seam = (spans[i].end + spans[i + 1].start) / 2;
    if (!(seam > spans[i].start && seam < spans[i + 1].end)) return null;
    cuts.push(seam);
  }
  const segments = spans.map((span, i) => {
    const start = i === 0 ? Math.max(0, span.start - lead) : cuts[i - 1] - pad;
    // The voice sometimes stretches the last letter's timing over seconds of silence: a letter
    // lasts at most `longestLetter`, then the tail for the fade of the voice.
    const last = Number.isFinite(span.lastStart) ? Math.min(span.end, span.lastStart + longestLetter) : span.end;
    const end = i === spans.length - 1 ? Math.min(duration, last + tail) : cuts[i] + pad;
    return { start: Math.max(0, round(start)), end: round(end) };
  });
  return segments.every(segment => segment.end - segment.start >= min) ? segments : null;
}

const round = value => Math.round(value * 1000) / 1000;

// Two consecutive voiced sounds can have the same level and be reported
// as one long vowel. Accept a join only at a sharp, sustained change in
// spectrum. Normalise first-difference energy so a volume change by itself
// (or an isolated transient) cannot create a boundary.
function voicedBoundary(samples, rate, low, high) {
  const frame = Math.round(rate * .01);
  function texture(start) {
    let power = 0, change = 0;
    for (let p = start; p < start + frame; p++) {
      power += samples[p] ** 2;
      change += (samples[p] - samples[p - 1]) ** 2;
    }
    return power && Math.sqrt(change / power);
  }
  let best, score = 0;
  for (let ms = Math.ceil(low * 1000); ms <= Math.floor(high * 1000); ms++) {
    const at = Math.round(ms * rate / 1000);
    if (at <= 2 * frame || at + 2 * frame > samples.length) continue;
    const a = texture(at - 2 * frame), b = texture(at - frame), c = texture(at), d = texture(at + frame);
    if (!b || !c || Math.abs(a - b) > .1 * b || Math.abs(c - d) > .1 * c) continue;
    const step = Math.abs(b - c) / Math.max(b, c);
    if (step > .24 && step > score) { best = ms / 1000; score = step; }
  }
  return best;
}

/**
 * Russian letter timestamps can precede the end of a vowel by tens of ms.
 * Keep the overlap and both fades between distinct nuclei. Search only
 * within the detector's 50 ms reach plus the overlap, never across a word.
 * If a seam cannot be placed safely, use the intact slow recording.
 */
function russianSyllableCuts(cuts, nuclei, samples, rate) {
  if (!cuts?.length || !samples?.length || !rate || nuclei?.length !== cuts.length ||
      nuclei.some(n => !n || !(n.end > n.start))) return null;
  const result = cuts.map(cut => ({ ...cut }));
  if (nuclei[0].start < result[0].start || nuclei.at(-1).end > result.at(-1).end) return null;
  for (let i = 1; i < cuts.length; i++) {
    const left = nuclei[i - 1], right = nuclei[i];
    if (left.start >= right.start || left.end >= right.end) return null;
    const target = (cuts[i - 1].end + cuts[i].start) / 2;
    let pad = .012, seam;
    const reach = .05 + pad;
    if (left.end > right.start) {
      // At a distinct voiced transition the two short fades share only
      // their own length. Never repeat a whole slice of voiced audio.
      seam = voicedBoundary(samples, rate, Math.max(target - reach, right.start), Math.min(target + reach, left.end));
      pad = FADE / 2;
    } else {
      const low = Math.max(left.end + pad, target - reach);
      const high = Math.min(right.start - pad, target + reach);
      // Prefer a local minimum in the consonants. On a flat stretch of
      // silence stay close to the original pronunciation boundary.
      let best = Infinity;
      for (let ms = Math.round(low * 1000); ms <= Math.round(high * 1000); ms++) {
        const at = Math.round(ms * rate / 1000), half = Math.round(FADE * rate);
        let energy = 0;
        for (let p = at - half; p < at + half; p++) energy += samples[p] ** 2;
        const cost = 10 * Math.log10(1 + energy / (2 * half)) + .1 * Math.abs(ms - target * 1000);
        if (cost < best) { seam = ms / 1000; best = cost; }
      }
    }
    if (seam === undefined) return null;
    result[i - 1].end = round(seam + pad);
    result[i].start = round(seam - pad);
  }
  return result.every(cut => round(cut.end - cut.start) >= STRETCH_WINDOW) ? result : null;
}

/** Fade length at each cut, in seconds: long enough to remove the click, short enough to keep the consonant. */
const FADE = 0.008;
/**
 * Quiet trimmed off the outer edges of the word, keeping 50 ms. eleven_v3 sometimes stretches the
 * last character's timing over up to two seconds of silence; without the trim the last syllable
 * dragged that silence along (measured in the voice-samples run: балапан 2.5 s of tail).
 */
const TRIM = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05";
const TRIM_START = TRIM;
const TRIM_END = `areverse,${TRIM},areverse`;
// A fading final ң can continue below the usual silence threshold. Preserve
// the soft release without keeping the model's long stretches of trailing silence.
const NASAL_END = "areverse,silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.12,areverse";
/**
 * END_PAD of silence after the trimmed, faded word: the next sound or the microphone on iPhone (its
 * switch to recording drops ~200 ms of output) never eats the end of the word.
 */
const PAD_END = `apad=pad_dur=${END_PAD}`;

/** The shortest stretch of audio a piece's vowel is slowed on. */
const STRETCH_WINDOW = 0.08;

/** atempo filters for a tempo: one filter takes 0.5 and up, a slower tempo is a chain of them. */
function atempo(pace) {
  if (pace === 1) return "";
  const parts = [];
  let left = pace;
  while (left < 0.5) { parts.push(0.5); left /= 0.5; }
  parts.push(round(left));
  return parts.map(part => `,atempo=${part}`).join("");
}

/**
 * ffmpeg filter that cuts one input at `segments`, slows each piece by its own `tempo` or else by
 * `tempo` (1: unchanged), changes its level by its own `gain` in dB,
 * fades both edges of every piece by FADE, puts `gap` seconds of quiet after every piece but the
 * last, and joins them into one mono 24 kHz track labelled [out].
 */
function cutFilter(segments, gap, tempo = 1) {
  const count = segments.length;
  // A piece slowed for its vowel is cut in three: the consonants before and after keep the common
  // tempo, only the vowel is slowed (a whole «бка» slowed 3x opened a 250 ms gap in its «бк»).
  const parts = segments.map(({ start, end, tempo: own, vowel }) => {
    const pace = Number.isFinite(own) && own > 0 ? own : tempo;
    if (pace === tempo || !(vowel?.end > vowel?.start)) return [{ start, end, pace }];
    // atempo needs some length to work on (20 ms in gave nothing out, 30 ms gave 38): the vowel and
    // 30 ms either side, at least STRETCH_WINDOW, inside the piece.
    let from = Math.max(start, vowel.start - 0.03), to = Math.min(end, vowel.end + 0.03);
    if (to - from < STRETCH_WINDOW) {
      const grow = (STRETCH_WINDOW - (to - from)) / 2;
      from = Math.max(start, from - grow); to = Math.min(end, to + grow);
    }
    return [{ start, end: from, pace: tempo }, { start: from, end: to, pace }, { start: to, end, pace: tempo }].filter(part => part.end - part.start >= 0.005);
  });
  const total = parts.reduce((sum, list) => sum + list.length, 0);
  const labels = Array.from({ length: total }, (_, i) => `[c${i}]`).join("");
  const head = `[0:a]aresample=24000,aformat=sample_fmts=fltp:channel_layouts=mono${total > 1 ? `,asplit=${total}${labels}` : `${labels}`}`;
  const fade = `afade=t=in:st=0:d=${FADE},areverse,afade=t=in:st=0:d=${FADE},areverse`;
  const chains = [];
  let next = 0;
  const pieces = segments.map(({ gain, nasalEnd }, i) => {
    const volume = Number.isFinite(gain) && gain !== 0 ? `,volume=${gain}dB` : "";
    const subs = parts[i].map(({ start, end, pace }, part) => {
      // atempo keeps the end of a fragment in its window: ffmpeg 6 drops a few milliseconds, ffmpeg 8
      // (the GitHub runners since Dec 2026) about 50 ms of every fragment, which cut each syllable short.
      // So every slowed or sped fragment gets quiet after it to flush the window, and is then trimmed
      // to its exact new length: the same audio on every ffmpeg.
      const stretch = atempo(pace);
      const flush = stretch ? `,apad=pad_dur=0.12${stretch},atrim=end=${round((end - start) / pace)}` : "";
      const label = next++;
      chains.push(`[c${label}]atrim=start=${round(start)}:end=${round(end)},asetpts=PTS-STARTPTS${flush}[p${label}]`);
      return `[p${label}]`;
    });
    const joined = subs.length > 1 ? `${subs.join("")}concat=n=${subs.length}:v=0:a=1,` : `${subs[0]}`;
    const into = subs.length > 1 ? joined : `${subs[0]}anull,`;
    const trimEnd = nasalEnd ? NASAL_END : TRIM_END;
    return `${into}${i === 0 ? `${TRIM_START},` : ""}${i === count - 1 ? `${trimEnd},` : ""}${volume.slice(1) ? volume.slice(1) + "," : ""}${fade},` +
      `${i < count - 1 ? `apad=pad_dur=${gap}` : PAD_END}[s${i}]`;
  });
  const joined = segments.map((_, i) => `[s${i}]`).join("");
  return [head, ...chains, ...pieces].join(";") + `;${joined}concat=n=${count}:v=0:a=1[out]`;
}

module.exports = { letters, syllableSpans, vowelNuclei, syllableShaping, practiceShaping, syllableSegments, russianSyllableCuts, cutFilter, FADE, TRIM_START, TRIM_END, NASAL_END, PAD_END,
  LONGEST_LETTER, TAIL, END_PAD, MIN_VOWEL, MAX_STRETCH, MAX_SQUEEZE, STRESS_SHARE, STRESS_LEAD, MAX_CUT };
