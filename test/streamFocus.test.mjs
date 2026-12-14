import assert from "node:assert/strict";
import { test } from "node:test";
import { StreamFocus } from "../src/lib/streamFocus.ts";
import { ReadingFocus } from "../src/lib/readingFocus.ts";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";

function reader(text) {
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(text.split(" "));
  const live = new StreamFocus();
  live.reset(0);
  let time = 0;
  return { cursor, live, at: () => time, hear(value, final = false, voiced = true) {
    time += 0.08;
    live.observe(cursor, value, final, time, voiced);
    return live.target(time);
  } };
}

test("literal live words can follow a page but never complete it or enter verified progress", () => {
  for (const [language, page, phrase] of [
    ["ru", "Мама мыла раму.", "мама мыла раму"],
    ["en", "Don't stop here!", "don’t stop here"],
    ["kk", "Қоңыр қаз ұшты.", "қоңыр қаз ұшты"],
  ]) {
    const { cursor } = reader(page);
    const focus = new ReadingFocus(cursor);
    focus.setPage(page.split(" "), language);
    focus.tick(0.2);
    focus.streamHint(phrase, true, 0.2);
    assert.equal(focus.motionTarget, 2);
    assert.equal(cursor.cursor, 0);
    focus.restart();
    focus.tick(1);
    focus.streamHint(phrase, true, 0.1);
    assert.equal(focus.motionTarget, 0, "ignore late words");
    assert.equal(cursor.cursor, 0);
  }
});

test("a single unstable vowel, unknown token or repeated word does not earn another step", () => {
  const { cursor, hear } = reader("Да да ещё друг");
  assert.equal(hear("да"), 0);
  assert.equal(hear("да [unk]", false, false), 0);
  assert.equal(hear("да да [unk]", false, false), 1);
  assert.equal(hear("да да"), 1);
  cursor.confirm("да");
  assert.equal(hear("да"), 0, "same prefix after verification must not pay for the next да");
  assert.equal(hear("да да ещё"), 3);
  assert.equal(cursor.cursor, 1);
});

test("never bridge an unspoken word or fold Kazakh consonants", () => {
  for (const [page, phrase] of [
    ["Қоңыр қаз ұшты", "қоныр қаз ұшты"],
    ["Длинная дорога домой", "длин дорога домой"],
    ["A little red hen", "a red hen"],
    ["Села на землю птица", "села землю птица"],
  ]) {
    const { hear, cursor } = reader(page);
    assert.equal(hear(phrase, true), 0);
    assert.equal(cursor.cursor, 0);
  }
});

test("an exact voiced pair permits faster timing only until a revision, expiry or pause", () => {
  const { hear, live, at, cursor } = reader("Солнце светит ярко над лесом");
  assert.equal(hear("солнце", false, false), 0);
  assert.equal(hear("солнце светит"), 2);
  assert.equal(live.fluent(at()), true);
  assert.equal(live.target(at() + 0.5), 0);
  assert.equal(live.fluent(at() + 1.3), false);
  assert.equal(hear("солнце садится"), 0);
  assert.equal(live.fluent(at()), false);
  live.observe(cursor, "солнце светит", true, 0.1, true);
  assert.equal(live.target(at()), 0);
  assert.equal(hear("солнце светит", true), 2);
  assert.equal(live.fluent(at()), false);
  assert.equal(hear("ярко над лесом"), 3);
  live.cancel();
  assert.equal(live.target(at()), 0);
  assert.equal(live.fluent(at()), false);
});

test("after an incorrect endpoint, rejoin only behind two distinct verified words", () => {
  const { hear, cursor } = reader("Мама мыла раму рано утром");
  assert.equal(hear("рама", true), 0);
  assert.equal(hear("раму рано"), 0);
  cursor.confirm("мама мыла");
  assert.equal(hear("мама мыла мама мыла раму"), 0);
  assert.equal(hear("мама мыла раму"), 3);
  assert.equal(cursor.cursor, 2);
});

test("a slow verifier can support an exact rejoin, but a missing or repeated anchor cannot", () => {
  const { live, cursor } = reader("Мышка открыла дверь тихонько утром");
  live.observe(cursor, "мыши открыла дверь тихонько", false, 1, true, 1);
  assert.equal(live.target(1), 0);
  live.observe(cursor, "мыши открыла дверь тихонько", false, 1.1, true, 3);
  assert.equal(live.target(1.1), 4);
  live.observe(cursor, "мыши открыла дверь открыла дверь тихонько", false, 1.2, true, 3);
  assert.equal(live.target(1.2), 0);
  assert.equal(cursor.cursor, 0);
});

test("a missing short Russian preposition holds the next acoustic step until fresh evidence", () => {
  const { live, hear, at } = reader("Воротился старик ко старухе домой");
  hear("воротился старик старухи");
  assert.equal(live.limit(at()), 3);
  assert.equal(live.limit(at() + 0.5), Infinity);
  hear("воротился старик ко старухе");
  assert.equal(live.limit(at()), Infinity);
});

test("a long exact live phrase can catch up one step at a time without finishing or scoring", () => {
  const { hear, cursor } = reader("Летом дети пошли гулять после обеда");
  assert.equal(hear("летом дети пошли гулять после обеда"), 5);
  assert.equal(cursor.cursor, 0);
});

test("Kazakh live hints rejoin exact fragments, independent of verification", () => {
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(["Достарының", "көмегімен", "үйіне", "оралды"], 0, "kk");
  const f = new StreamFocus();
  f.reset(0);
  f.observe(cursor, "достары нын", false, 0.8, true);
  assert.equal(f.target(0.8), 0);
  f.observe(cursor, "достары ның көмегі мен", false, 1.2, true);
  assert.equal(f.target(1.2), 2);
  assert.equal(cursor.cursor, 0);
  cursor.confirm("достарының");
  f.observe(cursor, "достары ның көмегі мен үйіне", false, 1.4, true);
  assert.equal(f.target(1.4), 3);
  assert.equal(cursor.cursor, 1);
});

test("a Kazakh hint with a fused conjunction needs two more literal neighbours and cannot score", () => {
  const { cursor, hear } = reader("Бір тұлпар мен жол білетін достарға кездесті");
  assert.equal(hear("бір тұлпармен"), 0);
  assert.equal(hear("бір тұлпармен жол"), 0);
  assert.equal(hear("бір тұлпармен жол бiлетін"), 0);
  assert.equal(hear("бір тұлпармен жол білетін"), 5);
  assert.equal(cursor.cursor, 0);
});

test("a fresh Kazakh stream may recover at the verified word using a unique triple, never ahead of it", () => {
  const { cursor, hear } = reader("Ол бүгін үйіне ерте қайтып кетті ғой");
  cursor.confirm("Ол бүгін");
  assert.equal(hear("ерте қайтып кетті"), 0);
  assert.equal(hear("үйіне ерте"), 0);
  assert.equal(hear("үйіне ерте қайтып", false, false), 0);
  assert.equal(hear("үйіне ерте қайтып үйіне ерте қайтып"), 0);
  assert.equal(hear("үйіне ерте қайтып"), 5);
  assert.equal(cursor.cursor, 2);
  const twice = reader("Ол бүгін үйіне ерте қайтып кетті үйіне ерте қайтып кетті");
  twice.cursor.confirm("Ол бүгін");
  assert.equal(twice.hear("үйіне ерте қайтып"), 0);
});
