import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.mjs";
import { openDatabase, RequestError } from "../store.mjs";
import { RETELL_DAILY_LIMIT, retellService } from "../retell.mjs";

const story = "Посадил дед репку. Выросла репка большая-пребольшая. Стал дед репку тянуть: тянет-потянет, вытянуть не может. "
  + "Позвал дед бабку. Бабка за дедку, дедка за репку. Позвала бабка внучку. Прибежала мышка, и вытащили репку.";
const gemini = value => async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof value === "string" ? value : JSON.stringify(value) }] } }] }));
const graded = {
  points: [
    { point: "Дед посадил репку", coverage: "full", importance: 3 },
    { point: "Репка выросла большая", coverage: "partial", importance: 2 },
    { point: "Все тянули репку вместе", coverage: "full", importance: 3 },
    { point: "Мышка помогла вытащить репку", coverage: "none", importance: 2 },
  ],
  feedback: "Здорово, про деда и репку всё понятно! А кто прибежал последним?",
};

test("evaluate sends the story and the masked retelling with a JSON schema, and computes the score itself", async () => {
  let sent;
  const retell = retellService({ apiKey: "k", fetcher: async (url, init) => {
    sent = { url, init, body: JSON.parse(init.body) };
    return gemini(graded)();
  } });
  const result = await retell("family-uid", "evaluate", { language: "ru", age: 7, title: "Репка", text: story,
    retelling: "дед посадил репку блять и потом все её тянули", name: "Аня" });
  // (3·1 + 2·0.5 + 3·1 + 2·0) / 10
  assert.deepEqual(result, { score: 70, covered: ["Дед посадил репку", "Репка выросла большая", "Все тянули репку вместе"],
    missed: ["Мышка помогла вытащить репку"], feedback: graded.feedback, offline: false });
  assert.equal(sent.init.headers["x-goog-api-key"], "k");
  const config = sent.body.generationConfig;
  assert.equal(config.responseMimeType, "application/json");
  assert.deepEqual(config.responseSchema.required, ["points", "feedback"]);
  assert.deepEqual(config.responseSchema.properties.points.items.properties.coverage.enum, ["full", "partial", "none"]);
  assert.deepEqual(config.thinkingConfig, { thinkingBudget: 0 });
  assert.match(sent.body.systemInstruction.parts[0].text, /Russian/);
  const prompt = sent.body.contents[0].parts[0].text;
  assert.match(prompt, /Посадил дед репку/u);
  assert.match(prompt, /дед посадил репку \*\*\* и потом/u);
  assert.doesNotMatch(JSON.stringify(sent.body), /блять|family-uid|Аня/u);
});

test("no key, a failing model, a malformed reply and an empty retelling fall back to the offline grader", async () => {
  const body = { language: "ru", text: story, retelling: "Дед посадил репку, она выросла большая. Дед звал бабку и внучку, а мышка помогла вытащить репку." };
  const offline = await retellService({})("u", "evaluate", body);
  assert.equal(offline.offline, true);
  assert.ok(offline.score >= 70, String(offline.score));
  let calls = 0;
  const broken = retellService({ apiKey: "k", fetcher: async () => { calls++; return new Response("", { status: 503 }); } });
  assert.equal((await broken("u", "evaluate", body)).offline, true);
  assert.equal(calls, 2, "the fallback model gets one more chance");
  const garbled = retellService({ apiKey: "k", fetcher: gemini("{not json") });
  assert.equal((await garbled("u", "evaluate", body)).offline, true);
  const thin = retellService({ apiKey: "k", fetcher: gemini({ points: [{ point: "x", coverage: "maybe", importance: 9 }], feedback: "" }) });
  assert.equal((await thin("u", "evaluate", body)).offline, true);
  calls = 0;
  const counted = retellService({ apiKey: "k", fetcher: async () => { calls++; return gemini(graded)(); } });
  const silent = await counted("u", "evaluate", { language: "ru", text: story, retelling: "сука блять" });
  assert.equal(silent.score, 0);
  assert.equal(calls, 0, "nothing to grade costs no model call");
  await assert.rejects(counted("u", "evaluate", { language: "de", text: story, retelling: "x" }), { status: 400 });
  await assert.rejects(counted("u", "evaluate", { language: "ru", text: "", retelling: "x" }), { status: 400 });
  await assert.rejects(counted("u", "nope", {}), { status: 404 });
});

test("an unsafe or machine-like feedback sentence is replaced by the built-in one", async () => {
  const retell = retellService({ apiKey: "k", fetcher: gemini({ ...graded, feedback: "Как языковая модель Gemini, я оцениваю это на 70%." }) });
  const result = await retell("u", "evaluate", { language: "ru", text: story, retelling: "дед посадил репку" });
  assert.equal(result.offline, false);
  assert.doesNotMatch(result.feedback, /модель|Gemini/u);
  assert.match(result.feedback, /Мышка помогла вытащить репку/u);
});

test("each family has a daily allowance; past it the child still gets the offline result", async () => {
  let calls = 0;
  let now = Date.parse("2026-12-05T10:00:00Z");
  const retell = retellService({ apiKey: "k", now: () => now, fetcher: async () => { calls++; return gemini(graded)(); } });
  const body = { language: "ru", text: story, retelling: "дед посадил репку" };
  for (let i = 0; i < RETELL_DAILY_LIMIT; i++) assert.equal((await retell("family", "evaluate", body)).offline, false);
  const over = await retell("family", "evaluate", body);
  assert.equal(over.offline, true);
  assert.equal(calls, RETELL_DAILY_LIMIT);
  assert.equal((await retell("other", "evaluate", body)).offline, false);
  now += 24 * 3600 * 1000;
  assert.equal((await retell("family", "evaluate", body)).offline, false);
  const capped = retellService({ apiKey: "k", globalLimit: 3, fetcher: gemini(graded) });
  const sources = [];
  for (let i = 0; i < 5; i++) sources.push((await capped("guest-" + i, "evaluate", body)).offline);
  assert.deepEqual(sources, [false, false, false, true, true]);
});

test("questions come back as who, what, how with accepted variants, once per text and day", async () => {
  let calls = 0, sent;
  const retell = retellService({ apiKey: "k", fetcher: async (url, init) => {
    calls++;
    sent = JSON.parse(init.body);
    return gemini({ questions: [
      { kind: "how", question: "Как вытащили репку?", answer: "Все вместе, с мышкой", accepted: ["вместе", "мышка помогла"] },
      { kind: "who", question: "Кто посадил репку?", answer: "Дед", accepted: ["дедушка", "дедка"] },
      { kind: "what", question: "Что выросло у деда?", answer: "Большая репка", accepted: ["репка"] },
      { kind: "what", question: "Лишний вопрос?", answer: "нет", accepted: [] },
    ] })();
  } });
  const result = await retell("u", "questions", { language: "ru", age: 6, text: story });
  assert.equal(result.offline, false);
  assert.deepEqual(result.questions.map(q => q.kind), ["who", "what", "how"]);
  assert.deepEqual(result.questions[0].accepted, ["дедушка", "дедка"]);
  assert.equal(sent.generationConfig.responseSchema.properties.questions.items.properties.kind.enum.join(), "who,what,how");
  assert.match(sent.systemInstruction.parts[0].text, /about 6/);
  await retell("u", "questions", { language: "ru", text: story });
  assert.equal(calls, 1, "the same text is not generated twice a day");
  const offline = await retellService({})("u", "questions", { language: "kk", text: "Ерте заманда Түлкі өмір сүріпті. Бір күні Түлкі Қарғаны көрді. Түлкі ірімшікті алып, қашып кетті." });
  assert.equal(offline.offline, true);
  assert.deepEqual(offline.questions.map(q => q.kind), ["who", "what", "how"]);
  assert.equal(offline.questions[0].answer, "Түлкі");
});

test("check: a clear match costs nothing, otherwise Gemini judges by meaning; profanity is masked", async () => {
  const seen = [];
  const retell = retellService({ apiKey: "k", fetcher: async (url, init) => {
    seen.push(JSON.parse(init.body));
    return gemini({ verdict: "right", feedback: "Верно! Дедушка и есть дед." })();
  } });
  const question = { language: "ru", question: "Кто посадил репку?", expected: "Дед", accepted: ["дедка"], kind: "who", text: story };
  assert.deepEqual(await retell("u", "check", { ...question, answer: "дед" }), { verdict: "right", feedback: "Верно! Молодец!", offline: true });
  assert.equal(seen.length, 0);
  assert.deepEqual(await retell("u", "check", { ...question, answer: "старичок" }), { verdict: "right", feedback: "Верно! Дедушка и есть дед.", offline: false });
  assert.equal(seen[0].generationConfig.responseSchema.properties.verdict.enum.join(), "right,partly,wrong");
  assert.match(seen[0].contents[0].parts[0].text, /The child's answer: «старичок»/u);
  await retell("u", "check", { ...question, answer: "бабка блять" });
  assert.match(seen[1].contents[0].parts[0].text, /The child's answer: «бабка \*\*\*»/u);
  await retell("u", "check", { ...question, answer: "блять" });
  assert.equal(seen.length, 2, "an answer of nothing but masked words never reaches the model");
  const down = retellService({ apiKey: "k", fetcher: async () => new Response("", { status: 500 }) });
  const fallback = await down("u", "check", { ...question, answer: "бабка" });
  assert.deepEqual([fallback.verdict, fallback.offline], ["wrong", true]);
  assert.match(fallback.feedback, /Дед/u);
  await assert.rejects(down("u", "check", { language: "ru", question: "", expected: "x", answer: "x" }), { status: 400 });
});

test("the data server serves retell routes only inside a session", async t => {
  const dir = await mkdtemp(join(tmpdir(), "bookser-retell-"));
  const file = join(dir, "test.sqlite");
  openDatabase(file).close();
  const origin = "http://127.0.0.1:4173";
  const asked = [];
  const server = createApp({ file, origin, verifyIdentity: async (token) => {
    if (token === "guest") return { uid: "guest-family", isAnonymous: true };
    throw new RequestError(401, "unauthenticated");
  }, retell: async (uid, route, body) => { asked.push([uid, route, body.language]); return { ok: route }; } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); });
  let cookie = "";
  const post = async (route, data) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/bookser/${route}`, {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(data) });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: response.status, data: await response.json() };
  };
  assert.equal((await post("retell/evaluate", { language: "ru" })).status, 401);
  assert.equal((await post("auth/exchange", { token: "guest" })).status, 200);
  for (const route of ["evaluate", "questions", "check"]) {
    assert.deepEqual(await post("retell/" + route, { language: "kk" }), { status: 200, data: { ok: route } });
  }
  assert.deepEqual(asked.map(a => a[1]), ["evaluate", "questions", "check"]);
  assert.ok(asked.every(a => a[0] === "guest-family" && a[2] === "kk"));
  assert.equal((await post("retell/other", {})).status, 404);
});
