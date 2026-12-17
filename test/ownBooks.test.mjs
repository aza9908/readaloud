// «Мои книги»: FB2 import, the copy in three languages, the mode routes and the listening cap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fb2Text } from "../src/lib/fileImport.ts";
import { myBooksCopy } from "../src/lib/myBooksCopy.ts";
import { readModePath, isOwnBook } from "../src/lib/myBooks.ts";

test("FB2: title, paragraphs and verse of the story bodies; notes and pictures left out", () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?><FictionBook><description><title-info><book-title>Колобок &amp; друзья</book-title></title-info></description>
<body><title><p>Колобок</p></title><section><p>Жили-были <emphasis>старик</emphasis> со старухой.</p><poem><stanza><v>Я Колобок, Колобок!</v></stanza></poem></section></body>
<body name="notes"><section><p>Примечание переводчика.</p></section></body><binary id="c.jpg">AAAA</binary></FictionBook>`;
  const { text, title } = fb2Text(xml);
  assert.equal(title, "Колобок & друзья");
  assert.equal(text, "Колобок\n\nЖили-были старик со старухой.\n\nЯ Колобок, Колобок!");
});

test("every «Мои книги» line exists in Russian, Kazakh and English; no Cyrillic in English, no Russian left in Kazakh", () => {
  const keys = Object.keys(myBooksCopy.ru);
  for (const language of ["kk", "en"]) assert.deepEqual(Object.keys(myBooksCopy[language]).sort(), [...keys].sort(), language);
  const sample = value => typeof value === "function" ? value(3, 5) : value;
  for (const key of keys) {
    assert.doesNotMatch(sample(myBooksCopy.en[key]), /[\u0400-\u04ff]/u, "en." + key);
    if (key !== "shelf") assert.notEqual(sample(myBooksCopy.kk[key]), sample(myBooksCopy.ru[key]), "kk." + key);
  }
});

test("own books open the chooser; the modes have their own addresses", () => {
  assert.equal(readModePath("b1", "aloud", "p 1"), "/read/b1?profile=p%201");
  assert.equal(readModePath("b1", "listen", "p"), "/read/b1/listen?profile=p");
  assert.equal(readModePath("b1", "self", "p"), "/read/b1/self?profile=p");
  assert.equal(isOwnBook({ isCustom: true }), true);
  assert.equal(isOwnBook({ isCustom: true, starterTag: "starter" }), false, "an installed starter is a library book");
  assert.equal(isOwnBook({ isCustom: false }), false);
});
