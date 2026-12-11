// «Своя сказка»: cleaning, language detection and page splitting per age band, on RU/KK/EN fixtures.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyChange, cleanTaleText, countWords, detectLanguage, joinPages, MAX_PAGES, PAGE_RULES, paginateForBand, prepareTale, splitSentences,
} from "../src/lib/talePrep.ts";
import { docxText } from "../src/lib/fileImport.ts";
import { taleProblem, titleSafe } from "../server/taleSafety.mjs";

// A page of a scanned Russian book: running head, page numbers, hyphenation, straight quotes, hyphens for dashes.
const RU_SCAN = `КОЛОБОК
Жили-были старик со старухой. Вот и просит старик: "Испеки мне, старая, колобок". Старуха по сусе-
кам помела, по коробу поскребла и набрала муки пригоршни две.
- 1 -
КОЛОБОК
Испекла колобок и положила на окошко студиться. Колобок полежал - полежал, да вдруг и покатился.
- Колобок, колобок, я тебя съем! - сказал заяц.
- Не ешь меня, косой зайчик! Я тебе песенку спою...
- 2 -
КОЛОБОК
Покатился колобок дальше , а навстречу ему волк.
Стр. 3`;

const KK_TEXT = `Ерте, ерте, ертеде бір шал мен кемпір өмір сүріпті. Олардың бір ақылды түлкісі болыпты.

Бір күні түлкі орманға барып, қырғауылды көріпті. "Сәлем, досым!" - депті түлкі. Қырғауыл ұшып кетіпті.

Түлкі үйіне қайтып келіп, шал мен кемпірге бәрін айтып беріпті. Олар күліп, түлкіге сүт беріпті.`;

const EN_TEXT = `Once upon a time there was a little red hen. She lived on a farm with a cat, a dog and a duck.

One day she found some grains of wheat. "Who will help me plant the wheat?" asked the little red hen. "Not I," said the cat. "Not I," said the dog -- and the duck just slept.

So she planted it herself. The wheat grew tall and golden in the summer sun.`;

test("language comes from the letters: Kazakh by its own letters, English by Latin", () => {
  assert.equal(detectLanguage(RU_SCAN), "ru");
  assert.equal(detectLanguage(KK_TEXT), "kk");
  assert.equal(detectLanguage(EN_TEXT), "en");
  assert.equal(detectLanguage("1234 — ..."), null);
  // One stray «і» does not make a Russian text Kazakh.
  assert.equal(detectLanguage("Жили-были дед да баба, и была у них курочка Ряба. Снесла курочка яичко, не простое, а золотое. Дед бил, бил, не разбил. Баба била, била, не разбила. Мышка бежала, хвостиком махнула, яичко упало и разбилось. Дед плачет, баба плачет, а курочка кудахчет: «Не плачь, дед, не плачь, баба, снесу я вам яичко нове, не золотое, а простое», і всё."), "ru");
});

test("cleaning a scan: page numbers, running heads, hyphenation, quotes, dashes, spaces", () => {
  const text = cleanTaleText(RU_SCAN, "ru");
  assert.ok(!/КОЛОБОК/.test(text), "the running head is gone");
  assert.ok(!/- \d -|Стр\. 3/.test(text), "page numbers are gone");
  assert.match(text, /по сусекам помела/, "a word broken over a line is whole again");
  assert.match(text, /«Испеки мне, старая, колобок»/, "straight quotes become «ёлочки»");
  assert.match(text, /полежал — полежал/, "a spaced hyphen becomes a dash");
  assert.match(text, /\n\n— Колобок, колобок, я тебя съем! — сказал заяц\./, "a line of speech starts its own paragraph with a dash");
  assert.match(text, /песенку спою…/, "three dots become an ellipsis");
  assert.match(text, /дальше, а навстречу/, "no space before a comma");
  assert.ok(!/ {2}/.test(text), "no double spaces");
});

test("cleaning per language: Kazakh keeps «ёлочки», English gets curly quotes and a closed dash", () => {
  const kk = cleanTaleText(KK_TEXT, "kk");
  assert.match(kk, /«Сәлем, досым!» — депті түлкі\./);
  assert.match(kk, /қырғауылды/, "Kazakh letters survive cleaning");
  const en = cleanTaleText(EN_TEXT, "en");
  assert.match(en, /“Who will help me plant the wheat\?” asked/);
  assert.match(en, /said the dog—and the duck/);
  assert.equal(cleanTaleText("It's Tom's hat.", "en"), "It’s Tom’s hat.");
  assert.equal(cleanTaleText("Он сказал: \"Мама сказала: \"Иди домой\"\".", "ru"), "Он сказал: «Мама сказала: „Иди домой“».");
});

test("a text without empty lines keeps its paragraphs; a soft-wrapped one is joined", () => {
  assert.equal(cleanTaleText("Жил-был кот.\nОн любил молоко.", "ru"), "Жил-был кот.\n\nОн любил молоко.");
  assert.equal(cleanTaleText("Жил-был кот, который\nлюбил молоко.\n\nКонец.", "ru"), "Жил-был кот, который любил молоко.\n\nКонец.");
});

test("speech and the author's words stay one sentence", () => {
  assert.deepEqual(splitSentences("— Кто ты? — спросил волк. Я колобок!"), ["— Кто ты? — спросил волк.", "Я колобок!"]);
  assert.deepEqual(splitSentences("“Not I,” said the cat. The dog slept."), ["“Not I,” said the cat.", "The dog slept."]);
});

for (const [language, raw] of [["ru", RU_SCAN], ["kk", KK_TEXT], ["en", EN_TEXT]]) {
  test(`pages follow the band rules (${language})`, () => {
    const text = cleanTaleText(raw, language);
    for (const band of ["6-7", "8-9", "10-11", "12-14"]) {
      const pages = paginateForBand(text, band);
      const rule = PAGE_RULES[band];
      assert.ok(pages.length >= 1);
      assert.equal(countWords(pages.join(" ")), countWords(text), `${band}: no word lost or doubled`);
      for (const page of pages) {
        const sentences = page.split(/\n\n/).flatMap(splitSentences).length;
        assert.ok(sentences <= rule.maxSentences + 1, `${band}: ${sentences} sentences on «${page}»`);
        assert.ok(countWords(page) <= rule.maxWords * 1.25, `${band}: ${countWords(page)} words on «${page}»`);
      }
    }
    // Younger readers get shorter pages.
    assert.ok(paginateForBand(text, "6-7").length > paginateForBand(text, "12-14").length);
  });
}

test("6-7 has at most four sentences a page, 8-9 four to six", () => {
  const text = "Кот спал. Пёс лаял. Утка плавала. Гусь гоготал. Корова мычала. Овца блеяла. Конь ржал. Петух пел.";
  const small = paginateForBand(text, "6-7");
  assert.ok(small.every(page => splitSentences(page).length <= 4));
  assert.ok(small.length >= 2);
  const middle = paginateForBand(text, "8-9");
  assert.ok(middle.every(page => { const n = splitSentences(page).length; return n >= 2 && n <= 6; }));
});

test("10-11 holds up to about 90 words a page, 12-14 up to about 110, and a run-on sentence is cut after commas", () => {
  const long = Array.from({ length: 60 }, (_, i) => `слово${i} и ещё${i},`).join(" ") + " конец.";
  const pages = paginateForBand(long, "10-11");
  assert.ok(pages.length >= 2);
  assert.ok(pages.every(page => countWords(page) <= 90 * 1.25));
  const teen = paginateForBand(long, "12-14");
  assert.ok(teen.every(page => countWords(page) <= 110 * 1.25));
  assert.ok(teen.length <= pages.length);
});

test("prepareTale computes the band from the text and keeps a chosen band", () => {
  const auto = prepareTale(KK_TEXT);
  assert.equal(auto.language, "kk");
  assert.ok(["6-7", "8-9", "10-11", "12-14"].includes(auto.autoBand));
  assert.equal(auto.band, auto.autoBand);
  const chosen = prepareTale(KK_TEXT, { band: "10-11" });
  assert.equal(chosen.band, "10-11");
  assert.equal(chosen.autoBand, auto.autoBand);
  assert.equal(joinPages(chosen.pages).replace(/\s+/g, " "), chosen.text.replace(/\s+/g, " "));
  assert.equal(MAX_PAGES, 120);
});

test("an accepted proofreading change edits the first page that has it", () => {
  const pages = ["Жил был кот.", "Кот любил малоко. Малоко было вкусное."];
  assert.deepEqual(applyChange(pages, { original: "любил малоко", corrected: "любил молоко" }), ["Жил был кот.", "Кот любил молоко. Малоко было вкусное."]);
  assert.equal(applyChange(pages, { original: "нет такого", corrected: "x" }), null);
  // Replacement text is literal, not a pattern.
  assert.deepEqual(applyChange(["a $ b"], { original: "$ b", corrected: "$& c" }), ["a $& c"]);
});

test("a Word document gives its paragraphs, tabs and line breaks", () => {
  const xml = `<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Колобок</w:t></w:r></w:p>`
    + `<w:p><w:r><w:t xml:space="preserve">Жили-были </w:t></w:r><w:r><w:t>старик &amp; старуха.</w:t></w:r><w:r><w:br/><w:t>Конец</w:t></w:r></w:p>`
    + `<w:p><w:r><w:del><w:t>удалено</w:t></w:del></w:r></w:p></w:body></w:document>`;
  assert.equal(docxText(xml), "Колобок\n\nЖили-были старик & старуха.\nКонец");
});

test("tale safety: folk tales pass, swearing and adult content do not", () => {
  assert.equal(taleProblem("Волк съел бабушку, а охотник убил волка. И я там был, мёд-пиво пил."), null);
  assert.equal(taleProblem("Түлкі қасқырды алдап кетті."), null);
  assert.equal(taleProblem("The wolf ate grandma and the woodcutter cut him open."), null);
  assert.equal(taleProblem("Кот сказал: блядь, опять дождь."), "profanity");
  assert.equal(taleProblem("They watched porn all night."), "unsafe");
  assert.equal(taleProblem("Он продавал кокаин."), "unsafe");
  assert.equal(titleSafe("Колобок"), true);
  assert.equal(titleSafe("Как убить соседа"), false);
});
