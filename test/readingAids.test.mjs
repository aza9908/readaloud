// Reading aids from the philologist review (2026-12-09): whole words on the page, the glossary
// bubble's data, narration stress and the per-band type size.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KaraokeText } from "../src/components/KaraokeText.tsx";
import { glossaryFor, glossaryIndex, glossaryKey, glossarySpeech } from "../src/lib/glossary.ts";
import { localMeaning, lookupWord, meaningRequest, meaningFromReply } from "../src/lib/wordMeaning.ts";
import { shyraqChat } from "../server/shyraqChat.mjs";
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

test("every word can open a meaning without audio, not just underlined words", () => {
  for (const [language, first, other] of [
    ["ru", "«Медведь,»", "и"], ["kk", "Аю,", "және"], ["en", "Bear,", "and"],
  ]) {
    const html = renderToStaticMarkup(createElement(KaraokeText, {
      words: [first, "—", other], guideLanguage: language, language, fontSizePx: 26,
      registerWordEl() {}, onGloss() {}, spokenIndex: null, glossary: new Set([glossaryKey(first)]),
    }));
    assert.equal((html.match(/data-gloss=/g) || []).length, 2, language);
    assert.equal((html.match(/aria-haspopup="dialog"/g) || []).length, 2, language);
    assert.equal((html.match(/ word-gloss\b/g) || []).length, 1, language);
    for (const token of [first, other]) {
      assert.ok(localMeaning(lookupWord(token), language, new Map())?.meaning, token);
    }
  }
});

test("a book's own definition wins; shared entries and common words work offline in their language", () => {
  const source = { word: "медведь", meaning: "Так в этой сказке зовут героя.", synonyms: [] };
  assert.equal(localMeaning("Медведь", "ru", glossaryIndex([source])), source);
  assert.equal(localMeaning("аллеи", "ru", new Map())?.word, "аллея");
  assert.equal(localMeaning("аллеи", "kk", new Map()), undefined);
  for (const token of ["«Жи́ли-бы́ли!»", "лисичка‑сестричка,", "тесная-претесная."]) {
    assert.ok(localMeaning(lookupWord(token), "ru", new Map())?.meaning, token);
  }
});

test("every word in the three built-in libraries has a local explanation or an eligible lookup", () => {
  const books = JSON.parse(readFileSync(new URL("../seed/books.full.json", import.meta.url), "utf8"));
  const languages = new Set();
  for (const book of books) {
    languages.add(book.language);
    const entries = glossaryIndex(glossaryFor({ ...book, id: "bookser-library-" + book.id, isCustom: false }));
    const vocabulary = new Set(book.pages.join(" ").split(/\s+/u).filter(token => /\p{L}/u.test(token)).map(lookupWord));
    for (const word of vocabulary) {
      const entry = localMeaning(word, book.language, entries);
      assert.ok(entry?.meaning.trim() || meaningRequest(word, book.language), book.id + " — " + word);
    }
  }
  assert.deepEqual([...languages].sort(), ["en", "kk", "ru"]);
});

test("a tap on an unfamiliar word asks Bookser only about that word in the book's language", async () => {
  for (const [language, word, instruction, meaning] of [
    ["ru", "орнитолог", "Russian", "Человек, который изучает птиц."],
    ["kk", "жанартау", "Kazakh", "Жер астынан ыстық лава атқылайтын тау."],
    ["en", "archipelago", "English", "A group of islands."],
  ]) {
    const body = meaningRequest(word, language);
    assert.deepEqual(Object.keys(body).sort(), ["language", "question"]);
    assert.equal(body.language, language);
    assert.ok(body.question.includes("«" + word + "»"));
    const chat = shyraqChat({ apiKey: "fixture", fetcher: async (_url, init) => {
      const sent = JSON.parse(init.body);
      assert.ok(sent.systemInstruction.parts[0].text.includes(instruction));
      assert.ok(JSON.stringify(sent.contents).includes(word));
      assert.doesNotMatch(JSON.stringify(sent.contents), /family-id/);
      const text = JSON.stringify({ text: meaning, mood: "gentle" });
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
    } });
    const reply = await chat("family-id", body);
    assert.equal(meaningFromReply(word, language, reply)?.meaning, meaning);
  }
});

test("reject private fragments, scripted handoffs, and conversational replies in the word bubble", () => {
  for (const token of ["whole page", "5551234", "a@b.co", "https://example.com", "a".repeat(65), ""]) {
    assert.equal(meaningRequest(token, "en"), null);
  }
  assert.ok(meaningRequest("don't", "en"));
  assert.ok(meaningRequest("ата‑анасы", "kk"));
  for (const reply of [{}, { answer: "Would you like to read?" }, { answer: "Группа островов." },
    { scripted: true, answer: "Talk to a grown-up." }]) {
    assert.equal(meaningFromReply("archipelago", "en", reply), undefined);
  }
  const answer = "Good question! A group of islands. Want to play?";
  assert.equal(meaningFromReply("archipelago", "en", { answer })?.meaning, "A group of islands.");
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
