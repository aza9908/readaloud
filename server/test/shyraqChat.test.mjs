import { test } from "node:test";
import assert from "node:assert/strict";
import { shyraqChat } from "../shyraqChat.mjs";

test("Shyraq's chat sends only the question and story to Gemini, in the child's language", async () => {
  let sent;
  const chat = shyraqChat({ apiKey: "k", fetcher: async (url, init) => {
    sent = { url, init, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "**Молодец!** Попробуй ещё раз." }] } }] }));
  } });
  const result = await chat("family-uid", { language: "ru", question: "Почему медведь взял короб?", page: "Взял медведь короб", word: "короб", name: "Аня" });
  assert.deepEqual(result, { answer: "Молодец! Попробуй ещё раз." });
  assert.equal(sent.init.headers["x-goog-api-key"], "k");
  assert.match(sent.body.systemInstruction.parts[0].text, /Russian/);
  const prompt = JSON.stringify(sent.body.contents);
  assert.match(prompt, /короб/);
  assert.doesNotMatch(prompt, /family-uid|Аня/);
});

test("without a key, on errors and past the daily allowance the app falls back to built-in replies", async () => {
  await assert.rejects(shyraqChat({})("u", { language: "ru", question: "привет" }), { status: 503 });
  const broken = shyraqChat({ apiKey: "k", fetcher: async () => new Response("", { status: 500 }) });
  await assert.rejects(broken("u", { language: "kk", question: "сәлем" }), { status: 503 });
  await assert.rejects(broken("u", { language: "de", question: "hallo" }), { status: 400 });
  const ok = shyraqChat({ apiKey: "k", fetcher: async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hi!" }] } }] })) });
  for (let i = 0; i < 60; i++) await ok("u", { language: "en", question: "hi" });
  await assert.rejects(ok("u", { language: "en", question: "hi" }), { status: 429 });
  assert.deepEqual(await ok("other", { language: "en", question: "hi" }), { answer: "Hi!" });
});
