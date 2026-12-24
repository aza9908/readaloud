import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { finishIOSSpeech } from "../scripts/ios-speech.mjs";

const models = JSON.parse(await readFile(new URL("../src/lib/deviceSpeechModels.json", import.meta.url), "utf8"));
const filename = ({ model, sha256 }) => model + "-" + sha256.slice(0, 12) + ".vosk";

test("iOS cannot silently lose a language or substitute a pack from a different language", async t => {
  const out = await mkdtemp(join(tmpdir(), "bookser-language-"));
  t.after(() => rm(out, { recursive:true, force:true }));
  for (const language of ["ru", "kk", "en"]) {
    const rest = { ...models };
    delete rest[language];
    await assert.rejects(finishIOSSpeech(out, rest), /Expected en, kk and ru/);
  }
  await assert.rejects(finishIOSSpeech(out, { ru:models.kk, kk:models.ru, en:models.en }), /Unverified reading pack/);
  await assert.rejects(finishIOSSpeech(out, models), { code:"ENOENT" });
});

test("a nonempty wrong model with the correct versioned filename cannot enter the app", async t => {
  const out = await mkdtemp(join(tmpdir(), "bookser-invalid-"));
  t.after(() => rm(out, { recursive:true, force:true }));
  for (const model of Object.values(models)) await writeFile(join(out, filename(model)), gzipSync("incorrect model"));
  await assert.rejects(finishIOSSpeech(out, models), /Unexpected speech content/);
  await assert.rejects(readFile(join(out, "SHA256SUMS")), {code:"ENOENT"});
});
