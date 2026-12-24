import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { readFile, writeFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { unzipSync } from "fflate";
import tar from "tar-stream";

const root = fileURLToPath(new URL("../", import.meta.url));
const models = JSON.parse(await readFile(join(root, "src/lib/deviceSpeechModels.json"), "utf8"));
const cache = join(root, ".cache/bookser-device-speech");
// The native build runs after Vite. Work only on its disposable copy, so
// previously prepared web dictation packs stay available to the website.
const ios = process.argv.includes("--ios");
const out = join(root, ios ? "dist" : "public", "assets/speech");
await Promise.all([mkdir(cache, { recursive: true }), mkdir(out, { recursive: true })]);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

async function sourceZip(model, sha256) {
  const path = join(cache, model + ".zip");
  const cached = await readFile(path).catch(() => null);
  if (cached && digest(cached) === sha256) return cached;
  const url = "https://alphacephei.com/vosk/models/" + model + ".zip";
  const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error("Could not download " + model + ": " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (digest(bytes) !== sha256) throw new Error("Unexpected checksum for " + model);
  const temporary = path + "." + randomUUID();
  await writeFile(temporary, bytes);
  await rename(temporary, path);
  return bytes;
}

for (const { model, sha256 } of Object.values(models)) {
  const target = join(out, model + "-" + sha256.slice(0, 12) + ".vosk");
  // Only a fully written archive ever appears at its public, versioned URL.
  if ((await stat(target).catch(() => null))?.size > 0) continue;
  const files = unzipSync(await sourceZip(model, sha256), {
    filter: entry => entry.name.startsWith(model + "/") && !entry.name.endsWith("/"),
  });
  const temporary = target + "." + randomUUID();
  const pack = tar.pack();
  const stream = pipeline(pack, createGzip(), createWriteStream(temporary));
  try {
    const names = Object.keys(files).sort();
    const directories = new Set(["model"]);
    for (const name of names) {
      const parts = name.slice(model.length + 1).split("/");
      if (parts.some(part => !part || part === "." || part === "..")) throw new Error("Unexpected model path");
      for (let i = 1; i < parts.length; i++) directories.add("model/" + parts.slice(0, i).join("/"));
    }
    for (const name of directories) {
      await new Promise((resolve, reject) => pack.entry({
        name: name + "/", type: "directory", mode: 0o755, mtime: new Date(0),
      }, error => error ? reject(error) : resolve()));
    }
    for (const name of names) {
      const relative = name.slice(model.length + 1);
      const data = Buffer.from(files[name].buffer, files[name].byteOffset, files[name].byteLength);
      await new Promise((resolve, reject) => pack.entry({
        name: "model/" + relative, size: data.length, mode: 0o644, mtime: new Date(0),
      }, data, error => error ? reject(error) : resolve()));
    }
    pack.finalize();
    await stream;
    await rename(temporary, target);
    console.log("Prepared " + model);
  } finally {
    pack.destroy();
    await stream.catch(() => {});
    await rm(temporary, { force: true });
  }
}

if (ios) {
  const { finishIOSSpeech } = await import("./ios-speech.mjs");
  await finishIOSSpeech(out, models);
} else {
  await import("./prepare-kazakh-dictation.mjs");
}
