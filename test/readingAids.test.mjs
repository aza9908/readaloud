// Reading aids from the philologist review (2026-12-09): syllables for young readers, the
// glossary bubble's data, narration stress and the per-band type size.
import { test } from "node:test";
import assert from "node:assert/strict";
import { syllablePieces, showsSyllables, MIN_SYLLABLES } from "../src/lib/syllableDisplay.ts";
import { glossaryFor, glossaryIndex, glossaryKey, glossarySpeech } from "../src/lib/glossary.ts";
import { narrationText, narrationStressOf, bookStressTable } from "../src/lib/narrationStress.ts";
import { BAND_TYPE_SIZE, readerTypeSize, saveReaderTypeSize, setSyllablesEnabled, syllablesEnabled, TYPE_MAX } from "../src/lib/readerSettings.ts";

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => data.set(key, String(value)) };
}

test("syllable pieces join back to exactly the token the cursor uses", () => {
  const cases = [["«Колобок,", "ru"], ["Жили-были", "ru"], ["бородавочников.", "ru"], ["бүркітші", "kk"], ["Қолтырауын!", "kk"], ["gingerbread", "en"], ["butterfly!”", "en"]];
  for (const [token, language] of cases) {
    const pieces = syllablePieces(token, language);
    assert.ok(pieces, token);
    assert.equal(pieces.join(""), token, token);
    assert.ok(pieces.length >= MIN_SYLLABLES, token);
  }
  assert.deepEqual(syllablePieces("«Колобок,", "ru"), ["«Ко", "ло", "бок,"], "punctuation stays with the first and last syllable");
  assert.deepEqual(syllablePieces("Жили-были", "ru"), ["Жи", "ли-", "бы", "ли"], "the hyphen stays at the end of its syllable");
  assert.deepEqual(syllablePieces("корзинка.", "ru"), ["кор", "зин", "ка."]);
  assert.deepEqual(syllablePieces("бүркітші", "kk"), ["бүр", "кіт", "ші"]);
});

test("short words, numbers and dashes are left whole", () => {
  for (const [token, language] of [["кот", "ru"], ["мама", "ru"], ["Мақта", "kk"], ["sunny", "en"], ["123", "ru"], ["—", "ru"], ["", "ru"]]) {
    assert.equal(syllablePieces(token, language), null, token || "empty");
  }
});

test("syllables are for the 4-5 and 6-7 bands only, and a parent can turn them off", () => {
  assert.equal(showsSyllables("4-5"), true);
  assert.equal(showsSyllables("6-7"), true);
  assert.equal(showsSyllables("8-9"), false);
  assert.equal(showsSyllables(undefined), false);
  const store = memory();
  assert.equal(syllablesEnabled(store, "p1"), true, "on by default");
  setSyllablesEnabled(store, "p1", false);
  assert.equal(syllablesEnabled(store, "p1"), false);
  assert.equal(syllablesEnabled(store, "p2"), true, "per child");
});

test("young bands read in bigger type; the child's choice is kept per band", () => {
  const store = memory({ "bookser.type.p1": "18" });
  assert.equal(readerTypeSize(store, "p1", "4-5"), BAND_TYPE_SIZE["4-5"]);
  assert.ok(BAND_TYPE_SIZE["4-5"] > BAND_TYPE_SIZE["6-7"] && BAND_TYPE_SIZE["6-7"] > BAND_TYPE_SIZE["8-9"]);
  assert.equal(readerTypeSize(store, "p1", "10-12"), 18, "the old single setting still counts for older bands");
  assert.equal(saveReaderTypeSize(store, "p1", "4-5", 50), TYPE_MAX);
  assert.equal(readerTypeSize(store, "p1", "4-5"), TYPE_MAX);
  assert.equal(readerTypeSize(store, "p1", "6-7"), BAND_TYPE_SIZE["6-7"], "a 4-5 choice does not spill into 6-7");
  assert.equal(readerTypeSize(undefined, "p1", "6-7"), BAND_TYPE_SIZE["6-7"]);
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
