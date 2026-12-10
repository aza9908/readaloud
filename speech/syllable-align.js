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
 * (Int16Array) at `rate`; for each piece { start, end } the loudest voiced 10 ms frame is found
 * (voiced: low zero-crossing rate, not quieter than the word by more than 35 dB) and the vowel is
 * the run of voiced frames around it within 6 dB of it. null for a piece with no voiced frame.
 */
function vowelNuclei(samples, rate, pieces) {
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
  return pieces.map(({ start, end }) => {
    const from = Math.max(0, Math.floor(start * 100)), to = Math.min(frames - 1, Math.ceil(end * 100) - 1);
    let peak = -1;
    for (let f = from; f <= to; f++) if (voiced[f] && (peak < 0 || db[f] > db[peak])) peak = f;
    if (peak < 0) return null;
    let lo = peak, hi = peak;
    while (lo > from && voiced[lo - 1] && db[lo - 1] > db[peak] - 6) lo--;
    while (hi < to && voiced[hi + 1] && db[hi + 1] > db[peak] - 6) hi++;
    return (hi - lo + 1) / 100;
  });
}

/**
 * An unstressed vowel in a slow word can be very short: «при» in «прибежа́ла» lasted 40 ms against
 * 140 to 300 ms in other при- words (sandbox measurement, 10 Dec 2026). Inside the word that is
 * ordinary Russian reduction; cut out and played alone, a 40 ms «и» after «р» is heard as «ы»
 * («пры-бе-жа-ла», owner review). So a syllable whose vowel would play shorter than MIN_VOWEL is
 * slowed (ffmpeg atempo keeps the pitch and the vowel colour) until it reaches MIN_VOWEL, at most
 * MAX_STRETCH times, and an unstressed one never past STRESS_SHARE of the stressed vowel, which
 * stays the longest.
 */
const MIN_VOWEL = 0.12;
const MAX_STRETCH = 2;
const STRESS_SHARE = 0.85;

/**
 * The atempo factor of each syllable piece. `base` is the tempo every piece gets anyway (1, or the
 * eleven_v3 slow-down), `vowels` come from vowelNuclei (seconds in the recording), `stressed` is the index of the stressed
 * syllable or -1.
 */
function syllableTempos(vowels, { base = 1, stressed = -1, minVowel = MIN_VOWEL, maxStretch = MAX_STRETCH, stressShare = STRESS_SHARE } = {}) {
  if (!Array.isArray(vowels)) return null;
  const played = vowels.map(seconds => Number.isFinite(seconds) && seconds > 0 ? seconds / base : null);
  const stretchFor = (seconds, target) => seconds === null ? 1 : Math.min(maxStretch, Math.max(1, target / seconds));
  const stressedPlayed = stressed >= 0 && played[stressed] !== null ? played[stressed] * stretchFor(played[stressed], minVowel) : null;
  return played.map((seconds, i) => {
    let target = minVowel;
    if (i !== stressed && stressedPlayed !== null) target = Math.min(target, stressShare * stressedPlayed);
    return round(base / stretchFor(seconds, target));
  });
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
/**
 * END_PAD of silence after the trimmed, faded word: the next sound or the microphone on iPhone (its
 * switch to recording drops ~200 ms of output) never eats the end of the word.
 */
const PAD_END = `apad=pad_dur=${END_PAD}`;

/**
 * ffmpeg filter that cuts one input at `segments`, slows each piece by its own `tempo` or else by
 * `tempo` (1: unchanged),
 * fades both edges of every piece by FADE, puts `gap` seconds of quiet after every piece but the
 * last, and joins them into one mono 24 kHz track labelled [out].
 */
function cutFilter(segments, gap, tempo = 1) {
  const count = segments.length;
  const labels = segments.map((_, i) => `[c${i}]`).join("");
  const head = `[0:a]aresample=24000,aformat=sample_fmts=fltp:channel_layouts=mono${count > 1 ? `,asplit=${count}${labels}` : `${labels}`}`;
  const fade = `afade=t=in:st=0:d=${FADE},areverse,afade=t=in:st=0:d=${FADE},areverse`;
  const pieces = segments.map(({ start, end, tempo: own }, i) => {
    const pace = Number.isFinite(own) && own > 0 ? own : tempo;
    return `[c${i}]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS${i === 0 ? `,${TRIM_START}` : ""}${i === count - 1 ? `,${TRIM_END}` : ""}` +
      `${pace !== 1 ? `,atempo=${pace}` : ""},${fade},${i < count - 1 ? `apad=pad_dur=${gap}` : PAD_END}[s${i}]`;
  });
  const joined = segments.map((_, i) => `[s${i}]`).join("");
  return [head, ...pieces].join(";") + `;${joined}concat=n=${count}:v=0:a=1[out]`;
}

module.exports = { letters, syllableSpans, vowelNuclei, syllableTempos, syllableSegments, cutFilter, FADE, TRIM_START, TRIM_END, PAD_END,
  LONGEST_LETTER, TAIL, END_PAD, MIN_VOWEL, MAX_STRETCH, STRESS_SHARE };
