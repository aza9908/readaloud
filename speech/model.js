const path = require("node:path");
const { accessSync } = require("node:fs");

const revision = "d6293841e698179f1a714584d3c6690f230a6fe3";
const baseUrl = "https://huggingface.co/mercxry/sherpa-onnx-gigaam-multilingual-v2-raw-int8/resolve/" + revision;
const modelDir = process.env.BOOKSER_ASR_MODEL_DIR || path.join(__dirname, "models");
const files = {
  "encoder.int8.onnx": [777709751, "b69e51c9350c4c0cd1ed6775996dc9bf6a2f2ac57eef9f7ad2ec7df2ee3afb1f"],
  "decoder.onnx": [5882683, "7a3a72952ef6c55893ff199d9e2919590488b2eb2d8aaacff726579ee97f67e1"],
  "joiner.onnx": [4327150, "3eb1c6b2381c1621cf2ef26880724a9d3a633b7a6402976e498c3f739add6c21"],
  "tokens.txt": [19337, "8e05edeb24ce4146c7d922dc99897acc46f31be5e869206c6af85bafdc5f4577"],
};

function openRecognizer(directory = modelDir) {
  const { OfflineRecognizer } = require("sherpa-onnx-node");
  const file = name => path.join(directory, name);
  for (const name of Object.keys(files)) accessSync(file(name));
  return new OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 64 },
    modelConfig: {
      transducer: { encoder: file("encoder.int8.onnx"), decoder: file("decoder.onnx"), joiner: file("joiner.onnx") },
      tokens: file("tokens.txt"), modelType: "nemo_transducer", provider: "cpu", numThreads: 2,
    },
    decodingMethod: "greedy_search",
  });
}

let recognizer;
async function recognizeReading(samples) {
  recognizer ??= openRecognizer();
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples });
  const { text, tokens, timestamps } = await recognizer.decodeAsync(stream);
  return { text: text.trim(), tokens, timestamps };
}

async function recognize(samples) {
  return (await recognizeReading(samples)).text;
}

module.exports = { baseUrl, files, modelDir, openRecognizer, recognize, recognizeReading };
