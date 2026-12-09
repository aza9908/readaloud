const assert = require("node:assert/strict");
const test = require("node:test");
const { letters, syllableSpans, syllableSegments, cutFilter } = require("../syllable-align");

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
