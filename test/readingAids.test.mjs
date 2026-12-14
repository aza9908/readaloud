// Reading aids from the philologist review (2026-12-09): syllables for young readers, the
// glossary bubble's data, narration stress and the per-band type size.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KaraokeText } from "../src/components/KaraokeText.tsx";
import { syllablePieces, prepareSyllables, separatorBefore, shownWithHyphens, MIN_SYLLABLES, MIN_LETTERS } from "../src/lib/syllableDisplay.ts";
import { glossaryFor, glossaryIndex, glossaryKey, glossarySpeech } from "../src/lib/glossary.ts";
import { narrationText, narrationStressOf, bookStressTable } from "../src/lib/narrationStress.ts";
import { BAND_TYPE_SIZE, readerTypeSize, saveReaderTypeSize, setSyllablesEnabled, syllablesEnabled, syllablesDefault, TYPE_MAX } from "../src/lib/readerSettings.ts";

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => data.set(key, String(value)) };
}

test("syllable pieces join back to exactly the token the cursor uses", async () => {
  assert.equal(await prepareSyllables("en"), true, "the English hyphenation patterns load");
  const cases = [["«Колобок,", "ru"], ["Жили-были", "ru"], ["бородавочников.", "ru"], ["бүркітші", "kk"], ["Қолтырауын!", "kk"], ["gingerbread", "en"], ["butterfly!”", "en"]];
  for (const [token, language] of cases) {
    const pieces = syllablePieces(token, language);
    assert.ok(pieces, token);
    assert.equal(pieces.join(""), token, token);
    assert.ok(pieces.length >= 2, token);
  }
  assert.deepEqual(syllablePieces("«Колобок,", "ru"), ["«Ко", "ло", "бок,"], "punctuation stays with the first and last syllable");
  assert.deepEqual(syllablePieces("Жили-были", "ru"), ["Жи", "ли-", "бы", "ли"], "the hyphen stays at the end of its syllable");
  assert.deepEqual(syllablePieces("корзинка.", "ru"), ["кор", "зин", "ка."]);
  assert.deepEqual(syllablePieces("бүркітші", "kk"), ["бүр", "кіт", "ші"]);
});

test("the owner's examples: при-бе-жа-ла, қа-лам-гер, but-ter-fly", async () => {
  await prepareSyllables("en");
  assert.equal(shownWithHyphens("прибежала", "ru"), "при-бе-жа-ла");
  assert.equal(shownWithHyphens("қаламгер", "kk"), "қа-лам-гер");
  assert.equal(shownWithHyphens("butterfly", "en"), "but-ter-fly");
  assert.equal(shownWithHyphens("«Колобок,", "ru"), "«Ко-ло-бок,");
  assert.equal(shownWithHyphens("Жили-были", "ru"), "Жи-ли-бы-ли", "no second hyphen after a real one");
  assert.deepEqual(["Жи", "ли-", "бы", "ли"].map((_, i, all) => separatorBefore(all, i)), [false, true, false, true]);
  // Seven letters is long even with two syllables; English splits by the en-US patterns.
  assert.equal(shownWithHyphens("старушка", "ru"), "ста-ру-шка");
  assert.equal(shownWithHyphens("солнце", "ru"), "солнце", "six letters, two syllables: whole");
  assert.equal(shownWithHyphens("бауырсақ", "kk"), "ба-уыр-сақ");
  assert.equal(shownWithHyphens("tortoise", "en"), "tor-toise", "two syllables, eight letters");
  assert.equal(shownWithHyphens("rhinoceros.", "en"), "rhi-noc-er-os.");
  assert.ok(MIN_SYLLABLES === 3 && MIN_LETTERS === 7);
});

test("short words, numbers and dashes are left whole", () => {
  for (const [token, language] of [["кот", "ru"], ["мама", "ru"], ["Мақта", "kk"], ["sunny", "en"], ["123", "ru"], ["—", "ru"], ["", "ru"]]) {
    assert.equal(syllablePieces(token, language), null, token || "empty");
  }
});

test("a printed hyphen is spaced visually, without adding text or a second cursor or playback target", async () => {
  await prepareSyllables("en");
  for (const [language, token, expected] of [
    ["ru", "Жили-были", "Жи-ли - бы-ли"],
    ["ru", "«Тесная-претесная!»", "«Тес-на-я - пре-тес-на-я!»"],
    ["ru", "кто-то", "кто - то"],
    ["kk", "ата‐анасы.", "а-та ‐ а-на-сы."],
    ["en", "butterfly‑garden", "but-ter-fly ‑ gar-den"],
  ]) {
    const render = syllables => renderToStaticMarkup(createElement(KaraokeText, {
      words: [token], guideLanguage: language, language, fontSizePx: 26, syllables,
      registerWordEl() {}, onWord() {}, onHoverWord() {}, spokenIndex: null,
    }));
    const html = render(true);
    assert.equal((html.match(/data-word-index=/g) || []).length, 1, token);
    assert.equal((html.match(/<button /g) || []).length, 1, token);
    assert.ok(html.includes(`aria-label="${token}"`), token);
    const body = html.match(/<button [^>]+>(.*?)<\/button>/s)[1];
    assert.equal(body.replace(/<[^>]*>/g, ""), token, "no inserted whitespace or synthetic hyphen in textContent");
    if (body.includes('class="syl"')) {
      assert.equal((body.match(/class="syl-unit"/g) || []).length, 2, token);
    }
    const visible = body.replace(/<span class="syl syl-sep"[^>]*>/g, "-")
      .replace(/<span class="word-hyphen">([-‐‑])<\/span>/gu, " $1 ").replace(/<[^>]*>/g, "");
    assert.equal(visible, expected, token);
    assert.doesNotMatch(render(false), /word-hyphen|syl-sep/, "plain reading mode keeps original typography");
  }
});

test("syllables are on by default for a 6–7 reader, off for older; a parent can switch them per child", () => {
  assert.equal(syllablesDefault(6), true);
  assert.equal(syllablesDefault(7), true);
  assert.equal(syllablesDefault(4), true, "an old 4-year-old profile reads as 6");
  assert.equal(syllablesDefault(8), false);
  assert.equal(syllablesDefault(13), false);
  const store = memory();
  assert.equal(syllablesEnabled(store, "p1", 7), true, "on by default at 7");
  assert.equal(syllablesEnabled(store, "p9", 9), false, "off by default at 9");
  setSyllablesEnabled(store, "p1", false);
  assert.equal(syllablesEnabled(store, "p1", 7), false);
  assert.equal(syllablesEnabled(store, "p2", 7), true, "per child");
  setSyllablesEnabled(store, "p9", true);
  assert.equal(syllablesEnabled(store, "p9", 9), true, "a parent can turn them on for an older child");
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
