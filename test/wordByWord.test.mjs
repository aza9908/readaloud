// Word-by-word reading (owner, 2026-12-20: «курсор застревает на 2-3 секунды»): every server answer holds
// one word. A word read correctly is credited by its own final result, with no following word; a word that
// failed twice is passed at the second attempt, and the word heard there, if it is the next one, is credited.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { VerifiedReadingCursor, UNKNOWN_WORD } from "../src/lib/verifiedReading.ts";

const rules = { ...VerifiedReadingCursor.rules };
afterEach(() => Object.assign(VerifiedReadingCursor.rules, rules));
const page = (text, language) => { const c = new VerifiedReadingCursor(); c.setPage(text.split(" "), 0, language); return c; };
const pages = {
  ru: ["Лиса пошла в лес за грибами.", ["лиса", "пошла", "в", "лес"]],
  kk: ["Бала мектепке барады және кітап оқиды.", ["бала", "мектепке", "барады", "және"]],
  en: ["The little fox ran into the forest.", ["the", "little", "fox", "ran"]],
};

for (const [language, [text, said]] of Object.entries(pages)) {
  test(`${language}: a lone word read correctly is credited by its own final, without the next word`, () => {
    const c = page(text, language);
    said.forEach((word, i) => {
      const result = c.confirm(word, true);
      assert.equal(result.matched, 1, `«${word}» credited alone`);
      assert.equal(c.cursor, i + 1);
    });
  });

  test(`${language}: the second failed attempt passes the word at once, never credited`, () => {
    const c = page(text, language);
    c.confirm(said[0], true);
    assert.equal(c.confirm("кот", true).advanced, 0, "first miss holds the word");
    const second = c.confirm("кот", true);
    assert.deepEqual(second.skipped, [1], "second miss passes it");
    assert.equal(second.matched, 0, "the passed word is not credited");
    assert.equal(c.cursor, 2);
  });
}

test("en: a word misheard once, then the next word said alone: the cursor follows the reader (enReadOn)", () => {
  const c = page("Nia loved to look up at the night sky.", "en");
  c.confirm("nia", true); c.confirm("loved", true);
  c.confirm("too", true);
  const on = c.confirm("look", true);
  assert.deepEqual(on.skipped, [2]);
  assert.equal(on.matched, 1, "«look» credited");
  assert.equal(c.confirm("up", true).matched, 1, "and the next word is not refused");
});

test("ru: the second miss heard the next word itself: it is credited, the cursor is not left behind (passOn)", () => {
  VerifiedReadingCursor.rules.readOn = 0;
  const c = page("Он увидел большого серого волка.", "ru");
  c.confirm("он", true);
  c.confirm("увидал", true);
  const pass = c.confirm("большого", true);
  assert.deepEqual(pass.skipped, [1]);
  assert.equal(pass.matched, 1);
  assert.equal(c.wordAt(c.cursor), "серого");
});

test("ru: a lone «и» written as nothing is passed at once, not credited (emptyTiny)", () => {
  const c = page("Дед и баба жили у моря.", "ru");
  c.confirm("дед", true);
  const empty = c.confirm("", true);
  assert.deepEqual(empty.skipped, [1]);
  assert.equal(empty.matched, 0);
  assert.equal(c.wordAt(c.cursor), "баба");
  assert.equal(page("Дед и баба", "ru").confirm(UNKNOWN_WORD, true).advanced, 0, "a long word is never passed this way");
});

test("en: two words in a row heard past the cursor: the cursor catches up, both credited, the gap not (wordRun)", () => {
  VerifiedReadingCursor.rules.enReadOn = 0; VerifiedReadingCursor.rules.passOn = 0;
  const c = page("At last at last he saw the water mount up near him.", "en");
  c.confirm("at", true);
  c.confirm("saw", true);
  const run = c.confirm("the", true);
  assert.equal(run.matched, 2);
  assert.deepEqual(run.skipped, [1, 2, 3, 4]);
  assert.equal(c.wordAt(c.cursor), "water");
});

test("kk: the word-by-word rules leave Kazakh pages exactly as before", () => {
  const run = () => {
    const c = page("Бала мектепке барады және кітап оқиды.", "kk");
    return ["бала", "кітап", "оқиды", "", "мектепке", "барады"].map(word => { const r = c.confirm(word, true); return [c.cursor, r.matched, r.skipped.join()]; });
  };
  const now = run();
  Object.assign(VerifiedReadingCursor.rules, { enReadOn: 0, emptyTiny: 0, passOn: 0, wordRun: 0 });
  assert.deepEqual(now, run());
});
