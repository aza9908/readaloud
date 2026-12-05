const path = require("node:path");
const fs = require("node:fs");
const directory = process.env.BOOKSER_PHONE_MODEL_DIR || path.join(__dirname, "models", "phones");
const url = "https://huggingface.co/Dayfob/wav2vec2-xlsr-53-espeak-cv-ft-onnx/resolve/a1d9b48992586e2d6c5b31e27bd3124d2a90277d";
const files = {
  "model_int8.onnx": [355373822, "ccc9099a2609c587bc0f37530bd4c3e090b8cdcdae51c9a8b0ea9cab0510609c"],
  "vocab.json": [4637, "d732ab2456c0c017930001dc9af0b41b3b93d25b2eb9740bf9d925508d7d87d0"],
};
const clean = phone => phone.normalize("NFC").replace(/[ˈˌ͜͡]/gu, "").replace(/g/g, "ɡ");
const unclear = () => ({ status: "unclear", focus: "" });

function comparable(phone, language) {
  const sound = language === "kk" || language === "ru" ? clean(phone).replace(/ː/g,"") : clean(phone);
  if (language === "kk" || language === "ru") {
    if (["ɑ","a",...(language === "ru" ? ["ɐ"] : [])].includes(sound)) return "a";
    if (sound === "ɾ") return "r";
    if (sound === "ɫ") return "l";
    if (language === "ru" && sound === "ɲ") return "nʲ";
  }
  return sound;
}

function editSequence(expected, observations, language, allowAlternatives = false) {
  const heard = observations.map(p => comparable(p.phone,language));
  const supported = (i,j) => {
    const phone = comparable(expected[i],language), obs = observations[j];
    const equivalent = candidate => {
      const observed = comparable(candidate,language);
      if (phone === observed) return true;
      // Russian unstressed /a, o/ may be reduced. Vowel length is not contrastive in these RU/KK exercises.
      return language === "ru" && !/[ˈˌ]/u.test(expected[i]) && ["a","o","ə"].includes(phone) && ["ʌ","ə","ɐ"].includes(observed);
    };
    if (equivalent(heard[j])) return true;
    return allowAlternatives && (obs.alternatives || []).some(([candidate,confidence]) =>
      equivalent(candidate) && confidence >= Math.max(0.08,obs.confidence * 0.30));
  };
  const table = Array.from({ length: expected.length + 1 }, () => Array(heard.length + 1).fill(0));
  for (let i = 0; i <= expected.length; i++) table[i][0] = i;
  for (let j = 0; j <= heard.length; j++) table[0][j] = j;
  for (let i = 1; i <= expected.length; i++) for (let j = 1; j <= heard.length; j++) {
    table[i][j] = Math.min(table[i-1][j]+1, table[i][j-1]+1,
      table[i-1][j-1]+Number(!supported(i-1,j-1)));
  }
  let i = expected.length, j = heard.length, focus = "";
  while (i || j) {
    if (i && j && table[i][j] === table[i-1][j-1] + Number(!supported(i-1,j-1))) {
      if (!supported(i-1,j-1)) focus = expected[i-1];
      i--; j--;
    } else if (i && table[i][j] === table[i-1][j]+1) { focus = expected[--i]; }
    else { j--; }
  }
  return { errors: table[expected.length][heard.length], focus };
}

function assess(reference, observations, language) {
  if (!observations.length || reference.every(seq => !seq.length)) return unclear();
  const confidence = observations.reduce((s,p) => s + p.confidence, 0) / observations.length;
  if (confidence < 0.62 || observations.some(obs => !Number.isFinite(obs.confidence) || obs.confidence < 0.35)) return unclear();
  const candidates = reference.filter(phones => phones.length);
  const scores = candidates.map(phones => {
    const match = editSequence(phones, observations, language);
    return { ...match, fraction: match.errors / Math.max(phones.length, observations.length) };
  }).sort((a,b) => a.fraction - b.fraction);
  const best = scores[0];
  if (best.errors === 0) return { status: "matched", focus: "" };
  // A competing phone can make the recording ambiguous. It cannot turn a substitution into credit.
  if (candidates.some(phones => editSequence(phones, observations, language, true).errors === 0)) return unclear();
  return { status: "practice", focus: best.fraction <= 0.5 ? clean(best.focus) : "" };
}

function acousticInput(samples) {
  let first = -1, last = 0;
  for (let i = 0; i < samples.length; i += 320) {
    let power = 0; const end = Math.min(i + 320, samples.length);
    for (let j = i; j < end; j++) power += samples[j] ** 2;
    if (power / (end - i) > 0.000025) { if (first < 0) first = i; last = end; }
  }
  if (first < 0 || last - first < 1440) return null;
  const signal = samples.slice(Math.max(0, first - 1600), Math.min(samples.length, last + 1600));
  const mean = signal.reduce((sum,x) => sum + x, 0) / signal.length;
  const variance = signal.reduce((sum,x) => sum + (x-mean)**2, 0) / signal.length;
  const scale = Math.sqrt(variance + 1e-7);
  const normalized = new Float32Array(signal.length + 2*1600);
  normalized.set(signal.map(x => (x - mean) / scale),1600);
  return normalized;
}

let session, vocabulary;
async function checkSounds(samples, word, language) {
  const input = acousticInput(samples);
  if (!input) return unclear();
  const { phonemize } = await import("@pipedog/espeak-ng");
  const voices = language === "en" ? ["en-us", "en-gb"] : [language];
  const references = [];
  for (const voice of voices) {
    const ipa = await phonemize(word, voice, { separator: { phone: "|", word: "|" }, strip: true, withStress: true });
    references.push(ipa.split("|").filter(Boolean));
  }
  const ort = require("onnxruntime-node");
  session ??= await ort.InferenceSession.create(path.join(directory, "model_int8.onnx"), { intraOpNumThreads: 2, interOpNumThreads: 1 });
  vocabulary ??= Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(directory, "vocab.json"), "utf8"))).map(([phone,id]) => [id,phone]));
  const score = async (signal) => assess(references, await acousticPhones(signal, ort), language);
  const initial = await score(input);
  if (initial.status !== "unclear") return initial;
  // CTC predicts in 20 ms frames. For a borderline clip require agreement on two shifted frame grids.
  // No differing phone or weak alternative is promoted to a match.
  const shifted = await score(input.subarray(96));
  if (shifted.status === "unclear") return initial;
  const confirmed = await score(input.subarray(224));
  return shifted.status === confirmed.status && shifted.focus === confirmed.focus ? confirmed : initial;
}

async function acousticPhones(input, ort) {
  const outputs = await session.run({ input_values: new ort.Tensor("float32", input, [1,input.length]) });
  const { data, dims: [, frames, labels] } = outputs.logits;
  const heard = []; let previous = -1;
  for (let t = 0; t < frames; t++) {
    const row = data.subarray(t*labels, (t+1)*labels);
    let best = 0;
    for (let j=1; j<labels; j++) if (row[j] > row[best]) best = j;
    if (best > 3) {
      let denominator = 0;
      for (const score of row) denominator += Math.exp(score-row[best]);
      const confidence = 1 / denominator;
      if (best !== previous || confidence > heard[heard.length-1].confidence) {
        const alternatives = [];
        for (let j=4;j<labels;j++) {
          const probability = Math.exp(row[j]-row[best])/denominator;
          if (j !== best && probability >= 0.08) alternatives.push([vocabulary[j],probability]);
        }
        const observation = { phone: vocabulary[best], confidence, alternatives };
        if (best !== previous) heard.push(observation); else heard[heard.length-1]=observation;
      }
    }
    previous = best;
  }
  return heard;
}
module.exports = { directory, url, files, assess, checkSounds };
