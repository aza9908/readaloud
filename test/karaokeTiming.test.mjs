import { test } from "node:test";
import assert from "node:assert/strict";
import { voicedSpan, wordStarts, wordAt, wordWeight, pauseAfter } from "../src/lib/karaokeTiming.ts";

test("silence before and after the voice is trimmed", () => {
  const rate = 16000, samples = new Float32Array(rate * 2);
  for (let i = rate * .5; i < rate * 1.5; i++) samples[i] = Math.sin(i / 8) * .3;
  const [start, end] = voicedSpan(samples, rate);
  assert.ok(Math.abs(start - .5) < .03 && Math.abs(end - 1.5) < .03, `${start} ${end}`);
});

test("words take time by syllables and punctuation adds the pause the voice makes", () => {
  assert.equal(wordWeight("корзинка,"), 3);
  assert.equal(wordWeight("кот"), 1);
  assert.equal(pauseAfter("лес."), 1.6);
  assert.equal(pauseAfter("лес,"), .8);
  const starts = wordStarts("Жили-были дед и баба. Была у них курочка.", 0, 3.5);
  assert.equal(starts.length, 8);
  assert.equal(starts[0], 0);
  assert.ok(starts.every((t, i) => i === 0 || t > starts[i - 1]), "ordered");
  assert.ok(starts[4] - starts[3] > starts[3] - starts[2], "the sentence end adds a pause after «баба.»");
});

test("the word under the playhead is found exactly", () => {
  const starts = [0, .4, .9, 1.5];
  assert.equal(wordAt(starts, -.1), -1);
  assert.equal(wordAt(starts, 0), 0);
  assert.equal(wordAt(starts, .95), 2);
  assert.equal(wordAt(starts, 9), 3);
});

test("recorded character timings give exact word starts when they spell the shown text", async () => {
  const { alignedWordStarts } = await import("../src/lib/karaokeTiming.ts");
  const glyphs = [["Я",0,.2],[" ",.2,.3],["Шырақ",.3,.9],["!",.9,1]].flatMap(([t,a,b]) =>
    [...t].map((ch, i, all) => [ch, a + (b - a) * i / all.length, a + (b - a) * (i + 1) / all.length]));
  assert.deepEqual(alignedWordStarts("Я Шырақ!", glyphs), [0, .3]);
  assert.deepEqual(alignedWordStarts("Я Шырак!", glyphs), [0, .3], "a respelled name keeps its timing");
  assert.equal(alignedWordStarts("Я маленький Шырақ!", glyphs), undefined, "different words fall back to the audio");
});

test("both introductions in all three languages follow every spoken word across late frames", async () => {
  const { readFileSync } = await import("node:fs");
  const { alignedWordStarts, nextCaptionWord } = await import("../src/lib/karaokeTiming.ts");
  const read = path => JSON.parse(readFileSync(new URL("../src/" + path, import.meta.url), "utf8"));
  const lines = read("lib/guideLines.json");
  const fold = text => text.trim().replaceAll("қ", "к").replaceAll("\u0301", "");
  for (const language of ["ru", "kk", "en"]) for (const line of ["intro", "introHelp"]) {
    const text = lines[language][line];
    const glyphs = read("assets/guide/" + language + "-" + line + ".timing.json");
    assert.equal(fold(glyphs.map(item => item[0]).join("")), fold(text));
    const starts = alignedWordStarts(text, glyphs);
    assert.equal(starts.length, text.split(/\s+/u).length);
    assert.ok(starts.every((t, i) => !i || t > starts[i - 1]));
    // A phone misses several frames at once, including a phrase boundary.
    let shown = -1;
    for (let t = -0.05, frame = 0; t < glyphs.at(-1)[2] + 0.25; frame++, t += frame % 19 ? 1/30 : 0.28) {
      const next = nextCaptionWord(starts, t, shown);
      assert.ok(next === shown || next === shown + 1);
      if (next >= 0) assert.ok(starts[next] <= t);
      shown = next;
    }
    assert.equal(shown, starts.length - 1);
  }
});
