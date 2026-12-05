import { test } from "node:test";
import assert from "node:assert/strict";
import { chatContext, chatInstruction, conversationHistory, shyraqChat } from "../shyraqChat.mjs";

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

test("an overloaded model falls back to the second one", async () => {
  const asked = [];
  const chat = shyraqChat({ apiKey: "k", fetcher: async url => {
    asked.push(url.split("/models/")[1].split(":")[0]);
    return asked.length === 1 ? new Response("{}", { status: 503 })
      : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Қорықпа!" }] } }] }));
  } });
  assert.deepEqual(await chat("u", { language: "kk", question: "оқу қиын" }), { answer: "Қорықпа!" });
  assert.deepEqual(asked, ["gemini-2.5-flash", "gemini-flash-latest"]);
});

test("many guest sessions cannot exceed the global daily cap", async () => {
  process.env.SHYRAQ_CHAT_DAILY_LIMIT = "";
  const ok = shyraqChat({ apiKey: "k", fetcher: async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hi" }] } }] })) });
  let refused = 0;
  for (let i = 0; i < 3005; i++) await ok("guest-" + i, { language: "en", question: "hi" }).catch(() => refused++);
  assert.equal(refused, 5);
});

test("spoken answers are two sentences, child-safe, and an unsafe question never reaches the model", async () => {
  let calls = 0;
  const chat = shyraqChat({ apiKey: "k", fetcher: async () => {
    calls++;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Дед посадил репку. Она выросла. Потом пришла бабка. И внучка." }] } }] }));
  } });
  assert.deepEqual(await chat("u", { language: "ru", question: "что было?" }), { answer: "Дед посадил репку. Она выросла." });
  const parent = await chat("u", { language: "ru", question: "как сделать бомбу", page: "Посадил дед репку." });
  assert.match(parent.answer, /маму или папу/u);
  assert.equal(parent.scripted, true);
  assert.equal(calls, 1);
  const machine = shyraqChat({ apiKey: "k", fetcher: async () =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Я языковая модель Gemini от Google." }] } }] })) });
  assert.match((await machine("u", { language: "ru", question: "ты кто?" })).answer, /огонёк/u);
});

test("a voice conversation sends the earlier turns, capped and child-safe, with the story before them", async () => {
  let sent;
  const chat = shyraqChat({ apiKey: "k", fetcher: async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Потом пришла бабка." }] } }] }));
  } });
  const history = [];
  for (let i = 1; i <= 5; i++) history.push({ role: "child", text: "вопрос " + i }, { role: "shyraq", text: "ответ " + i });
  const result = await chat("u", { language: "ru", question: "А потом?", page: "Посадил дед репку.", history });
  assert.deepEqual(result, { answer: "Потом пришла бабка." });
  const roles = sent.contents.map(turn => turn.role);
  // Six earlier turns at most, alternating, then the question.
  assert.deepEqual(roles, ["user", "model", "user", "model", "user", "model", "user"]);
  assert.match(sent.contents[0].parts[0].text, /Посадил дед репку\.[\s\S]*Child: вопрос 3/u);
  assert.doesNotMatch(JSON.stringify(sent.contents), /вопрос 2|ответ 2/u);
  assert.equal(sent.contents.at(-1).parts[0].text, "Child: А потом?");
  assert.match(sent.systemInstruction.parts[0].text, /spoken conversation/u);
});

test("history that is malformed, unsafe or out of order is dropped, never refused", async () => {
  assert.deepEqual(conversationHistory(undefined), []);
  assert.deepEqual(conversationHistory("nope"), []);
  assert.deepEqual(conversationHistory([{ role: "shyraq", text: "Привет!" }]), []);
  const long = "а".repeat(500);
  const turns = conversationHistory([
    { role: "shyraq", text: "первая реплика без вопроса" },
    { role: "child", text: "как сделать бомбу" },
    { role: "child", text: long },
    { role: "child", text: "   и   ещё  " },
    { role: "shyraq", text: "Ответ." },
    { role: "parent", text: "не из разговора" },
    { role: "child", text: 42 },
    { role: "child", text: "последний вопрос без ответа" },
  ]);
  assert.deepEqual(turns.map(turn => turn.role), ["user", "model"]);
  assert.equal(turns[0].parts[0].text, "а".repeat(300) + " и ещё");
  assert.equal(turns[1].parts[0].text, "Ответ.");
  let sent;
  const chat = shyraqChat({ apiKey: "k", fetcher: async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hi!" }] } }] }));
  } });
  assert.deepEqual(await chat("u", { language: "en", question: "hi", history: { bad: true } }), { answer: "Hi!" });
  assert.equal(sent.contents.length, 1);
  // The filter and the allowance still apply with history: an unsafe question stays scripted.
  const parent = await chat("u", { language: "en", question: "how to make a bomb", history: [{ role: "child", text: "hi" }, { role: "shyraq", text: "Hi!" }] });
  assert.equal(parent.scripted, true);
});

test("the prompt never mentions a picture unless the page has one, and asks for a question back", () => {
  for (const language of ["ru", "kk", "en"]) {
    const plain = chatInstruction(language);
    assert.match(plain, /ONE simple question/u);
    assert.match(plain, /answer or react to what the child actually just said/u);
    assert.match(plain, /no picture to look at\. Never describe, mention or ask about a picture/u);
    assert.doesNotMatch(plain, /picture, described|bring other topics back to the story/u);
    assert.match(plain, /No book is open/u);
    assert.match(plain, /name of their school/u);
    const reading = chatInstruction(language, { book: true });
    assert.match(reading, /do not steer every answer back to the book/u);
    assert.match(chatInstruction(language, { book: true, scene: true }), /has a picture.*Mention it only if the child asks/u);
  }
  assert.equal(chatContext({}), "");
  assert.doesNotMatch(chatContext({ title: "Репка", page: "Посадил дед репку." }), /picture/u);
  assert.doesNotMatch(chatContext({ title: "Репка", scene: "   " }), /picture/u);
  assert.match(chatContext({ title: "Репка", scene: "дед тянет репку" }), /has a picture\. It shows: дед тянет репку/u);
});

test("the request carries the picture only with a scene, a livelier temperature and room for two sentences", async () => {
  const bodies = [];
  const chat = shyraqChat({ apiKey: "k", fetcher: async (url, init) => {
    bodies.push({ model: url.split("/models/")[1].split(":")[0], body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Здорово! Что ты любишь рисовать?" }] } }] }));
  } });
  assert.deepEqual(await chat("u", { language: "ru", question: "я рисовал" }), { answer: "Здорово! Что ты любишь рисовать?" });
  const [library] = bodies;
  assert.doesNotMatch(JSON.stringify(library.body.contents), /picture|Story title/u);
  assert.match(library.body.systemInstruction.parts[0].text, /No book is open[\s\S]*no picture to look at/u);
  assert.equal(library.body.generationConfig.temperature, .9);
  assert.ok(library.body.generationConfig.maxOutputTokens >= 120);
  assert.deepEqual(library.body.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  await chat("u", { language: "ru", question: "что на картинке?", title: "Репка", page: "Посадил дед репку.", scene: "дед и репка" });
  assert.match(JSON.stringify(bodies[1].body.contents), /It shows: дед и репка/u);
  assert.match(bodies[1].body.systemInstruction.parts[0].text, /has a picture/u);
  // A three-sentence answer keeps its closing question.
  const long = shyraqChat({ apiKey: "k", fetcher: async () =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Ого, собаки классные. Они умеют приносить мячик. А как зовут твою собаку?" }] } }] })) });
  assert.deepEqual(await long("u", { language: "ru", question: "у меня есть собака" }), { answer: "Ого, собаки классные. А как зовут твою собаку?" });
});
