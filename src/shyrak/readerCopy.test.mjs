// The selected language controls the UI. The book keeps its own text, ASR and word audio.
// Every reader string must exist in RU, KK and EN and be written in that language.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { AUTH_ERRORS, authProblem, TRANSFER_COPY, transferLanguage, CREDITS_COPY } from "../src/lib/accessCopy.ts";
import { LANDING } from "../src/lib/landingCopy.ts";
import { READER_COPY, READER_TABLES, ENGINE_TRANSLATIONS, engineText } from "../src/lib/readerCopy.ts";
import { TYPE_MIN, TYPE_MAX } from "../src/lib/readerSettings.ts";
import { ReaderMore } from "../src/shyrak/ReaderMore.tsx";
import { kkPossessive, DONT_GIVE_UP, MISSION, TRY_AGAIN, WALLET, WARMUP_INTRO, WARMUP_SKIP, WARMUP_STEP, WARMUP_WHY, YOUR_TURN, streakLine } from "../src/lib/shyraqLines.ts";
import { sceneActivity, sceneClues } from "../src/lib/sceneActivities.ts";
import { WARMUP_COPY } from "../src/lib/warmupCopy.ts";
import { AWARD_EXPLANATION } from "../src/lib/coins.ts";
import { BADGE_COPY } from "../src/lib/childCopy.ts";
import { GUIDE_LINES, guideClipName, guideLineAsText, practiceClipName } from "../src/lib/guideClips.ts";

const LANGUAGES = ["ru", "kk", "en"];
test("More keeps the live font sample, both size limits and familiar actions in the selected language", () => {
  for (const language of LANGUAGES) {
    const ui = READER_COPY[language];
    const render = (fontSize, open = true) => renderToStaticMarkup(createElement(ReaderMore, {
      language, ui, open, fontSize, spoken: true, title: "Алдаркөсе", bookLanguage: "kk",
      pageNav: createElement("nav", null, ui.listen), talk: () => {}, showSource: () => {},
      tools: createElement("button", null, ui.words), dark: false, toggleTheme: () => {},
    }));
    for (const size of [TYPE_MIN, 24, TYPE_MAX]) {
      const menu = render(size);
      assert.ok(menu.includes('lang="' + language + '"') && menu.includes('lang="kk" title="Алдаркөсе"'));
      for (const label of [ui.close, ui.controls, ui.typeSize, ui.fontSize, ui.theme.dark, ui.listen, ui.words, ui.source]) {
        assert.ok(menu.includes(label), language + " " + label);
      }
      for (const icon of ["book", "talk", "voice", "theme"]) assert.ok(menu.includes('data-icon="' + icon + '"'));
      assert.ok(menu.indexOf("sh-type-preview") < menu.indexOf("<nav>"));
      assert.ok(menu.includes('style="font-size:' + size + 'px">Aa</span>' + size));
      const controls = menu.match(/<button[^>]*aria-controls="reader-passage"[^>]*>/g);
      assert.equal(controls.length, 2);
      assert.ok(controls[0].includes(ui.smallerTitle) && controls[1].includes(ui.largerTitle));
      assert.equal(controls[0].includes("disabled"), size === TYPE_MIN);
      assert.equal(controls[1].includes("disabled"), size === TYPE_MAX);
    }
    assert.match(render(24, false), /id="sh-more-menu"[^>]*hidden/);
  }
});
const CYRILLIC = /[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/u;
const KAZAKH_ONLY = /[ӘәҒғҚқҢңӨөҰұҮүҺһІі]/u;
/** Latin words that belong in every language: brand and browser names, units, licences. */
const LATIN_OK = /\b(?:Bookser|Safari|Chrome|CC|BY|SA|MB)\b/gu;
/** Words spelt the same in Russian and Kazakh. */
const SAME_IN_RU_AND_KK = new Set(["Лицензия", "Bookser"]);

/** Every string a table yields, functions called with sample arguments. */
function strings(value, path = "") {
  if (typeof value === "string") return [[path, value]];
  if (typeof value === "function") {
    if (value.length >= 2) return [[path, value.length >= 3 ? value(7, 2, 5) : value(2, 5)]];
    return [1, 5, 21].map(n => [path + "#" + n, value(n)]);
  }
  if (Array.isArray(value)) return value.flatMap((item, i) => strings(item, path + "[" + i + "]"));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, item]) => strings(item, path + "." + key));
  return [];
}

function checkLanguage(language, path, text) {
  assert.equal(typeof text, "string", path);
  assert.ok(text.trim().length > 0, `${path} is empty`);
  if (language === "en") assert.doesNotMatch(text, CYRILLIC, `${path} (en) holds Cyrillic: ${text}`);
  const latin = text.replace(LATIN_OK, "").replace(/\/[a-zа-я]+\//giu, "");
  if (language === "ru") {
    assert.doesNotMatch(text.replace(/Шырақ\p{L}*/gu, ""), KAZAKH_ONLY, `${path} (ru) holds Kazakh letters: ${text}`);
    assert.doesNotMatch(latin, /[A-Za-z]{2,}/u, `${path} (ru) holds English: ${text}`);
  }
  if (language === "kk") assert.doesNotMatch(latin, /[A-Za-z]{2,}/u, `${path} (kk) holds English: ${text}`);
}

/** A table keyed by language: same keys everywhere, each value in its own language, KK not a Russian copy. */
function checkTable(name, table) {
  assert.deepEqual(Object.keys(table).sort(), [...LANGUAGES].sort(), `${name}: languages`);
  const byLanguage = Object.fromEntries(LANGUAGES.map(language => [language, strings(table[language], name + "." + language)]));
  const keys = language => byLanguage[language].map(([path]) => path.replace(name + "." + language, ""));
  for (const language of ["kk", "en"]) assert.deepEqual(keys(language), keys("ru"), `${name}: ${language} has the same strings as ru`);
  for (const language of LANGUAGES) for (const [path, text] of byLanguage[language]) checkLanguage(language, path, text);
  byLanguage.ru.forEach(([path, ru], i) => {
    const kk = byLanguage.kk[i][1];
    if (ru === kk && !SAME_IN_RU_AND_KK.has(ru)) assert.fail(`${path}: the Kazakh text is the Russian one: ${ru}`);
    if (ru !== "Bookser" && ru === byLanguage.en[i][1] && /\p{L}/u.test(ru)) assert.fail(`${path}: the English text is the Russian one`);
  });
}

test("every reader table has every string in RU, KK and EN, written in that language", () => {
  for (const [name, table] of Object.entries(READER_TABLES)) checkTable(name, table);
  const shyraq = { TRY_AGAIN, DONT_GIVE_UP, WARMUP_INTRO, WARMUP_WHY, WARMUP_STEP, WARMUP_SKIP, YOUR_TURN, MISSION, WALLET, WARMUP_COPY, GUIDE_LINES };
  for (const [name, table] of Object.entries(shyraq)) checkTable(name, table);
  checkTable("streakLine", Object.fromEntries(LANGUAGES.map(language => [language, [5, 12, 25].map(n => streakLine(language, n))])));
  // "none" is never shown (the finish sheet skips it), so it is empty on purpose.
  for (const [reason, table] of Object.entries(AWARD_EXPLANATION)) if (reason !== "none") checkTable("AWARD_EXPLANATION." + reason, table);
  for (const [id, table] of Object.entries(BADGE_COPY)) checkTable("BADGE_COPY." + id, table);
});

test("auth, guest recovery and source labels localise without leaking backend diagnostics", () => {
  const problems = Object.fromEntries(LANGUAGES.map(language => [language,
    Object.fromEntries(Object.entries(AUTH_ERRORS).map(([problem, labels]) => [problem, labels[language]])),
  ]));
  const brands = /bookser\.airl\.kz|Google|Apple|Telegram|iPhone|Creative Commons Attribution|ID/gu;
  for (const [name, copy] of Object.entries({ problems, TRANSFER_COPY, CREDITS_COPY })) {
    checkTable(name, Object.fromEntries(LANGUAGES.map(language => [language,
      Object.fromEntries(Object.entries(copy[language]).map(([key, text]) => [key, text.replace(brands, "")])),
    ])));
  }
  assert.equal(authProblem("auth/popup-closed-by-user"), null);
  assert.equal(authProblem("auth/network-request-failed"), "network");
  assert.equal(authProblem("auth/operation-not-allowed", true), "guestDisabled");
  assert.equal(authProblem("unexpected-provider-error"), "login");
  assert.equal(authProblem("unexpected-provider-error", true), "guest");
  for (const language of LANGUAGES) {
    assert.equal(transferLanguage(language, "ru"), language);
    assert.equal(transferLanguage(null, language), language);
    assert.equal(transferLanguage("__proto__", language), language);
    checkLanguage(language, "welcome languages", LANDING[language].features.find(f => f.art === "globe").text);
  }
});

test("plural forms follow the number in each language", () => {
  const { ru, en } = READER_TABLES.READER_COPY;
  assert.equal(ru.coins(1), "монета");
  assert.equal(ru.coins(3), "монеты");
  assert.equal(ru.coins(11), "монет");
  assert.equal(ru.coins(21), "монета");
  assert.equal(ru.streak(2), "дня подряд");
  assert.equal(ru.finishLine("Репка", 21), "«Репка» прочитана: 21 слово");
  assert.equal(ru.warmupWords(3), "3 трудных слова");
  assert.equal(en.coins(1), "coin");
  assert.equal(en.coins(2), "coins");
  assert.equal(en.streak(1), "day in a row");
  assert.equal(en.warmupWords(1), "1 tricky word");
  // The Russian share text does not guess the reader's gender.
  assert.doesNotMatch(ru.shareText("Саша", "Репка", 40), /прочитал[аи]?\b(?! в)/u);
});

test("Kazakh numbers take the possessive ending of their own number word", () => {
  const cases = { 1: "1-і", 2: "2-сі", 3: "3-і", 4: "4-і", 5: "5-і", 6: "6-сы", 7: "7-сі", 8: "8-і", 9: "9-ы", 10: "10-ы",
    12: "12-сі", 20: "20-сы", 40: "40-ы", 50: "50-і", 100: "100-і" };
  for (const [n, text] of Object.entries(cases)) assert.equal(kkPossessive(Number(n)), text);
  assert.equal(WARMUP_STEP.kk(1, 3), "3 сөздің 1-і");
  assert.equal(WARMUP_COPY.kk.done(2, 3), "3 сөздің 2-сі дайын");
});

test("one app-language setting covers the reader, while ASR and word playback follow the book", () => {
  const page = code("src/pages/ReadingPage.tsx");
  assert.match(page, /const guideLanguage = guide\.language;/u);
  assert.doesNotMatch(page, /(?:READER_COPY|BADGE_COPY\[b\.id\]\?\.)\[book\.language\]/u);
  assert.match(page, /lang: SPEECH_LANG_TAGS\[book\?\.language/u);
  assert.match(page, /language: book\.language, text: spoken, slow: true/u);
  assert.match(page, /<TrickyWordsSheet language=\{book\.language\} guideLanguage=\{guideLanguage\}/u);
  assert.match(page, /<ShyraqTalk language=\{guideLanguage\} bookLanguage=\{book\.language\}/u);
  for (const name of ["ReaderHeader", "ReadingGuide", "PageRewards", "AvatarShop", "CardReveal"]) {
    assert.match(page, new RegExp("<" + name + "[^>]*language=\\{guideLanguage\\}"), name);
  }
  assert.deepEqual(LANGUAGES.map(l => READER_TABLES.GUIDE_SETTINGS_COPY[l].language), ["Язык приложения", "Қолданба тілі", "App language"]);
});

test("all picture exercises have distinct answers and spoken descriptions in every app language", () => {
  for (const [key, original] of Object.entries(sceneClues)) {
    const [book, id] = key.split(":");
    for (const ui of LANGUAGES) {
      const { clue, description } = sceneActivity(id, book, ui, "original");
      assert.equal(new Set(clue.slice(1)).size, 3, key);
      if (ui === book) {
        assert.deepEqual(clue, original);
        assert.equal(description, "original");
      } else {
        assert.notEqual(clue[0], original[0]);
        for (const text of [...clue, description]) checkLanguage(ui, key, text.replace(/Ер Төстік/gu, "Герой"));
        assert.ok(description.endsWith("."), key);
      }
    }
  }
  assert.equal(sceneActivity("other-art", "en", "kk", "no exercise"), undefined);
});

/** Source text without comments, so only code and markup are checked. */
function code(file) {
  return readFileSync(new URL("../" + file, import.meta.url), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/gu, "").replace(/\/\*[\s\S]*?\*\//gu, "").replace(/(^|[^:"'`])\/\/.*$/gmu, "$1");
}

test("reader components hold no hardcoded words: every string comes from a language table", () => {
  const files = ["src/pages/ReadingPage.tsx", "src/components/ReaderHeader.tsx", "src/components/ReadingGuide.tsx", "src/components/PageCoins.tsx",
    "src/components/KaraokeText.tsx", "src/components/PronunciationSheet.tsx", "src/components/GuidePreferences.tsx",
    "src/components/CurrentWord.tsx", "src/components/CoinCounter.tsx", "src/components/FloatingGo.tsx", "src/components/GlossaryBubble.tsx"];
  for (const file of files) {
    const lines = code(file).split("\n").filter(line => CYRILLIC.test(line));
    assert.deepEqual(lines.map(line => line.trim()), [], file + " has Russian or Kazakh text outside the language tables");
  }
  // CardReveal and the theme switch inside the reader take the reader's labels.
  const cards = code("src/components/CardCollection.tsx");
  const reveal = cards.slice(cards.indexOf("export function CardReveal"));
  assert.doesNotMatch(reveal, CYRILLIC);
});

test("every recorded guide line exists in every language, and a missing one stays in its language", () => {
  for (const language of LANGUAGES) {
    for (const line of Object.keys(GUIDE_LINES.ru)) {
      const file = new URL(`../src/assets/guide/${guideClipName(language, line)}.mp3`, import.meta.url);
      assert.ok(existsSync(file), `missing clip ${guideClipName(language, line)}.mp3`);
      const live = guideLineAsText(language, line);
      assert.equal(live.language, language);
      assert.equal(live.text, GUIDE_LINES[language][line]);
    }
  }
  const voice = readFileSync(new URL("../src/hooks/useGuideVoice.ts", import.meta.url), "utf8");
  assert.match(voice, /guideLineAsText\(part\.language, part\.line\)/u, "the fallback keeps the part's own language");
});

test("only a standalone Kazakh жібереді uses its practice recording", () => {
  const word = { language: "kk", text: "жібереді" };
  const clip = practiceClipName(word);
  assert.equal(clip, "kk-zhiberedi");
  assert.ok(existsSync(new URL(`../src/assets/guide/${clip}.mp3`, import.meta.url)));
  assert.equal(practiceClipName({ ...word, text: "Жібереді", slow: true }), clip);
  for (const change of [
    { language: "ru" }, { language: "en" }, { patient: true }, { mood: "curious" },
    { syllables: ["жі", "бе", "ре", "ді"] }, { text: "Суға жібереді." }, { text: "жіберді" },
  ]) assert.equal(practiceClipName({ ...word, ...change }), null);
});

test("speech engine messages reach a Kazakh or English reader in its language", () => {
  for (const [russian, translated] of Object.entries(ENGINE_TRANSLATIONS.messages)) {
    assert.equal(engineText("ru", russian), russian);
    assert.equal(engineText("kk", russian), translated.kk);
    assert.equal(engineText("en", russian), translated.en);
    checkLanguage("kk", russian, translated.kk);
    checkLanguage("en", russian, translated.en);
  }
  assert.equal(engineText("en", "Слышу «кот». Повтори «cat»."), "I heard “кот”. Say “cat” again.");
  assert.equal(engineText("en", "Слово не удалось разобрать. Повтори «sea»."), "I couldn't make out that word. Say “sea” again.");
  assert.equal(engineText("kk", "Слышу «ит». Повтори «мысық»."), "«ит» деп естідім. «мысық» сөзін қайтала.");
  assert.equal(engineText("en", "Какая-то новая ошибка сервера."), ENGINE_TRANSLATIONS.general.en, "an unknown Russian message never shows on an English reader");
  assert.equal(engineText("kk", "Какая-то новая ошибка сервера."), ENGINE_TRANSLATIONS.general.kk);
  assert.equal(engineText("en", "Microphone blocked."), "Microphone blocked.");
  assert.equal(engineText("en", null), null);
});

test("every message the speech engine can show has a Kazakh and an English version", () => {
  const sources = ["src/hooks/useSpeechReader.ts", "src/lib/serverReading.ts", "src/lib/deviceSpeech.ts"];
  const missing = [];
  for (const file of sources) {
    const text = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    for (const [, message] of text.matchAll(/"([А-ЯЁ][^"\n]*[.!?])"/gu)) {
      if (!ENGINE_TRANSLATIONS.messages[message]) missing.push(file + ": " + message);
    }
  }
  assert.deepEqual(missing, [], "add these to ENGINE_MESSAGES in src/lib/readerCopy.ts");
});

test("recording problems in the reader match the recorder's own Russian wording", () => {
  const hook = readFileSync(new URL("../src/hooks/useRecordedPhrase.ts", import.meta.url), "utf8");
  for (const [problem, text] of Object.entries(READER_TABLES.RECORDING_COPY.ru)) {
    assert.match(hook, new RegExp(problem + ': "' + text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '"'), problem);
  }
});
