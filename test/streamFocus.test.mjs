import assert from "node:assert/strict";
import { test } from "node:test";
import { StreamFocus } from "../src/lib/streamFocus.ts";
import { PhraseAgreement } from "../src/lib/phraseAgreement.ts";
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

test("on reconnect, RU and EN hints need a unique voiced triple starting at the confirmed word", () => {
  for (const [lang, page] of [
    ["ru", "Лиса тогда убежала вон прямо домой"],
    ["en", "The fox quickly ran back home"],
  ]) {
    const words = page.split(" ");
    const { cursor, hear } = reader(page);
    cursor.setPage(words, 0, lang);
    cursor.confirm(words.slice(0, 2).join(" "));
    const phrase = words.slice(2, 5).join(" ");
    assert.equal(hear(words.slice(3).join(" ")), 0);
    assert.equal(hear(phrase, false, false), 0);
    assert.equal(hear(phrase), 5);
    assert.equal(cursor.cursor, 2);
  }
});

test("independent hints can settle a disputed name only with a unique continuation and fresh audio", () => {
  const page = "Nia loved to look up at the night sky";
  const a = new PhraseAgreement(page.split(" "));
  const primary = "nee a love to look up".split(" ");
  const live = "nilo have to look up at";
  a.hint(live, 1.86);
  assert.equal(a.target(1.86), 0);
  a.primary(primary, 0, 1.72);
  assert.equal(a.target(1.9), 5);
  assert.equal(a.target(2.45), 0);
  a.hint("nilo have to look down", 2.5);
  assert.equal(a.target(2.51), 0);
  a.reset();
  a.hint(live, 2.6);
  assert.equal(a.target(2.61), 0);
  for (const hint of ["to look up at", "nilo [unk] to look up at", "nee a love to look up at", live + " to look up"]) {
    const b = new PhraseAgreement(page.split(" "));
    b.primary(primary, 0, 1.72);
    b.hint(hint, 1.86);
    assert.equal(b.target(1.9), 0, hint);
  }
  const twice = new PhraseAgreement((page + " to look up").split(" "));
  twice.primary(primary, 0, 1.72);
  twice.hint(live, 1.86);
  assert.equal(twice.target(1.9), 0);
});

test("a timed Kazakh join requires growing matched audio and only changes the displayed position", () => {
  const words = "тұлпар мен жол білетін достарға кездеседі".split(" ");
  const c = new VerifiedReadingCursor();
  c.setPage(words, 0, "kk");
  const f = new ReadingFocus(c);
  f.setPage(words, "kk");
  for (const t of [.2,.55,.87,1.25]) f.nucleus({at:t+.05,peak:t,strength:18});
  f.tick(1.6);
  const tokens = ["тұлпармен","жол","білетін"];
  const audio = {starts:[.1,.45,.8],ends:[.39,.7,1.07],stableTail:0};
  f.heard(tokens, false, audio);
  assert.equal(f.motionTarget, 0);
  f.heard(tokens, false, audio);
  assert.equal(f.motionTarget, 0);
  f.heard([...tokens,"достарға"], false, {
    starts:[...audio.starts,1.15],ends:[...audio.ends,1.45],stableTail:0,
  });
  assert.equal(f.motionTarget, 4);
  assert.equal(c.cursor, 0);
  f.restart();
  assert.equal(f.motionTarget, 0);
});

test("a voice hint cannot extend a shared triple past a timed rejection or future evidence", () => {
  const page = "Look towards sun bright light this is green colour blue sky today";
  const words = page.split(" ");
  for (const rejected of ["[unk]", "black"]) {
    const tokens = ["look", "towards", "sun", rejected];
    const a = new PhraseAgreement(words);
    a.primary(tokens, 0, 1);
    assert.equal(a.limit(1), Infinity);
    a.hint(page, .99);
    assert.equal(a.limit(1), 3);
    assert.equal(a.limit(1.5), Infinity);
    assert.equal(a.target(.99), 0);
    assert.equal(a.target(1), 3);
    const c = new VerifiedReadingCursor();
    c.setPage(words, 0, "en");
    const f = new ReadingFocus(c);
    f.setPage(words, "en");
    for (let i = 1; i <= 100; i++) f.frame(-22, i%2 ? .1 : .2, .5, i/100);
    for (const at of [.28,.52,.73,.91]) f.nucleus({at,peak:at-.04,strength:18});
    f.tick(1);
    f.heard(tokens, false, {starts:[.08,.3,.55,.78],ends:[.25,.49,.72,.97]});
    f.streamHint(page, false, .99);
    assert.equal(f.motionTarget, 3);
    assert.equal(c.cursor, 0);
  }
});
