import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The repo stores this 4K master in transport-sized pieces. The player always
// receives one seekable fast-start MP4, identical on the web and in Capacitor.
export function prepareIntro(root) {
  const name = "intro-story-2160-hevc.mp4";
  const output = join(root, "public", "shyrak", name);
  const digest = "4efd0602e228d83aee924a25535fbd5fd67e06aa971fc0565d4b4f858313b25c";
  const valid = data => createHash("sha256").update(data).digest("hex") === digest;
  if (existsSync(output) && valid(readFileSync(output))) return;
  const data = Buffer.concat(Array.from({ length: 6 }, (_, i) =>
    readFileSync(join(root, "scripts", "shyrak-media", "film", name + "." + (i + 1)))));
  if (!valid(data)) throw new Error("Bookser intro checksum mismatch");
  const temporary = output + "." + process.pid + ".tmp";
  writeFileSync(temporary, data);
  renameSync(temporary, output);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  prepareIntro(join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
}
