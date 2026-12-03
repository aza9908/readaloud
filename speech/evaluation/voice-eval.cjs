// Picks the clearest guide voice objectively: each candidate reads real book sentences,
// GigaAM v2 transcribes them back, and the character/word error rates say how intelligible
// the voice is. Samples are written for people to listen to.
// Usage: node voice-eval.cjs CANDIDATES.json SENTENCES.json OUT_DIR
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { openRecognizer } = require("../model");
const [candidatesFile, sentencesFile, out] = process.argv.slice(2);
const candidates = JSON.parse(fs.readFileSync(candidatesFile, "utf8"));
const sentences = JSON.parse(fs.readFileSync(sentencesFile, "utf8"));
fs.mkdirSync(out, { recursive: true });
const recognizer = openRecognizer();
const norm = text => text.normalize("NFKC").toLowerCase().replace(/ё/g, "е").match(/[\p{L}]+/gu) ?? [];
function edits(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

(async () => {
  const report = [];
  for (const voice of candidates) {
    let we = 0, words = 0, ce = 0, chars = 0, seconds = 0;
    const misheard = [];
    for (const [i, text] of sentences[voice.language].entries()) {
      const args = ["--model", voice.model, "--length_scale", voice.speed ?? "1", "--noise_scale", voice.noise ?? ".667",
        "--noise_w", voice.rhythm ?? ".8", "--sentence_silence", ".2", "--output_file", "/tmp/voice.wav"];
      if (voice.speaker !== undefined) args.push("--speaker", String(voice.speaker));
      const synth = spawnSync(process.env.PIPER, args, { input: text, encoding: "utf8" });
      if (synth.status !== 0) throw new Error(voice.name + ": " + synth.stderr);
      const pcm = spawnSync("ffmpeg", ["-v", "error", "-i", "/tmp/voice.wav", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"]).stdout;
      if (i < 4) fs.copyFileSync("/tmp/voice.wav", path.join(out, `${voice.name}-${i + 1}.wav`));
      const samples = new Float32Array(pcm.length / 2);
      for (let k = 0; k < samples.length; k++) samples[k] = pcm.readInt16LE(k * 2) / 32768;
      seconds += samples.length / 16000;
      const stream = recognizer.createStream();
      stream.acceptWaveform({ sampleRate: 16000, samples });
      const heard = (await recognizer.decodeAsync(stream)).text;
      const r = norm(text), h = norm(heard);
      const e = edits(r, h);
      we += e; words += r.length;
      ce += edits([...r.join(" ")], [...h.join(" ")]); chars += r.join(" ").length;
      if (e) misheard.push(`${text}  →  ${heard}`);
    }
    const row = { voice: voice.name, language: voice.language, wer: (100 * we / words).toFixed(1) + "%",
      cer: (100 * ce / chars).toFixed(1) + "%", secondsPerSentence: (seconds / sentences[voice.language].length).toFixed(2) };
    report.push(row);
    console.log(JSON.stringify(row));
    for (const m of misheard.slice(0, 6)) console.log("   " + m);
  }
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
