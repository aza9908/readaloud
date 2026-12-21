import test from "node:test";
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { localOcr } from "../localOcr.mjs";

// Small 1-bit test images, rendered from the three synthetic sentences below.
const printed = [
  ["ru", "Лиса читает книгу.", "iVBORw0KGgoAAAANSUhEUgAAAkAAAABkAQAAAABGQ7KSAAAB+ElEQVR42u3WMY7bMBAFUCounCIAb7BzEYFzplxg5YULNYF5JW0UmNeQ1kVaqhtgCf6AtLxJFTMLFUnAKX/xisHMYBQ2KlWhClWoQhWqUIUqVKEKvQc6KPpfoT5WqACygYXxBCywLraqiXsEmpSGkxyR+tj5Ekh40EFxhkKrGq8w7TPkc0TqU7eUQYedKMqQtKqZVDc0GZr+DPK8H31cIRaMwr2HA9z3HBEFvpRBNM/QGfIscIG1ZMitUCyDJkPLZYUmFvSRKXRvkC+GzoZfAZuhFxYgmhWyKboQgVwhhBt0vkL8LujUMhD0T0iMUpwgSpEjgu6LIaXhYd2JBUGt0MBe6QxZWwI9tAxRGvKo3QMLpg83qEuQLYVOpmV4sgnL0GBS0xzwlRJEROipFJphEZQ+GxYc4wpdm50gVwJ9eTT8OkIDvc1QHw1doX6BPXMxFA1LhmC/PbLAvs1RGshzR4QXLoAO0dCyQkNMUFqRDI0L7FAG2UhPkWke4y+Q3KA5QSDCdBfSGdLjHDL0nKDe8/G6/csN8p3+PSQ60jHyYZfOzw0aFA9NhtJhey6DKFIfedC+SSNnxwRNe5p2GUqndswQ7kFdhoRD3ibrEpQuGV2hzysk96DSkq2+keWvgy5bQeNGUNxvBemtIKp/doUqVKEKVahC/zz0A0nwvLkkpj6NAAAAAElFTkSuQmCC"],
  ["kk", "Әжесі кітап оқыды.", "iVBORw0KGgoAAAANSUhEUgAAAkAAAABkAQAAAABGQ7KSAAACMklEQVR42u3WsY6bQBAG4CEuaKLQprA8r3GFdfss9wjuKBCL5IIu+wj3Kj5R+DWweIDY3RSj/XO7HHdJioAvlLsSDRKfWGbmZwkrLUpQghKUoAQlKEEJSlCCPgVtPm6cAXjzSUjIrgP1xOtAJy3WgY5o1/nYLbp1oALDOtAzLoNaJwa9PUPtjz1l2IAI8AW4cxA0mQButiFvF62LPkfDZ2j9bU+ZUISuGfh4B3TttS6aDaiI0CNlPdkA9QTO74G0qmx78dyeoVVtBBc1LMCLWOYAPd/mISWiVwh8VdMFyBtB5yPUqtmZAPFCyFelZ1E7nKFlgM4j5Py90D48XtqfE4QJ4p1dDBlcsT94o2UYET2MEAeo8Ly9D9oePNEIPUVIIsTg72g4QtkiqMl1gvIAeZqgLJaeb0I8A/kAnf6Crl9+g0hgbkLFEujrkxrIx9ZOjx9bc1IGCO0cxLj47cFP0GHsownaWhcKeROc5zo7QKH8ELyXv32v2s44fYhQ52Zj5EWrsg59FBsyjIgbodBH7PwIDW422I5SVTVLFaE4a07fIMPs9EHtkjc6IhetTfE2a/Vj2NoItWq4WAydtLhqzXk/Tn+9M4Ljlafpd05KQazaMPs7uqnlJhvzyAboNDZkyKNjQ9ITlVTMQULmNWrfE9J+M4J+E6GQkF2TjRDPQcjQhcxm9IiZbSSMWoBCZg9NPkJ2Fvr3GuKl9r9PIwlatgb4daB0qk1QghKUoAQlKEF/rF/t5Lkzdhq8vAAAAABJRU5ErkJggg=="],
  ["en", "The fox reads a book.", "iVBORw0KGgoAAAANSUhEUgAAAkAAAABkAQAAAABGQ7KSAAACVklEQVR42u3WMY7bMBAF0FEURCVTptrJETZdikXmWikM08EWKnWlNVjoGmJ4AaqbguAPKMnxIoWVZLdK6MY2RD9I5PwPE17pRRWqUIUqVKEKVahCFarQX0BKdCfr1+mXy8lePvH2Hn4POr0WRC+CkCRvkHkZlH9C/A9CX7gcvTboMkfkz/YMtEgPdrJAFOCOES3OCEluQvcdTgxttIGZke+FRMnGt/bEwKkDPpQFmSSovQlRk8lAm0jWeOSPD8SRZCJLHUAtQA2oS8Qh3n601mfuAfYqvUN+cxDjE7vpyD0yO6CdMj+qmOBvQ2ZO1gHssow9slH0IXOvR3HI4oEuJgkRfXC3IY5qA8BjZjegbPjowIMeJSDZGTB6sH7GGPodSBUe4B7sDTLPKPdn0nE5oxng9NXOM1ww+1BZPsBEXqByf5yOfIUQPdx33oWo2SApj0YtUoHasuC8QQFh2oFE4wYNKsgyUZuJOVsSYGpWSAtk/hiKTYGezDJDV2jYhZZEXSAPTFyg1CK38xXy/R6kG7RstsxlY5iTxSOSzNc92pujZ1A5/vJTt0J+naPLqYWwD21z5PoFcuMyR9ZDbbmi2xz5XWhZPmYuEZEIN2Ye0uECGU3rZMc9KMmaNS6hFbX9mJaslYicAROT+JI13YX4cU1/qRFR6Zyyi0d2SPINKPWwpF8t34ZyaR7e+kgSmYl47aNU5uh9u/VRkh2oNCRYm6VqBSSxHeI7ezLI9OlZQ+5DpZ0ZXRK1WfCEZIZ0t3T2kz7r7Mxc/x9VqEIVqlCFKlShCv3X0A9R7JqnvVuzggAAAABJRU5ErkJggg=="],
];
const page = { mimeType: "image/png", data: printed[0][2] };
const pack = (type, bytes) => ({ mimeType: "image/" + type, data: bytes.toString("base64") });

function fixture(t) {
  const calls = [];
  t.mock.method(childProcess, "spawn", (bin, args, options) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.kill = signal => {
      child.killedBy = signal;
      queueMicrotask(() => child.emit("close", null));
    };
    child.finish = (text, code = 0) => {
      child.stdout.write(Buffer.from(text));
      child.emit("close", code);
    };
    calls.push({ child, bin, args, options });
    return child;
  });
  return calls;
}

test("page bytes go only to the local process's stdin, without shell, secrets or log output", async t => {
  const calls = fixture(t);
  for (const [language, text, data] of printed) {
    const run = localOcr({ mimeType: "image/png", data });
    const { child, bin, args, options } = calls.at(-1);
    assert.equal(bin, process.env.BOOKSER_TESSERACT_BIN || "/usr/bin/tesseract");
    assert.deepEqual(args, ["stdin", "stdout", "-l", "kaz+rus+eng", "--psm", "3"]);
    assert.equal(options.shell, false);
    assert.deepEqual(options.env, { OMP_THREAD_LIMIT: "1", LANG: "C.UTF-8" });
    assert.deepEqual(options.stdio, ["pipe", "pipe", "ignore"]);
    assert.deepEqual(child.stdin.read(), Buffer.from(data, "base64"));
    child.finish("12\r\n\r\n" + text + "\f\n");
    assert.deepEqual(await run, { hasText: true, text, language, mature: true });
  }
});

test("blank pages and page numbers provide no transcript", async t => {
  const calls = fixture(t);
  const run = localOcr(page);
  calls[0].child.finish("\n  42 \n\f");
  assert.deepEqual(await run, { hasText: false, text: "", language: "other", mature: false });
});

test("reject incorrect MIME, corrupt framing, animations, excessive dimensions and large uploads before spawning", async t => {
  const calls = fixture(t);
  const b = Buffer.from(page.data, "base64");
  const wide = Buffer.from(b);
  wide.writeUInt32BE(1601, 16);
  const animated = Buffer.from(b);
  animated.write("acTL", 37);
  const large = Buffer.alloc(1024 * 1024 + 1);
  for (const photo of [null, {}, { ...page, data: page.data + " " },
    pack("jpeg", b), pack("webp", b), pack("gif", b), pack("png", large),
    pack("png", wide), pack("png", animated), pack("png", b.subarray(0, b.length - 2)),
    pack("jpeg", Buffer.from("ffd8ffc0000b080064777701011100ffda0008010100003f003fffd9", "hex")),
    pack("webp", Buffer.from("5249464612000000574542505650384c060000002fffffff0000", "hex")),
  ]) await assert.rejects(localOcr(photo), /invalid-image/u);
  assert.equal(calls.length, 0);
});

test("supported JPEG and WebP headers let the native decoder validate the image", async t => {
  const calls = fixture(t);
  for (const photo of [
    pack("jpeg", Buffer.from("ffd8ffc0000b080064006401011100ffda0008010100003f003fffd9", "hex")),
    pack("webp", Buffer.from("5249464612000000574542505650384c060000002f0000000000", "hex")),
  ]) {
    const run = localOcr(photo);
    calls.at(-1).child.finish("", 1);
    await assert.rejects(run, /ocr-unavailable/u);
  }
  assert.equal(calls.length, 2);
});

test("no transcript is exposed on spawn errors, broken pipes, excessive output, exit error or truncation", async t => {
  const calls = fixture(t);
  for (const fail of [
    child => child.emit("error", new Error("sensitive errno")),
    child => child.stdin.emit("error", new Error("broken pipe")),
    child => child.stdout.write(Buffer.alloc(65537)),
    child => child.finish("private text", 2),
    child => child.finish("private text".repeat(1000)),
  ]) {
    const run = localOcr(page);
    fail(calls.at(-1).child);
    await assert.rejects(run, { message: "ocr-unavailable" });
  }
});

test("a missing local engine returns a generic error and frees capacity", async t => {
  const old = process.env.BOOKSER_TESSERACT_BIN;
  t.after(() => {
    if (old == null) delete process.env.BOOKSER_TESSERACT_BIN;
    else process.env.BOOKSER_TESSERACT_BIN = old;
  });
  process.env.BOOKSER_TESSERACT_BIN = "/dev/null/no-tesseract";
  await assert.rejects(localOcr(page), { message: "ocr-unavailable" });
  await assert.rejects(localOcr(page), { message: "ocr-unavailable" });
});

test("one decoder per process, cancellation before and during a page, timeout releases capacity", async t => {
  const calls = fixture(t);
  const cancel = new AbortController();
  await assert.rejects(localOcr(page, { signal: AbortSignal.abort() }), { name: "AbortError" });
  assert.equal(calls.length, 0);
  const active = localOcr(page, { signal: cancel.signal });
  await assert.rejects(localOcr(page), /ocr-busy/u);
  cancel.abort();
  await assert.rejects(active, { name: "AbortError" });
  assert.equal(calls[0].child.killedBy, "SIGKILL");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const hung = localOcr(page);
  t.mock.timers.tick(15000);
  await assert.rejects(hung, /ocr-unavailable/u);
  assert.equal(calls[1].child.killedBy, "SIGKILL");
  const next = localOcr(page);
  calls[2].child.finish("Now working.");
  assert.equal((await next).text, "Now working.");
});

// BOOKSER_OCR_NATIVE_TEST=1 node --test server/test/localOcr.test.mjs
for (const [language, sentence, data] of printed) {
  test("Tesseract reads printed text in " + language, { skip: process.env.BOOKSER_OCR_NATIVE_TEST !== "1" }, async () => {
    const result = await localOcr({ mimeType: "image/png", data });
    assert.equal(result.language, language);
    assert.equal(result.text.replace(/\p{P}/gu, ""), sentence.replace(/\p{P}/gu, ""));
    assert.equal(result.mature, true);
  });
}
