import test from "node:test";
import assert from "node:assert/strict";
import { ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import { createApp } from "../app.mjs";
import { webBooks } from "../webBooks.mjs";
import { OCR_PER_BOOK } from "../books.mjs";

const page = { image: "data:image/jpeg;base64,/9j/2Q==", draftId: "draft-01" };
const sample = [
  ["ru", "Лиса читает книгу."],
  ["kk", "Әжесі кітап оқыды."],
  ["en", "The fox reads a book."],
];

test("production book imports are local, regardless of old environment keys", async () => {
  const main = await readFile(new URL("../main.mjs", import.meta.url), "utf8");
  assert.match(main, /books:\s*webBooks\(/u);
  assert.doesNotMatch(main, /GEMINI_|\bbooksService\b/u);
});

for (const origin of ["https://bookser.airl.kz", "capacitor://localhost"]) {
  test(origin + " requires authentication, web-only recognition, no external book requests", async t => {
    const calls = [];
    const network = t.mock.method(globalThis, "fetch", () => { throw Error("unexpected network"); });
    const books = webBooks({ recognize: async (...args) => {
      const [language, text] = sample[calls.length];
      calls.push(args);
      return { language, text, hasText: true };
    } });
    const app = createApp({ file: ":memory:", books, verifyIdentity: async () => ({ uid: "fixture", isAnonymous: true }) });
    t.after(() => app.emit("close"));
    let auth = {};
    async function post(path, body) {
      const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
        url: "/api/bookser/" + path, method: "POST", headers: { origin, "content-type": "application/json", ...auth },
      });
      const res = new ServerResponse(req);
      let data;
      res.end = value => { data = value ? JSON.parse(value) : {}; res.emit("close"); };
      await app.listeners("request")[0](req, res);
      const cookie = res.getHeader("set-cookie");
      if (cookie) auth = { cookie: String(cookie).split(";")[0] };
      if (data?.token) auth = { authorization: "Bearer " + data.token };
      return { status: res.statusCode, data };
    }
    assert.equal((await post("books/ocr", page)).status, 401);
    assert.equal((await post("auth/exchange", { token: "fixture" })).status, 200);
    if (origin.startsWith("capacitor")) {
      for (const path of ["books/ocr", "books/proofread", "books/cover"]) assert.equal((await post(path, page)).status, 403);
      assert.equal(calls.length, 0);
    } else {
      for (const [language, text] of sample) {
        const res = await post("books/ocr", { ...page, name: "fictional-name", title: "ignored" });
        assert.deepEqual(res, { status: 200, data: { text, language, hasText: true, mature: true, offline: false } });
        assert.deepEqual(calls.at(-1), [{ mimeType: "image/jpeg", data: "/9j/2Q==" }]);
      }
      for (const path of ["books/proofread", "books/cover"]) {
        assert.deepEqual((await post(path, { pages: ["fictional"] })).data, { offline: true, reason: "unavailable" });
      }
      assert.equal(calls.length, sample.length);
    }
    assert.equal(network.mock.callCount(), 0);
  });
}

test("local OCR rejects malformed images, filters unsafe text, preserves limits and refunds failed attempts", async () => {
  const local = webBooks();
  await assert.rejects(local("fixture", "ocr", page), { status: 415 });
  await assert.rejects(local("fixture", "ocr", { ...page, draftId: "bad!" }), { status: 400 });
  const counters = new Map();
  const books = webBooks({ counters, recognize: async () => { throw Error("private marker"); } });
  assert.deepEqual(await books("fixture", "ocr", page), { offline: true, reason: "failed" });
  assert.ok([...counters.values()].every(value => value === 0));
  const blocked = webBooks({ recognize: async () => ({ text: "Он продавал кокаин.", language: "ru", hasText: true }) });
  assert.deepEqual(await blocked("fixture", "ocr", page), { text: "", language: "ru", hasText: true, mature: true, unsafe: true, offline: false });
  const blank = webBooks({ recognize: async () => ({ text: "", language: "other", hasText: false }) });
  for (let i = 0; i < OCR_PER_BOOK; i++) {
    assert.deepEqual(await blank("fixture", "ocr", page), { text: "", language: null, hasText: false, mature: false, offline: false });
  }
  assert.deepEqual(await blank("fixture", "ocr", page), { offline: true, reason: "limit" });
  assert.equal((await blank("another", "ocr", page)).offline, false);
});
