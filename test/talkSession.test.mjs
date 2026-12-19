import { playTickle } from "../src/lib/ticklePlayback.ts";
import { ConversationFlame, conversationTones, flameCue, flameTone, laughDuration, tickleAt, voicePitch } from "../src/lib/flameResponse.ts";
import { bodyMotion, bodyShape } from "../src/lib/drawTalkingFlame.ts";
import { createMotion } from "../src/lib/shyraqMotion.ts";
import { restingMouth } from "../src/lib/guideArticulation.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { talkGreetingClip } from "../src/lib/guideClips.ts";
import { warmGreeting } from "../src/lib/spokenTiming.ts";
import { VoiceCapture } from "../src/lib/voiceCapture.ts";
import { HISTORY_TURNS, capHistory, reduceTalk, splitReply, startSession, talkLines } from "../src/lib/talkSession.ts";

const ru = { language: "ru" };
const run = (session, events, context = ru) => {
  const effects = [];
  for (const event of events) {
    const step = reduceTalk(session, event, context);
    session = step.session;
    effects.push(...step.effects);
  }
  return { session, effects };
};

test("one tap starts the loop: greeting, then listening with no further taps", () => {
  const { session, effects } = run(startSession(), [{ type: "start" }, { type: "spoken" }], { language: "kk", title: "Батыл қоян" });
  assert.equal(effects[0].kind, "speak");
  assert.deepEqual(effects[0].sentences, ["Сәлем! Оқып отырған кітабың саған ұнай ма?"]);
  assert.deepEqual(effects[1], { kind: "listen" });
  assert.equal(session.state, "listening");
  // A second start changes nothing.
  assert.deepEqual(reduceTalk(session, { type: "start" }, ru).effects, []);
});

test("a question goes to the model with the earlier turns, the answer is spoken sentence by sentence, then he listens again", () => {
  let { session, effects } = run(startSession(), [{ type: "start" }, { type: "spoken" }, { type: "heard", text: "  Кто  посадил репку? " }]);
  assert.equal(session.state, "thinking");
  assert.deepEqual(effects.at(-1), { kind: "ask", question: "Кто посадил репку?", history: [{ role: "shyraq", text: talkLines.ru.greeting }], turn: 1, facts: [] });
  ({ session, effects } = run(session, [{ type: "answered", text: "Репку посадил дед. Она выросла большая!", turn: 1 }]));
  assert.equal(session.state, "speaking");
  assert.deepEqual(effects, [{ kind: "speak", sentences: ["Репку посадил дед.", "Она выросла большая!"], mood: "gentle" }], "an answer without a mood is said gently");
  assert.deepEqual(session.history, [{ role: "shyraq", text: talkLines.ru.greeting }, { role: "child", text: "Кто посадил репку?" }, { role: "shyraq", text: "Репку посадил дед. Она выросла большая!" }]);
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "А потом?" }]));
  assert.equal(session.state, "thinking");
  assert.deepEqual(effects.at(-1).history, [{ role: "shyraq", text: talkLines.ru.greeting }, { role: "child", text: "Кто посадил репку?" }, { role: "shyraq", text: "Репку посадил дед. Она выросла большая!" }]);
  assert.equal(effects.at(-1).turn, 2);
});

test("an answer to an older turn is ignored; an empty answer goes straight back to listening", () => {
  let { session } = run(startSession(), [{ type: "start" }, { type: "spoken" }, { type: "heard", text: "привет" }]);
  assert.deepEqual(reduceTalk(session, { type: "answered", text: "late", turn: 0 }, ru).effects, []);
  const step = reduceTalk(session, { type: "answered", text: "  ", turn: 1 }, ru);
  assert.equal(step.session.state, "listening");
  assert.deepEqual(step.effects, [{ kind: "listen" }]);
});

test("a tap while Shyraq speaks is a barge-in: he listens at once; a tap while listening changes nothing", () => {
  let { session } = run(startSession(), [{ type: "start" }]);
  assert.equal(session.state, "greeting");
  let step = reduceTalk(session, { type: "tap" }, ru);
  assert.equal(step.session.state, "listening");
  assert.deepEqual(step.effects, [{ kind: "listen" }]);
  assert.deepEqual(reduceTalk(step.session, { type: "tap" }, ru).effects, []);
  // The late "spoken" of the interrupted line must not open a second listen.
  assert.deepEqual(reduceTalk(step.session, { type: "spoken" }, ru).effects, []);
  ({ session } = run(step.session, [{ type: "heard", text: "кто ты" }, { type: "answered", text: "Я Шырақ.", turn: 1 }]));
  step = reduceTalk(session, { type: "tap" }, ru);
  assert.equal(step.session.state, "listening");
});

test("two silent listens in a row end the talk with a goodbye; a word in between resets the count", () => {
  let { session, effects } = run(startSession(), [{ type: "start" }, { type: "spoken" }, { type: "heard", text: "" }]);
  assert.equal(session.state, "speaking");
  assert.equal(session.silences, 1);
  assert.deepEqual(effects.at(-1), { kind: "speak", sentences: splitReply(talkLines.ru.unheard), mood: "gentle" });
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "привет" }]));
  assert.equal(session.silences, 0);
  ({ session, effects } = run(session, [{ type: "answered", text: "Привет!", turn: 1 }, { type: "spoken" },
    { type: "heard", text: "" }, { type: "spoken" }, { type: "heard", text: " " }]));
  assert.equal(session.state, "goodbye");
  assert.equal(session.reason, "silence");
  assert.deepEqual(effects.at(-1), { kind: "speak", sentences: splitReply(talkLines.ru.goodbyeSilent), mood: "gentle" });
  ({ session, effects } = run(session, [{ type: "spoken" }]));
  assert.equal(session.state, "ended");
  assert.deepEqual(effects, [{ kind: "end", reason: "silence" }]);
  // Nothing happens after the end.
  assert.deepEqual(reduceTalk(session, { type: "heard", text: "эй" }, ru).effects, []);
});

test("a tap during the goodbye gives the child another chance", () => {
  let { session } = run(startSession(), [{ type: "start" }, { type: "spoken" }, { type: "heard", text: "" }, { type: "spoken" }, { type: "heard", text: "" }]);
  assert.equal(session.state, "goodbye");
  const step = reduceTalk(session, { type: "tap" }, ru);
  assert.equal(step.session.state, "listening");
  assert.equal(step.session.silences, 0);
  assert.equal(step.session.reason, undefined);
});

test("the exit button ends at once; a microphone fault says one line and ends", () => {
  const { session } = run(startSession(), [{ type: "start" }, { type: "spoken" }]);
  const stopped = reduceTalk(session, { type: "stop" }, ru);
  assert.equal(stopped.session.state, "ended");
  assert.deepEqual(stopped.effects, [{ kind: "end", reason: "stopped" }]);
  const fault = run(session, [{ type: "fault" }], { language: "en" });
  assert.equal(fault.session.state, "goodbye");
  assert.deepEqual(fault.effects, [{ kind: "speak", sentences: splitReply(talkLines.en.noMicrophone), mood: "calm" }]);
  const ended = reduceTalk(fault.session, { type: "spoken" }, { language: "en" });
  assert.deepEqual(ended.effects, [{ kind: "end", reason: "microphone" }]);
});

test("history keeps only the last six turns", () => {
  let session = startSession();
  session = run(session, [{ type: "start" }, { type: "spoken" }]).session;
  for (let i = 1; i <= 5; i++) {
    session = run(session, [{ type: "heard", text: "вопрос " + i }, { type: "answered", text: "ответ " + i, turn: i }, { type: "spoken" }]).session;
  }
  assert.equal(session.history.length, HISTORY_TURNS);
  assert.deepEqual(session.history[0], { role: "child", text: "вопрос 3" });
  assert.deepEqual(session.history.at(-1), { role: "shyraq", text: "ответ 5" });
  const step = reduceTalk(session, { type: "heard", text: "вопрос 6" }, ru);
  assert.equal(step.effects[0].history.length, HISTORY_TURNS);
  assert.equal(step.effects[0].history[0].text, "вопрос 3");
  assert.equal(capHistory([{ role: "child", text: "a" }], 0).length, 0);
});

test("replies are split into sentences so the first can play while the second is synthesised", () => {
  assert.deepEqual(splitReply("Дед посадил репку. Она выросла!"), ["Дед посадил репку.", "Она выросла!"]);
  assert.deepEqual(splitReply("  без точки  "), ["без точки"]);
  assert.deepEqual(splitReply(""), []);
});

const listening = () => run(startSession(), [{ type: "start" }, { type: "spoken" }]).session;

test("an empty or meaningless transcript is answered with 'I didn't catch that', never sent to the model", async () => {
  const { talkQuestion } = await import("../src/lib/talkSession.ts");
  for (const text of ["", "  ", "[unk]", "[unk] [unk]", "м", "э ну", "...", "***"]) {
    assert.equal(talkQuestion(text), "", JSON.stringify(text));
    const step = reduceTalk(listening(), { type: "heard", text }, ru);
    assert.equal(step.session.heard, "", "the caption says nothing was heard");
    assert.deepEqual(step.effects, [{ kind: "speak", sentences: splitReply(talkLines.ru.unheard), mood: "gentle" }], JSON.stringify(text));
  }
  assert.equal(talkQuestion("[unk] кто посадил репку"), "кто посадил репку");
});

test("the caption always shows what Shyraq understood, with swear words masked", () => {
  const unmask = text => [...text].map(ch => String.fromCodePoint(ch.codePointAt(0) - 1)).join("");
  const step = reduceTalk(listening(), { type: "heard", text: `ты ${unmask("цфк")} кто` }, ru);
  assert.equal(step.session.heard, "ты *** кто");
  assert.equal(step.effects[0].question, "ты *** кто", "the model never sees the word either");
  assert.equal(talkLines.ru.heardCaption("кто ты"), "Я услышал: «кто ты»");
});

test("a failed or timed-out transcription is named as such, and two in a row end the talk with an explanation", () => {
  let { session, effects } = run(listening(), [{ type: "unheard" }]);
  assert.equal(session.trouble, "transcribe");
  assert.equal(session.silences, 0, "a server failure is not the child's silence");
  assert.deepEqual(effects, [{ kind: "speak", sentences: splitReply(talkLines.ru.transcribeFailed), mood: "gentle" }]);
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "unheard" }]));
  assert.equal(session.state, "goodbye");
  assert.equal(session.reason, "trouble");
  assert.deepEqual(effects.at(-1), { kind: "speak", sentences: splitReply(talkLines.ru.goodbyeTrouble), mood: "calm" });
  // A good turn in between resets the count.
  ({ session } = run(listening(), [{ type: "unheard" }, { type: "spoken" }, { type: "heard", text: "привет" }]));
  assert.equal(session.failures, 0);
  assert.equal(session.trouble, undefined);
});

test("no sound from the microphone and a refused microphone say different things", () => {
  const silent = reduceTalk(listening(), { type: "fault", cause: "no-input" }, ru);
  assert.equal(silent.session.trouble, "no-input");
  assert.deepEqual(silent.effects, [{ kind: "speak", sentences: splitReply(talkLines.ru.noInput), mood: "calm" }]);
  const denied = reduceTalk(listening(), { type: "fault", cause: "denied" }, ru);
  assert.equal(denied.session.trouble, "denied");
  assert.deepEqual(denied.effects, [{ kind: "speak", sentences: splitReply(talkLines.ru.noMicrophone), mood: "calm" }]);
});

test("a chat failure keeps the question ready to retry, without inventing an answer", () => {
  const before = listening();
  const request = run(before, [{ type: "heard", text: "кто ты" }]).session;
  const { session, effects } = reduceTalk(request, { type: "chatFailed", turn: 1, limited: false }, ru);
  assert.equal(session.trouble, "chat");
  assert.deepEqual(effects, [{ kind: "listen" }]);
  assert.deepEqual(session.history, before.history);
  assert.equal(session.retryQuestion, "кто ты");
  const retry = run(session, [{ type: "heard", text: session.retryQuestion }]).session;
  assert.equal(retry.history.filter(t => t.role === "child").length, 1);
  assert.equal(reduceTalk(retry, { type: "answered", turn: 1, text: "late" }, ru).session, retry);
  assert.equal(reduceTalk(retry, { type: "chatFailed", turn: 2, limited: true }, ru).session.retryQuestion, undefined);
  const answer = run(retry, [{ type: "answered", text: "Я Bookser.", turn: 2 }]).session;
  assert.equal(answer.trouble, undefined);
  assert.equal(answer.retryQuestion, undefined);
});

test("every language has the new lines", () => {
  for (const language of ["ru", "kk", "en"]) {
    const lines = talkLines[language];
    for (const key of ["noInput", "transcribeFailed", "goodbyeTrouble", "heardNothing"]) assert.ok(lines[key], language + " " + key);
    for (const trouble of ["no-input", "denied", "transcribe", "chat"]) assert.ok(lines.troubleCopy[trouble], language + " " + trouble);
  }
});

test("every line carries a mood: a cheerful greeting, the model's own mood for its answer", () => {
  let { session, effects } = run(startSession(), [{ type: "start" }]);
  assert.equal(effects[0].mood, "cheerful");
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "почему небо голубое" }, { type: "answered", text: "Это загадка неба! Как думаешь, почему?", turn: 1, mood: "curious" }]));
  assert.equal(effects.at(-1).mood, "curious");
});

test("what the child says about themselves is remembered: earlier facts first, new ones merged, sent with the question", () => {
  const earlier = [{ kind: "pet", value: "кот Барсик", say: "твой кот Барсик" }];
  let { session, effects } = run(startSession(), [{ type: "start" }, { type: "spoken" }], { language: "ru", facts: earlier });
  assert.deepEqual(session.facts, earlier);
  ({ session, effects } = run(session, [{ type: "heard", text: "мне семь лет и я люблю динозавров" }], { language: "ru", facts: earlier }));
  const kinds = effects.at(-1).facts.map(fact => fact.kind);
  assert.deepEqual(kinds, ["pet", "age", "like"]);
  assert.deepEqual(session.facts, effects.at(-1).facts);
  assert.equal(session.facts.find(fact => fact.kind === "age").value, "7");
  // A question without facts changes nothing.
  ({ session, effects } = run(session, [{ type: "answered", text: "Ррр!", turn: 1 }, { type: "spoken" }, { type: "heard", text: "а ты кто" }]));
  assert.equal(effects.at(-1).facts.length, 3);
});

test("facts are kept per profile in local storage only, and a broken value is dropped", async () => {
  const { loadFacts, saveFacts, aboutMeKey, rememberTurn } = await import("../src/lib/aboutMe.ts");
  const store = new Map();
  const storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) };
  const facts = rememberTurn([], "у меня есть кот барсик", "ru");
  saveFacts(storage, "p1", facts);
  assert.deepEqual(loadFacts(storage, "p1"), facts);
  assert.deepEqual(loadFacts(storage, "p2"), [], "another child knows nothing of it");
  assert.deepEqual([...store.keys()], [aboutMeKey("p1")]);
  store.set(aboutMeKey("p3"), "{broken");
  assert.deepEqual(loadFacts(storage, "p3"), []);
  store.set(aboutMeKey("p4"), JSON.stringify([{ kind: "like", value: "водку" }, { kind: "age", value: "7" }]));
  assert.deepEqual(loadFacts(storage, "p4"), [{ kind: "age", value: "7" }]);
  saveFacts(storage, "p1", []);
  assert.equal(store.has(aboutMeKey("p1")), false);
  assert.deepEqual(loadFacts(undefined, "p1"), []);
  assert.deepEqual(loadFacts(storage, ""), []);
});

test("the conversational flame follows positive, angry and disappointed cues in all three languages", () => {
  for (const phrase of ["Ура, у меня получилось!", "Покажи радость", "I'm happy", "Көңілді болшы", "Қуаныштымын"]) {
    assert.equal(flameCue(phrase), "happy", phrase);
  }
  for (const phrase of ["Я злюсь", "Ты злишься?", "Разозлись!", "I'm angry!", "Ашуланшы", "Стань красным"]) {
    assert.equal(flameCue(phrase), "angry", phrase);
  }
  for (const phrase of ["Мне грустно", "Я разочарован", "I'm disappointed", "Мен ренжідім", "Turn blue"]) {
    assert.equal(flameCue(phrase), "cold", phrase);
  }
  for (const phrase of ["Я не злюсь", "Не грусти!", "I'm not angry", "Don't be mad", "Ашулы емеспін", "I made a cake", "Красная шапочка", "The blue sky", ""]) {
    assert.equal(flameCue(phrase), "gold", phrase);
  }
});

const tone = (rate, hz, amplitude) => Float32Array.from({ length: 2048 }, (_, i) => amplitude * Math.sin(2 * Math.PI * i * hz / rate));
const poseInput = { mood: "listen", level: 0, listening: 0, shape: restingMouth, hit: -1, miss: -1, reduce: false };
test("pitch tracking is local and relative, a single click cannot turn the flame angry", () => {
  for (const rate of [16000, 44100, 48000]) {
    for (const hz of [120, 220, 335, 455]) {
      const estimated = voicePitch(tone(rate, hz, .1), rate);
      assert.ok(Math.abs(estimated - hz) / hz < .05, [rate, hz, estimated].join(" "));
    }
  }
  const click = new Float32Array(2048);
  click[100] = 1;
  assert.equal(voicePitch(click, 48000), 0);
  const signal = new ConversationFlame();
  signal.listen(click, 48000, .03);
  assert.equal(signal.energy, 0);
  for (let i = 0; i < 5; i++) signal.listen(tone(48000, 180, .05), 48000, .035);
  signal.listen(tone(48000, 260, .1), 48000, .07);
  assert.ok(signal.pitch > 0 && signal.energy > .5);
  signal.listen(tone(48000, 140, .03), 48000, .02);
  assert.ok(signal.pitch < 0);
  signal.quiet();
  assert.equal(signal.energy, 0);
  assert.equal(signal.pitch, 0);
});

test("flame colours blend, pauses settle, listening never drives the jaw and practice keeps the original art", () => {
  const conversation = new ConversationFlame();
  const step = createMotion(() => .3);
  const pose = t => step(t, { ...poseInput, conversation });
  assert.equal(pose(0).flame.heat, 0);
  conversation.energy = 1;
  assert.equal(pose(.05).flame.heat, 0);
  assert.equal(pose(.10).jaw, 0);
  conversation.respond("Злюсь");
  const onset = pose(.15);
  assert.ok(onset.flame.heat > 0 && onset.flame.heat < .25);
  let frame;
  for (let i = 4; i <= 26; i++) frame = pose(i / 20);
  assert.ok(frame.flame.heat > .95 && frame.p.slope < -1 && frame.flame.energy < .01);
  conversation.respond("Грустно");
  for (let i = 27; i <= 54; i++) frame = pose(i / 20);
  assert.ok(frame.flame.frost > .95 && frame.flame.heat < .02 && frame.p.slope > .9);
  conversation.respond("Ура!");
  for (let i = 55; i <= 80; i++) frame = pose(i / 20);
  assert.ok(frame.flame.joy > .95 && frame.p.smile > .8);
  assert.equal(step(4.1, poseInput).flame, undefined);
  const reduced = { ...poseInput, conversation, reduce: true };
  assert.deepEqual(step(5, reduced), step(6, reduced));
  conversation.respond("Покажи злость");
  assert.equal(step(7, reduced).flame.heat, 1);
  assert.equal(step(8, { ...reduced, level: .64 }).jaw, .64);
});

test("surprise, pride and laughter have a matching voice direction in all three languages", () => {
  for (const [cue, tone, phrases] of [
    ["surprised", "excited", ["Покажи удивление", "Ух ты!", "I'm surprised", "Таң қалдым", "Таңғалдым"]],
    ["proud", "proud", ["Я горжусь собой", "Покажи гордость", "I am proud of you", "Сені мақтан тұтамын"]],
    ["laugh", "cheerful", ["Ха-ха-ха!", "Щекотно", "Посмейся", "Tickle", "Giggle!", "Қытық", "Күлші"]],
  ]) {
    for (const phrase of phrases) assert.equal(flameCue(phrase), cue, phrase);
    assert.equal(flameTone(cue, "curious"), tone);
    assert.equal(flameTone(cue, "calm"), "calm");
  }
  for (const phrase of ["Я не удивлён", "I'm not proud", "Don't laugh", "Мақтаныш емес"]) {
    assert.equal(flameCue(phrase), "gold");
  }
  assert.equal(flameTone("gold", "curious"), "curious");
  assert.equal(flameTone("cold", "excited"), "gentle");
});

test("touch reacts once, follows the chosen recording and restores the previous pose without changing the conversation", () => {
  const tickle = tickleAt(undefined, 1, .3);
  assert.equal(tickle, tickleAt(tickle, 1.5, .7));
  const other = tickleAt(tickle, 3, .7);
  assert.notEqual(other, tickle);
  assert.equal(other.side, -tickle.side);
  const conversation = new ConversationFlame();
  conversation.respond("Удивись");
  const step = createMotion(() => .2);
  const render = (time, extras = {}) => step(time, { ...poseInput, conversation, tickle, ...extras });
  assert.ok(render(.9).p.eyes > 1.25);
  const first = render(1.15, { laughTime: .11 });
  assert.equal(first.tickleFace.beat, .65);
  assert.equal(first.jaw, 0);
  assert.ok(render(1.35).p.lids > .75);
  const still = render(1.55, { reduce: true });
  assert.equal(still.tickleFace.beat, 0);
  assert.equal(still.p.lids, 1);
  assert.deepEqual(still, render(1.7, { reduce: true }));
  assert.equal(render(2.7).p.round, 1);
  assert.equal(conversation.cue, "surprised");
  assert.equal(render(3.7, { tickle: other, laughTime: .64 }).tickleFace.beat, 1);
  assert.equal(render(4.7, { tickle: other, conversation: undefined }).flame, undefined);
  conversation.respond("Покажи гордость");
  const proud = render(6);
  assert.equal(proud.p.thumb, 1);
  assert.ok(proud.p.y < -4);
});

test("a tickle and its spoken reply leave the body and conversation animation unchanged", () => {
  for (const cue of [undefined, "gold", "angry", "cold", "proud", "surprised", "laugh"]) {
    const touched = createMotion(() => .5), normal = createMotion(() => .5);
    const conversation = cue ? Object.assign(new ConversationFlame(), { cue }) : undefined;
    const tickle = tickleAt(undefined, 0, .1, "ru");
    for (let n = 0; n < 90; n++) {
      const t = n / 30;
      const base = { ...poseInput, conversation };
      const a = touched(t, { ...base, tickle, laughTime: t < 2 ? t : undefined });
      const b = normal(t, base);
      assert.deepEqual(a.flame, b.flame);
      for (const key of ["tilt", "lift", "stretch", "glow", "sparks", "lx", "rx", "ly", "ry"]) {
        assert.equal(a.p[key], b.p[key]);
      }
      if (n === 12) assert.equal(a.p.lids, 1);
      if (n === 89) assert.deepEqual(a, b);
    }
  }
});

test("tickles fade in and out on the page, even if the voice stops or restarts mid-fade", () => {
  for (const language of ["kk", "ru", "en"]) {
    for (const fps of [30, 60, 120]) {
      const render = createMotion(() => .2);
      const tickle = tickleAt(undefined, 0, .8, language);
      let last = 0;
      render(0, poseInput);
      for (let n = 1; n <= 2 * fps; ++n) {
        const t = n / fps;
        const { tickleFace, flame } = render(t, { ...poseInput, tickle, laughTime: t });
        assert.equal(flame, undefined);
        assert.ok(tickleFace.amount >= last && tickleFace.amount - last <= 7 / fps);
        if (t < 1) assert.equal(tickleFace.side, -1);
        last = tickleFace.amount;
      }
      assert.equal(last, 1);
      for (let n = 1; n <= fps; ++n) {
        const { tickleFace } = render(2 + n / fps, { ...poseInput, tickle });
        const weight = tickleFace?.amount ?? 0;
        assert.ok(weight <= last && last - weight <= 3.2 / fps);
        if (n === 1) assert.ok(weight > .98);
        last = weight;
      }
      assert.equal(last, 0);
    }
    const step = createMotion(() => .4);
    const right = tickleAt(undefined, 1, .9, language);
    step(.95, poseInput);
    step(1, { ...poseInput, tickle: right });
    const start = step(1.04, { ...poseInput, tickle: right, laughTime: .04 });
    const stop = step(1.07, poseInput);
    assert.ok(stop.tickleFace.amount > 0 && stop.tickleFace.amount < start.tickleFace.amount);
    assert.equal(stop.tickleFace.side, -1);
    const restart = step(1.10, { ...poseInput, tickle: tickleAt(undefined, 1.1, .1, language) });
    assert.ok(restart.tickleFace.amount > stop.tickleFace.amount && restart.tickleFace.amount < 1);
    assert.equal(step(1.12, { ...poseInput, reduce: true }).tickleFace, undefined);
  }
});

test("a single laugh settles before the spoken reply in all three languages", () => {
  for (const language of ["kk", "ru", "en"]) {
    const tickle = tickleAt(undefined, 1, .3, language);
    const step = createMotion(() => .2);
    const frame = laughTime => step(1 + laughTime, { ...poseInput, tickle, laughTime }).tickleFace;
    assert.equal(frame(.22).beat, 1);
    assert.equal(frame(.46).beat, .7);
    assert.equal(frame(.65).beat, 0);
    assert.equal(frame(.82).beat, 0);
    assert.equal(laughDuration(language), .72);
  }
});

test("two mounted Bookser avatars cannot play over one another", () => {
  let starts = 0;
  const audio = () => ({ play() { starts++; this.onplaying(); return Promise.resolve(); }, pause() {} });
  const first = audio(), second = audio();
  const events = [];
  const stop = playTickle(first, played => events.push(played));
  playTickle(second, played => events.push(played))();
  assert.equal(starts, 1);
  stop();
  const release = playTickle(second, played => events.push(played));
  stop();
  playTickle(audio(), played => events.push(played))();
  assert.equal(starts, 2);
  release();
  assert.deepEqual(events, [false, true, false, true]);
});

test("a giggle releases the listening turn exactly once, including interruption and denied autoplay", async () => {
  for (const reason of ["ended", "pause", "error", "close", "blocked"]) {
    const events = [];
    const clip = {
      play: async () => {
        if (reason === "blocked") throw Object.assign(new Error(), { name: "NotAllowedError" });
        if (reason !== "error") clip.onplaying();
      },
      pause: () => clip.onpause?.(),
    };
    const cancel = playTickle(clip, (played, blocked) => events.push([played, blocked]));
    if (reason === "blocked") await Promise.resolve();
    else if (reason !== "close") clip["on" + reason]();
    cancel();
    cancel();
    assert.deepEqual(events, [[reason !== "error" && reason !== "blocked", reason === "blocked"]], reason);
    assert.equal(clip.onended, null);
  }
});

test("each greeting selects a complete recording in the right language, including books with a title in another language", () => {
  const languages = ["ru", "kk", "en"];
  for (const language of languages) for (const title of [undefined, "Батыл қоян", "The Bear Who Loved Books"]) {
    const { effects: [speech] } = reduceTalk(startSession(), { type: "start" }, { language, title });
    assert.equal(speech.sentences.length, 1);
    const part = { language, text: speech.sentences[0], mood: speech.mood };
    assert.match(part.text, { ru: /^Привет! .*\?$/u, kk: /^Сәлем! .*\?$/u, en: /^Hi! .*\?$/u }[language]);
    if (!title) assert.match(part.text, /Bookser/u);
    const clip = talkGreetingClip(part);
    assert.equal(clip, language + (title ? "-talk-book" : "-talk-hello"));
    assert.ok(readFileSync(new URL("../src/assets/guide/" + clip + ".mp3", import.meta.url)).length > 10000);
    const others = languages.filter(value => value !== language).map(language => ({ language }));
    for (const change of [...others, { text: "Сәлем!" }, { slow: true }, { mood: "calm" }, { patient: true }]) {
      assert.equal(talkGreetingClip({ ...part, ...change }), undefined);
    }
  }
});

test("a single warm source preserves every greeting sample and never pads the cached recording twice", () => {
  for (const outputLatency of [undefined, 0, .21, .8]) for (const rate of [44100, 48000]) {
    const audio = { outputLatency, createBuffer(numberOfChannels, length, sampleRate) {
      const data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return { numberOfChannels, length, sampleRate, getChannelData: i => data[i] };
    } };
    const clip = audio.createBuffer(2, 3, rate);
    clip.getChannelData(0).set([1, 0, -.5]);
    clip.getChannelData(1).set([-.5, 0, 1]);
    for (let i = 0; i < 2; i++) {
      const { padded, lead } = warmGreeting(audio, clip);
      assert.ok(lead >= .32 && lead <= .561);
      const start = Math.round(lead * rate);
      assert.equal(padded.length, start + 3);
      for (const ch of [0, 1]) {
        const data = padded.getChannelData(ch);
        assert.ok(data.subarray(0, start).every(s => s === 0));
        assert.deepEqual(data.subarray(start), clip.getChannelData(ch));
      }
    }
  }
});

test("only a completed one-piece greeting supplies the first question, in and outside a book", () => {
  for (const language of ["ru", "kk", "en"]) for (const title of [undefined, "Bookser"]) {
    const context = { language, title };
    const { session, effects } = reduceTalk(startSession(), { type: "start" }, context);
    const text = title ? talkLines[language].greetingBook(title) : talkLines[language].greeting;
    assert.deepEqual(effects[0].sentences, [text]);
    const failed = reduceTalk(session, { type: "spoken", played: false }, context);
    assert.deepEqual(failed.effects, []);
    assert.equal(failed.session.state, "retryGreeting");
    assert.deepEqual(failed.session.saying, [text]);
    assert.deepEqual(failed.session.history, []);
    const replay = reduceTalk(failed.session, { type: "replay" }, context);
    assert.deepEqual(replay.effects, effects);
    const first = reduceTalk(replay.session, { type: "spoken", played: true }, context);
    const again = reduceTalk(first.session, { type: "replay" }, context);
    assert.deepEqual(again.effects, effects);
    assert.deepEqual(reduceTalk(again.session, { type: "spoken", played: true }, context), first);
    assert.deepEqual(reduceTalk(failed.session, { type: "tap" }, context).effects, [{ kind: "listen" }]);
    assert.equal(reduceTalk(failed.session, { type: "stop" }, context).session.state, "ended");
    for (const event of [{ type: "spoken" }, { type: "tap" }]) {
      const result = run(replay.session, [event, { type: "heard", text: "ok" }], context);
      const previous = event.type === "spoken" ? [{ role: "shyraq", text }] : [];
      assert.deepEqual(result.effects.at(-1).history, previous);
    }
  }
});

for (const [language, text, question] of [
  ["kk", "Мен Bookser! Бірге оқимыз ба?", "Сен кімсің?"],
  ["ru", "Я Bookser! Почитаем вместе?", "Ты кто?"],
  ["en", "I'm Bookser! Shall we read?", "Who are you?"],
]) test(language + " failed audio can be heard again without losing a sentence or sending the child's question twice", () => {
  const context = { language };
  const answer = run(startSession(), [{ type: "start" }, { type: "spoken" }, { type: "heard", text: question },
    { type: "answered", turn: 1, text, mood: "cheerful" }], context);
  const failed = reduceTalk(answer.session, { type: "spoken", played: false }, context);
  assert.equal(failed.session.state, "retryAnswer");
  assert.deepEqual(failed.effects, []);
  const replay = reduceTalk(failed.session, { type: "replay" }, context);
  assert.deepEqual(replay.effects, [answer.effects.at(-1)]);
  const done = reduceTalk(replay.session, { type: "spoken", played: true }, context);
  assert.deepEqual(done.effects, [{ kind: "listen" }]);
  assert.deepEqual(done.session.history, answer.session.history);
  assert.deepEqual(reduceTalk(done.session, { type: "replay" }, context).effects, []);
});

test("closing during permission or listening releases the track once and leaves no pending turn", async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    for (const duringPermission of [true, false]) {
      let stopped = 0, closed = 0, allow;
      const track = { stop() { stopped++; } };
      const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
      const permission = new Promise(resolve => { allow = () => resolve(stream); });
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: () => permission } } });
      const node = { connect() {}, disconnect() {} };
      class Context {
        state = "running"; sampleRate = 44100; destination = {};
        async resume() {}
        async close() { closed++; }
        createMediaStreamSource() { return node; }
        createScriptProcessor() { return node; }
      }
      Object.defineProperty(globalThis, "window", { configurable: true, value: { AudioContext: Context, setTimeout, clearTimeout } });
      const mic = VoiceCapture.begin();
      const opening = mic.open();
      if (duringPermission) mic.close();
      allow();
      await opening;
      let heard;
      if (!duringPermission) {
        assert.ok(mic.isOpen);
        let inputReady = false;
        const ready = mic.waitForInput().then(() => { inputReady = true; });
        await Promise.resolve();
        assert.equal(inputReady, false);
        node.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048) } });
        await ready;
        assert.equal(inputReady, true);
        assert.equal(mic.waitingQuietly, false);
        heard = mic.listen({ endSilence: .8, waitForSpeech: 8, maxSeconds: 8 });
      }
      mic.close();
      mic.close();
      assert.equal(mic.isOpen, false);
      if (heard) assert.deepEqual(await heard, { segment: null, end: "stopped" });
      assert.equal(stopped, 1);
      assert.equal(closed, 1);
    }
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else delete globalThis.window;
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
  }
});

test("Russian and Kazakh replies follow the sentence and the child without changing what is said", () => {
  const tones = (reply, cue, mood) => conversationTones(splitReply(reply), cue, mood);
  assert.deepEqual(tones("Ого! Ты нашёл след. Куда он ведёт?", "happy", "cheerful"), ["excited", "gentle", "curious"]);
  assert.deepEqual(tones("Жарайсың! Қалай таптың?", "happy", "cheerful"), ["proud", "curious"]);
  assert.deepEqual(tones("Мәссаған! Қандай әдемі.", "surprised", "excited"), ["excited", "gentle"]);
  assert.deepEqual(tones("Я рядом. Хочешь рассказать?", "gold", "curious"), ["gentle", "calm"]);
  assert.deepEqual(tones("Қорықпа! Бірге оқимыз ба?", "cold", "cheerful"), ["gentle", "calm"]);
  assert.deepEqual(tones("Молодец! Повторим?", "happy", "calm"), ["calm", "calm"]);
  assert.deepEqual(tones("Не спеши. Я подожду.", "angry", "excited"), ["calm", "calm"]);
  assert.deepEqual(tones("Это правда?!", "proud", "gentle"), ["curious"]);
  assert.deepEqual(tones("Огород большой!", "gold", "gentle"), ["gentle"]);
});

test("Bookser keeps a short crown and round body through speech, tickles and reduced motion", () => {
  const resting = bodyShape(bodyMotion());
  for (const cue of ["gold", "happy", "angry", "cold", "surprised", "proud", "laugh"]) {
    const step = createMotion(() => .5);
    for (let frame = 0; frame <= 120; frame++) {
      const energy = frame < 60 ? frame / 60 : 1;
      const { p, flame } = step(frame / 60, { ...poseInput, reduce: frame === 120,
        conversation: { cue, energy, pitch: Math.sin(frame / 21) } });
      const { tipY, scaleX, scaleY } = bodyShape(bodyMotion(flame));
      assert.ok(tipY >= -207 && tipY <= -165);
      const ratio = (116 - tipY) * scaleY * (1 + p.stretch) / (250 * scaleX * (1 - p.stretch * .52));
      assert.ok(ratio > .94 && ratio < 1.24, cue + " " + ratio);
      assert.deepEqual(bodyShape(bodyMotion({ ...flame, amount: 0 })), resting);
    }
  }
});
