const assert = require("node:assert/strict");
const test = require("node:test");
const { letters, syllableSpans, vowelNuclei, syllableShaping, syllableSegments, russianSyllableCuts, cutFilter, MIN_VOWEL, MAX_SQUEEZE, STRESS_SHARE } = require("../syllable-align");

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
  const pieces = filter.split(";").filter(part => /\[s\d\]$/u.test(part));
  assert.match(pieces[0], /silenceremove/u);
  assert.doesNotMatch(pieces[1], /silenceremove/u);
  assert.match(pieces[2], /areverse,silenceremove[^;]*,areverse/u);
});

/** 16 kHz PCM: [kind, seconds] with kind "tone" (a vowel), "hiss" (a fricative) or "quiet". */
function pcm(parts, rate = 16000) {
  const out = [];
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  for (const [kind, seconds, level = 8000] of parts) {
    for (let i = 0; i < Math.round(seconds * rate); i++) {
      out.push(kind === "tone" ? Math.round(level * Math.sin(2 * Math.PI * 220 * i / rate)) : kind === "hiss" ? Math.round(3000 * noise()) : 0);
    }
  }
  return Int16Array.from(out);
}

test("vowelNuclei: the voiced loud part of each syllable, not the fricative or the quiet, nor the next vowel", () => {
  // «при»: a hiss (consonants), a 40 ms vowel; «бе»: quiet, a 90 ms vowel; «жа́»: a hiss, a louder 220 ms vowel.
  const samples = pcm([["hiss", 0.1], ["tone", 0.04], ["quiet", 0.06], ["tone", 0.09], ["hiss", 0.08], ["tone", 0.22, 16000], ["quiet", 0.1]]);
  const nuclei = vowelNuclei(samples, 16000, [{ start: 0, end: 0.2 }, { start: 0.2, end: 0.3 }, { start: 0.3, end: 0.69 }]);
  assert.deepEqual(nuclei.map(n => Math.round(n.seconds * 100) / 100), [0.04, 0.09, 0.22]);
  assert.deepEqual(nuclei.map(n => [n.start, n.end]), [[0.1, 0.14], [0.2, 0.29], [0.37, 0.59]]);
  assert.ok(nuclei[2].db > nuclei[0].db + 5, "the louder vowel reads louder");
  // A syllable timed a little early still finds its own vowel, and never runs on into the next one.
  assert.deepEqual(vowelNuclei(samples, 16000, [{ start: 0.06, end: 0.12 }]).map(n => [n.start, n.end]), [[0.1, 0.14]]);
  assert.deepEqual(vowelNuclei(pcm([["hiss", 0.2]]), 16000, [{ start: 0, end: 0.2 }]), [null], "no voiced frame");
  assert.equal(vowelNuclei(new Int16Array(0), 16000, []), null);
});

test("Russian compound: both stressed vowels can continue past the nominal letter cuts without leaking into чка", () => {
  const parts = ["ли", "си́", "чка-", "се", "стри́", "чка"];
  const spans = syllableSpans(parts, alignment(parts.join(""), 0));
  const initial = syllableSegments(spans);
  const samples = pcm([
    ["quiet", .13], ["tone", .06], ["quiet", .15], ["tone", .11, 10000], ["quiet", .11], ["tone", .09, 12000],
    ["quiet", .28], ["tone", .06], ["quiet", .35], ["tone", .11, 10000], ["quiet", .08], ["tone", .12, 12000],
  ]);
  const nuclei = vowelNuclei(samples, 16000, spans);
  const cuts = russianSyllableCuts(initial, nuclei, samples, 16000);
  assert.deepEqual([nuclei[1].end, nuclei[4].end], [.45, 1.45]);
  assert.deepEqual([initial[1].end, initial[4].end], [.412, 1.412]);
  for (let i = 1; i < parts.length; i++) {
    assert.ok(cuts[i].start >= nuclei[i - 1].end, "no vowel from the previous syllable");
    assert.ok(cuts[i - 1].end <= nuclei[i].start, "no vowel from the next syllable");
    assert.ok(cuts[i - 1].end > cuts[i].start, "no gap in the original recording");
  }
  assert.equal(cuts[0].start, initial[0].start);
  assert.equal(cuts.at(-1).end, initial.at(-1).end);
});

test("Russian cuts protect an early vowel and prefer a nearby dip to a loud consonant", () => {
  const spans = [{ start: 0, end: .3 }, { start: .3, end: .6 }];
  const initial = syllableSegments(spans);
  const replay = samples => russianSyllableCuts(initial, vowelNuclei(samples, 16000, spans), samples, 16000);
  const early = replay(pcm([["tone", .16, 16000], ["quiet", .10], ["tone", .16], ["quiet", .18]]));
  assert.ok(early[0].end <= .26 && early[1].start >= .16);
  const dip = replay(pcm([["tone", .16], ["hiss", .10], ["quiet", .03], ["hiss", .1], ["tone", .21]]));
  assert.ok(dip[0].end < .31 && dip[1].start > .24);
});

test("Russian replay keeps the whole take when a nucleus is missing or the same vowel spans both syllables", () => {
  const spans = [{ start: 0, end: .3 }, { start: .3, end: .6 }];
  const cuts = syllableSegments(spans);
  for (const samples of [pcm([["tone", .6]]), pcm([["tone", .1], ["quiet", .5]]), null]) {
    assert.equal(russianSyllableCuts(cuts, vowelNuclei(samples, 16000, spans), samples, 16000), null);
  }
});

const nucleus = (seconds, db = -20) => ({ seconds, start: 0, end: seconds, db });
const played = (nuclei, shaping) => nuclei.map((n, i) => n.seconds / shaping[i].tempo);

test("syllableShaping: a reduced vowel is slowed to 120 ms; the stressed vowel stays the longest", () => {
  // при, бе, жа́, ла as measured on «прибежа́ла»: a 40 ms «и».
  const nuclei = [nucleus(0.04), nucleus(0.09), nucleus(0.22), nucleus(0.14)];
  const shaping = syllableShaping(nuclei, { stressed: 2 });
  const lengths = played(nuclei, shaping);
  assert.ok(Math.abs(lengths[0] - MIN_VOWEL) < 0.002, "40 ms «и» slowed 3x to 120 ms");
  assert.ok(Math.abs(lengths[1] - MIN_VOWEL) < 0.002);
  for (const i of [0, 1, 3]) assert.ok(lengths[i] <= STRESS_SHARE * lengths[2] + 1e-6, `syllable ${i} stays shorter than the stressed one`);
  assert.ok(lengths[3] < 0.14, "a drawn-out last vowel is sped up a little");
  assert.ok(shaping[3].tempo <= MAX_SQUEEZE);
  // Without a stress: only the minimum length.
  assert.deepEqual(syllableShaping([nucleus(0.03), null, nucleus(0.2)]).map(s => s.tempo), [0.333, 1, 1], "30 ms: 3x at most");
  assert.equal(syllableShaping(null), null);
  // eleven_v3: the base slow-down stays, a short vowel is slowed further.
  const v3 = syllableShaping([nucleus(0.2), nucleus(0.06)], { base: 0.8, stressed: 0 });
  assert.equal(v3[0].tempo, 0.8);
  assert.ok(v3[1].tempo < 0.8);
});

test("syllableShaping: an unstressed piece louder than the stressed one is turned down", () => {
  const shaping = syllableShaping([nucleus(0.15, -10), nucleus(0.2, -14), nucleus(0.15, -25)], { stressed: 1 });
  assert.equal(shaping[0].gain, -5.5, "1.5 dB under the stressed vowel");
  assert.equal(shaping[1].gain, 0);
  assert.equal(shaping[2].gain, 0, "already quieter");
  assert.equal(syllableShaping([nucleus(0.15, 0), nucleus(0.2, -30)], { stressed: 1 })[0].gain, -9, "at most 9 dB down");
});

test("the cut filter slows only the vowel of a piece, with some room around it, and sets its level", () => {
  const filter = cutFilter([{ start: 0, end: 0.3, tempo: 0.5, gain: -2, vowel: { start: 0.12, end: 0.16 } }, { start: 0.29, end: 0.6 }], 0.3);
  assert.match(filter, /asplit=4/u, "the first piece in three");
  assert.match(filter, /atrim=start=0:end=0\.09,asetpts=PTS-STARTPTS\[p0\]/u, "consonants before the vowel keep their pace");
  assert.match(filter, /atrim=start=0\.09:end=0\.19,asetpts=PTS-STARTPTS,apad=pad_dur=0\.12,atempo=0\.5,atrim=end=0\.2\[p1\]/u,
    "the vowel and 30 ms either side, flushed with quiet and trimmed to exactly twice its length (same on every ffmpeg)");
  assert.match(cutFilter([{ start: 0, end: 0.3, tempo: 0.5, vowel: { start: 0.14, end: 0.15 } }], 0.3), /atrim=start=0\.105:end=0\.185,[^[]*atempo=0\.5/u,
    "a 10 ms vowel is slowed on 80 ms around it: atempo gives nothing for 20 ms");
  assert.match(filter, /\[p0\]\[p1\]\[p2\]concat=n=3/u);
  assert.match(filter, /volume=-2dB/u);
  assert.match(cutFilter([{ start: 0, end: 0.3, tempo: 0.25 }], 0.3), /atempo=0\.5,atempo=0\.5/u, "a tempo under 0.5 is a chain");
  assert.doesNotMatch(cutFilter([{ start: 0, end: 0.3, tempo: 1, vowel: { start: 0.1, end: 0.2 } }], 0.3), /asplit|atempo/u, "nothing slowed, nothing split");
});

test("Russian practice preserves both compound stresses and ё without an extra acute", () => {
  const { practiceShaping, syllableShaping } = require("../syllable-align");
  const pair = [{ seconds: 0.09, db: -14 }, { seconds: 0.15, db: -10 }];
  const main = syllableShaping(pair, { stressed: 0 });
  const last = syllableShaping(pair, { stressed: 1 });
  assert.deepEqual(practiceShaping("ru", ["жи́", "ли-", "бы́", "ли"], [...pair, ...pair], 1), [...main, ...main]);
  assert.deepEqual(practiceShaping("ru", ["по", "шёл"], pair, 1), last);
  assert.deepEqual(practiceShaping("ru", ["Ё", "жик"], pair, 1), main);
  assert.equal(practiceShaping("ru", ["ма́", "ма"], null, 1), null);
  assert.deepEqual(practiceShaping("kk", ["ба", "ла"], pair, 0.8), syllableShaping(pair, { base: 0.8 }));
});

test("Kazakh syllable replay follows жібере́ді and leaves the past tense alone", () => {
  const { practiceShaping, syllableShaping } = require("../syllable-align");
  const nuclei = Array.from({ length: 4 }, () => ({ seconds: 0.2, db: -13 }));
  const replay = practiceShaping("kk", ["жі", "бе", "ре", "ді"], nuclei, 0.8);
  assert.ok(replay[2].tempo < replay[3].tempo && replay[2].gain > replay[3].gain);
  assert.deepEqual(practiceShaping("kk", ["жі", "бер", "ді"], nuclei.slice(1), 0.8),
    syllableShaping(nuclei.slice(1), { base: 0.8 }));
});
