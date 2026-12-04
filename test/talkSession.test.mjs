import { test } from "node:test";
import assert from "node:assert/strict";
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
  assert.match(effects[0].sentences.join(" "), /Батыл қоян/u);
  assert.deepEqual(effects[1], { kind: "listen" });
  assert.equal(session.state, "listening");
  // A second start changes nothing.
  assert.deepEqual(reduceTalk(session, { type: "start" }, ru).effects, []);
});

test("a question goes to the model with the earlier turns, the answer is spoken sentence by sentence, then he listens again", () => {
  let { session, effects } = run(startSession(), [{ type: "start" }, { type: "spoken" }, { type: "heard", text: "  Кто  посадил репку? " }]);
  assert.equal(session.state, "thinking");
  assert.deepEqual(effects.at(-1), { kind: "ask", question: "Кто посадил репку?", history: [], turn: 1 });
  ({ session, effects } = run(session, [{ type: "answered", text: "Репку посадил дед. Она выросла большая!", turn: 1 }]));
  assert.equal(session.state, "speaking");
  assert.deepEqual(effects, [{ kind: "speak", sentences: ["Репку посадил дед.", "Она выросла большая!"] }]);
  assert.deepEqual(session.history, [{ role: "child", text: "Кто посадил репку?" }, { role: "shyraq", text: "Репку посадил дед. Она выросла большая!" }]);
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "А потом?" }]));
  assert.equal(session.state, "thinking");
  assert.deepEqual(effects.at(-1).history, [{ role: "child", text: "Кто посадил репку?" }, { role: "shyraq", text: "Репку посадил дед. Она выросла большая!" }]);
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
  assert.deepEqual(effects.at(-1), { kind: "speak", sentences: splitReply(talkLines.ru.unheard) });
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "привет" }]));
  assert.equal(session.silences, 0);
  ({ session, effects } = run(session, [{ type: "answered", text: "Привет!", turn: 1 }, { type: "spoken" },
    { type: "heard", text: "" }, { type: "spoken" }, { type: "heard", text: " " }]));
  assert.equal(session.state, "goodbye");
  assert.equal(session.reason, "silence");
  assert.deepEqual(effects.at(-1), { kind: "speak", sentences: splitReply(talkLines.ru.goodbyeSilent) });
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
  assert.deepEqual(fault.effects, [{ kind: "speak", sentences: splitReply(talkLines.en.noMicrophone) }]);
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
  assert.equal(step.effects[0].history.length, HISTORY_TURNS - 1);
  assert.equal(step.effects[0].history[0].text, "ответ 3");
  assert.equal(capHistory([{ role: "child", text: "a" }], 0).length, 0);
});

test("replies are split into sentences so the first can play while the second is synthesised", () => {
  assert.deepEqual(splitReply("Дед посадил репку. Она выросла!"), ["Дед посадил репку.", "Она выросла!"]);
  assert.deepEqual(splitReply("  без точки  "), ["без точки"]);
  assert.deepEqual(splitReply(""), []);
});
