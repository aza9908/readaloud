import assert from "node:assert/strict";
import { test } from "node:test";
import { ReadingFocus } from "../src/lib/readingFocus.ts";
import { ReadingMotion } from "../src/lib/readingMotion.ts";
import { RussianFlow } from "../src/lib/russianFlow.ts";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";

function reader(text, mode = "steady") {
  const words = text.split(" ");
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(words, 0, "ru");
  const focus = new ReadingFocus(cursor);
  focus.setPage(words, "ru");
  focus.predict.setTiming(mode);
  const voice = () => {
    for (let i = 1; i <= 100; i++) {
      const t = i / 100;
      focus.frame(i <= 10 ? -90 : -22, i % 2 ? 0.1 : 0.2, 0.5, t);
      if (i === 32 || i === 57 || i === 86) focus.nucleus({ peak: t - 0.05, at: t });
      focus.tick(t);
    }
  };
  return { cursor, focus, voice };
}

test("a revised name no longer blocks a continuous literal run, with no credit or stale movement", () => {
  for (const mode of ["steady", "fast"]) {
    const { focus, cursor, voice } = reader("Жиренше показал на речку и улыбнулся", mode);
    voice();
    focus.streamHint("реж показал на речку", false, 0.94);
    assert.equal(focus.motionTarget, 4);
    assert.equal(cursor.cursor, 0);
    focus.streamHint("реж по", false, 0.96);
    assert.equal(focus.motionTarget, 0);
    focus.streamHint("реж показал на речку", false, 0.95);
    assert.equal(focus.motionTarget, 0, "late partial after a revision");
    focus.streamHint("реж показал на речку", false, 0.99);
    assert.equal(focus.motionTarget, 4);
    focus.resetStream();
    assert.equal(focus.motionTarget, 0);
    assert.equal(cursor.cursor, 0);
  }
});

test("a corrected timed tail cancels its old goal independently of the streaming utterance", () => {
  const flow = new RussianFlow("Мишка шёл домой через лес".split(" "));
  flow.align(["мышка", "шел", "домой"], 1, 0, 0);
  assert.equal(flow.target(1), 3);
  flow.observe("мышка шёл домой через лес", false, 1.1, 0, 0, true);
  assert.equal(flow.target(1.1), 4, "only the verifier can complete the book");
  flow.align([], 1.2, 0, 0);
  assert.equal(flow.target(1.2), 4);
  assert.equal(flow.target(1.6), 0);
  flow.reset(1);
  flow.observe("шел домой", false, 0.5, 1, 1, true);
  assert.equal(flow.target(0.5), 3);
  flow.cancel(1);
  assert.equal(flow.target(0.5), 0);
});

test("an omitted word, ambiguous refrain, fragment or stationary sound cannot rejoin the page", () => {
  for (const [page, phrase] of [
    ["Села на землю птица рядом", "села землю птица"],
    ["Лиса бежала далеко домой", "мама бежала далек"],
    ["Скоро всё будет видно", "скоро все будет"],
    ["Повторил тихо тихо снова", "друг тихо тихо"],
    ["Лиса идёт домой а кот идёт домой один", "неизвестно идёт домой"],
  ]) {
    const flow = new RussianFlow(page.split(" "));
    flow.observe(phrase, false, 0.5, 0, 0, true);
    assert.equal(flow.target(0.5), 0, page);
  }
  const { focus, cursor } = reader("Саша шёл домой через лес");
  focus.tick(1);
  focus.streamHint("миша шел домой", false, 1);
  assert.equal(focus.motionTarget, 0);
  assert.equal(cursor.cursor, 0);
});

test("a burst walks one word per frame, with extra dwell only for acoustic guesses", () => {
  for (const hz of [60, 120]) {
    const { focus, cursor, voice } = reader("Саша шёл домой и остановился рядом");
    const motion = new ReadingMotion();
    voice();
    focus.streamHint("миша шел домой", false, 0.98);
    const draw = ms => motion.step(ms, focus.stepInterval(motion.index));
    motion.aim(focus.motionTarget, cursor.cursor, cursor.length);
    const seen = [0];
    for (let f = 0; f < hz / 4; f++) {
      const at = draw(f * 1000 / hz);
      if (at !== seen.at(-1)) seen.push(at);
    }
    assert.deepEqual(seen, [0, 1, 2, 3]);
    motion.aim(4, 0, cursor.length);
    assert.equal(draw(260), 3, "the preceding vowel cannot sweep through и");
    focus.streamHint("миша шел домой и", false, 1);
    assert.equal(draw(270), 4, "an actual token releases the wait");
    motion.aim(1, 0, cursor.length);
    assert.equal(draw(500), 4, "a retraction never rewinds");
    assert.equal(cursor.cursor, 0);
  }
});

test("a live suffix is held during a second attempt, successful or missed", () => {
  for (const attempt of ["книга", "лиса"]) {
    const { focus, cursor, voice } = reader("Лиса сидела на поляне");
    assert.equal(cursor.confirm("книга").advanced, 0);
    focus.heard([], true, { base: 0 });
    assert.ok(cursor.awaitingRetry);
    voice();
    focus.streamHint("книга сидела на поляне", false, 0.96);
    assert.equal(focus.motionTarget, 0);
    const result = cursor.confirm(attempt);
    focus.heard([], true, { base: 1 });
    assert.equal(focus.motionTarget, 1);
    assert.equal(cursor.cursor, 1);
    assert.equal(result.matched, attempt === "лиса" ? 1 : 0);
    assert.deepEqual(result.skipped, attempt === "лиса" ? [] : [0]);
  }
});
