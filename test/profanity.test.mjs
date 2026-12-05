// Swear words must never be recognised into text: not credited by the reading cursor, not banked
// as hard words, not shown in the warm-up or the talk. Fixtures are stored shifted by one code
// point so the test file itself stays clean; `unmask` restores them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { isProfane, hasProfanity, maskProfanity, dropProfanity, foldWord } from "../server/profanity.mjs";
import { VerifiedReadingCursor, UNKNOWN_WORD } from "../src/lib/verifiedReading.ts";
import { pickTrickyWords } from "../src/lib/trickyWords.ts";
import { childSafe } from "../server/shyraq-talk.mjs";

const require = createRequire(import.meta.url);
const unmask = text => [...text].map(ch => String.fromCodePoint(ch.codePointAt(0) - 1)).join("");
const SWEARS = ["цфк", "обцфк", "пцфжуэ", "рйиеб", "ибжвбм", "вмѐеэ", "тфлб", "gvdl", "tijuuz", "ҜпубҜ", "тїджкїо",
  "епмвпђв", "фжвпл", "сбтрйиеѐк", "нфебл", "yфк", "ВМаЕЭ", "cjudi"].map(unmask);
const [SW1, , , , SW5] = SWEARS;

// Words that share letters with the roots and must pass: bread, ship, rouble, branch, magic, webinar…
const CLEAN = ["себе", "тебе", "небо", "хлеба", "корабля", "рубля", "вебинар", "небанальный", "страхуется", "страх", "мудрый",
  "мандарин", "сиқырлы", "секірді", "көтерді", "сигнал", "сук", "суку", "бляха", "художник", "ухудшить", "захудалый",
  "потребовалось", "обед", "убедил", "заедать", "изба", "Scunthorpe", "cocktail", "assistant", "Dickens", "Шырақ",
  "пребольшая", "колобок", "бүркітші"];

test("swear words are recognised in Russian, Kazakh and English, with prefixes, case and look-alike letters", () => {
  for (const word of SWEARS) assert.equal(isProfane(word), true, "a fixture of " + word.length + " letters slipped through");
});

test("ordinary words that contain the same letters are never filtered", () => {
  for (const word of CLEAN) assert.equal(isProfane(word), false, word);
});

test("texts are masked for display and dropped for recognition, word edges are Unicode-aware", () => {
  assert.equal(maskProfanity(`ну ты ${SW1}, привет`), "ну ты ***, привет");
  assert.equal(dropProfanity(`читаю ${SW5} дальше`), "читаю [unk] дальше");
  assert.equal(hasProfanity("Выросла репка большая-пребольшая."), false);
  assert.equal(hasProfanity(`жили-${SW1}`), true, "a hyphenated part is checked");
  assert.equal(maskProfanity("Корабля не было видно."), "Корабля не было видно.");
  const allowed = new Set([foldWord(SWEARS[6])]);
  assert.equal(dropProfanity(`на ${SWEARS[6]}`, allowed), `на ${SWEARS[6]}`, "a word of the page is kept");
});

test("the reading cursor never credits or shows a swear word, unless the page prints it", () => {
  const cursor = new VerifiedReadingCursor();
  cursor.setPage("Посадил дед репку".split(" "));
  const result = cursor.confirm(`посадил ${SW1}`, true);
  assert.equal(result.advanced, 1, "the page word before it is credited");
  assert.notEqual(result.mismatch, SW1);
  assert.ok(result.mismatch === "" || result.mismatch === UNKNOWN_WORD, "the hint never repeats the word");
  // A page that really has the word (a branch, «сука», in an old tale) still reads.
  const page = new VerifiedReadingCursor();
  page.setPage(["ворона", "слетела", "с", SWEARS[6]]);
  assert.equal(page.confirm(`ворона слетела с ${SWEARS[6]}`, true).advanced, 4);
});

test("hard words and the warm-up never keep a swear word", () => {
  const pages = [`Выросла репка большая-пребольшая. ${SWEARS[13]} ${SWEARS[11]} прибежали.`];
  const words = pickTrickyWords(pages, "ru", { [SWEARS[4]]: 5 }, 8).map(word => word.word);
  for (const word of words) assert.equal(isProfane(word), false, "a swear word reached the warm-up");
  assert.ok(words.some(word => /пребольшая/u.test(word)));
});

test("Shyraq's chat rules hand swearing to a parent", () => {
  assert.equal(childSafe(`а что такое ${SW1}`), false);
  assert.equal(childSafe("а что такое корабль"), true);
});

test("the speech server keeps the same filter and cleans clips and reading windows", () => {
  assert.equal(readFileSync("speech/profanity.mjs", "utf8"), readFileSync("server/profanity.mjs", "utf8"),
    "speech/profanity.mjs must be a copy of server/profanity.mjs (the speech service deploys on its own)");
  const { cleanPhrase, cleanReading } = require("../speech/clean-transcript.js");
  assert.equal(cleanPhrase(`какая ${SW1} книга`), "какая книга");
  const window = { text: `дед ${SW1} репку`, tokens: ["дед", " ", ...[...SW1], " ", "реп", "ку"], timestamps: [0, .3, .4, .45, .5, .7, .8, .9] };
  const cleaned = cleanReading(window, []);
  assert.equal(cleaned.text, "дед [unk] репку");
  assert.deepEqual(cleaned.tokens, ["дед", " ", "[unk]", " ", "реп", "ку"]);
  assert.deepEqual(cleaned.timestamps, [0, .3, .4, .7, .8, .9]);
  assert.equal(cleaned.tokens.length, cleaned.timestamps.length);
  const leading = cleanReading({ text: `дед ${SW1}`, tokens: ["дед", " " + SW1.slice(0, 1), SW1.slice(1)], timestamps: [0, .4, .5] }, []);
  assert.deepEqual(leading.tokens, ["дед", " [unk]"]);
  const kept = cleanReading({ text: `с ${SWEARS[6]}`, tokens: ["с", " ", SWEARS[6]], timestamps: [0, .1, .2] }, [SWEARS[6]]);
  assert.equal(kept.text, `с ${SWEARS[6]}`, "a word the page expects is kept");
  const plain = { text: "дед репку", tokens: ["дед", " ", "репку"], timestamps: [0, .1, .2] };
  assert.equal(cleanReading(plain, []), plain, "a clean window is passed through untouched");
});

test("filtered words are never logged", () => {
  for (const file of ["server/profanity.mjs", "speech/clean-transcript.js"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /console\./u, file);
  }
});
