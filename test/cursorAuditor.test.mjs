import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CursorAuditor } from "../src/lib/cursorAuditor.ts";
import { ReadingFocus } from "../src/lib/readingFocus.ts";
import { handoff } from "../src/hooks/focusGlide.ts";
import { ReadingMotion } from "../src/lib/readingMotion.ts";
import { ReadingAudio } from "../src/lib/readingAudio.ts";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";
import { hasWordSound } from "../src/lib/readingAttempt.ts";

for (const hz of [60, 90, 120]) for (const verified of [false, true])
test("guarded catch-up uses the first legal frame, " + hz + " Hz · verified " + verified, () => {
  const audit = new CursorAuditor();
  const motion = new ReadingMotion(audit);
  motion.reset(0, Array.from({length: 20}, (_, i) => "слово" + i));
  motion.aim(1, 1, 20);
  assert.equal(motion.step(0), 1);
  motion.aim(9, 1, 20);
  if (verified) motion.aim(9, 9, 20); // the partial becomes final with an unchanged goal
  const reached = [];
  for (let frame = 0; frame < hz && motion.pending; frame++) {
    const index = motion.index;
    const after = motion.step(400 + frame * 1000 / hz);
    if (after !== index) {
      assert.equal(after, index + 1);
      reached.push(frame);
    }
  }
  // The old pacing remains exact for a speculative target. Only the six
  // interior transitions may speed up, and the last always has a 60 ms floor.
  const first = Math.ceil(80 * hz / 1000);
  const gap = Math.ceil(59.99 * hz / 1000);
  const fast = Math.ceil(48 * hz / 1000);
  if (verified) {
    assert.deepEqual(reached, [0,fast,2*fast,3*fast,4*fast,5*fast,6*fast,6*fast+gap]);
    assert.ok(reached.at(-1)*1000/hz <= 420);
  } else assert.deepEqual(reached, [0, ...Array.from({length: 7}, (_, n) => first + n * gap)]);
  assert.equal(audit.counts.invalidMoves, 0);
  assert.equal(audit.counts.earlyPaints, 0);
});

test("verified pacing is revoked on correction, page reset and a punctuation-only backlog", () => {
  const audit = new CursorAuditor();
  const motion = new ReadingMotion(audit);
  motion.reset(0, Array(20).fill("word"));
  motion.aim(10, 9, 20);
  assert.equal(audit.minPaintGapMs, 59.99);
  motion.step(0);
  assert.equal(audit.minPaintGapMs, 48);
  assert.equal(audit.allowPaint(2, 47.99), false);
  assert.equal(audit.allowPaint(5, 50), false);
  motion.aim(10, 2, 20);
  assert.equal(audit.minPaintGapMs, 59.99);
  assert.equal(motion.step(50), 1);
  motion.aim(10, 9, 20);
  motion.reset(0, ["a", "—", "—", "—", "—", "—", "—", "b", "c"]);
  motion.aim(9, 9, 9);
  motion.step(350);
  assert.equal(audit.minPaintGapMs, 59.99);
  assert.equal(audit.catchingUp, false);
});

test("a long pause still eases the first two transitions even when fully verified", () => {
  const motion = new ReadingMotion(new CursorAuditor());
  motion.reset(0,Array(12).fill("слово"));
  motion.aim(1,1,12);
  motion.step(0);
  motion.aim(9,9,12);
  assert.deepEqual([800,880,890,960,970,1020].map(t=>motion.step(t)),[2,2,3,3,4,5]);
});

test("veto categorizes early requests separately and never consumes their word", () => {
  const audit = new CursorAuditor();
  audit.resetDisplay(0);
  assert.ok(audit.allowPaint(1, 0));
  assert.equal(audit.allowPaint(2, 45), false);
  assert.equal(audit.counts.earlyPaints, 1);
  assert.equal(audit.counts.invalidMoves, 0);
  assert.equal(audit.allowPaint(3, 50), false);
  assert.equal(audit.allowPaint(2, NaN), false);
  assert.equal(audit.counts.invalidMoves, 2);
  assert.equal(audit.allowPaint(2, 59.99), true);
  assert.equal(audit.allowPaint(1, 200), false);
  assert.equal(audit.allowPaint(3, 200), true);
});

for (const [language, text] of [["ru","мама мыла раму"], ["kk","қоңыр қаз ұшты"], ["en","a little kitten"]]) {
  test(language + " • silent or stale streaming packets cannot move the highlight or grant credit", () => {
    const cursor = new VerifiedReadingCursor();
    cursor.setPage(text.split(" "), 0, language);
    const focus = new ReadingFocus(cursor);
    focus.setPage(text.split(" "), language);
    for (let i = 1; i <= 150; i++) {
      focus.frame(-100, 0, 0, i / 100);
      focus.tick(i / 100);
      if (i === 72 || i === 82) focus.streamHint(text, i === 82, i / 100);
      assert.equal(focus.motionTarget, 0);
    }
    focus.frame(-23, .09, .6, 1.51);
    focus.streamHint(text, true, .8);
    assert.equal(focus.motionTarget, 0);
    assert.equal(cursor.cursor, 0);
    assert.equal(focus.auditor.counts.silentHints, 2);
    assert.equal(focus.auditor.counts.lateHints, 1);
  });
}

for (const l of ["ru","kk"]) test(l + " • quiet speech is detected above stationary 60 Hz rumble", () => {
  const raw = readFileSync(new URL("./fixtures/device-speech/fluent-" + l + ".s16", import.meta.url));
  const samples = Float32Array.from(new Int16Array(raw.buffer, raw.byteOffset, raw.length/2), n => n/32768);
  const rms = Math.sqrt(samples.reduce((acc, n) => acc+n*n,0)/samples.length);
  const capture = new ReadingAudio(16000, () => false, true);
  let voices = 0;
  capture.onLevel = (_, voice) => { if (voice) voices++; };
  const push = start => capture.push(Float32Array.from({length:320},(_,i) =>
    .005*Math.sin((start+i)*Math.PI*120/16000) + (samples[start+i-16000] ?? 0)*.002/rms));
  for (let i=0; i<16000; i+=320) push(i);
  const before = voices;
  assert.ok(before < 6, "the steady background must not hold the gate open");
  for (let i=16000; i<samples.length+16000; i+=320) push(i);
  assert.ok(voices > before + 20);
  assert.ok(capture.snapshot());
});

test("a delayed answer keeps a real word but cannot add a second one in the silent tail", () => {
  const audio = new ReadingAudio(16000, () => false, true);
  for (let i=0; i<100; i++) audio.push(Float32Array.from({length:320},(_,k) =>
    i<25 ? .05*Math.sin((i*320+k)*.1) : 0));
  const s = audio.snapshot();
  assert.ok(s?.final);
  let text;
  audio.accept(s, {text:"дома был", tokens:["дома"," ","был"], timestamps:[.15,.20,s.voiceEnd+.2]}, 2, t => {text=t;});
  assert.equal(text, "дома");
});

test("decaying notification sounds cannot stand in for a second try", () => {
  const bell = Float32Array.from({length:10240}, (_,i)=>Math.exp(-i/5600)*.15*
    (Math.sin(i*2*Math.PI*360/16000)+Math.sin(i*2*Math.PI*750/16000)));
  assert.equal(hasWordSound(bell,16000),false);
});

test("stalls reset only with progress or explicit restart and display never bursts", () => {
  // The release spacing (60 ms a word); the eased pacing is test/readingMotion.test.mjs.
  const glide = ReadingMotion.tuning.glide;
  ReadingMotion.tuning.glide = 0;
  try {
  const audit = new CursorAuditor(), motion = new ReadingMotion(audit);
  audit.reset(0);
  for (let i=1; i<310; i++) audit.frame(-32 + i%2*5, .65, i/100, 0);
  assert.ok(audit.needsRecovery);
  assert.equal(audit.counts.stalls, 1);
  audit.frame(-31,.65,3.11,1);
  assert.ok(!audit.needsRecovery);
  motion.aim(5,1,8);
  assert.deepEqual([0,59,60,3000,3000,3060].map(t => motion.step(t)),[1,1,2,3,3,4]);
  assert.equal(audit.allowPaint(2,4000),false);
  assert.equal(audit.allowPaint(7,4000),false);
  motion.reset(0);
  assert.equal(motion.index,0);
  } finally { ReadingMotion.tuning.glide = glide; }
});

for (const [language, text, first] of [
  ["ru", "Лиса — сестричка моя.", "лиса"],
  ["kk", "Бұл — менің үйім.", "бұл"],
  ["en", "Fox — my friend.", "fox"],
]) test(language + " • the first frame after a verified word never stops on a dialogue dash", () => {
  const words = text.split(" "), cursor = new VerifiedReadingCursor();
  cursor.setPage(words, 0, language);
  const audit = new CursorAuditor(), motion = new ReadingMotion(audit);
  motion.reset(cursor.cursor, words);
  const result = cursor.confirm(first);
  assert.equal(result.matched, 1);
  assert.equal(cursor.cursor, 2);
  motion.aim(cursor.cursor, cursor.cursor, cursor.length);
  assert.equal(motion.step(0), 2);
  assert.equal(motion.pending, false);
  assert.equal(motion.step(3000), 2);
  assert.equal(audit.counts.invalidMoves, 0);
  assert.equal(cursor.cursor, 2);
});

test("desktop motion covers only the real gap, speeds up in bursts and never crosses lines", () => {
  const previous = { x: 10, y: 12, width: 80, height: 42 };
  for (const width of [12, 43.25, 250]) {
    const word = { x: 99, y: 12, width, height: 42 };
    const normal = handoff(previous, word, 265, false);
    const burst = handoff(previous, word, 265, true);
    assert.ok(normal.duration > burst.duration && burst.duration < 60);
    assert.ok(handoff(previous, word, 80, false).duration < 60);
    // The leading edge never extends into the previous word. The far
    // edge remains pinned on the right, even for a one-letter preposition.
    assert.ok(Math.abs(word.x + width - width * normal.scale - 90) < .001);
    assert.equal(handoff(previous, { ...word, y: 54 }, 300, false), null);
    assert.equal(handoff(previous, { ...word, x: 9 }, 300, false), null);
    assert.equal(handoff(previous, { ...word, x: 310 }, 300, false), null);
    assert.equal(handoff(previous, { ...word, height: 80 }, 300, false), null);
  }
});

test("punctuation cannot release a real word early, cancel a dwell or finish the page", () => {
  // The release spacing (60 ms a word); the eased pacing is test/readingMotion.test.mjs.
  const glide = ReadingMotion.tuning.glide;
  ReadingMotion.tuning.glide = 0;
  try {
  const words = ["—", "Жили-были", "—", "«", "дед", "и", "баба.", "»"];
  const audit = new CursorAuditor(), motion = new ReadingMotion(audit);
  motion.reset(1, words);
  assert.equal(motion.lastWord, 6);
  motion.aim(3, 1, words.length);
  assert.equal(motion.pending, false, "no frame loop while the target ends on punctuation");
  assert.equal(motion.step(0), 1);
  assert.equal(audit.allowPaint(2, 1), false, "a separator is not a word");
  assert.equal(audit.allowPaint(5, 1), false, "cannot jump over дед");
  motion.aim(8, 1, words.length);
  assert.equal(motion.step(2), 4);
  assert.equal(motion.step(61), 4);
  motion.aim(1, 1, words.length);
  assert.equal(motion.step(200), 4, "retraction clears pending moves without rewinding");
  motion.aim(8, 1, words.length);
  assert.deepEqual([201, 260, 261, 500].map(t => motion.step(t)), [5, 5, 6, 6]);
  assert.equal(motion.pending, false, "last word stays lit through trailing quotes");
  motion.aim(8, 8, words.length);
  assert.equal(motion.step(501), 8);
  motion.reset(1);
  motion.aim(4, 4, words.length);
  assert.equal(motion.step(502), 4, "retry retains the page layout");
  motion.reset(0, ["Я", "и", "ты"]);
  motion.aim(3, 3, 3);
  assert.deepEqual([503, 563, 623].map(t => motion.step(t)), [1, 2, 3], "new page, no stale gaps");
  assert.equal(audit.counts.invalidMoves, 2);
  } finally { ReadingMotion.tuning.glide = glide; }
});

test("a fused Russian preposition at a window cut requires a unique final anchor and gets no credit", () => {
  const make = tail => {
    const c = new VerifiedReadingCursor();
    c.setPage(("Сказка В нём всем хватило места даже медведю"+tail).split(" "),0,"ru");
    c.confirm("сказка");
    return c;
  };
  const heard = "днём всем хватило места даже медведю";
  assert.equal(make("").confirm(heard,false).advanced,0);
  assert.equal(make("").confirm("днём всем хватило").advanced,0);
  assert.equal(make(" всем хватило места").confirm(heard).advanced,0);
  const result = make("").confirm(heard);
  assert.deepEqual(result.skipped,[1,2]);
  assert.equal(result.matched,5);
});

import { revealDistance } from "../src/lib/readerViewport.ts";
import { releaseFromHtml, releasePages, releaseUrl, safeUpdate } from "../src/lib/webRelease.ts";

test("only the silent decorative campfire may keep playing during a home update", () => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
  try {
    const fire = { paused: false, muted: true, loop: true, matches: s => s === 'video.sh-scene-media[aria-hidden="true"]' };
    const playing = [fire];
    const page = { querySelector: () => null, querySelectorAll: s => s === "audio,video" ? playing : [] };
    assert.equal(safeUpdate(page, "/home"), true);
    assert.equal(safeUpdate(page, "/read/book"), false);
    for (const change of [{ muted: false }, { loop: false }, { matches: () => false }]) {
      playing[1] = { ...fire, ...change };
      assert.equal(safeUpdate(page, "/home"), false);
    }
  } finally {
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else delete globalThis.navigator;
  }
});

test("a side panel cannot scroll a visible line of verse; a phone dock reveals covered lines", () => {
  const title = {left:0,right:1300,top:0,bottom:90};
  const controls = {left:0,right:355,top:160,bottom:610};
  const line = {left:420,right:535,top:520,bottom:557};
  assert.equal(revealDistance(line,750,title,controls),0);
  assert.equal(revealDistance({...line,top:96,bottom:132},750,title,controls),0);
  assert.ok(revealDistance({...line,top:85,bottom:121},750,title,controls)<0);
  const phone = {left:0,right:390,top:550,bottom:800};
  assert.ok(revealDistance({...line,left:40,right:140},800,title,phone)>0);
  assert.equal(revealDistance({...line,left:40,right:140,top:99,bottom:720},800,title,phone),0);
});

test("installed web updates preserve the profile and fragment and wait outside reading", () => {
  const old = "https://bookser.airl.kz/library?profile=kid#books";
  const v = releaseFromHtml('<script type="module" crossorigin src="/assets/index-a_B-2.js"></script>');
  assert.equal(v, "a_B-2");
  assert.equal(releaseFromHtml('<script src="https://elsewhere/assets/index-aa.js"></script>'),undefined);
  assert.equal(releaseUrl(releaseUrl(old, v)), old);
  assert.equal(releasePages.has("/read/abc"),false);
  assert.equal(releasePages.has("/library"),true);
});

test("Bookser is heard as Буксер in Cyrillic stories", () => {
  for (const lang of ["ru","kk"]) {
    const c = new VerifiedReadingCursor();
    c.setPage(["Bookser."],0,lang);
    assert.equal(c.confirm("буксер").matched,1);
  }
});

test("English misheard opening can rejoin a unique literal run, not a preview or a repeated line", () => {
  const page = "Nia loved to look up at the night sky";
  const reader = (line = page) => {
    const c = new VerifiedReadingCursor();
    c.setPage(line.split(" "),0,"en");
    return c;
  };
  const phrase = "ne alove to look up at the night";
  const c = reader();
  assert.equal(c.preview(phrase),0);
  assert.equal(c.confirm(phrase,false,false).advanced,0);
  assert.equal(reader().confirm("ne alove to look up").advanced,0);
  assert.equal(reader(page+" to look up at the night").confirm(phrase).advanced,0);
  assert.equal(reader().confirm("ne [unk] to look up at").advanced,0);
  const result = c.confirm(phrase,false,true);
  assert.deepEqual(result.skipped,[0,1]);
  assert.equal(result.matched,6);
  assert.equal(c.confirm(phrase+" sky").matched,1);
  assert.equal(c.cursor,9);
  const gap = reader("It was small and shiny with a friendly light");
  const read = gap.confirm("it small and shiny with a friendly light");
  assert.deepEqual(read.skipped,[1]);
  assert.equal(read.matched,8);
});

test("long end pauses keep the same PCM prefix and do not shift the final word", () => {
  for (const rate of [16000, 44100, 48000]) {
    const audio = new ReadingAudio(rate, () => false, true);
    const frame = rate / 50;
    for (let i=0; i<37; i++) audio.push(Float32Array.from({length:frame},(_,k) =>
      i<25 ? .05*Math.sin((i*frame+k)*2*Math.PI*300/rate) : 0));
    const pause = audio.snapshot();
    assert.ok(pause?.pause);
    for (let i=0; i<20; i++) audio.push(new Float32Array(frame));
    const end = audio.snapshot();
    assert.ok(end?.final && end.end > pause.end);
    assert.equal(end.voiceEnd, .5);
    assert.equal(end.samples.length, 36*frame);
    assert.deepEqual(end.samples, pause.samples);
    let text;
    audio.accept(end, {text:"oak tree", tokens:["oak"," ","tr","ee"], timestamps:[.3,.42,.58,.66]}, 1, t => {text=t;});
    assert.equal(text,"oak tree");
  }
});

import { paintWordMark, ReadingMistakes, savedWordMarks } from "../src/hooks/wordMarks.ts";

function wordMarkElement(textContent) {
  const classes = new Set();
  const attributes = new Map();
  return { textContent, classes, attributes,
    classList: { toggle: (k, set) => set ? classes.add(k) : classes.delete(k) },
    setAttribute: (k, v) => attributes.set(k, v),
    removeAttribute: k => attributes.delete(k),
  };
}

test("a provisional line stays visibly distinct until the last result, even with the marker stationary", () => {
  const words = "На лад их дело не пойдёт, И".split(" ").map(wordMarkElement);
  function draw(cursor, decisions) {
    words.forEach((el,i) => paintWordMark(el, i, 6, cursor, decisions[i]));
    assert.deepEqual(words.map(el => el.attributes.has("aria-current")), [false,false,false,false,false,false,true]);
  }
  draw(0, []);
  assert.ok(words.slice(0,6).every(el => el.classes.has("word-heard") && !el.classes.has("word-read")));
  const decisions = Array(6).fill("verified");
  decisions[2] = "skipped";
  draw(6, decisions);
  assert.equal(words.filter(el => el.classes.has("word-heard")).length, 0);
  assert.equal(words.filter(el => el.classes.has("word-read")).length, 5);
  assert.ok(words[2].classes.has("word-skipped") && !words[2].classes.has("word-read"));
  decisions[2] = "verified";
  draw(6, decisions);
  assert.ok(words[2].classes.has("word-read") && !words[2].classes.has("word-skipped"));
  // Retrying cleans up transient marks. Confirmation ahead of the visible
  // marker cannot paint the next word as already read.
  paintWordMark(words[1], 1, 0, 2, "verified");
  assert.ok(!words[1].classes.has("word-read"));
  const dash = wordMarkElement("—");
  paintWordMark(dash, 0, 1, 0);
  assert.ok(!dash.classes.has("word-heard"));
});

test("bookmark restoration paints explicit verified indices only, preserving gaps across remounts", () => {
  const marks = savedWordMarks([0,1,1,3,5,-1,2.5], 4);
  assert.deepEqual([...marks.keys()], [0,1,3]);
  assert.equal(savedWordMarks(undefined, 4).size, 0);
  for (const text of ["Лебедь, Щука и Рак. Когда", "Көлде балық көп еді. Сол", "The fish was here. When"]) {
    const words = text.split(" ").map(wordMarkElement);
    words.forEach((el,i) => paintWordMark(el, i, 4, 4, marks.get(i)));
    assert.deepEqual(words.map(el => el.classes.has("word-read")), [true,true,false,true,false]);
    assert.equal(words.filter(el => el.classes.has("word-heard")).length, 0);
    assert.ok(words[4].classes.has("word-current"));
  }
});

for (const [language, text, other] of [
  ["ru", "Кошка сидит дома.", "собака"],
  ["kk", "Мысық үйде отыр.", "күшік"],
  ["en", "Cat sits here.", "puppy"],
]) {
  test(language + " • returning at position zero keeps only previously verified words, even after remount", () => {
    const page = text.split(" ");
    const marks = savedWordMarks([0, 2, 3, -1, 2], page.length);
    for (const position of [3, 0, 1, 0]) {
      const words = page.map(wordMarkElement);
      words.forEach((el, i) => paintWordMark(el, i, position, position, marks.get(i)));
      assert.deepEqual(words.map(el => el.classes.has("word-read")), [true, false, true]);
      assert.equal(words.filter(el => el.classes.has("word-current")).length, position === 3 ? 0 : 1);
      assert.ok(words.every(el => !el.classes.has("word-mistake") && !el.classes.has("word-heard")));
    }
    const live = wordMarkElement(page[2]);
    paintWordMark(live, 2, 0, 3, "verified");
    assert.ok(!live.classes.has("word-read"), "a fresh ASR batch still follows the visible cursor");
  });

  test(language + " • only a repeated clear substitution is red, and correction clears it across page turns", () => {
    const page = text.split(" ");
    const cursor = new VerifiedReadingCursor();
    const review = new ReadingMistakes();
    cursor.setPage(page, 0, language);
    review.open("first", page);
    const speak = (words, attempt) => {
      const before = cursor.cursor;
      const result = cursor.confirm(words, true, false, attempt);
      review.observe(before, cursor.cursor, words, true, result);
      return result;
    };
    const el = wordMarkElement(page[0]);
    assert.equal(speak(other).advanced, 0);
    assert.ok(!review.has(0));
    assert.deepEqual(speak(other).skipped, [0]);
    paintWordMark(el, 0, 1, 1, "skipped", review.has(0));
    assert.ok(el.classes.has("word-mistake") && !el.classes.has("word-read"));
    review.open("next", page);
    assert.ok(!review.has(0));
    review.open("first", page);
    assert.ok(review.has(0));
    cursor.seek(0);
    assert.equal(speak(text).matched, 3);
    review.correct(0);
    paintWordMark(el, 0, 3, 3, "verified", review.has(0));
    assert.ok(el.classes.has("word-read") && !el.classes.has("word-mistake"));
    review.open("first", page);
    assert.ok(!review.has(0));
    cursor.seek(0);
    for (let i = 0; i < 2; i++) speak("[unk]", { voicedUnknown: true });
    assert.ok(!review.has(0), "speech that could not be decoded is not a proven mistake");
    paintWordMark(el, 0, 1, 1, "skipped");
    assert.ok(!el.classes.has("word-mistake") && !el.classes.has("word-read"), "manual skip stays neutral");
    for (const candidate of [page[1], page[0].slice(0, 3), "um", "[unk]"]) {
      review.observe(0, 0, candidate, true, { mismatch: candidate, struggled: [], skipped: [] });
      review.observe(0, 1, candidate, true, { mismatch: "", struggled: [0], skipped: [0] });
      assert.ok(!review.has(0), "neighbor, prefix or hesitation");
    }
  });
}

test("reader underlines remain visible on both palettes without red on every skipped or uncertain word", () => {
  const [reader, night, day] = ["reading-guide.css", "shyrak/theme.css", "shyrak/light.css"].map(
    path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8"));
  assert.match(reader, /\.word-read:not\(\.word-current\)\s*\{\s*text-decoration: underline solid var\(--read-line\)/);
  assert.match(reader, /\.word-mistake:not\(\.word-current\)\s*\{\s*text-decoration: underline wavy var\(--mistake-line\)/);
  for (const css of [reader, night, day]) {
    assert.match(css, /--read-line:\s*#[a-f0-9]+;\s*--mistake-line:\s*#[a-f0-9]+;/);
    assert.doesNotMatch(css, /:is\(\.word-error, \.word-skipped\)/);
  }
});

test("reading follows a new line before it is covered, without scrolling on each word or on pause", () => {
  const box = { left: 18, right: 98, top: 397, bottom: 435 };
  // A 400px-high book between the header at y=100 and the controls at y=500.
  const delta = revealDistance(box, 400, undefined, undefined, 100, true);
  assert.ok(delta > 30 && delta < 200);
  assert.equal(revealDistance(box, 400, undefined, undefined, 100), 0);
  const next = { ...box, left: 100, right: 190, top: box.top - delta, bottom: box.bottom - delta };
  assert.equal(revealDistance(next, 400, undefined, undefined, 100, true), 0);
  assert.equal(revealDistance({ ...box, top: 105, bottom: 599 }, 400, undefined, undefined, 100, true), 0);
  assert.equal(revealDistance({ ...box, top: 133, bottom: 175 }, 400, undefined, undefined, 100, true), 0);
});
