// Reading aids from the philologist review (2026-12-09): whole words on the page, the glossary
// bubble's data, narration stress and the per-band type size.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KaraokeText } from "../src/components/KaraokeText.tsx";
import { glossaryFor, glossaryIndex, glossaryKey, glossarySpeech } from "../src/lib/glossary.ts";
import { narrationText, narrationStressOf, bookStressTable } from "../src/lib/narrationStress.ts";
import { BAND_TYPE_SIZE, readerTypeSize, saveReaderTypeSize, TYPE_MAX } from "../src/lib/readerSettings.ts";

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => data.set(key, String(value)) };
}

test("every word is shown whole, as printed: one target, no syllable pieces or spacing (owner, 2026-12-17)", () => {
  for (const [language, token] of [
    ["ru", "Жили-были"], ["ru", "«Колобок,"], ["ru", "прибежала"], ["ru", "кто-то"],
    ["kk", "қаламгер"], ["kk", "ата‐анасы."], ["en", "butterfly"], ["en", "gingerbread"],
  ]) {
    const html = renderToStaticMarkup(createElement(KaraokeText, {
      words: [token], guideLanguage: language, language, fontSizePx: 26,
      registerWordEl() {}, onWord() {}, onHoverWord() {}, spokenIndex: null,
    }));
    assert.equal((html.match(/data-word-index=/g) || []).length, 1, token);
    assert.equal((html.match(/<button /g) || []).length, 1, token);
    const body = html.match(/<button [^>]+>(.*?)<\/button>/s)[1];
    assert.equal(body, token, token);
    assert.doesNotMatch(html, /syl|word-hyphen/, token);
  }
});

test("young bands read in bigger type; the child's choice is kept per band", () => {
  const store = memory({ "bookser.type.p1": "18" });
  assert.equal(readerTypeSize(store, "p1", "6-7"), BAND_TYPE_SIZE["6-7"]);
  assert.ok(BAND_TYPE_SIZE["6-7"] > BAND_TYPE_SIZE["8-9"]);
  assert.equal(readerTypeSize(store, "p1", "12-14"), 18, "the old single setting still counts for older bands");
  assert.equal(saveReaderTypeSize(store, "p1", "6-7", 50), TYPE_MAX);
  assert.equal(readerTypeSize(store, "p1", "6-7"), TYPE_MAX);
  assert.equal(readerTypeSize(store, "p1", "8-9"), 18, "a 6-7 choice does not spill into 8-9");
  assert.equal(readerTypeSize(undefined, "p1", "6-7"), BAND_TYPE_SIZE["6-7"]);
  // A size saved for a band that no longer exists still counts (2026-12-11).
  const before = memory({ "bookser.type.p2.4-5": "32", "bookser.type.p2.10-12": "22" });
  assert.equal(readerTypeSize(before, "p2", "6-7"), 32);
  assert.equal(readerTypeSize(before, "p2", "10-11"), 22);
  assert.equal(readerTypeSize(before, "p2", "12-14"), 22);
});

test("a book's glossary is found for the built-in copy and for a family's installed starter", () => {
  const library = glossaryFor({ id: "bookser-library-pd-turgenev-vorobey-ru", title: "Воробей", language: "ru", isCustom: false });
  assert.ok(library.some(entry => entry.word === "благоговея"));
  const installed = glossaryFor({ id: "abc", title: "Колобок", language: "ru", isCustom: true, starterTag: "starter-v1" });
  assert.ok(installed.some(entry => entry.word === "амбар"));
  assert.deepEqual(glossaryFor({ id: "abc", title: "Колобок", language: "ru", isCustom: true }), [], "a family's own upload is not a starter");
  const index = glossaryIndex(library);
  assert.equal(index.get(glossaryKey("благоговел."))?.word, "благоговея", "forms of the word find the entry");
  assert.equal(index.get(glossaryKey("«Аллеи,»"))?.word, "аллея");
});

test("Shyraq reads the word, its meaning and the synonyms", () => {
  const entry = { word: "аллея", meaning: "Дорожка, по краям которой ровно растут деревья.", synonyms: ["дорожка", "бульвар"] };
  assert.equal(glossarySpeech("аллеи,", entry, "ru"), "аллеи. Это значит: Дорожка, по краям которой ровно растут деревья. Похожие слова: дорожка, бульвар.");
  assert.match(glossarySpeech("hut", { word: "hut", meaning: "A small house.", synonyms: [] }, "en"), /^hut\. It means: A small house\.$/);
});

test("narration stress: marks only for the voice, homographs as the book reads them", () => {
  const plain = "Уже стемнело, и до дома было далеко.";
  const spoken = narrationText(plain, "ru");
  assert.equal(spoken.replace(/́/gu, ""), plain, "only stress marks are added");
  assert.match(spoken, /Уже́/u);
  assert.match(spoken, /до́ма/u);
  assert.equal(narrationText("Трезор", "ru"), "Трезо́р", "names");
  assert.equal(narrationText("Жили-были", "ru"), "Жи́ли-бы́ли", "hyphenated dictionary words");
  assert.equal(narrationText("ёлка", "ru"), "ёлка", "ё carries its own stress");
  const own = bookStressTable({ "реки": "реки́" });
  assert.equal(narrationText("у реки", "ru", own), "у реки́", "the book decides a homograph");
  assert.equal(narrationStressOf("реки"), -1, "without the book the voice decides");
  assert.equal(narrationText("Мақта қыз", "kk"), "Мақта қыз", "Kazakh goes as written");
  assert.equal(narrationText("The Wind and the Sun", "en"), "The Wind and the Sun");
});
