const assert = require("node:assert/strict");
const test = require("node:test");
const { letters, syllableSpans, vowelNuclei, syllableTempos, syllableSegments, cutFilter, MIN_VOWEL } = require("../syllable-align");

/** An ElevenLabs-style alignment: each character lasts `step` seconds from `at`, a combining mark lasts 0. */
function alignment(text, at = 0.1, step = 0.1) {
  const characters = [...text];
  const starts = [], ends = [];
  let t = at;
  for (const char of characters) {
    const length = /\p{M}/u.test(char) ? 0 : step;
    starts.push(+t.toFixed(3));
    t += length;
    ends.push(+t.toFixed(3));
  }
  return { characters, character_start_times_seconds: starts, character_end_times_seconds: ends };
}

test("letters: the stress mark, hyphens and spaces are skipped; ё folds to е; Kazakh letters stay themselves", () => {
  assert.deepEqual(letters("Зи́н"), ["з", "и", "н"]);
  assert.deepEqual(letters("ёлочка"), [..."елочка"]);
  assert.deepEqual(letters("жи-ли"), [..."жили"]);
  assert.deepEqual(letters("Бүр кіт"), [..."бүркіт"]);
  assert.deepEqual(letters("Қ"), ["қ"], "қ is not folded to к");
});

test("Russian syllables map onto the character timings, the combining acute ignored on both sides", () => {
  const spans = syllableSpans(["кор", "зи́н", "ка"], alignment("корзи́нка"));
  assert.deepEqual(spans, [{ start: 0.1, end: 0.4, lastStart: 0.3 }, { start: 0.4, end: 0.7, lastStart: 0.6 }, { start: 0.7, end: 0.9, lastStart: 0.8 }]);
  // ElevenLabs may send the acute glued to its vowel as one character.
  const glued = alignment("корзинка");
  glued.characters[4] = "и́";
  assert.deepEqual(syllableSpans(["кор", "зи́н", "ка"], glued), spans);
  // Syllables without the mark still match a text that had one.
  assert.deepEqual(syllableSpans(["кор", "зин", "ка"], alignment("корзи́нка")), spans);
});

test("Kazakh letters align one to one, and capitals or ё do not break the match", () => {
  const spans = syllableSpans(["бүр", "кіт"], alignment("бүркіт", 0));
  assert.deepEqual(spans.map(({ start, end }) => ({ start, end })), [{ start: 0, end: 0.3 }, { start: 0.3, end: 0.6 }]);
  assert.ok(syllableSpans(["қар", "лы", "ғаш"], alignment("қарлығаш")));
  assert.ok(syllableSpans(["ё", "лоч", "ка"], alignment("Ёлочка")));
  assert.ok(syllableSpans(["са", "мо", "лёт"], alignment("самоле́т")), "ё in a syllable matches е with an acute in the text");
});

test("a mismatch or a broken alignment gives null, never a cut in the wrong place", () => {
  assert.equal(syllableSpans(["кор", "зин"], alignment("корзинка")), null, "letters left over");
  assert.equal(syllableSpans(["кор", "зин", "ка", "ми"], alignment("корзинка")), null, "letters missing");
  assert.equal(syllableSpans(["бур", "кит"], alignment("бүркіт")), null, "Russian look-alikes are not Kazakh letters");
  assert.equal(syllableSpans(["кор"], { characters: ["к"], character_start_times_seconds: [0] }), null);
  assert.equal(syllableSpans(["кор"], undefined), null);
  const backwards = alignment("кор");
  backwards.character_end_times_seconds[1] = -1;
  assert.equal(syllableSpans(["кор"], backwards), null);
});

test("segments cut at the midpoint between syllables, with overlap at seams and room at the edges", () => {
  const spans = [{ start: 0.1, end: 0.4 }, { start: 0.42, end: 0.7 }, { start: 0.72, end: 1.0 }];
  const segments = syllableSegments(spans, { pad: 0.01, lead: 0.05, tail: 0.2 });
  assert.deepEqual(segments, [{ start: 0.05, end: 0.42 }, { start: 0.4, end: 0.72 }, { start: 0.7, end: 1.2 }]);
  assert.deepEqual(syllableSegments([{ start: 0.02, end: 0.5 }], { lead: 0.05, tail: 0.2, duration: 0.6 }), [{ start: 0, end: 0.6 }]);
  // A last letter "lasting" two seconds is cut to longestLetter, plus the tail.
  assert.deepEqual(syllableSegments([{ start: 0.1, end: 0.4 }, { start: 0.4, end: 2.9, lastStart: 0.6 }], { pad: 0, lead: 0, tail: 0.2, longestLetter: 0.45 }),
    [{ start: 0.1, end: 0.4 }, { start: 0.4, end: 1.25 }]);
  // A syllable squeezed to nothing means the timings cannot be trusted.
  assert.equal(syllableSegments([{ start: 0.1, end: 0.4 }, { start: 0.4, end: 0.41 }, { start: 0.41, end: 0.42 }], { pad: 0, tail: 0 }), null);
});

test("the cut filter trims, fades and pads every piece but the last, and slows pieces only when asked", () => {
  const segments = [{ start: 0, end: 0.4 }, { start: 0.39, end: 0.71 }, { start: 0.7, end: 1.2 }];
  const filter = cutFilter(segments, 0.3);
  assert.match(filter, /asplit=3\[c0\]\[c1\]\[c2\]/u);
  assert.equal((filter.match(/atrim=/gu) ?? []).length, 3);
  assert.equal((filter.match(/afade=t=in:st=0:d=0\.008/gu) ?? []).length, 6, "both edges of every piece");
  assert.equal((filter.match(/apad=pad_dur=0\.3/gu) ?? []).length, 2);
  assert.doesNotMatch(filter, /atempo/u);
  assert.equal((cutFilter(segments, 0.3, 0.8).match(/atempo=0\.8/gu) ?? []).length, 3);
  assert.match(filter, /\[s0\]\[s1\]\[s2\]concat=n=3:v=0:a=1\[out\]$/u);
  assert.doesNotMatch(cutFilter([{ start: 0, end: 1 }], 0.3), /asplit|apad=pad_dur=0\.3/u);
  // The word ends with 250 ms of quiet after its last fade, so the last letter is never lost.
  assert.equal((filter.match(/apad=pad_dur=0\.25/gu) ?? []).length, 1, "one end pad, after the last piece");
  assert.match(filter, /afade=t=in:st=0:d=0\.008,areverse,apad=pad_dur=0\.25\[s2\]/u, "the pad comes after the fade");
  // Only the outer edges of the word lose their quiet: the first piece's start, the last piece's end.
  const pieces = filter.split(";").slice(1, 4);
  assert.match(pieces[0], /silenceremove/u);
  assert.doesNotMatch(pieces[1], /silenceremove/u);
  assert.match(pieces[2], /areverse,silenceremove[^;]*,areverse/u);
});

/** 16 kHz PCM: [kind, seconds] with kind "tone" (a vowel), "hiss" (a fricative) or "quiet". */
function pcm(parts, rate = 16000) {
  const out = [];
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  for (const [kind, seconds] of parts) {
    for (let i = 0; i < Math.round(seconds * rate); i++) {
      out.push(kind === "tone" ? Math.round(8000 * Math.sin(2 * Math.PI * 220 * i / rate)) : kind === "hiss" ? Math.round(3000 * noise()) : 0);
    }
  }
  return Int16Array.from(out);
}

test("vowelNuclei: the voiced loud part of each piece, not the fricative or the quiet", () => {
  // «при»: a hiss (consonants), a 40 ms vowel; «бе»: quiet, a 90 ms vowel; «жа́»: a 220 ms vowel.
  const samples = pcm([["hiss", 0.1], ["tone", 0.04], ["quiet", 0.06], ["tone", 0.09], ["hiss", 0.08], ["tone", 0.22], ["quiet", 0.1]]);
  const nuclei = vowelNuclei(samples, 16000, [{ start: 0, end: 0.2 }, { start: 0.2, end: 0.3 }, { start: 0.3, end: 0.69 }]);
  assert.deepEqual(nuclei.map(seconds => Math.round(seconds * 100) / 100), [0.04, 0.09, 0.22]);
  assert.deepEqual(vowelNuclei(pcm([["hiss", 0.2]]), 16000, [{ start: 0, end: 0.2 }]), [null], "no voiced frame");
  assert.equal(vowelNuclei(new Int16Array(0), 16000, []), null);
});

test("syllableTempos: a reduced vowel is slowed to 120 ms, never past the stressed vowel, at most 2x", () => {
  const vowels = [0.04, 0.09, 0.22, 0.14]; // при, бе, жа́, ла as measured on the audio
  const tempos = syllableTempos(vowels, { stressed: 2 });
  assert.equal(tempos[0], 0.5, "40 ms «и» would need 3x; capped at 2x (80 ms)");
  assert.equal(tempos[1], 0.75, "90 ms «е» to 120 ms");
  assert.equal(tempos[2], 1, "the stressed vowel is long enough");
  assert.equal(tempos[3], 1, "140 ms needs nothing");
  // Played length: unstressed vowels stay shorter than the stressed one.
  const played = vowels.map((v, i) => v / tempos[i]);
  for (const i of [0, 1, 3]) assert.ok(played[i] < played[2], `syllable ${i}`);
  assert.ok(played.every((v, i) => i === 2 || v >= Math.min(MIN_VOWEL, 2 * vowels[i]) - 1e-9));
});

test("syllableTempos: the stressed vowel stays the longest; eleven_v3 keeps its slow-down as the base", () => {
  // A short stressed vowel: everything reaches at most 85% of it once it is stretched itself.
  const tempos = syllableTempos([0.05, 0.08, 0.05], { stressed: 1 });
  const played = [0.05, 0.08, 0.05].map((v, i) => v / tempos[i]);
  assert.ok(Math.abs(played[1] - MIN_VOWEL) < 0.002);
  assert.ok(played[0] <= 0.85 * played[1] + 0.002 && played[2] <= 0.85 * played[1] + 0.002);
  // base 0.8 (eleven_v3): a 150 ms vowel already plays 187 ms and keeps the base; 60 ms plays 75 ms, slowed 1.6x more.
  assert.deepEqual(syllableTempos([0.15, 0.06], { base: 0.8, stressed: 0 }), [0.8, 0.5]);
  // No stress known, no vowel letter, no timings.
  assert.deepEqual(syllableTempos([0.03, null, 0.2]), [0.5, 1, 1]);
  assert.equal(syllableTempos(null), null);
});

test("the cut filter slows each piece by its own tempo when it has one", () => {
  const filter = cutFilter([{ start: 0, end: 0.2, tempo: 0.5 }, { start: 0.19, end: 0.4 }, { start: 0.39, end: 0.8, tempo: 1 }], 0.3, 0.8);
  const pieces = filter.split(";").slice(1, 4);
  assert.match(pieces[0], /atempo=0\.5,/u);
  assert.match(pieces[1], /atempo=0\.8,/u, "no own tempo: the common one");
  assert.doesNotMatch(pieces[2], /atempo/u, "own tempo 1: unchanged");
});
