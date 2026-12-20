import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { transform } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";
import { KaraokeText } from "../src/components/KaraokeText.tsx";
import * as readerCopy from "../src/lib/readerCopy.ts";
import { SPEECH_LANG_TAGS } from "../src/lib/types.ts";
import { passages } from "../src/arena/passages.ts";
import * as scoring from "../src/arena/roundScore.ts";

const { RoundReading, retellCoverage, storyEvidence } = scoring;
const examples = {
  ru: [
    ["Мира увидела кошечку", "Девочка укутала её в платок", "Котёнок согрелся"],
    ["Дедушка дал ей зерно", "Она поливала семечко", "Вырос красивый цветок"],
    ["Муравей застрял", "Мальчик нашёл палочку", "Муравей вернулся домой"],
  ],
  kk: [
    ["Мира мысықты көрді", "Оны орамалға орады", "Мысық жылынды"],
    ["Атасы дән берді", "Қыз тұқымды отырғызды", "Күнбағыс өсті"],
    ["Құмырсқа қиналды", "Бала көпір жасады", "Құмырсқа үйіне оралды"],
  ],
  en: [
    ["Mira saw a cat", "She covered the kitty with a blanket", "The kitten was purring"],
    ["Grandpa brought a seed", "She watered the plant", "A yellow flower grew"],
    ["An ant got stuck", "A boy put down a twig", "The ant reached the bank"],
  ],
};

for (const [language, stories] of Object.entries(passages)) {
  for (const [i, passage] of stories.entries()) {
    test(language + " / " + passage.title + " • reading, retelling and event deduplication", () => {
      const words = passage.text.split(/\s+/u);
      assert.ok(words.length >= 20 && words.length <= 30);
      const cursor = new VerifiedReadingCursor();
      cursor.setPage(words, 0, language);
      cursor.preview(passage.text);
      assert.equal(cursor.cursor, 0);
      const result = cursor.confirm(passage.text, true);
      assert.equal(result.matched, words.length);
      assert.deepEqual(result.skipped, []);
      assert.equal(storyEvidence(passage, passage.text), 7);
      for (const other of stories) if (other !== passage) {
        assert.equal(storyEvidence(passage, other.text), 0);
      }
      for (const [beat, phrase] of examples[language][i].entries()) {
        const mask = storyEvidence(passage, phrase);
        assert.equal(mask, 1 << beat, phrase);
        assert.equal(retellCoverage(passage, mask | mask), 33);
      }
      assert.equal(retellCoverage(passage, 3), 67);
      assert.equal(retellCoverage(passage, 7), 100);
      for (const silent of ["", "....", "123", "a", "да да да"]) assert.equal(storyEvidence(passage, silent), null);
      assert.equal(storyEvidence(passage, "red green blue"), 0);
    });
  }
}

test("round • skipped words, preview and repeated callbacks never improve the pace", () => {
  const reading = new RoundReading(22);
  assert.equal(reading.score(8000), null);
  assert.equal(reading.accept([0, 0, -1, 1, 3, 22, 999, NaN, 4.5]), 3);
  assert.equal(reading.score(8000), null);
  assert.equal(reading.accept([0, 2, 3, 1, 4, 5, 6, 7, 9, 12, 16, 18]), 9);
  assert.deepEqual(reading.score(12_000), { accuracy: 55, wpm: 60 });
  assert.equal(reading.accept([12, 18, 18, 16]), 0);
  assert.deepEqual(reading.score(12_000), { accuracy: 55, wpm: 60 });
  for (const invalid of [0, -1, NaN, Infinity, 500]) assert.equal(reading.score(invalid), null);
  assert.equal(reading.score(2000).wpm, 250);
});

test("round • listing nouns alone does not constitute a story", () => {
  for (const [language, nouns] of Object.entries({
    ru: "кошка дом шарф котёнок", kk: "мысық орамал үй марғау", en: "scarf kitten home cat",
  })) assert.equal(storyEvidence(passages[language][0], nouns), 0);
});

test("round • directly negated actions do not award an event", () => {
  for (const [lang, phrase] of Object.entries({
    ru: "Котёнок не замурлыкал", kk: "Мысық пырылдамады", en: "The kitten didn't purr",
  })) assert.equal(storyEvidence(passages[lang][0], phrase), 0);
});

const nodeRequire = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/arena/Round.tsx", import.meta.url), "utf8");
const { code } = await transform(source + "\nexport {Read, Retell};", { loader: "tsx", format: "cjs", jsx: "automatic" });

for (const language of ["ru", "kk", "en"]) {
  test(language + " • round controls, microphone failure and local retelling", async () => {
    let reader, process, recorded = 0, stopped = 0, attempt;
    const passage = passages[language][0];
    const deps = {
      react: nodeRequire("react"), "react/jsx-runtime": nodeRequire("react/jsx-runtime"), "lucide-react": nodeRequire("lucide-react"),
      "./round.css": {}, "./roundScore": scoring, "@/lib/types": { SPEECH_LANG_TAGS },
      "@/components/KaraokeText": { KaraokeText }, "@/lib/readerCopy": readerCopy, "@/lib/readerViewport": {},
      "@/hooks/useSpeechReader": {
        useSpeechReader(props) {
          reader = props;
          return { isSupported: true, wordsRead: 0, speechError: attempt, pause: () => stopped++ };
        },
      },
      "@/lib/speechService": {
        PHRASE_SECONDS: 8, SPEECH_SERVICE_ENABLED: true,
        transcribePhrase(lang, segment, signal) {
          assert.equal(lang, language);
          assert.equal(signal.aborted, false);
          return segment;
        },
      },
      "@/hooks/useRecordedPhrase": {
        phraseRecordingAvailable: () => true,
        useRecordedPhrase(enabled, _scope, _id, duration, callback) {
          assert.ok(enabled); assert.equal(duration, 8);
          process = callback;
          return { stage: "idle" };
        },
      },
    };
    const module = { exports: {} };
    runInNewContext(code, { module, require: key => deps[key] });
    const { Read, Retell } = module.exports;
    const render = () => renderToStaticMarkup(createElement(Read, {language, passage, onRead: () => recorded++}));
    const html = render();
    assert.ok(html.includes(readerCopy.READER_COPY[language].read));
    assert.equal(reader.lang, SPEECH_LANG_TAGS[language]);
    assert.equal(reader.serverEnabled, true);
    assert.equal((html.match(/data-word-index=/g) ?? []).length, passage.text.split(" ").length);
    attempt = "Разреши Bookser использовать микрофон в настройках браузера.";
    assert.ok(render().includes(readerCopy.engineText(language, attempt)));
    reader.onProgress({elapsedMs:10000});
    reader.onPageComplete();
    assert.equal(recorded, 0);
    assert.equal(stopped, 1);
    reader.onWordsVerified(reader.words.map((_, i) => i));
    reader.onPageComplete();
    assert.equal(recorded, 1);
    assert.equal(stopped, 2);
    const retell = renderToStaticMarkup(createElement(Retell, {language, passage}));
    assert.ok(!retell.includes(passage.title));
    assert.ok(!retell.includes("data-word-index"));
    const signal = new AbortController().signal;
    assert.equal(await process("", signal), null);
    assert.equal(await process(passage.text, signal), 7);
  });
}
