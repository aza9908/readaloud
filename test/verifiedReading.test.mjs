import assert from "node:assert/strict";
import { test } from "node:test";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";

function page(text) {
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(text.split(" "));
  return cursor;
}

test("a short word inserted only at the endpoint after two-window agreement earns no credit", () => {
  for (const [line, partial] of [
    ["он был дома один давно", "он дома один"],
    ["it was small and shiny", "it small and"],
    ["ол мен үшін келді ғой", "ол үшін келді"],
    ["up the tiny chair was just right", "up tiny chair"],
  ]) {
    const c = page(line);
    const first = c.confirm(partial, false, true);
    assert.equal(first.matched, 1);
    const end = c.confirm(line);
    assert.deepEqual(end.skipped, [1], line);
    assert.equal(end.matched + first.matched, c.length - 1);
    assert.ok(c.isPageComplete);
    c.seek(1);
    assert.equal(c.confirm(line.split(" ")[1]).matched, 1, "fresh speech can earn the word");
  }
});

test("an unconfirmed guess, ambiguous repeat or changed prefix still permits correction", () => {
  for (const [line, partial, stable] of [
    ["он был дома один давно", "он дома один", false],
    ["the tiny chair was ready", "tiny chair", true],
    ["it was small and shiny", "it small", true],
    ["it was very very cold", "it very very", true],
    ["it was small and small again", "it small and", true],
    ["он кот дома один", "он дома один", true],
    ["it was small and shiny", "it small and blue", true],
    ["он был дома один", "он дома 1", true],
  ]) {
    const c = page(line);
    const first = c.confirm(partial, false, stable);
    const end = c.confirm(line);
    assert.deepEqual(end.skipped, [], line);
    assert.equal(first.matched + end.matched, c.length, line);
  }
});

test("correction before the final or on a new attempt retains full credit", () => {
  for (const restart of [true, false]) {
    const c = page("it was small and shiny");
    c.confirm("it small and", false, true);
    if (restart) c.beginRecognition();
    const corrected = c.confirm(restart ? "was small and shiny" : "it was small and shiny", restart, true);
    assert.equal(corrected.matched, 4);
    assert.deepEqual(corrected.skipped, []);
    if (!restart) assert.equal(c.confirm("it was small and shiny").matched, 0);
  }
});

test("prepended reading context and already skipped particles are never debited twice", () => {
  const c = page("it was small and shiny");
  c.confirm("it");
  c.confirm("it small and", false, true);
  const corrected = c.confirm("it was small and shiny");
  assert.equal(corrected.matched, 4);
  assert.deepEqual(corrected.skipped, []);
  const ru = page("мы не умеем плавать");
  const first = ru.confirm("мы умеем плавать", false, true);
  assert.deepEqual(first.skipped, [1]);
  assert.equal(first.matched, 3);
  const final = ru.confirm("мы не умеем плавать");
  assert.deepEqual(final.skipped, []);
  assert.equal(final.matched, 0);
});

test("Kazakh fragments require all letters and never purchase the following word", () => {
  const c = new VerifiedReadingCursor();
  c.setPage(["Достарының", "көмегімен", "келіпті"], 0, "kk");
  for (const prefix of ["достары", "достары ны", "достары нын", "достары [unk] ның"]) {
    assert.equal(c.ahead(prefix), 0);
    assert.equal(c.confirm(prefix, false).advanced, 0);
  }
  assert.equal(c.confirm("дос тары ның көмегі мен").matched, 2);
  assert.equal(c.cursor, 2);
  c.setPage(["Егерде", "білсең"], 0, "kk");
  assert.equal(c.confirm("егер де").matched, 1);
  c.setPage(["Егер", "де", "білсең"], 0, "kk");
  assert.equal(c.confirm("егерде").matched, 0);
  c.setPage(["Қарлығаш", "үйге"], 0, "kk");
  assert.equal(c.confirm("карлығаш").matched, 0);
  assert.equal(c.confirm("қарлығаш").matched, 1);
  assert.equal(c.awaitingRetry, false);
});

test("after a disputed Kazakh word, only a confirmed neighbouring pair restores the line", () => {
  const c = new VerifiedReadingCursor();
  c.setPage(["бір", "тұлпар", "мен", "жол", "білетін", "достарға", "кездеседі"], 0, "kk");
  assert.equal(c.ahead("бір тұлпармен жол білетін"), 1);
  assert.equal(c.confirm("бір тұлпармен жол", false, true).advanced, 1);
  const stable = c.confirm("бір тұлпармен жол білетін", false, true);
  assert.deepEqual(stable.skipped, [1, 2]);
  assert.equal(stable.matched, 2);
  const final = c.confirm("бір тұлпар мен жол білетін достарға кездеседі");
  assert.equal(final.matched, 2, "an endpoint revision does not pay the old gap");
  assert.equal(c.isPageComplete, true);
  c.setPage(["Шығайбай", "деген", "сараң", "бай"], 0, "kk");
  assert.equal(c.confirm("шайбай деген сараң", false).advanced, 0);
  const r = c.confirm("шайбай деген сараң бай");
  assert.equal(r.matched, 3);
  assert.deepEqual(r.skipped, [0]);
});

test("a Kazakh retry requires fresh voice evidence and no credit is given for noise or failed tries", () => {
  const c = new VerifiedReadingCursor();
  c.setPage(["Ағаларының", "үйі"], 0, "kk");
  for (let i = 0; i < 3; i++) assert.equal(c.confirm("[unk]").advanced, 0);
  assert.equal(c.confirm("[unk]", true, false, { voicedUnknown: true }).advanced, 0);
  assert.equal(c.awaitingRetry, true);
  assert.equal(c.confirm("[unk]").advanced, 0);
  const r = c.confirm("[unk]", true, false, { voicedUnknown: true });
  assert.deepEqual(r.skipped, [0]);
  assert.equal(r.matched, 0);
  c.seek(0);
  assert.equal(c.confirm("ағалар ағаларының", true, false, { restarts: [1] }).matched, 1);
  assert.equal(c.cursor, 1);
});

test("Kazakh reading reacquires a unique three-word phrase across a lost boundary without awarding either missing word", () => {
  const c = new VerifiedReadingCursor();
  const start = ["Ер", "Төстік", "төмен", "түсіп", "бір", "тұлпар", "мен", "жол"];
  c.setPage(start, 0, "kk");
  assert.equal(c.confirm("Ер").matched, 1);
  assert.equal(c.ahead("түсіп бір тұлпар"), 1);
  assert.equal(c.confirm("түсіп бір", false, true).advanced, 0);
  assert.equal(c.confirm("түсіп бір тұлпар", false, false).advanced, 0);
  const taken = c.confirm("түсіп бір тұлпар", false, true);
  assert.deepEqual(taken.skipped, [1, 2]);
  assert.equal(taken.matched, 3);
  assert.equal(c.cursor, 6);
  const later = c.confirm("түсіп бір тұлпар мен жол");
  assert.equal(later.matched, 2);
  assert.deepEqual(later.skipped, []);
  assert.equal(c.cursor, start.length);

  c.setPage([...start, "түсіп", "бір", "тұлпар"], 0, "kk");
  c.confirm("Ер");
  assert.equal(c.confirm("түсіп бір тұлпар").advanced, 0, "repeated evidence");
  c.setPage(start, 1, "kk");
  assert.equal(c.confirm("түсіп бір тұлпар").advanced, 0, "no preceding speech");
  c.setPage(start, 0, "kk");
  c.confirm("Ер");
  assert.equal(c.confirm("түсі бір тұлпар").advanced, 0, "incomplete ending");
});
