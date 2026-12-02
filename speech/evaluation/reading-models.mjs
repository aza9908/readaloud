// Downloads the production Russian Zipformer (checksums from src/lib/russianReadingModel.json)
// into BOOKSER_ASR_MODEL_DIR/ru-zipformer-5fbd908 with the flat layout speech/model.js expects.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const spec = JSON.parse(await readFile(new URL("../../src/lib/russianReadingModel.json", import.meta.url), "utf8"));
const target = join(process.env.BOOKSER_ASR_MODEL_DIR || new URL("../models", import.meta.url).pathname, spec.directory);
await mkdir(target, { recursive: true });
for (const [file, checksum] of Object.entries(spec.files)) {
  const url = `https://huggingface.co/alphacep/vosk-model-small-streaming-ru/resolve/${spec.revision}/${file}`;
  const body = Buffer.from(await (await fetch(url)).arrayBuffer());
  if (createHash("sha256").update(body).digest("hex") !== checksum) throw new Error("Checksum mismatch for " + file);
  await writeFile(join(target, basename(file)), body);
  console.log("ok", file);
}
