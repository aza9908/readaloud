// The same Azhar take for a word, its slow replay and its syllables.
// Only the practice catalogue supplies filenames. Never open a user-supplied path.
const { createHash } = require("node:crypto");
const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

const AZHAR = "biokABXKofsvZPlKbROC";
const installed = path.join(__dirname, "kk-practice");
const folder = existsSync(installed) ? installed : path.join(__dirname, "../server/deploy/kk-practice");

function loadPractice(directory) {
  const takes = new Map();
  const manifest = path.join(directory, "timings.json");
  if (!existsSync(manifest)) return takes; // A standalone speech server can still synthesise.
  const times = JSON.parse(readFileSync(manifest, "utf8"));
  for (const [split, ends] of Object.entries(times)) {
    const parts = split.split("·");
    const word = parts.join("");
    if (!/^[а-яёәғқңөұүһі-]+$/u.test(word) || parts.length !== ends.length ||
        !ends.every((end, i) => Number.isInteger(end) && end > (ends[i - 1] ?? 0))) {
      throw new Error("Invalid Kazakh syllable timings for " + split);
    }
    const audio = readFileSync(path.join(directory, word + ".mp3"));
    const segments = ends.map((end, i) => ({ start: (ends[i - 1] ?? 0) / 1000, end: end / 1000 }));
    // Invalidate only this word when either the take or its cuts change.
    const version = createHash("sha256").update(audio).update(JSON.stringify([split, ends])).digest("hex");
    takes.set(word, { split, audio, segments, version });
  }
  return takes;
}

const catalogue = loadPractice(folder);
function kazakhTake(voice, text, separated = false) {
  if (voice !== AZHAR) return;
  const key = text.normalize("NFC").toLowerCase().replace(/[‐‑]/gu, "-");
  const take = catalogue.get(separated ? key.replaceAll("·", "") : key);
  if (take && (!separated || take.split === key)) return take;
}

module.exports = { AZHAR, kazakhTake };
