// «Добавить и слушать»: the title nobody types and the beginning of a text too long for one book.
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstWords, titleFromText } from "../src/lib/quickAdd.ts";

test("the text's own heading is the title", () => {
  assert.equal(titleFromText("Ёжик и яблоко\n\nЖил в лесу маленький ёжик.", "Моя книга"), "Ёжик и яблоко");
  assert.equal(titleFromText("12\nТүлкі мен қаз.\nБір күні түлкі қазды көріпті.", "Менің кітабым"), "Түлкі мен қаз");
});
test("without a heading the first words are", () => {
  assert.equal(titleFromText("The little fox lives in a warm den.", "My book"), "The little fox lives in…");
  assert.equal(titleFromText("Кошка спит.", "Моя книга"), "Кошка спит");
  assert.equal(titleFromText(" 12 \n ...", "Моя книга"), "Моя книга");
  assert.ok(titleFromText("а".repeat(300), "x").length <= 41);
});
test("a long text is cut at a sentence, a short one is kept whole", () => {
  assert.deepEqual(firstWords("Раз два три.", 5), { text: "Раз два три.", cut: false });
  const long = firstWords("Кот пил молоко утром. ".repeat(100), 50);
  assert.equal(long.cut, true);
  assert.ok(long.text.endsWith("утром.") && long.text.split(/\s+/).length <= 50 && long.text.split(/\s+/).length >= 40);
});
