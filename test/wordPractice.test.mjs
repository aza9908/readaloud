import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_TRIES, ROUND_SIZE, STARTER_WORDS, pickRound, practiceIntro, practiceLines, practicePool, practiceReply, practiceStep,
  practiceWord, startPractice, wantsMore, wantsPractice, wantsToStop } from "../src/lib/wordPractice.ts";
import { reduceTalk, startSession, talkLines } from "../src/lib/talkSession.ts";
import { isProfane } from "../server/profanity.mjs";

test("each language has 30+ distinct, clean starter words a child can say", () => {
  for (const [language, words] of Object.entries(STARTER_WORDS)) {
    assert.ok(words.length >= 30, language);
    assert.equal(new Set(words).size, words.length, language + " duplicates");
    for (const word of words) {
      assert.ok(!isProfane(word), word);
      assert.ok(practiceWord(word, language).parts.length >= 1, word);
    }
  }
});

test("the pool puts the book's words first, then shuffled starters, without duplicates or junk", () => {
  const pool = practicePool("ru", ["«Пребольшая»,", "пребольшая", "ок", "корзинка"], 7);
  assert.deepEqual(pool.slice(0, 2).map(w => w.word), ["пребольшая", "корзинка"], "a sentence capital is dropped");
  assert.equal(new Set(pool.map(w => w.word.toLowerCase())).size, pool.length);
  assert.ok(pool.length >= 30);
  assert.deepEqual(practicePool("en", [], 1).map(w => w.word), practicePool("en", [], 1).map(w => w.word), "deterministic per seed");
  assert.notDeepEqual(practicePool("en", [], 1).map(w => w.word), practicePool("en", [], 2).map(w => w.word), "seeds differ");
  const word = practiceWord("корзинка", "ru");
  assert.deepEqual(word.parts, ["кор", "зин", "ка"]);
  assert.equal(word.stressed, 1);
  assert.match(word.spoken, /и́/u);
});

test("rounds take five words each and wrap around the pool", () => {
  const pool = practicePool("kk", [], 3);
  const first = pickRound(pool, 0);
  const second = pickRound(pool, 1);
  assert.equal(first.length, ROUND_SIZE);
  assert.ok(!second.some(word => first.includes(word)));
  assert.equal(pickRound(pool.slice(0, 3), 0).length, 3);
  assert.deepEqual(pickRound([], 0), []);
  assert.equal(startPractice([]), null);
});

test("right: praise and next; wrong once: by syllables; wrong twice: move on kindly; silence: the word again", () => {
  const pool = practicePool("ru", ["корзинка", "машина", "ракета", "собака", "корова"], 0);
  let state = startPractice(pool);
  const intro = practiceIntro("ru", state);
  assert.equal(intro.at(-1).text, "корзинка");
  assert.equal(intro.at(-1).slow, true);

  let step = practiceStep(state, "said");
  assert.equal(step.outcome, "correct");
  assert.match(practiceReply("ru", state, step)[0].text, new RegExp(practiceLines.ru.praise.join("|")));
  assert.equal(practiceReply("ru", state, step).at(-1).text, "машина");
  state = step.state;

  step = practiceStep(state, "other");
  assert.equal(step.outcome, "retry");
  const retry = practiceReply("ru", state, step);
  assert.equal(retry[0].text, "Почти! Послушай по слогам:");
  assert.deepEqual(retry[1].syllables, ["ма", "ши\u0301", "на"], JSON.stringify(retry[1]));
  assert.equal(retry[1].text, "ма-ши\u0301-на", "the bubble shows the syllables exactly as they are said");
  assert.equal(retry[1].voice, "маши\u0301на", "the whole stressed word");
  state = step.state;

  const silent = practiceStep(state, "silent");
  assert.equal(silent.outcome, "again");
  assert.equal(silent.state, state, "silence is not a miss");
  assert.equal(practiceReply("ru", state, silent).at(-1).text, "машина");

  step = practiceStep(state, "other");
  assert.equal(MAX_TRIES, 2);
  assert.equal(step.outcome, "moveOn");
  assert.match(practiceReply("ru", state, step)[0].text, /трудное|не страшно/iu);
  assert.equal(step.state.index, 2);
  assert.deepEqual(step.state.results, ["said", "missed"]);
  state = step.state;

  for (const hearing of ["said", "said"]) state = practiceStep(state, hearing).state;
  const before = state;
  step = practiceStep(state, "said");
  assert.equal(step.finished, true);
  const summary = practiceReply("ru", before, step).map(part => part.text).join(" ");
  assert.match(summary, /Правильно 4 из 5/u);
  assert.match(summary, /ещё/u);
});

test("voice requests: start, stop and 'more' in three languages, without false starts", () => {
  for (const [language, text] of [["ru", "Давай потренируем слова!"], ["ru", "давай поиграем в слова"], ["ru", "давай потренируемся"],
    ["kk", "сөз үйренейік"], ["kk", "Сөздерді жаттығайық"], ["en", "let's practise words"], ["en", "Can we practice some words?"]]) {
    assert.ok(wantsPractice(text, language), text);
  }
  for (const [language, text] of [["ru", "у меня сегодня тренировка по футболу"], ["ru", "я люблю слова"], ["en", "I have football practice"], ["kk", "мен жаттығу жасадым"]]) {
    assert.ok(!wantsPractice(text, language), text);
  }
  assert.ok(wantsToStop("хватит", "ru"));
  assert.ok(wantsToStop("давай просто поболтаем", "ru"));
  assert.ok(wantsToStop("болды", "kk"));
  assert.ok(wantsToStop("let's chat", "en"));
  assert.ok(!wantsToStop("машина", "ru"));
  assert.ok(wantsMore("ещё", "ru"));
  assert.ok(wantsMore("давай ещё раз", "ru"));
  assert.ok(wantsMore("тағы", "kk"));
  assert.ok(wantsMore("more please", "en"));
  assert.ok(!wantsMore("нет, давай поболтаем", "ru"));
  assert.ok(!wantsMore("я ел кашу", "ru"));
});

const pool = practicePool("ru", ["корзинка", "машина", "ракета", "собака", "корова", "малина"], 0);
const context = { language: "ru", title: "Репка", pool };
const run = (session, events) => {
  const effects = [];
  for (const event of events) {
    const step = reduceTalk(session, event, context);
    session = step.session;
    effects.push(...step.effects);
  }
  return { session, effects };
};

test("in the talk: a voice request starts the game, words are said slowly, a round ends with a summary and chat resumes", () => {
  let { session, effects } = run(startSession(), [{ type: "start" }, { type: "spoken" }, { type: "heard", text: "давай потренируем слова" }]);
  assert.equal(session.state, "speaking");
  assert.ok(session.practice);
  let speak = effects.at(-1);
  assert.equal(speak.kind, "speak");
  assert.equal(speak.parts.at(-1).text, "корзинка");
  assert.equal(speak.parts.at(-1).slow, true);
  assert.ok(!effects.some(effect => effect.kind === "ask"), "the game never goes to the model");

  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "корзинка" }]));
  assert.match(effects.at(-1).sentences[0], /Молодец|Отлично|Здорово|Вот это да/u);
  assert.equal(session.heard, "корзинка");
  // A near miss of a long word still counts (warm-up rule); a different word does not.
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "мышина" }]));
  assert.match(effects.at(-1).sentences[0], /Молодец|Отлично|Здорово|Вот это да/u, "one letter off a long word counts");
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "лопата" }]));
  assert.equal(effects.at(-1).sentences[0], "Почти! Послушай по слогам:");
  assert.ok(effects.at(-1).parts[1].syllables.length >= 3);
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "ракета" }]));
  for (const word of ["собака", "корова"]) ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: word }]));
  assert.equal(session.practice, undefined);
  assert.equal(session.rounds, 1);
  assert.equal(session.offerMore, true);
  assert.match(effects.at(-1).sentences.join(" "), /Правильно 5 из 5/u);

  // "ещё" starts round two with new words; "хватит" leaves it with a chat question.
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "ещё" }]));
  assert.ok(session.practice);
  assert.notEqual(effects.at(-1).parts.at(-1).text, "корзинка");
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "хватит" }]));
  assert.equal(session.practice, undefined);
  assert.match(effects.at(-1).sentences.join(" "), /давай поболтаем!.*\?$/u);
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "я люблю кошек" }]));
  assert.equal(effects.at(-1).kind, "ask", "chat goes to the model again");
});

test("in the talk: the button starts and leaves the game; two silences still say goodbye; no pool, no game", () => {
  let { session, effects } = run(startSession(), [{ type: "start" }, { type: "practise" }]);
  assert.ok(session.practice, "the button works even during the greeting");
  assert.equal(session.state, "speaking");
  assert.deepEqual(reduceTalk(session, { type: "practise" }, context).effects, [], "a second tap changes nothing");
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "" }]));
  assert.equal(effects.at(-1).sentences[0], practiceLines.ru.silent);
  ({ session, effects } = run(session, [{ type: "spoken" }, { type: "heard", text: "" }]));
  assert.equal(session.state, "goodbye");
  assert.deepEqual(effects.at(-1).sentences.join(" "), talkLines.ru.goodbyeSilent);

  ({ session } = run(startSession(), [{ type: "start" }, { type: "spoken" }, { type: "practise" }, { type: "chat" }]));
  assert.equal(session.practice, undefined);
  assert.equal(session.state, "speaking");
  assert.deepEqual(reduceTalk(startSession(), { type: "practise" }, context).effects, [], "not before the talk starts");
  assert.deepEqual(reduceTalk(run(startSession(), [{ type: "start" }]).session, { type: "practise" }, { language: "ru" }).effects, []);
  // A late answer from the model after the game started is ignored.
  ({ session } = run(startSession(), [{ type: "start" }, { type: "spoken" }, { type: "heard", text: "привет" }, { type: "practise" }]));
  assert.deepEqual(reduceTalk(session, { type: "answered", text: "Привет!", turn: 1 }, context).effects, []);
});
