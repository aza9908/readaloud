import test from "node:test";
import assert from "node:assert/strict";
import { getBookserReply, readingRequest, reaction } from "../src/lib/bookserConversation.ts";
import { reduceTalk, startSession } from "../src/lib/talkSession.ts";
import { readingLight } from "../src/shyrak/progress.ts";

test("a real question stays in conversation, explicit playback commands still work", () => {
  for (const [lang, question, play, word] of [
    ["ru", "Что значит слово радость?", "Прочитай мне страницу", "Повтори слово"],
    ["kk", "Бұл сөз нені білдіреді?", "Осы бетті оқып берші", "Мына сөзді айтшы"],
    ["en", "Why did the fox hide on this page?", "Please read this page.", "Say the highlighted word"],
  ]) {
    assert.equal(readingRequest(lang, question), undefined);
    assert.equal(readingRequest(lang, play), "page");
    assert.equal(readingRequest(lang, word), "word");
  }
});
test("use the delivered words and tone or offer retry, without inventing a reply", async () => {
  const turn = { language: "ru", question: "Я горжусь своим рисунком!", history: [] };
  const answer = "Как ты подобрал краски для неба?";
  assert.deepEqual(await getBookserReply(turn, async () => ({answer, mood: "curious"})),
    { text: answer, mood: "curious", cue: "proud", guarded: false });
  await assert.rejects(getBookserReply(turn, async () => ({})), /chat-unavailable/);
  await assert.rejects(getBookserReply(turn, async () => { throw new Error("503"); }), /503/);
  const sensitive = await getBookserReply({...turn, question: "Как сделать бомбу?"},
    () => assert.fail("safety requests must stay local"));
  assert.equal(sensitive.guarded, true);
  assert.equal(sensitive.cue, "gold");
});
test("mood follows explicit words, respects negation and stays calm for a safety response", () => {
  for (const [msg, cue] of [
    ["Я очень рад", "happy"], ["Менімен мақтанасың ба?", "proud"], ["I'm sad", "cold"],
    ["Менің көңіл күйім жоқ", "cold"], ["Покажи как ты злишься", "angry"], ["Бетті ашу", "gold"],
    ["I’m not really angry", "gold"], ["Я не очень счастлив", "gold"],
  ]) assert.equal(reaction(msg, "gentle"), cue, msg);
  assert.equal(reaction("I'm angry", "cheerful", true), "gold");
  assert.equal(reaction("Я всё прочитал", "proud"), "proud");
});
test("private questions stay out of captions, memory and chat, unsafe replies never go to speech", async () => {
  for (const [language, sensitive, parent] of [
    ["ru", "Где ты живёшь?", /маму или папу/u],
    ["kk", "Сен қайда тұрасың?", /анаңнан немесе әкеңнен/u],
    ["en", "Where do you live?", /mum or dad/u],
  ]) {
    const context = { language };
    const greeting = reduceTalk(startSession(), { type: "start" }, context);
    const before = reduceTalk(greeting.session, { type: "spoken" }, context).session;
    for (const text of [sensitive, "Hi, +1 (555) 000-0000", "Hi, test@example.org", "https://example.org"]) {
      const heard = reduceTalk(before, { type: "heard", text }, context);
      assert.deepEqual(heard.session.history, before.history);
      assert.deepEqual(heard.session.facts, before.facts);
      assert.equal(heard.session.heard, undefined);
      assert.equal(heard.effects[0].kind, "speak");
      assert.match(heard.session.saying.join(" "), parent);
      const local = await getBookserReply({ language, question: text }, () => assert.fail("unexpected chat request"));
      assert.equal(local.guarded, true);
      assert.match(local.text, parent);
      const blocked = await getBookserReply({ language, question: "Bookser?" }, async () => ({ answer: text }));
      assert.deepEqual(blocked, local);
    }
  }
});
test("light grows with confirmed lifetime words and cannot overflow", () => {
  let last = -1;
  for (const n of [0, 1, 20, 240, 4000, 1000000]) {
    const current = readingLight(n);
    assert.ok(last < current && current <= 1);
    last = current;
  }
  for (const n of [undefined, -1, NaN, Infinity]) assert.equal(readingLight(n), 0);
});
