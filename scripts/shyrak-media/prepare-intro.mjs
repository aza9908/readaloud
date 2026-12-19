import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Assemble and verify each rendition before Vite copies public/. No client
// concatenation or re-encoding: each player receives a seekable fast-start MP4.
export function prepareIntro(root) {
  assemble(root, "intro-story-720.mp4", 3, "3c5dc1b0a04de3a3767dfe19d95271064c2aa8b99cb2bf456eaa6bb00ef9fccb");
  assemble(root, "intro-story-1080.mp4", 5, "742942eda92d1c62fb22a72c7953ea9dcdb7db16385ad5993de5ed3c398357e9");
  assemble(root, "intro-story-2160-hevc.mp4", 6, "2ca052c37c60928b7405247046c3e9f270d3b2034acba96f74265f54d5fc51cd");
}

function assemble(root, name, count, digest) {
  const output = join(root, "public", "shyrak", name);
  const valid = data => createHash("sha256").update(data).digest("hex") === digest;
  if (existsSync(output) && valid(readFileSync(output))) return;
  const data = Buffer.concat(Array.from({ length: count }, (_, i) =>
    readFileSync(join(root, "scripts", "shyrak-media", "film", name + "." + (i + 1)))));
  if (!valid(data)) throw new Error("Bookser intro checksum mismatch: " + name);
  const temporary = output + "." + process.pid + ".tmp";
  writeFileSync(temporary, data);
  renameSync(temporary, output);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  prepareIntro(join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
}
