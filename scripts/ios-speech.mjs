import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

// Fingerprints of the deterministic tar streams produced from the source
// ZIPs pinned in deviceSpeechModels.json. Gzip output may vary by Node version.
// A stale/nonempty file copied by Vite must never silently ship in the app.
const tarHash = {
  "ru/vosk-model-small-ru-0.22": "01c8943fdb163399d22ac5cefe4b51cdd0f3bfa0ebced148ce7eadd533f9dc79",
  "kk/vosk-model-small-kz-0.42": "5ded1e707afffd3d94f6c688da6f3e196c4309e9e5929789fe24b11a3c814f68",
  "en/vosk-model-small-en-us-0.15": "80df5d7d980cd4ae59134fc944191fd62901e30b92366e81bf94ef86fd2faa20",
};

export async function finishIOSSpeech(out, models) {
  if (Object.keys(models).sort().join() !== "en,kk,ru") throw Error("Expected en, kk and ru reading packs");
  if (!(await lstat(out)).isDirectory()) throw Error("Expected generated iOS speech directory");
  const names = [], checksums = [];
  let total = 0;
  for (const [language, { model, sha256 }] of Object.entries(models)) {
    const expected = tarHash[language + "/" + model];
    if (!expected || !/^[a-f0-9]{64}$/.test(sha256)) throw Error("Unverified reading pack " + model);
    const name = model + "-" + sha256.slice(0, 12) + ".vosk";
    const path = join(out, name);
    const info = await lstat(path);
    if (!info.isFile()) throw Error("Invalid reading pack " + name);
    const compressed = createHash("sha256"), unpacked = createHash("sha256");
    const source = createReadStream(path);
    source.on("data", chunk => compressed.update(chunk));
    await pipeline(source, createGunzip(), unpacked);
    if (unpacked.digest("hex") !== expected) throw Error("Unexpected speech content in " + name);
    names.push(name);
    checksums.push(compressed.digest("hex") + "  " + name);
    total += info.size;
  }
  // Only this generated, iOS-specific output is pruned. No source files.
  for (const name of await readdir(out)) {
    if (!names.includes(name)) await rm(join(out, name), { recursive: true });
  }
  // Use the unmodified standard Apache 2.0 text already shipped in the locked dependencies.
  const apache = await readFile(new URL("../node_modules/firebase-admin/LICENSE", import.meta.url), "utf8");
  if (!apache.includes("Apache License") || !apache.includes("END OF TERMS AND CONDITIONS")) throw Error("Apache 2.0 text missing");
  const notice = [
    "Bookser on-device speech recognition", "",
    "Vosk models from Alpha Cephei (https://alphacephei.com/vosk/models).",
    ...Object.values(models).map(({ model }) => model),
    "US English model copyright 2020 Alpha Cephei Inc.",
    "Model files and original README credits are preserved in each repackaged archive.",
    "vosk-browser 0.0.8 by Ciaran O'Reilly (https://github.com/ccoreilly/vosk-browser).",
    "Bookser adapts the JavaScript worker for local loading and content security policy.",
    "", apache,
  ].join("\n");
  await writeFile(join(out, "VOSK-LICENSE.txt"), notice);
  checksums.push(createHash("sha256").update(notice).digest("hex") + "  VOSK-LICENSE.txt");
  await writeFile(join(out, "SHA256SUMS"), checksums.join("\n") + "\n");
  console.log("Verified iOS speech packs (RU, KK, EN): " + total + " bytes");
}
