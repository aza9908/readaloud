import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { gunzipSync } from "node:zlib";
import tar from "tar-stream";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const spec = JSON.parse(await readFile(join(root, "src/lib/kazakhDictationModel.json"), "utf8"));
const out = join(root, "public/assets/speech", spec.directory);
await mkdir(out, { recursive: true });
async function matches(file, wanted) {
  const hash = createHash("sha256");
  try { for await (const chunk of createReadStream(file)) hash.update(chunk); }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
  return hash.digest("hex") === wanted;
}
async function fetchFile(destination, url, name, checksum) {
  const file = join(destination, name);
  if (await matches(file, checksum)) return;
  const temporary = file + "." + randomUUID();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(300000) });
    if (!response.ok || !response.body) throw Error("Download failed: " + name + " " + response.status);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary));
    if (!await matches(temporary, checksum)) throw Error("Checksum mismatch: " + name);
    await rename(temporary, file);
  } finally { await rm(temporary, {force: true}); }
}

const base = "https://huggingface.co/i2z1/gigaam-multilingual-ctc-onnx-int8/resolve/" + spec.modelRevision + "/";
for (const [name, hash] of Object.entries(spec.files)) await fetchFile(out, base + name, name, hash);
await fetchFile(out, base + "LICENSE", "GigaAM-LICENSE", spec.modelLicenseSha256);

const runtimeReady = await Promise.all(Object.entries(spec.runtime).map(([name, hash]) => matches(join(out,name), hash)));
if (!runtimeReady.every(Boolean)) {
  const response = await fetch(spec.runtimeUrl, {signal: AbortSignal.timeout(90000)});
  if (!response.ok) throw Error("Could not download the Sherpa browser runtime");
  const archive = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(archive).digest("hex") !== spec.runtimeSha256) throw Error("Unexpected Sherpa runtime archive");
  const entries = tar.extract();
  const found = new Set();
  const unpack = (async () => {
    for await (const entry of entries) {
      const name = entry.header.name.split("/").pop();
      const store = Object.hasOwn(spec.runtime, name) && entry.header.type === "file";
      const chunks = [];
      for await (const chunk of entry) if (store) chunks.push(chunk);
      if (!store) continue;
      const bytes = Buffer.concat(chunks);
      if (createHash("sha256").update(bytes).digest("hex") !== spec.runtime[name]) throw Error("Unexpected runtime file: " + name);
      const temp = join(out, name + "." + randomUUID());
      try { await writeFile(temp,bytes); await rename(temp,join(out,name)); }
      finally { await rm(temp,{force:true}); }
      found.add(name);
    }
  })();
  entries.end(gunzipSync(archive));
  await unpack;
  if (found.size !== Object.keys(spec.runtime).length) throw Error("Incomplete Sherpa browser runtime");
}

const russian = JSON.parse(await readFile(join(root, "src/lib/russianReadingModel.json"), "utf8"));
const russianOut = join(root, "public/assets/speech", russian.directory);
const russianRepo = "https://huggingface.co/alphacep/vosk-model-small-streaming-ru";
await mkdir(russianOut, { recursive: true });
await Promise.all(Object.entries(russian.files).map(([name, hash]) =>
  fetchFile(russianOut, russianRepo + "/resolve/" + russian.revision + "/" + name, basename(name), hash)));
await writeFile(join(russianOut, "NOTICE"),
  "Vosk small streaming Russian 0.54 (Zipformer2) by Alpha Cephei Inc\n" +
  "Apache License 2.0. See the license shipped with the Sherpa runtime.\n" +
  russianRepo + "/tree/" + russian.revision + "\n");
