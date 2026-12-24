import { test } from "node:test";
import assert from "node:assert/strict";
import { ReadingAudio } from "../src/lib/readingAudio.ts";
import { ReadingFocus } from "../src/lib/readingFocus.ts";
import { ReadingMotion } from "../src/lib/readingMotion.ts";
import { UNKNOWN_WORD, VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";

const pages = { ru: ["Кот", "спит", "на", "окне."], en: ["Cat", "sleeps", "on", "it."] };
const late = { starts: [.12, .48], ends: [.4, .78], stableTail: 0, responseSeconds: 1.2 };

// The child has reached the third word, then paused while the decoder was busy.
// Keep the pause real for WordBoundary so its live predictions are unavailable.
function reader(language, { page = pages[language], peaks = [.24, .6, 1], now = 2, mode = "steady", retry = false } = {}) {
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(page, 0, language);
  if (retry) {
    cursor.confirm("пирог");
    cursor.beginRecognition();
  }
  const focus = new ReadingFocus(cursor);
  focus.setPage(page, language);
  focus.predict.setTiming(mode);
  for (const peak of peaks) focus.nucleus({ peak, at: peak + .04, strength: 20 });
  focus.frame(-95, 0, 0, now);
  focus.tick(now);
  return { focus, cursor };
}

for (const language of ["ru", "en"]) {
  const page = pages[language], pair = page.slice(0, 2);
  function target(input, timing = {}, words = pair) {
    const { focus, cursor } = reader(language, input);
    focus.heard(words, false, { ...late, ...timing });
    assert.equal(cursor.cursor, 0);
    return focus.motionTarget;
  }

  test(language + " • a slow literal prefix unblocks two visible steps, leaving credit to the verifier", () => {
    for (const mode of ["steady", "fast"]) {
      for (const responseSeconds of [.08, .54, NaN, Infinity, undefined]) {
        assert.equal(target({ mode }, { responseSeconds }), 0);
      }
      const { focus, cursor } = reader(language, { mode });
      const marker = new ReadingMotion(focus.auditor);
      marker.reset(0, page);
      assert.equal(focus.motionTarget, 0);
      focus.heard(pair, false, late);
      assert.equal(focus.motionTarget, 2);
      marker.aim(focus.motionTarget, cursor.cursor, page.length);
      assert.equal(marker.step(2000), 1);
      assert.equal(marker.step(2010), 1);
      assert.equal(marker.step(2200), 2);
      assert.equal(marker.pending, false);
      assert.equal(cursor.cursor, 0);
      assert.equal(cursor.confirm(pair.join(" "), true).matched, 2);
      assert.equal(cursor.cursor, 2);
    }
  });

  test(language + " • separate vowels, intact timing and subsequent speech are required", () => {
    assert.equal(target({ peaks: [] }), 0);
    assert.equal(target({ peaks: [.6, 1] }), 0, "no first vowel");
    assert.ok(target({ peaks: [.24, .78, 1] }) <= 1, "right boundary belongs to the next word");
    assert.ok(target({ peaks: [.24, .6] }) <= 1, "no sound after a possibly clipped suffix");
    assert.equal(target({ peaks: [.14, .50, 1] }, { ends: [.16, .52] }), 0, "two single-frame guesses");
    assert.equal(target({ now: 6.1 }), 0, "expired audio");
    assert.equal(target({}, { starts: [.12, .3] }), 0, "overlapping tokens");
    assert.equal(target({}, { ends: [.4, NaN] }), 0);
    assert.equal(target({}, { base: .3 }), 0, "already consumed audio");
  });

  test(language + " • a one-letter release can use its own earlier vowel, never a neighbour's", () => {
    const words = language === "ru" ? ["Кот", "и", "пёс", "спят"] : ["Saw", "a", "red", "cat"];
    const timing = { starts: [.12, .66, .78], ends: [.4, .70, 1.08] };
    const released = peaks => target({ page: words, peaks }, timing, words.slice(0, 3));
    assert.equal(released([.24, .56, 1]), 2);
    assert.ok(released([.24, .40, 1]) <= 1);
    assert.ok(released([.24, .72, 1]) <= 1);
    assert.ok(released([.24, 1]) <= 1);
  });

  test(language + " • a repeated, unknown or unverified final word cannot be passed", () => {
    const repeat = [pair[0], pair[0]];
    assert.ok(target({ page: [...repeat, ...page.slice(2)] }, {}, repeat) <= 1);
    assert.ok(target({}, {}, [pair[0], UNKNOWN_WORD]) <= 1);
    assert.equal(target({ peaks: [.24] }, {}, [pair[0], pair[1].slice(0,2)]), 0, "a phantom suffix is not speech");
    assert.equal(target({}, {}, [UNKNOWN_WORD, pair[1]]), 0);
    assert.ok(target({ page: pair }) <= 1, "only confirmation may finish the page");
    assert.equal(target({}, { opening: true }), 0);
    assert.equal(target({}, { refused: true }), 0);
    const { focus } = reader(language);
    focus.heard(pair, false, late);
    assert.equal(focus.motionTarget, 2);
    focus.heard([], false, { refused: true });
    assert.equal(focus.motionTarget, 0);
    focus.reset();
    focus.frame(-95, 0, 0, 2.01);
    focus.tick(2.01);
    focus.heard(pair, false, late);
    assert.equal(focus.motionTarget, 0, "a reset must discard the old nuclei");
  });
}

test("a Russian retry holds the marker to one unverified step", () => {
  const { focus, cursor } = reader("ru", { retry: true });
  assert.equal(cursor.awaitingRetry, true);
  focus.heard(pages.ru.slice(0, 2), false, late);
  assert.ok(focus.motionTarget <= 1);
  assert.equal(cursor.awaitingRetry, true);
  assert.equal(cursor.cursor, 0);
});

test("a lost boundary removes slow-link evidence even when a plausible tail survives", () => {
  const audio = new ReadingAudio(16000);
  const feed = seconds => audio.push(Float32Array.from({ length: seconds * 16000 }, (_, i) => i % 64 < 32 ? .04 : -.04));
  const heard = [];
  audio.onTentative = (words, _, timing) => heard.push([words, timing.responseSeconds]);
  feed(1.2);
  audio.accept(audio.snapshot(false), {
    text: "cat sat", tokens: ["ca", "t", " ", "sa", "t"], timestamps: [.1, .3, .44, .44, .76],
  }, .7, text => { assert.equal(text, "cat"); return true; });
  feed(1.5);
  audio.accept(audio.snapshot(false), {
    text: "sat down", tokens: ["sa", "t", " ", "do", "wn"], timestamps: [.44, .76, .9, .9, 1.15],
  }, 1.2, () => assert.fail("a missing anchor cannot award credit"));
  assert.deepEqual(heard, [[["sat"], .7], [["sat", "down"], undefined]]);
});
