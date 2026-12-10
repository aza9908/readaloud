const path = require("node:path");
const { accessSync, existsSync } = require("node:fs");
const { setImmediate: yieldToServer } = require("node:timers/promises");
const { HotwordSpeller } = require("./hotwords");
const { prependContext, stripContext, timedWords } = require("./context");
const { contextWord } = require("./context-voice");
const { normalizePitch, pitchSetting } = require("./pitch");
const verify = require("./verify");
const ctc = require("./ctc-model");
const gop = require("./gop");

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

function openRecognizer(directory = modelDir, { beam = textAware, numThreads, paths = beamPaths } = {}) {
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
function readingHotwords(expect, score = hotwordScore, directory = modelDir, language = undefined, distractors = distractorConfig) {
  if (!textAware || !score || !expect?.length) return "";
  speller ??= HotwordSpeller.fromTokensFile(path.join(directory, "tokens.txt"));
  const rivals = distractors && language ? { ...distractors, rivals: word => rivalOrder(word, gop.competitors(word, language)) } : undefined;
  return speller.phrases(expect, score, rivals);
}

// Miscue options (speech/hotwords.js phrases): BOOKSER_HOTWORD_DISTRACTORS=SCORE[:WORDS[:PER_WORD]],
// the total bonus of a likely misreading of each of the first WORDS page words (default 3 words,
// 12 misreadings each). Off unless set.
const distractorConfig = (() => {
  const match = /^(\d+(?:\.\d+)?)(?::(\d+))?(?::(\d+))?$/u.exec(String(process.env.BOOKSER_HOTWORD_DISTRACTORS ?? "").trim());
  return match && Number(match[1]) > 0 ? { score: Number(match[1]), words: Number(match[2] ?? 3), perWord: Number(match[3] ?? 12) } : undefined;
})();
/**
 * The misreadings to bias first: a word cut short or lengthened (a dropped letter, an added ending,
 * the first syllable), then a changed consonant, then a changed vowel.
 */
function rivalOrder(word, rivals) {
  const vowels = /[аеёиоуыэюяәөұүіaeiouy]/u;
  const rank = rival => {
    if ([...rival].length !== [...word].length) return 0;
    const at = [...rival].findIndex((letter, i) => letter !== [...word][i]);
    return vowels.test([...word][at] ?? "") ? 2 : 1;
  };
  return rivals.map((rival, i) => ({ rival, i, r: rank(rival) })).sort((a, b) => a.r - b.r || a.i - b.i).map(item => item.rival);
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

// First word of a window (speech/context.js): BOOKSER_FIRST_WORD_CONTEXT lists the sources tried in
// order, "session" (the end of the last word this reading session heard, kept in memory) and
// "voice" (a fixed word spoken by the server's Piper voice), e.g. "session,voice". Off by default:
// it lifts a word said alone from 65-70 % to 78-83 % but also credits more near words (+4 to +7
// points of false acceptance on the benchmark, speech/evaluation/README.md).
const contextSources = (process.env.BOOKSER_FIRST_WORD_CONTEXT ?? "").split(",").map(item => item.trim()).filter(item => item === "session" || item === "voice");
// The hotword bonus for a window that got a context (its first word is then biased too). A word said
// alone is more easily pulled towards a near page word than one inside a phrase, so this can be
// lower than BOOKSER_HOTWORD_SCORE (speech/evaluation/README.md).
const contextScore = process.env.BOOKSER_CONTEXT_HOTWORD_SCORE === undefined ? undefined : Number(process.env.BOOKSER_CONTEXT_HOTWORD_SCORE) || 0;
// Child voices (speech/pitch.js): off unless BOOKSER_PITCH_NORMALIZE=auto[:SEMITONES[:HZ]].
const pitchConfig = pitchSetting();
// Second opinion on a near-miss at the cursor (speech/verify.js, speech/ctc-model.js).
const verifyConfig = verify.verifySetting();
// Competitor-normalised check of the credited cursor word (speech/gop.js). Off unless BOOKSER_GOP_VETO is set.
const gopConfig = gop.gopSetting();
// The other direction (a second opinion that can only add a credit): BOOKSER_GOP_ACCEPT. Off unless set.
const gopAcceptConfig = gop.acceptSetting();

/** The context to put before a window, or undefined (the client already sent context, or none is available). */
function windowContext(options, sources = options.contextSources ?? contextSources) {
  if (options.lead >= 0.3) return undefined;
  for (const source of sources) {
    const context = source === "session" ? options.session?.recent() : source === "voice" ? (options.contextWord ?? contextWord()) : undefined;
    if (context?.length) return context;
  }
  return undefined;
}

/** Timed words of an answer with their text. */
function answerWords(result) {
  return timedWords(result.tokens ?? [], result.timestamps ?? [])
    .map(word => ({ ...word, text: result.tokens.slice(word.first, word.last + 1).join("").trim() }));
}

/**
 * CTC evidence for heard word `index` against `target`: the loss per letter of forcing the target
 * onto the word's audio, and how much better the target fits than the heard spelling.
 */
async function wordEvidence(samples, words, index, target, setting) {
  if (!ctc.available()) return undefined;
  const span = verify.wordSpan(words, index, samples.length / 16000);
  if (!span) return undefined;
  const targetIds = ctc.encodeWord(verify.fold(target));
  if (!targetIds) return undefined;
  const probs = await ctc.logProbs(samples.subarray(Math.round(span.from * 16000), Math.round(span.to * 16000)));
  if (!probs) return undefined;
  const score = ids => ids && verify.ctcScores(probs.data, probs.frames, probs.vocabulary, probs.blank, ids);
  const heard = verify.fold(words[index].text);
  const decision = verify.decide(score(targetIds), heard === verify.fold(target) ? undefined : score(ctc.encodeWord(heard)), targetIds.length, setting);
  return { ...decision, target: verify.fold(target), heard, frames: probs.frames, letters: targetIds.length };
}

/**
 * Second opinion: when the word heard at the cursor is a near miss of the expected word, check its
 * audio with the CTC model and respell it as the expected word if the audio supports that.
 */
async function secondOpinion(samples, result, expect, at, setting, report) {
  const words = answerWords(result);
  const index = verify.disputedWord(words, expect, at);
  if (index < 0) return result;
  const evidence = await wordEvidence(samples, words, index, expect[at], setting);
  if (!evidence) return result;
  report?.(evidence);
  return evidence.verified ? verify.rewriteWord(result, words, index, expect[at]) : result;
}

/**
 * The ratio test of speech/gop.js on the word the cursor waits on, when the reading decoder heard it
 * exactly: the page word against its likely misreadings, on that word's audio, with the CTC model.
 * A refused word is answered as "[unk]" (not heard: no credit, no miss, the child says it again).
 * `probs` are the reading decoder's token log-probabilities, for skipping confident words.
 */
async function gopVeto(samples, result, expect, at, language, setting, probs, report) {
  const margin = setting.margins[language];
  if (margin === undefined || !ctc.available()) return result;
  const target = verify.fold(expect[at]);
  const words = answerWords(result);
  const index = words.findIndex(word => verify.fold(word.text) === target);
  if (index < 0 || [...target].length < 2) return result;
  const word = words[index];
  if (setting.confidence < 1 && probs?.length === result.tokens.length) {
    const pieces = probs.slice(word.first, word.last + 1);
    if (pieces.reduce((a, b) => a + b, 0) / pieces.length >= Math.log(setting.confidence)) return result;
  }
  const span = verify.wordSpan(words, index, samples.length / 16000);
  const ids = span && ctc.encodeWord(target);
  if (!ids) return result;
  const lp = await ctc.logProbs(samples.subarray(Math.round(span.from * 16000), Math.round(span.to * 16000)));
  if (!lp) return result;
  const score = spelled => { const t = ctc.encodeWord(spelled); return t ? gop.forwardScore(lp.data, lp.frames, lp.vocabulary, lp.blank, t) : -Infinity; };
  const rivals = gop.competitors(target, language).map(rival => ({ word: rival, score: score(rival) })).filter(rival => Number.isFinite(rival.score) && rival.score > -1e29);
  const decision = gop.decide(score(target), rivals, margin);
  report?.({ gop: decision, target });
  if (!decision.refuse) return result;
  const tokens = [...result.tokens];
  const lead = /^\s/u.test(tokens[word.first]) ? " " : "";
  tokens.splice(word.first, word.last - word.first + 1, lead + "[unk]");
  const timestamps = [...result.timestamps];
  timestamps.splice(word.first, word.last - word.first + 1, result.timestamps[word.first]);
  return { ...result, tokens, timestamps, text: tokens.join("").replace(/\s+/gu, " ").trim() };
}

/**
 * A near miss at the cursor («воку» for «волку») is credited as the page word only when the CTC
 * model hears the page word better than the heard spelling AND every likely misreading by at least
 * the language's margin (a high bar: this path can only add credit).
 */
async function gopAccept(samples, result, expect, at, language, setting, report) {
  const margin = setting.margins[language];
  if (margin === undefined || !ctc.available()) return result;
  const words = answerWords(result);
  const index = verify.disputedWord(words, expect, at);
  if (index < 0) return result;
  const target = verify.fold(expect[at]);
  const heard = verify.fold(words[index].text);
  const span = verify.wordSpan(words, index, samples.length / 16000);
  if (!span || !ctc.encodeWord(target)) return result;
  const lp = await ctc.logProbs(samples.subarray(Math.round(span.from * 16000), Math.round(span.to * 16000)));
  if (!lp) return result;
  const score = spelled => { const t = ctc.encodeWord(spelled); return t ? gop.forwardScore(lp.data, lp.frames, lp.vocabulary, lp.blank, t) : -Infinity; };
  const names = new Set([...gop.competitors(target, language), heard]);
  names.delete(target);
  const rivals = [...names].map(rival => ({ word: rival, score: score(rival) })).filter(rival => Number.isFinite(rival.score) && rival.score > -1e29);
  const decision = gop.decide(score(target), rivals, 0);
  report?.({ gopAccept: decision, target, heard });
  return decision.lead !== null && decision.lead >= margin ? verify.rewriteWord(result, words, index, expect[at]) : result;
}

/**
 * Recognises a live-reading window. `expect` holds the page words around the cursor (already
 * validated by expectedWords); with them the decoder is biased towards the text being read.
 * Options (all optional, an older client sends none):
 *   at       index in `expect` of the word the cursor waits on (enables the second opinion)
 *   lead     seconds of context the client already put at the start of the window
 *   session  this reading session's SessionContext (speech/context.js)
 * The evaluation scripts may also pass pitch, verify, contextSources, contextWord and report.
 */
async function recognizeReading(samples, language, expect = [], options = {}) {
  if (language === "ru" && russianReadingModel === "zipformer") return recognizeRussian(samples, true);
  // Tests pass their own recognizer and hotwords; production opens the model once.
  const decoder = options.recognizer ?? (recognizer ??= openRecognizer());
  const hotwords = options.hotwords ?? (textAwareLanguages.has(language) ? readingHotwords(expect, hotwordScore, modelDir, language) : "");
  const pitch = normalizePitch(samples, options.pitch === undefined ? pitchConfig : options.pitch);
  const input = pitch.samples;
  // Without hotwords there is nothing to bias, so no context is needed for the first word.
  const context = hotwords ? windowContext(options) : undefined;
  const joined = prependContext(input, context);
  const firstScore = options.contextScore === undefined ? contextScore : options.contextScore;
  const biased = context && firstScore !== undefined && !options.hotwords ? readingHotwords(expect, firstScore, modelDir, language) : hotwords;
  const stream = biased ? decoder.createStream(biased) : decoder.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples: joined.samples });
  const raw = await decoder.decodeAsync(stream);
  const { text, tokens, timestamps } = raw;
  const probs = Array.isArray(raw.ys_log_probs) ? { ys_log_probs: Array.from(raw.ys_log_probs) } : {};
  let result = stripContext({ text: text.trim(), tokens, timestamps, ...probs }, joined.offset);
  options.session?.remember?.(input, result);
  // The evaluation scripts look at the token probabilities; the app does not get them.
  options.inspect?.(result, { context: !!context });
  const tokenProbs = result.ys_log_probs;
  delete result.ys_log_probs;
  const setting = options.verify === undefined ? verifyConfig : options.verify;
  if (setting && expect.length && Number.isInteger(options.at)) {
    try { result = await secondOpinion(samples, result, expect, options.at, setting, options.report); }
    catch (error) { if (options.report) throw error; }
  }
  const accept = options.gopAccept === undefined ? gopAcceptConfig : options.gopAccept;
  if (accept && expect.length && Number.isInteger(options.at)) {
    try { result = await gopAccept(input, result, expect, options.at, language, accept, options.report); }
    catch (error) { if (options.report) throw error; }
  }
  const veto = options.gop === undefined ? gopConfig : options.gop;
  if (veto && expect.length && Number.isInteger(options.at)) {
    try { result = await gopVeto(input, result, expect, options.at, language, veto, tokenProbs, options.report); }
    catch (error) { if (options.report) throw error; }
  }
  return result;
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

module.exports = { baseUrl, files, modelDir, hasRussianModel, textAware, textAwareLanguages, hotwordScore, openRecognizer, readingHotwords, recognize, recognizeReading,
  contextSources, pitchConfig, verifyConfig, gopConfig, gopAcceptConfig, secondOpinion, wordEvidence, answerWords, gopVeto };
