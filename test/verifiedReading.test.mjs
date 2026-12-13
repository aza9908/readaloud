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
