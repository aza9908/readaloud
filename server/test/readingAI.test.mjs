import test from "node:test";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.mjs";
import { openDatabase } from "../store.mjs";
import assert from "node:assert/strict";
import { configuredReadingServices, miniProvider } from "../readingAI.mjs";
import { readingPlan } from "../readingPlan.mjs";
import { REPLY_SCHEMA } from "../shyraqChat.mjs";

// Keep the synthetic transport tests independent of production routing.
import { shyraqChat } from "../shyraqChat.mjs";
import { retellService } from "../retell.mjs";
function readingServices(provider, counters = () => undefined) {
  return {
    chat: shyraqChat({ provider, counters: counters("chat_allowance") }),
    retell: retellService({ provider, counters: counters("retell_allowance") }),
  };
}

function simulation(env,counters,transport) {
  return readingServices(miniProvider({apiKey:env.OPENAI_API_KEY,transport}),counters);
}
const uid = "fictional-family-349";
const env = { BOOKSER_OPENAI_ZDR_CONFIRMED: "1", OPENAI_API_KEY: "fake-test-key", GEMINI_API_KEY: "legacy" };
const story = { title: "Reading", text: "Mia chose stories. Tom drew stars. Rain fell outside.", language: "en" };
const facts = ["Mia chose stories", "Tom drew stars", "Rain fell outside"];
const points = facts.map(source => ({ point: source, source, evidence: source, coverage: "full", importance: 1 }));
const chat = { language: "en", page: story.text, question: "What did Tom draw?" };
const reply = { text: "Tom drew stars!", mood: "excited" };
function stub() {
  const calls = [];
  const state = { calls, value: reply, fail: "" };
  state.send = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, options, body });
    if (state.fail === "timeout") throw new DOMException("timed out", "TimeoutError");
    if (url.endsWith("/moderations")) {
      if (state.fail === "malformed") return Response.json({ results: [] });
      return Response.json({ results: [{ flagged: state.fail === (calls.length === 1 ? "input" : "output") }] });
    }
    if (state.fail === "429") return new Response("private provider details", { status: 429 });
    const content = state.fail === "refusal" ? [{ type: "refusal" }] :
      [{ type: "output_text", text: state.fail === "truncated" ? "{" : JSON.stringify(state.value) }];
    return Response.json({ status: state.fail === "incomplete" ? "incomplete" : "completed",
      output: [{ type: "message", content }], usage: { input_tokens: 67, input_tokens_details: { cached_tokens: 24 }, output_tokens: 12 } });
  };
  return state;
}

test("without an editorial provider an old client receives local conversation, never a remote request", async () => {
  for (const missing of [{ OPENAI_API_KEY: "" }, { BOOKSER_OPENAI_ZDR_CONFIRMED: "0" }, { BOOKSER_OPENAI_ZDR_CONFIRMED: undefined }]) {
    const s = stub();
    const routes = configuredReadingServices({ ...env, ...missing }, undefined, s.send);
    assert.equal((await routes.chat(uid,{...chat,...env})).scripted,true);
    assert.equal((await routes.retell(uid, "questions", story)).offline, true);
    assert.equal(s.calls.length, 0);
  }
});
test("mini handles conversation and word help with context, no raw profile, no retained response", async () => {
  const s = stub(), usage = [];
  const routes = readingServices(miniProvider({ apiKey: env.OPENAI_API_KEY, transport: s.send, report: row => usage.push(row) }));
  const history = [{ role: "child", text: "Who is Tom?" }, { role: "shyraq", text: "He likes to draw." }];
  assert.deepEqual(await routes.chat(uid, { ...chat, word: "stars", history, profileName: "private-name", age: 9,
    model: "ignored", apiKey: "ignored" }), { answer: reply.text, mood: reply.mood });
  const [before, request, after] = s.calls;
  assert.deepEqual(s.calls.map(c => c.url), ["moderations", "responses", "moderations"].map(p => "https://api.openai.com/v1/" + p));
  assert.equal(request.options.signal, before.options.signal);
  assert.equal(request.options.signal, after.options.signal);
  for (const { body, options } of s.calls) {
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer fake-test-key");
    assert.ok(!options.headers["x-goog-api-key"]);
    assert.doesNotMatch(JSON.stringify(body), /fictional-family-349|private-name|ignored|fake-test-key/);
  }
  assert.equal(request.body.model, "gpt-5.4-mini");
  assert.equal(request.body.store, false);
  assert.equal(request.body.text.format.strict, true);
  assert.equal(request.body.text.format.schema.additionalProperties, false);
  assert.equal(request.body.max_output_tokens, 400);
  assert.deepEqual(request.body.input.map(t => t.role), ["user", "assistant", "user"]);
  assert.match(request.body.input[0].content, /stars/);
  assert.deepEqual(usage, [{ input: 67, cached: 24, output: 12 }]);
});
test("any rejected or invalid answer stops at the local fallback, never a second cloud provider", async () => {
  for (const fail of ["timeout", "input", "output", "malformed", "429", "refusal", "truncated", "incomplete", "schema", "contact"]) {
    const s = stub();
    s.fail = fail;
    if (fail === "schema") s.value = { ...reply, extra: "no" };
    if (fail === "contact") s.value = { ...reply, text: "Call 123-456-7890" };
    const routes = simulation(env, undefined, s.send);
    const result = await routes.chat(uid, chat);
    assert.equal(result.scripted, true, fail);
    assert.ok(s.calls.every(c => c.url.startsWith("https://api.openai.com/")));
    assert.equal(s.calls.length, ["timeout", "input", "malformed"].includes(fail) ? 1 : fail === "output" ? 3 : 2);
    assert.doesNotMatch(JSON.stringify(result), /private provider|fake-test-key|123-456/);
  }
});
test("contact details do not leave the server even for moderation", async () => {
  const s = stub();
  const routes = simulation(env, undefined, s.send);
  for (const question of ["My name is Example", "меня зовут Пример", "менің атым Мысал", "user@example.org", "+7 (777) 123-45-67"]) {
    assert.equal((await routes.chat(uid, { ...chat, question })).scripted, true);
  }
  assert.equal(s.calls.length, 0);
});
test("retell credit requires evidence, and a rejected quote cannot be praised or sent to the client", async () => {
  const s = stub();
  const routes = simulation(env, undefined, s.send);
  s.value = { points, feedback: "Everything was correct!" };
  const result = await routes.retell(uid, "evaluate", { ...story, retelling: "Mia chose stories. Tom never drew stars." });
  assert.equal(result.offline, false);
  assert.equal(result.score, 33);
  assert.deepEqual(result.covered, [facts[0]]);
  assert.deepEqual(result.missed, facts.slice(1));
  assert.doesNotMatch(JSON.stringify(result), /Everything was correct|never drew|evidence|source/);
  const shape = s.calls[1].body.text.format.schema;
  assert.equal(shape.properties.points.items.additionalProperties, false);
  assert.ok(shape.properties.points.items.required.includes("evidence"));
  assert.doesNotMatch(JSON.stringify(shape), /propertyOrdering/);
  s.fail = "429";
  assert.equal((await routes.retell(uid, "evaluate", { ...story, retelling: story.text })).offline, true);
});
test("short questions, literacy sets and semantic checks all reach mini, even with a legacy credential present", async () => {
  const s = stub(), { retell } = simulation(env, undefined, s.send);
  s.value = { questions: ["who", "what", "how"].map((kind, i) => ({ kind, question: "Question " + i + "?", answer: facts[i], accepted: ["she", "Темір емес", "Мира"] })) };
  const short = await retell(uid, "questions", story);
  assert.equal(short.questions.length, 3);
  assert.deepEqual(short.questions[0].accepted, ["Мира"]);
  await retell(uid, "questions", story);
  assert.equal(s.calls.length, 3);
  await retell(uid, "questions", { ...story, age: 10 });
  assert.equal(s.calls.length, 6);
  s.value = { items: readingPlan(7).map(({ task }, i) => ({ task, question: "What are stars " + i + "?", answer: "stars",
    wrongOne: "pencils", wrongTwo: "turtles", passage: 0, word: "stars", otherText: "" })) };
  const v = await retell(uid, "questions", { ...story, format: "reading-v2", age: 7, passages: [story.text] });
  assert.equal(v.items.filter(Boolean).length, 10);
  s.value = { verdict: "wrong", feedback: "Think of Tom." };
  const r = await retell(uid, "check", { ...story, question: "Who drew stars?", expected: "Tom", answer: "Not Tom" });
  assert.equal(r.offline, false);
  assert.equal(r.verdict, "wrong");
  assert.equal(s.calls.filter(c => c.body.model === "gpt-5.4-mini").length, 4);
});
test("strict responses reject unexpected values and unknown moods", async () => {
  const s = stub();
  s.value = { text: "Yes!", mood: "unknown" };
  const mini = miniProvider({ apiKey: "test", transport: s.send });
  await assert.rejects(mini.json({ system: "Respond", turns: [{ role: "user", parts: [{ text: "Stars?" }] }],
    schema: REPLY_SCHEMA, timeout: 1000, budget: 100 }), /reading-invalid/);
});

test("HTTP session and quotas wrap the mini route, with books kept separate", async t => {
  const dir = await mkdtemp(join(tmpdir(), "bookser-reading-"));
  const file = join(dir, "db.sqlite");
  t.after(() => rm(dir, { recursive: true, force: true }));
  openDatabase(file).close();
  const origin = "http://127.0.0.1:4173";
  const network = stub();
  const allowances = new Map();
  const services = simulation(env, name => {
    const values = new Map();
    allowances.set(name, values);
    return values;
  }, network.send);
  const server = createApp({ file, origin, ...services,
    verifyIdentity: async () => ({ uid, isAnonymous: true }),
    books: async () => ({ separate: true }),
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  let cookie = "";
  async function call(route, body) {
    const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/bookser/" + route, {
      method: "POST", headers: { origin, "content-type": "application/json", cookie }, body: JSON.stringify(body),
    });
    if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
    return { status: response.status, data: await response.json() };
  }
  assert.equal((await call("shyraq/chat", chat)).status, 401);
  assert.equal(network.calls.length, 0);
  assert.equal((await call("auth/exchange", { token: "fake" })).status, 200);
  assert.equal((await call("shyraq/chat", chat)).data.answer, reply.text);
  network.value = { points, feedback: "All right!" };
  const result = await call("retell/evaluate", { ...story, retelling: story.text });
  assert.equal(result.data.score, 100);
  assert.equal(result.data.offline, false);
  assert.equal((await call("books/ocr", {})).data.separate, true);
  assert.equal(network.calls.length, 6);
  for (const kind of ["chat_allowance", "retell_allowance"]) {
    assert.equal([...allowances.get(kind).values()][0], 1);
  }
});
