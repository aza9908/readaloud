// Packs DUMP lines (cursor-latency.mjs / engine-sim.mjs) into GitHub annotations, so the server
// answers of a run can be replayed elsewhere (stuck-words.mjs) without the log store: page, truth and
// the answers only (no tracker features), gzip + base64, in chunks of 48,000 characters.
// Usage: node speech/evaluation/dump-pack.mjs DUMPS.log TITLE [KIND=warning]   (prints ::KIND lines; KIND plain: the slim DUMP lines)
// Unpack: node speech/evaluation/dump-pack.mjs --unpack CHUNKS.txt > DUMPS.log (one chunk per line, in order)
import { readFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";

const [file, title, kind = "warning"] = process.argv.slice(2);
if (file === "--unpack") {
  const chunks = readFileSync(title, "utf8").split("\n").map(line => line.trim()).filter(Boolean);
  process.stdout.write(gunzipSync(Buffer.from(chunks.join(""), "base64")).toString("utf8"));
} else {
  const lines = readFileSync(file, "utf8").split("\n").filter(line => line.includes("DUMP {")).map(line => {
    const dump = JSON.parse(line.slice(line.indexOf("DUMP {") + 5));
    const { hops, ...rest } = dump;
    // Answers ("d") and the words heard after them ("t", which move the purple focus).
    return "DUMP " + JSON.stringify({ ...rest, events: dump.events.filter(event => event[0] === "d" || event[0] === "t") });
  });
  if (kind === "plain") { for (const line of lines) console.log(line); process.exit(0); }
  const packed = gzipSync(lines.join("\n"), { level: 9 }).toString("base64");
  const size = 48000, parts = Math.ceil(packed.length / size);
  for (let i = 0; i < parts; i++) console.log(`::${kind} title=${title} ${i + 1}/${parts}::${packed.slice(i * size, (i + 1) * size)}`);
}
