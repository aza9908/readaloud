// Built-in books: licence, source, age band, page length and orthography.
// seed/books.full.json is the source of truth; see scripts/build-library.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { AGE_BANDS, bandForText } from "../src/lib/readingLevel.ts";
import { arrangeByAge } from "../src/lib/shelfAges.ts";
import { MIN_PAGES_BY_BAND } from "../src/lib/coins.ts";
import { plainWord } from "../src/lib/trickyWords.ts";
import { RU_HOMOGRAPHS, bookStressTable, stressDecided, stressKey } from "../src/lib/narrationStress.ts";

const root = new URL("../", import.meta.url);
const books = JSON.parse(readFileSync(new URL("seed/books.full.json", root), "utf8"));
// Gemini (PR #86), FLUX.1 schnell (Apache-2.0), or a book with pictures from both.
const GENERATED_ILLUSTRATORS = new Set(["Bookser (сгенерировано ИИ)", "Bookser (сгенерировано ИИ, FLUX.1 schnell)", "Bookser (сгенерировано ИИ: Gemini, FLUX.1 schnell)"]);
const prompts = JSON.parse(readFileSync(new URL("seed/illustration-prompts.json", root), "utf8"));

const LICENSES = new Set(["CC0-1.0", "CC-BY-3.0", "CC-BY-4.0", "CC-BY-SA-4.0", "public-domain", "LicenseRef-Bookser-Original"]);
// Pages a child reads at once: sentences per page for the young bands, words for all.
const MAX_SENTENCES = { "6-7": 4, "8-9": 6, "10-11": 10, "12-14": 12 };
const MAX_WORDS = { "6-7": 40, "8-9": 70, "10-11": 90, "12-14": 120 };
// A page is never a stub next to the others: at least this many words for the band.
const MIN_WORDS = { "6-7": 3, "8-9": 7, "10-11": 12, "12-14": 15 };

const UPPER = "[«“\"(]?[A-ZА-ЯЁӘҒҚҢӨҰҮҺІ0-9]";
// A sentence ends at . ! ? … outside quotation marks, before a capital letter or an opening quote.
function sentences(text) {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const out = [];
  let current = [], depth = 0;
  tokens.forEach((token, i) => {
    current.push(token);
    depth += (token.match(/[«“]/g) ?? []).length - (token.match(/[»”]/g) ?? []).length;
    const next = tokens[i + 1];
    if (depth <= 0 && /[.!?…][»”"]?$/u.test(token) && (!next || new RegExp("^" + UPPER, "u").test(next))) {
      out.push(current.join(" ")); current = []; depth = 0;
    }
  });
  if (current.length) out.push(current.join(" "));
  return out;
}
const words = text => text.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
const label = book => `${book.language} «${book.title}»`;

test("the files the app imports are generated from seed/books.full.json", () => {
  execFileSync(process.execPath, [new URL("scripts/build-library.mjs", root).pathname, "--check"], { stdio: "pipe" });
});

test("every seed book has an id, a band, pages and the same text in text and pages", () => {
  assert.ok(books.length >= 45, `${books.length} books, the shelf needs at least 45`);
  assert.equal(new Set(books.map(b => b.id)).size, books.length, "ids are unique");
  for (const book of books) {
    assert.ok(["starter", "library"].includes(book.collection), label(book));
    assert.ok(AGE_BANDS.includes(book.band), label(book) + " has a band");
    assert.ok(Array.isArray(book.pages) && book.pages.length > 0, label(book));
    assert.equal(book.text.replace(/\s+/g, " ").trim(), book.pages.join(" ").replace(/\s+/g, " ").trim(), label(book) + " text = pages");
  }
});

test("at least fifteen books per language, ten of them on the library shelf, four or more in every band", () => {
  // Owner, 2026-12-11: bands 6-7, 8-9, 10-11, 12-14, at least four books per language in each.
  assert.deepEqual(AGE_BANDS, ["6-7", "8-9", "10-11", "12-14"]);
  for (const language of ["ru", "kk", "en"]) {
    const shelf = books.filter(b => b.collection === "library" && b.language === language);
    assert.ok(shelf.length >= 10, `${language}: ${shelf.length} library books`);
    const all = books.filter(b => b.language === language);
    assert.ok(all.length >= 15, `${language}: ${all.length} books`);
    for (const band of AGE_BANDS) {
      const count = all.filter(b => b.band === band).length;
      assert.ok(count >= 4, `${language} has ${count} books for ${band}, needs 4`);
    }
  }
});

// Kazakh packs suffixes into one word (бермегендіктен), so the same story has about a quarter fewer words.
const TEEN_AVERAGE = { ru: 1000, en: 1000, kk: 750 };
test("12-14 books are long, rich texts: about a thousand words on average and none under five hundred", () => {
  for (const language of ["ru", "kk", "en"]) {
    const teen = books.filter(b => b.language === language && b.band === "12-14");
    const counts = teen.map(b => words(b.pages.join(" ")));
    for (const [i, n] of counts.entries()) assert.ok(n >= 500, `${label(teen[i])}: ${n} words for 12-14`);
    assert.ok(counts.reduce((a, b) => a + b, 0) / counts.length >= TEEN_AVERAGE[language], `${language} 12-14 average ${counts}`);
  }
});

test("licence, source and attribution are recorded for every book", () => {
  for (const book of books) {
    const s = book.source;
    assert.ok(s, label(book));
    assert.ok(LICENSES.has(s.license), `${label(book)}: licence ${s.license}`);
    assert.doesNotMatch(s.license, /NC|ND/, label(book));
    assert.ok(s.attribution?.length > 20, label(book) + " attribution");
    assert.ok(s.author, label(book) + " author");
    if (s.license === "LicenseRef-Bookser-Original") {
      // The team's own text: the starter retellings, and on the shelf only retellings of folk tales or
      // of a public-domain author's story whose original we could not fetch (basis "classic", the
      // plot is public domain, the wording is ours), each saying so in its attribution.
      if (book.collection === "library") {
        // basis "original": a tale of our own, plot and text ours («Огонёк и мальчик» about the mascot Shyraq).
        assert.ok(["folk-tale", "classic", "original"].includes(s.basis), label(book) + ": a library book of our own is a retelling of a folk tale or a public-domain story, or an original tale");
        if (s.basis === "classic") assert.ok(s.basedOn?.length > 10, label(book) + ": names the public-domain story it retells");
        assert.match(s.attribution, /^Bookser original/u, label(book) + " says it is our own text");
        if (s.basis !== "original") assert.match(s.attribution, /по мотивам|желісі бойынша|based on the/u, label(book) + " names the folk tale it is based on");
        // No third-party art: either the generated BookJacket cover or our own generated pictures.
        if (book.images) assert.ok(GENERATED_ILLUSTRATORS.has(s.illustrator), label(book) + ": only our own generated pictures");
      } else {
        assert.equal(book.collection, "starter", label(book) + ": only the team's own retellings");
      }
      continue;
    }
    assert.match(s.url, /^https:\/\//, label(book) + " source URL");
    assert.match(s.retrieved, /^\d{4}-\d{2}-\d{2}$/, label(book) + " retrieval date");
    if (s.license.startsWith("CC-")) {
      assert.match(s.licenseUrl, /^https:\/\/creativecommons\.org\/licenses\//, label(book));
      assert.ok(s.illustrator, label(book) + " illustrator");
      assert.ok(s.attribution.includes(s.author), label(book) + " attribution names the author");
      assert.ok(s.attribution.includes(s.illustrator), label(book) + " attribution names the illustrator");
    }
    if (s.adapted) assert.match(s.attribution, /адаптир|Адаптир|Adapted|adapted|modernised|Paginated|орфография осовременена|Перевод на казахский/u, label(book) + " says it was adapted");
  }
});

// Pictures are either the book's own CC BY artwork or drawn for Bookser by a Gemini image model from
// seed/illustration-prompts.json (scripts/art/illustrate.mjs). The same tale in RU/KK/EN shares one set.

test("illustrations are openly licensed or our own generated art, and exist as small WebP", () => {
  for (const book of books.filter(b => b.images)) {
    const generated = GENERATED_ILLUSTRATORS.has(book.source.illustrator);
    if (generated) {
      assert.ok(book.source.attribution.includes(`Иллюстрации: ${book.source.illustrator}.`), label(book) + " credits the generated pictures");
      const plan = prompts.books[book.id];
      assert.ok(plan, label(book) + " has its prompts in seed/illustration-prompts.json");
      for (const key of [book.images.cover, ...book.images.pages].filter(Boolean)) {
        assert.ok(key.startsWith(plan.set + "-"), `${label(book)}: ${key} belongs to its own set ${plan.set}`);
      }
    } else {
      assert.match(book.source.license, /^CC-BY/, label(book));
    }
    assert.equal(book.images.pages.length, book.pages.length, label(book) + " one picture slot per page");
    for (const key of [book.images.cover, ...book.images.pages].filter(Boolean)) {
      const file = new URL(`src/assets/library/${key}.webp`, root);
      assert.ok(existsSync(file), key);
      const bytes = readFileSync(file);
      assert.equal(bytes.toString("ascii", 8, 12), "WEBP", key);
      assert.ok(bytes.length <= 64 * 1024, `${key}: ${bytes.length} bytes, keep each picture under 60 KB`);
    }
  }
});

test("every shelf book has its own cover and a picture on every page", () => {
  // Sets listed as pending are still being drawn (prompts file, pending.reason): their books keep the
  // title-pattern BookJacket cover for missing pictures. Every other shelf book is fully illustrated.
  const pending = new Set(prompts.pending?.sets ?? []);
  const covers = new Map();
  for (const book of books.filter(b => b.collection === "library")) {
    const plan = prompts.books[book.id];
    assert.ok(plan, label(book) + " has illustration prompts");
    // Never the title-pattern fallback on the shelf (owner, 2026-12-10): a drawn cover, a page picture
    // standing in for it while its cover is redrawn, or the painted catalogue cover (cover: false).
    // A set still waiting for its pictures (new books of 2026-12-11, owner: «pattern cover for now»)
    // keeps the title-pattern cover until the FLUX pipeline draws it.
    if (pending.has(plan.set)) continue;
    assert.ok(book.images?.cover || book.images?.pages.some(Boolean) || prompts.sets[plan.set].cover === false,
      label(book) + " shows a real picture on the shelf, not the pattern cover");
    assert.ok(book.images, label(book) + " is illustrated");
    assert.ok(book.images.pages.every(Boolean), label(book) + ": a picture on every page");
    const cover = book.images.cover;
    // A title with a painted catalogue cover (Сказка о рыбаке и рыбке) keeps it, see storyArt.ts.
    if (!cover) { assert.equal(prompts.sets[plan.set].cover, false, label(book) + " has a cover"); continue; }
    if (covers.has(cover)) assert.equal(covers.get(cover), plan.set, `${cover} is shared only by the same tale in another language`);
    covers.set(cover, plan.set);
  }
  for (const set of pending) assert.ok(prompts.sets[set], `pending set ${set} exists`);
});

test("the band agrees with the text, or the book explains why its content belongs one band away", () => {
  for (const book of books) {
    const computed = bandForText(book.pages.join(" "), book.language);
    if (computed === book.band) continue;
    assert.ok(book.bandNote?.length > 30, `${label(book)}: ${book.band}, text says ${computed}, no bandNote`);
    assert.equal(Math.abs(AGE_BANDS.indexOf(computed) - AGE_BANDS.indexOf(book.band)), 1, label(book) + " at most one band away");
  }
});

test("pages fit the band: sentences per page and words per page", () => {
  for (const book of books) for (const [i, page] of book.pages.entries()) {
    const where = `${label(book)} p.${i + 1}`;
    assert.ok(sentences(page).length <= MAX_SENTENCES[book.band], `${where}: ${sentences(page).length} sentences for ${book.band}`);
    assert.ok(words(page) <= MAX_WORDS[book.band], `${where}: ${words(page)} words for ${book.band}`);
  }
});

test("orthography and typography", () => {
  for (const book of books) for (const [i, page] of [book.title, ...book.pages].entries()) {
    const where = `${label(book)} ${i ? "p." + i : "title"}`;
    assert.doesNotMatch(page, / {2}|\t|^\s|\s$/u, where + ": stray spaces");
    assert.doesNotMatch(page, /\.\.\./u, where + ": use … instead of three dots");
    assert.doesNotMatch(page, /(?:^|\s)[—–-](?=\s|$)/u, where + ": no standalone dash, the reader would stop on it");
    if (i) assert.match(page, /[.!?…][»”"']?$/u, where + ": a page ends a sentence");
    // Words never mix Latin and Cyrillic letters (a Latin "e" or "i" inside a Cyrillic word).
    for (const word of page.match(/[\p{L}]+/gu) ?? []) {
      assert.ok(!(/[A-Za-z]/.test(word) && /[Ѐ-ӿ]/.test(word)), `${where}: mixed script in «${word}»`);
    }
    if (book.language === "en") {
      assert.doesNotMatch(page, /[Ѐ-ӿ«»"]/u, where + ": English uses “ ” and no Cyrillic");
      assert.equal((page.match(/“/g) ?? []).length, (page.match(/”/g) ?? []).length, where + ": balanced quotes");
    } else {
      assert.doesNotMatch(page, /["“”„]/u, where + ": Russian and Kazakh use « »");
      assert.equal((page.match(/«/g) ?? []).length, (page.match(/»/g) ?? []).length, where + ": balanced « »");
      assert.doesNotMatch(page, book.language === "ru" ? /[ѣѳѵіїѢѲѴІЇ]/u : /[ѣѳѵѢѲѴ]/u, where + ": no pre-1918 letters");
    }
    if (book.language === "ru") {
      // Common words that a children's text prints with ё.
      assert.doesNotMatch(page, /(?<![\p{L}])(?:еще|пришел|пошел|нашел|ушел|шел|идет|живет|все-таки|ее)(?![\p{L}])/iu, where + ": ё is missing");
      assert.doesNotMatch(page, /[әғқңөұүһ]/iu, where + ": Kazakh letters in Russian text");
    }
  }
  for (const book of books.filter(b => b.language === "kk")) {
    // Every Kazakh book uses Kazakh-specific letters; a book without them was typed with Russian letters.
    assert.match(book.pages.join(" "), /[әғқңөұүһі]/iu, label(book));
    // «и» and «у» are fine in Kazakh, but «ё», «щ», «ъ», «э» only appear in Russian loanwords.
    assert.doesNotMatch(book.pages.join(" "), /[ёщъ]/iu, label(book) + ": Russian letters");
  }
});

test("a reader sees their own band first, neighbouring bands labelled on their own shelf, and 12-14 never by default at 6-7", () => {
  const shelf = AGE_BANDS.flatMap(band => [{ band, pinned: false, id: band + "a" }, { band, pinned: false, id: band + "b" }]);
  const young = arrangeByAge(shelf, 6, false);
  assert.deepEqual([...new Set(young.own.map(e => e.band))], ["6-7"]);
  assert.deepEqual(young.others.map(e => e.band), ["8-9", "8-9"]);
  assert.equal(young.hidden, 4);
  assert.ok(!young.others.some(e => e.band === "12-14"));
  const all = arrangeByAge(shelf, 6, true);
  assert.deepEqual(all.others.map(e => e.band), ["8-9", "8-9", "10-11", "10-11", "12-14", "12-14"]);
  // An old profile of four years reads as a six-year-old.
  assert.deepEqual(arrangeByAge(shelf, 4, false).own.map(e => e.band), ["6-7", "6-7"]);
  // A nine-year-old sees the neighbours 6-7 and 10-11, not the 12-14 classics.
  const nine = arrangeByAge(shelf, 9, false);
  assert.deepEqual([...new Set(nine.others.map(e => e.band))], ["6-7", "10-11"]);
  const older = arrangeByAge(shelf, 11, false);
  assert.deepEqual([...new Set(older.own.map(e => e.band))], ["10-11"]);
  assert.deepEqual([...new Set(older.others.map(e => e.band))], ["8-9", "12-14"]);
  const teen = arrangeByAge(shelf, 13, false);
  assert.deepEqual([...new Set(teen.own.map(e => e.band))], ["12-14"]);
  assert.deepEqual([...new Set(teen.others.map(e => e.band))], ["10-11"]);
  // A started book or the family's own upload stays on the reader's shelf whatever its band.
  const pinned = arrangeByAge([...shelf, { band: "12-14", pinned: true, id: "mine" }], 6, false);
  assert.ok(pinned.own.some(e => e.id === "mine"));
  // No books for this age in the language: the closest band takes the reader's shelf.
  const gap = arrangeByAge(shelf.filter(e => e.band !== "8-9"), 9, false);
  assert.deepEqual([...new Set(gap.own.map(e => e.band))].sort(), ["10-11", "6-7"]);
});

// Philologist review, 2026-12-09: books of one band are comparable (a 12-14 classic is not four
// pages next to an eleven-page picture book), pages hold about the same amount of text or follow
// the scenes, and 8-9, 10-11 and 12-14 books explain the words a child may not know.
test("every book has the minimum number of pages for its band", () => {
  for (const book of books) {
    assert.ok(book.pages.length >= MIN_PAGES_BY_BAND[book.band], `${label(book)}: ${book.pages.length} pages, ${book.band} needs ${MIN_PAGES_BY_BAND[book.band]}`);
  }
});

test("pages of a book are roughly even: none is a stub or a wall next to the median page", () => {
  for (const book of books) {
    const counts = book.pages.map(words);
    const median = [...counts].sort((a, b) => a - b)[Math.floor(counts.length / 2)];
    counts.forEach((n, i) => {
      const where = `${label(book)} p.${i + 1}: ${n} words, median ${median}`;
      assert.ok(n >= MIN_WORDS[book.band], where + `, a ${book.band} page needs ${MIN_WORDS[book.band]}`);
      assert.ok(n >= median / 4, where + ": too short next to the others");
      // Picture-book pages may carry a longer closing line; +4 keeps one-line pages from flagging every page after them.
      assert.ok(n <= median * 3 + 4, where + ": too long next to the others, split it at a scene");
    });
  }
});

const GLOSSARY_REQUIRED = new Set(["8-9", "10-11", "12-14"]);
test("8-9, 10-11 and 12-14 books, and every folk retelling, have a glossary; every entry is in the text and well formed", () => {
  for (const book of books) {
    if (GLOSSARY_REQUIRED.has(book.band) || ["folk-tale", "classic"].includes(book.source.basis)) {
      assert.ok(book.glossary?.length >= (GLOSSARY_REQUIRED.has(book.band) ? 4 : 2), label(book) + " needs a glossary");
    }
    if (!book.glossary) continue;
    const text = new Set(book.pages.join(" ").split(/\s+/).map(plainWord));
    const seen = new Set();
    for (const entry of book.glossary) {
      const where = `${label(book)} «${entry.word}»`;
      assert.deepEqual(Object.keys(entry).filter(k => !["word", "forms", "meaning", "synonyms"].includes(k)), [], where + ": known fields only");
      const forms = [entry.word, ...(entry.forms ?? [])];
      assert.ok(forms.some(form => text.has(plainWord(form))), where + " appears in the book");
      for (const form of forms) {
        assert.ok(!seen.has(plainWord(form)), where + `: «${form}» is in two entries`);
        seen.add(plainWord(form));
      }
      assert.ok(entry.meaning.length >= 6 && entry.meaning.length <= 140, where + ": a meaning of one short sentence");
      assert.match(entry.meaning, /^\p{Lu}.*[.!?]$/u, where + ": the meaning is a sentence");
      assert.ok(Array.isArray(entry.synonyms) && entry.synonyms.length <= 2, where + ": at most two synonyms");
      for (const synonym of entry.synonyms) {
        assert.ok(synonym.trim() && synonym === synonym.trim(), where + ": empty synonym");
        assert.notEqual(plainWord(synonym), plainWord(entry.word), where + ": a synonym is another word");
      }
      // The meaning is written in the book's language.
      if (book.language === "en") assert.doesNotMatch(entry.meaning + entry.synonyms.join(""), /[Ѐ-ӿ]/u, where);
      else assert.match(entry.meaning, /[Ѐ-ӿ]/u, where);
      if (book.language === "kk") assert.doesNotMatch(entry.meaning, /[ёщъ]/iu, where + ": Russian letters in Kazakh");
      assert.doesNotMatch(entry.meaning, /(?:^|\s)[—–-](?=\s|$)/u, where + ": no standalone dash");
    }
  }
});

test("narration stress: every Russian homograph and every name in the library has a decided stress", () => {
  const homographs = new Set(RU_HOMOGRAPHS);
  for (const book of books.filter(b => b.language === "ru")) {
    const overrides = bookStressTable(book.stress);
    for (const [key, stressed] of Object.entries(book.stress ?? {})) {
      assert.equal(stressKey(stressed), key, `${label(book)}: override «${stressed}» spells «${key}»`);
      assert.ok(book.pages.join(" ").toLowerCase().includes(key), `${label(book)}: override «${key}» is used in the text`);
    }
    // In verse every line starts with a capital, so capitals mark names only in prose.
    const verse = book.form === "verse";
    let sentenceStart = true;
    for (const token of book.pages.join(" ").split(/\s+/)) {
      for (const part of token.replace(/^[^\p{L}]+|[^\p{L}-]+$/gu, "").split("-").filter(Boolean)) {
        if (homographs.has(stressKey(part))) assert.ok(stressDecided(part, overrides), `${label(book)}: homograph «${part}» needs a stress`);
        // A capitalised word inside a sentence is a name (verse lines start with capitals, so not in verse).
        if (!verse && !sentenceStart && /^\p{Lu}/u.test(part) && !/^[«(]/u.test(token)) {
          assert.ok(stressDecided(part, overrides), `${label(book)}: name «${part}» needs a stress`);
        }
      }
      sentenceStart = /[.!?…:][»"]?$/u.test(token);
    }
  }
});

// Content audit, 2026-12-10 (owner: «убери страшные картинки и сказки»): every book and every picture
// on the shelf was looked at for what could frighten a child. A new book or picture cannot ship
// without its own entry in seed/content-audit.json, so it is reviewed before a child sees it.
const audit = JSON.parse(readFileSync(new URL("seed/content-audit.json", root), "utf8"));
const DATE = /^\d{4}-\d{2}-\d{2}$/;

test("content audit: every book was reviewed and found calm for its band", () => {
  const ids = new Set(books.map(b => b.id));
  for (const book of books) {
    const entry = audit.books[book.id];
    assert.ok(entry, `${label(book)} (${book.id}) has no entry in seed/content-audit.json: review it for frightening content first`);
    assert.equal(entry.calm, true, label(book) + " is marked calm");
    assert.match(entry.reviewed, DATE, label(book) + " review date");
    assert.equal(entry.title, book.title, label(book) + ": the audit entry names the same title");
    assert.equal(entry.band, book.band, label(book) + ": reviewed for this band; a band change needs a new review");
    assert.ok(["keep", "rewritten", "pictures", "new"].includes(entry.decision), label(book) + " decision");
    assert.ok(entry.note?.length > 10, label(book) + " note");
  }
  for (const id of Object.keys(audit.books)) assert.ok(ids.has(id), `audit entry ${id} has no book: remove it`);
  for (const [id, entry] of Object.entries(audit.removed)) {
    assert.ok(!ids.has(id), `${id} was removed as frightening and must not come back without a new review`);
    assert.match(entry.removed, DATE, id);
    assert.ok(entry.reason?.length > 10, id + " reason");
  }
});

test("content audit: every shelf picture was reviewed, withdrawn pictures are neither shown nor shipped", () => {
  const calm = new Set(audit.pictures.calm);
  const withdrawn = new Set(Object.keys(audit.pictures.withdrawn));
  for (const key of calm) assert.ok(!withdrawn.has(key), key + " is both calm and withdrawn");
  for (const book of books.filter(b => b.images)) {
    for (const key of [book.images.cover, ...book.images.pages].filter(Boolean)) {
      assert.ok(calm.has(key), `${label(book)}: picture ${key} is not in the content audit`);
    }
  }
  // Every file in src/assets/library is bundled, so a withdrawn or unreviewed picture must not stay there.
  // The folder may be empty (and then absent from git): books without licensed art use the BookJacket cover.
  const folder = new URL("src/assets/library/", root);
  for (const file of existsSync(folder) ? readdirSync(folder) : []) {
    assert.ok(calm.has(file.replace(/\.webp$/u, "")), `src/assets/library/${file} is not a reviewed calm picture`);
  }
});
