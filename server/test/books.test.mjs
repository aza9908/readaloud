import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.mjs";
import { createStore, openDatabase, RequestError } from "../store.mjs";
import { booksService, COVER_DAILY_LIMIT, COVERS_PER_BOOK, coverPrompt, OCR_PER_BOOK, pagePhoto, PROOFREAD_DAILY_LIMIT, smallEdit } from "../books.mjs";

const answer = value => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof value === "string" ? value : JSON.stringify(value) }] } }] }));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64").toString("base64");
const picture = (mimeType = "image/png") => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Here you go" }, { inlineData: { mimeType, data: PNG } }] } }] }));
const pages = ["Жил был кот. Кот любил малоко.", "Однажды кот пашёл гулять , и встретил пса."];
const tale = { language: "ru", title: "Кот и пёс", firstPage: pages[0], draftId: "draft-12345", variant: 0 };

test("proofread asks with a JSON schema and keeps only exact, small corrections", async () => {
  let sent;
  const books = booksService({ apiKey: "k", fetcher: async (url, init) => {
    sent = { url, body: JSON.parse(init.body), key: init.headers["x-goog-api-key"] };
    return answer({ changes: [
      { original: "любил малоко", corrected: "любил молоко", kind: "spelling" },
      { original: "пашёл гулять ,", corrected: "пошёл гулять,", kind: "spelling" },
      // A rewrite, a quote that is not in the text and a doubled quote are all ignored.
      { original: "Жил был кот.", corrected: "В одной деревне жил да был серый пушистый кот.", kind: "spelling" },
      { original: "летал в небе", corrected: "летал в небе.", kind: "punctuation" },
      { original: "любил малоко", corrected: "любил молоко", kind: "spelling" },
    ] });
  } });
  const result = await books("family", "proofread", { language: "ru", pages });
  assert.equal(sent.key, "k");
  assert.match(sent.url, /gemini-2\.5-flash:generateContent$/);
  assert.equal(sent.body.generationConfig.responseMimeType, "application/json");
  assert.deepEqual(sent.body.generationConfig.responseSchema.properties.changes.items.required, ["original", "corrected", "kind"]);
  assert.deepEqual(sent.body.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  assert.match(sent.body.systemInstruction.parts[0].text, /Never rephrase/);
  assert.equal(sent.body.contents[0].parts[0].text, pages.join("\n\n"));
  assert.deepEqual(result.changes.map(change => [change.id, change.original, change.corrected]),
    [["c0", "любил малоко", "любил молоко"], ["c1", "пашёл гулять ,", "пошёл гулять,"]]);
  assert.equal(result.text, "Жил был кот. Кот любил молоко.\n\nОднажды кот пошёл гулять, и встретил пса.");
  assert.equal(result.checkedPages, 2);
  assert.equal(result.offline, false);
});

test("Kazakh proofreading is told about Kazakh letters", async () => {
  let instruction;
  const books = booksService({ apiKey: "k", fetcher: async (url, init) => {
    instruction = JSON.parse(init.body).systemInstruction.parts[0].text;
    return answer({ changes: [{ original: "кус ушты", corrected: "құс ұшты", kind: "orthography" }] });
  } });
  const result = await books("family", "proofread", { language: "kk", pages: ["Бір кус ушты."] });
  assert.match(instruction, /ә ғ қ ң ө ұ ү һ і/);
  assert.deepEqual(result.changes.map(change => change.corrected), ["құс ұшты"]);
});

test("small edits only: a correction keeps the words, a rewrite does not", () => {
  assert.equal(smallEdit("малоко", "молоко"), true);
  assert.equal(smallEdit("кус ушты", "құс ұшты"), true);
  assert.equal(smallEdit("Жил был кот.", "Жил-был кот."), true);
  assert.equal(smallEdit("кот спал", "собака громко лаяла"), false);
  assert.equal(smallEdit("кот", "кот"), false);
});

test("proofread falls back: malformed JSON tries the next model, then answers offline without spending the allowance", async () => {
  const asked = [];
  const books = booksService({ apiKey: "k", proofreadLimit: 1, fetcher: async url => {
    asked.push(url.match(/models\/([^:]+)/)[1]);
    return answer("not json {");
  } });
  const first = await books("family", "proofread", { language: "ru", pages });
  assert.deepEqual(asked, ["gemini-2.5-flash", "gemini-flash-latest"]);
  assert.deepEqual([first.offline, first.reason, first.changes], [true, "failed", []]);
  // The failed call was given back, so the one allowed call is still there.
  const ok = booksService({ apiKey: "k", proofreadLimit: 1, fetcher: async () => answer({ changes: [] }) });
  assert.equal((await ok("family", "proofread", { language: "ru", pages })).offline, false);
  assert.deepEqual(await ok("family", "proofread", { language: "ru", pages }).then(r => [r.offline, r.reason]), [true, "limit"]);
});

test("proofread without a key, past the limit, or on an unsafe tale never calls the model", async () => {
  let calls = 0;
  const fetcher = async () => { calls++; return answer({ changes: [] }); };
  assert.deepEqual(await booksService({ fetcher })("u", "proofread", { language: "en", pages: ["A cat sat."] }).then(r => [r.offline, r.reason]), [true, "unavailable"]);
  const books = booksService({ apiKey: "k", fetcher });
  for (let i = 0; i < PROOFREAD_DAILY_LIMIT; i++) await books("u", "proofread", { language: "en", pages: ["A cat sat."] });
  assert.deepEqual(await books("u", "proofread", { language: "en", pages: ["A cat sat."] }).then(r => [r.offline, r.reason]), [true, "limit"]);
  assert.equal((await books("other-family", "proofread", { language: "en", pages: ["A cat sat."] })).offline, false, "the limit is per family");
  const before = calls;
  assert.deepEqual(await books("x", "proofread", { language: "ru", pages: ["Кот сказал: блядь."] }).then(r => [r.offline, r.reason]), [true, "unsafe"]);
  assert.equal(calls, before);
  await assert.rejects(books("x", "proofread", { language: "de", pages: ["x"] }), { status: 400 });
  await assert.rejects(books("x", "proofread", { language: "ru", pages: [] }), { status: 400 });
});

test("cover asks the image model for a 3:2 picture with no text and returns it as a data URL", async () => {
  let sent;
  const books = booksService({ apiKey: "k", fetcher: async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return picture(); } });
  const result = await books("family", "cover", tale);
  assert.match(sent.url, /gemini-3\.1-flash-lite-image:generateContent$/);
  assert.deepEqual(sent.body.generationConfig, { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "3:2" } });
  const prompt = sent.body.contents[0].parts[0].text;
  assert.match(prompt, /no text, letters, numbers/);
  assert.match(prompt, /No real people/);
  assert.match(prompt, /films, cartoons, games/);
  assert.match(prompt, /Title: Кот и пёс/);
  assert.equal(result.offline, false);
  assert.equal(result.image, `data:image/png;base64,${PNG}`);
  assert.notEqual(coverPrompt({ ...tale, variant: 1 }), coverPrompt(tale), "another variant asks for another composition");
});

test("cover handles odd answers: text only or a wrong type falls back to the second model, then offline", async () => {
  const asked = [];
  const books = booksService({ apiKey: "k", fetcher: async url => {
    asked.push(url.match(/models\/([^:]+)/)[1]);
    return asked.length === 1 ? answer("I cannot draw that") : picture("image/gif");
  } });
  assert.deepEqual(await books("family", "cover", tale), { offline: true, reason: "failed" });
  assert.deepEqual(asked, ["gemini-3.1-flash-lite-image", "gemini-2.5-flash-image"]);
  const second = booksService({ apiKey: "k", fetcher: async url => /lite/.test(url) ? new Response("busy", { status: 503 }) : picture("image/jpeg") });
  assert.match((await second("family", "cover", tale)).image, /^data:image\/jpeg;base64,/);
});

test("covers: three per book, a daily cap per family, failures given back, unsafe titles refused", async () => {
  let calls = 0, fail = false;
  const books = booksService({ apiKey: "k", fetcher: async () => { calls++; return fail ? new Response("x", { status: 500 }) : picture(); } });
  for (let i = 0; i < COVERS_PER_BOOK; i++) assert.equal((await books("family", "cover", { ...tale, variant: i })).offline, false);
  assert.deepEqual(await books("family", "cover", { ...tale, variant: 3 }), { offline: true, reason: "limit" });
  // Other drafts of the same family until the family's daily cap.
  let made = COVERS_PER_BOOK;
  for (let draft = 0; made < COVER_DAILY_LIMIT; draft++) {
    for (let i = 0; i < COVERS_PER_BOOK && made < COVER_DAILY_LIMIT; i++, made++) {
      assert.equal((await books("family", "cover", { ...tale, draftId: "another-" + draft })).offline, false);
    }
  }
  assert.deepEqual(await books("family", "cover", { ...tale, draftId: "one-more-draft" }), { offline: true, reason: "limit" });
  fail = true;
  for (let i = 0; i < 5; i++) assert.deepEqual(await books("neighbour", "cover", tale), { offline: true, reason: "failed" });
  fail = false;
  assert.equal((await books("neighbour", "cover", tale)).offline, false, "failed pictures did not use up the book's three");
  const before = calls;
  assert.deepEqual(await books("x", "cover", { ...tale, title: "Как убить соседа" }), { offline: true, reason: "unsafe" });
  assert.deepEqual(await books("x", "cover", { ...tale, firstPage: "Он продавал кокаин." }), { offline: true, reason: "unsafe" });
  assert.equal(calls, before);
  assert.deepEqual(await booksService({})("x", "cover", tale), { offline: true, reason: "unavailable" });
  await assert.rejects(books("x", "cover", { ...tale, draftId: "../x" }), { status: 400 });
});

test("the book store refuses an unsafe own book and a cover that is not a picture", async t => {
  const dir = await mkdtemp(join(tmpdir(), "bookser-books-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const db = openDatabase(join(dir, "store.sqlite"));
  t.after(() => db.close());
  const store = createStore(db);
  const book = { ownerId: "fam", isCustom: true, title: "Кот", language: "ru", pages: ["Жил-был кот."], coverUrl: null };
  const save = (id, data) => store.commit("fam", [], [{ kind: "set", path: "books/" + id, data }]);
  save("ok", book);
  save("webp", { ...book, coverUrl: "data:image/webp;base64,UklGRg==" });
  assert.throws(() => save("swear", { ...book, pages: ["Кот сказал: блядь."] }), error => error instanceof RequestError && error.status === 422 && error.code === "unsafe-content");
  assert.throws(() => save("html", { ...book, coverUrl: "data:text/html;base64,PHNjcmlwdD4=" }), { status: 400 });
  assert.throws(() => save("js", { ...book, coverUrl: "javascript:alert(1)" }), { status: 400 });
  assert.equal(store.document("fam", "books/webp").data.coverUrl, "data:image/webp;base64,UklGRg==");
  // Private to the family.
  assert.throws(() => store.document("someone-else", "books/webp"), { status: 403 });
  assert.equal(store.collection("someone-else", { path: "books" }).length, 0);
});

test("the data server serves book routes only inside a session", async t => {
  const dir = await mkdtemp(join(tmpdir(), "bookser-books-app-"));
  const file = join(dir, "test.sqlite");
  openDatabase(file).close();
  const origin = "http://127.0.0.1:4173";
  const asked = [];
  const server = createApp({ file, origin, verifyIdentity: async token => {
    if (token === "guest") return { uid: "guest-family", isAnonymous: true };
    throw new RequestError(401, "unauthenticated");
  }, books: async (uid, route, body) => { asked.push([uid, route, body.pages?.length]); return { ok: route }; } });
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
  assert.equal((await post("books/proofread", { language: "ru" })).status, 401);
  assert.equal((await post("auth/exchange", { token: "guest" })).status, 200);
  // A whole tale fits in a proofreading request (larger than the 32 KB of other AI routes).
  const long = Array.from({ length: 30 }, () => "Жили-были дед да баба. ".repeat(40));
  assert.deepEqual(await post("books/proofread", { language: "ru", pages: long }), { status: 200, data: { ok: "proofread" } });
  assert.deepEqual(await post("books/cover", { language: "ru" }), { status: 200, data: { ok: "cover" } });
  // A shrunk page photo (about a megabyte of base64) fits; past the cap the request is refused.
  assert.deepEqual(await post("books/ocr", { image: "data:image/jpeg;base64," + "A".repeat(1_300_000), draftId: "draft-1" }), { status: 200, data: { ok: "ocr" } });
  assert.equal((await post("books/ocr", { image: "data:image/jpeg;base64," + "A".repeat(1_600_000), draftId: "draft-1" })).status, 413);
  assert.deepEqual(asked, [["guest-family", "proofread", 30], ["guest-family", "cover", undefined], ["guest-family", "ocr", undefined]]);
});

const JPEG = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString("base64");

test("ocr: one page photo read with a JSON schema; type checked by its bytes; nothing but the picture is sent", async () => {
  let sent;
  const books = booksService({ apiKey: "k", fetcher: async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return answer({ hasText: true, text: "Жили-были   дед да баба.\n\n\n\nБыла у них курочка Ряба.", language: "ru", mature: false });
  } });
  const result = await books("family", "ocr", { image: JPEG, draftId: "draft-12345" });
  assert.deepEqual(result, { text: "Жили-были дед да баба.\n\nБыла у них курочка Ряба.", language: "ru", hasText: true, mature: false, offline: false });
  assert.match(sent.url, /gemini-2\.5-flash:generateContent$/);
  assert.equal(sent.body.contents[0].parts[0].inlineData.mimeType, "image/jpeg");
  assert.deepEqual(sent.body.generationConfig.responseSchema.required, ["hasText", "text", "language", "mature"]);
  assert.ok(!JSON.stringify(sent.body).includes("family"), "no account in the request");
  // A PNG called JPEG, HTML, or a picture over the cap is refused before any model call.
  assert.equal(pagePhoto("data:image/jpeg;base64," + Buffer.from("<html>").toString("base64")), null);
  assert.equal(pagePhoto("data:text/html;base64,PGh0bWw+"), null);
  assert.equal(pagePhoto("data:image/jpeg;base64," + Buffer.alloc(1024 * 1024 + 1, 0xff).toString("base64")), null);
  await assert.rejects(books("family", "ocr", { image: "data:image/gif;base64,R0lGOD", draftId: "draft-12345" }), { status: 415 });
  await assert.rejects(books("family", "ocr", { image: JPEG }), { status: 400 });
});

test("ocr: no text, mature pages, swearing, offline and the per-book cap", async () => {
  const reply = { value: { hasText: false, text: "", language: "other", mature: false } };
  let calls = 0;
  const books = booksService({ apiKey: "k", fetcher: async () => { calls++; return answer(reply.value); } });
  assert.deepEqual(await books("f", "ocr", { image: JPEG, draftId: "draft-a1" }), { text: "", language: null, hasText: false, mature: false, offline: false });
  reply.value = { hasText: true, text: "Волк съел бабушку.", language: "ru", mature: true };
  assert.equal((await books("f", "ocr", { image: JPEG, draftId: "draft-a1" })).mature, true);
  reply.value = { hasText: true, text: "Кот сказал: блядь.", language: "ru", mature: false };
  assert.deepEqual(await books("f", "ocr", { image: JPEG, draftId: "draft-a1" }), { text: "", language: "ru", hasText: true, mature: true, unsafe: true, offline: false });
  assert.deepEqual(await booksService({})("f", "ocr", { image: JPEG, draftId: "draft-a1" }), { offline: true, reason: "unavailable" });
  // A malformed answer is not counted against the family.
  const broken = booksService({ apiKey: "k", ocrPerBook: 1, fetcher: async () => answer("not json") });
  assert.deepEqual(await broken("f", "ocr", { image: JPEG, draftId: "draft-b1" }), { offline: true, reason: "failed" });
  const capped = booksService({ apiKey: "k", fetcher: async () => answer({ hasText: true, text: "Кот.", language: "ru", mature: false }) });
  for (let i = 0; i < OCR_PER_BOOK; i++) assert.equal((await capped("f", "ocr", { image: JPEG, draftId: "draft-c1" })).offline, false);
  assert.deepEqual(await capped("f", "ocr", { image: JPEG, draftId: "draft-c1" }), { offline: true, reason: "limit" });
  assert.equal((await capped("f", "ocr", { image: JPEG, draftId: "draft-c2" })).offline, false, "another book has its own allowance");
  assert.ok(calls >= 3);
});

test("an own book can be renamed by its family, and nothing else about it changes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "bookser-rename-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const db = openDatabase(join(dir, "store.sqlite"));
  t.after(() => db.close());
  const store = createStore(db);
  const book = { ownerId: "fam", isCustom: true, title: "Кот", language: "ru", pages: ["Жил-был кот."], coverUrl: null };
  store.commit("fam", [], [{ kind: "set", path: "books/b1", data: book }]);
  store.commit("fam", [], [{ kind: "update", path: "books/b1", data: { title: "Кот и мышь" } }]);
  assert.equal(store.document("fam", "books/b1").data.title, "Кот и мышь");
  assert.throws(() => store.commit("fam", [], [{ kind: "update", path: "books/b1", data: { pages: ["Другое."] } }]), { status: 403 });
  assert.throws(() => store.commit("fam", [], [{ kind: "update", path: "books/b1", data: { title: "Кот", ownerId: "x" } }]), { status: 403 });
  assert.throws(() => store.commit("fam", [], [{ kind: "update", path: "books/b1", data: { title: "блядь" } }]), { status: 422 });
  assert.throws(() => store.commit("other", [], [{ kind: "update", path: "books/b1", data: { title: "Мой" } }]), { status: 403 });
});
