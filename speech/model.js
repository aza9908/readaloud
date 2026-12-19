const path = require("node:path");
const { accessSync, existsSync } = require("node:fs");
const { setImmediate: yieldToServer } = require("node:timers/promises");
const { HotwordSpeller } = require("./hotwords");
// Before any sherpa-onnx-node require: picks the native library (stock unless BOOKSER_CONTEXT_EARLY_STOP is set).
const sherpaLibrary = require("./sherpa-addon");

const revision = "d6293841e698179f1a714584d3c6690f230a6fe3";
const baseUrl = "https://huggingface.co/mercxry/sherpa-onnx-gigaam-multilingual-v2-raw-int8/resolve/" + revision;
const modelDir = process.env.BOOKSER_ASR_MODEL_DIR || path.join(__dirname, "models");
const russianDir = path.join(modelDir, "ru-zipformer-5fbd908");
const hasRussianModel = ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"]
  .every(name => existsSync(path.join(russianDir, name)));
const files = {
  "encoder.int8.onnx": [777709751, "b69e51c9350c4c0cd1ed6775996dc9bf6a2f2ac57eef9f7ad2ec7df2ee3afb1f"],
  "decoder.onnx": [5882683, "7a3a72952ef6c55893ff199d9e2919590488b2eb2d8aaacff726579ee97f67e1"],
  "joiner.onnx": [4327150, "3eb1c6b2381c1621cf2ef26880724a9d3a633b7a6402976e498c3f739add6c21"],
  "tokens.txt": [19337, "8e05edeb24ce4146c7d922dc99897acc46f31be5e869206c6af85bafdc5f4577"],
};

// Text-aware reading: the page words around the cursor are passed to the decoder as hotwords
// (speech/hotwords.js), which needs modified_beam_search. BOOKSER_TEXT_AWARE=0 restores the
// plain greedy decoder; BOOKSER_TEXT_AWARE_LANGUAGES (default "kk,ru,en") limits the hotwords to
// some languages. The bonus is the total a fully matched word receives (see
// speech/evaluation/README.md for the measurements behind the defaults).
const textAware = process.env.BOOKSER_TEXT_AWARE !== "0";
const textAwareLanguages = new Set((process.env.BOOKSER_TEXT_AWARE_LANGUAGES || "kk,ru,en").split(",").map(item => item.trim()).filter(Boolean));
const hotwordScore = process.env.BOOKSER_HOTWORD_SCORE === undefined ? 3 : Number(process.env.BOOKSER_HOTWORD_SCORE) || 0;
// Two paths: four cost twice the decoder work for the same credit (speech/evaluation/README.md).
const beamPaths = Number(process.env.BOOKSER_BEAM_PATHS) || 2;
// BOOKSER_CONTEXT_EARLY_STOP=ru,en: those languages' reading decodes keep the beam search's early stop with
// hotwords (patched library, speech/sherpa-addon.js). Unset or empty: the stock library, as before.

let reported = false;
function openRecognizer(directory = modelDir, { beam = textAware, numThreads, paths = beamPaths } = {}) {
  if (!reported && sherpaLibrary.requested.size) {
    reported = true;
    // Which library and why (no audio, no text).
    console.log(JSON.stringify({ event: "speech.sherpa", library: sherpaLibrary.library(), fallback: sherpaLibrary.fallback() || undefined,
      languages: [...sherpaLibrary.requested] }));
  }
  const { OfflineRecognizer } = require("sherpa-onnx-node");
  const file = name => path.join(directory, name);
  for (const name of Object.keys(files)) accessSync(file(name));
  return new OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 64 },
    modelConfig: {
      transducer: { encoder: file("encoder.int8.onnx"), decoder: file("decoder.onnx"), joiner: file("joiner.onnx") },
      // One core per decode, several decodes side by side (BOOKSER_DECODE_CONCURRENCY). Measured with
      // speech/evaluation/load-test.cjs on 4 cores: 4 decodes x 1 thread answer 4 readers in 0.38 s
      // and 16 in 1.83 s, against 1.18 s and 4.65 s for 2 decodes x 3 threads that fight for cores.
      tokens: file("tokens.txt"), modelType: "nemo_transducer", provider: "cpu",
      numThreads: numThreads ?? (Number(process.env.BOOKSER_DECODE_THREADS) || 1),
    },
    // Hotword phrases arrive pre-tokenised (tokens of tokens.txt), so no bpe.vocab is needed.
    ...(beam ? { decodingMethod: "modified_beam_search", maxActivePaths: paths, hotwordsScore: hotwordScore } : { decodingMethod: "greedy_search" }),
  });
}

let recognizer;
let speller;
let russian;

/** sherpa-onnx hotwords for the expected page words, or "" when there is nothing to bias towards. */
function readingHotwords(expect, score = hotwordScore, directory = modelDir) {
  if (!textAware || !score || !expect?.length) return "";
  speller ??= HotwordSpeller.fromTokensFile(path.join(directory, "tokens.txt"));
  return speller.phrases(expect, score);
}

async function recognizeRussian(samples, checkConfidence) {
  if (!hasRussianModel) throw new Error("Russian speech model unavailable");
  if (!russian) {
    const { OnlineRecognizer } = require("sherpa-onnx-node");
    const file = name => path.join(russianDir, name);
    russian = new OnlineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: file("encoder.int8.onnx"), decoder: file("decoder.int8.onnx"), joiner: file("joiner.int8.onnx") },
        tokens: file("tokens.txt"), modelType: "zipformer2", provider: "cpu", numThreads: 1,
      },
      decodingMethod: "greedy_search", enableEndpoint: false,
    });
  }
  const stream = russian.createStream();
  // Excess digital silence shifts the encoder's frames. Retain a lead-in for
  // quiet initial sounds and preserve the original timestamps for window alignment.
  const firstSound = samples.findIndex(sample => Math.abs(sample) > .0001);
  const startFrame = Math.max(0, firstSound - 1280);
  stream.acceptWaveform({ sampleRate: 16000, samples: samples.subarray(startFrame) });
  stream.acceptWaveform({ sampleRate: 16000, samples: new Float32Array(12800) });
  stream.inputFinished();
  while (russian.isReady(stream)) {
    russian.decode(stream);
    await yieldToServer();
  }
  const result = russian.getResult(stream);
  if (!checkConfidence) return result;

  // Zipformer puts each word boundary on its first piece. Preserve the acoustic
  // timings and the same confidence rule used in the browser model.
  const tokens = [];
  const timestamps = [];
  if (!result.tokens.length) return { text: "", tokens, timestamps };
  let start = 0;
  for (let next = 1; next <= result.tokens.length; next++) {
    if (next < result.tokens.length && !/^\s/u.test(result.tokens[next])) continue;
    const pieces = result.tokens.slice(start, next).map(token => token.trim());
    const score = (result.ys_probs ?? []).slice(start, next).reduce((sum, value) => sum + value, 0);
    const certain = result.ys_probs?.length === result.tokens.length && score / pieces.length >= Math.log(0.22);
    const times = result.timestamps.slice(start, next).map(time => time + startFrame / 16000);
    if (times[0] >= samples.length / 16000) break;
    if (tokens.length) {
      tokens.push(" ");
      timestamps.push(times[0]);
    }
    if (certain && !pieces.includes("<unk>")) {
      tokens.push(...pieces);
      timestamps.push(...times);
    } else {
      tokens.push("[unk]");
      timestamps.push(times[0]);
    }
    start = next;
  }
  return { text: tokens.join("").trim(), tokens, timestamps };
}

// Russian reading uses GigaAM v2 like Kazakh. Measured on 64 FLEURS recordings with the app's own
// cursor (speech/evaluation): WER 4.2% vs 14.3%, words credited 83% vs 43%, pages finished
// without skipping 70% vs 22%, false credit unchanged at 1.3%. BOOKSER_RU_READING=zipformer
// restores the small streaming model.
const russianReadingModel = process.env.BOOKSER_RU_READING === "zipformer" ? "zipformer" : "giga";

/**
 * Recognises a live-reading window. `expect` holds the page words around the cursor (already
 * validated by expectedWords); with them the decoder is biased towards the text being read.
 */
async function recognizeReading(samples, language, expect = []) {
  if (language === "ru" && russianReadingModel === "zipformer") return recognizeRussian(samples, true);
  recognizer ??= openRecognizer();
  const hotwords = textAwareLanguages.has(language) ? readingHotwords(expect) : "";
  const stream = hotwords ? recognizer.createStream(hotwords) : recognizer.createStream();
  // Only a listed language with the patched library gets an option; every other stream is decoded as before.
  if (hotwords) for (const [key, value] of Object.entries(sherpaLibrary.streamOptions(language))) stream.setOption(key, value);
  stream.acceptWaveform({ sampleRate: 16000, samples });
  const { text, tokens, timestamps } = await recognizer.decodeAsync(stream);
  return { text: text.trim(), tokens, timestamps };
}

// Clips (a warm-up word, a question to Shyraq, a retelling) always use GigaAM, in every language
// and whatever BOOKSER_RU_READING says: the small Zipformer hears a word or a question said alone
// far too rarely (the warm-up almost never accepted a correctly said word, and talk turns came
// back empty). No hotwords: a clip has no page to bias towards.
async function recognize(samples, language) {
  recognizer ??= openRecognizer();
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples });
  return (await recognizer.decodeAsync(stream)).text.trim();
}

module.exports = { sherpaLibrary, baseUrl, files, modelDir, hasRussianModel, textAware, textAwareLanguages, hotwordScore, openRecognizer, readingHotwords, recognize, recognizeReading };
