# Kazakh read-aloud speech

Bookser uses GigaAM Multilingual v2 with its raw-text RNN-T head for short Kazakh reading turns. The quantized model runs on Bookser’s Firebase CPU instance. Model downloads take place during the build. A running instance can transcribe without contacting a model vendor or using a vendor API key. [Model card](https://huggingface.co/ai-sage/GigaAM-Multilingual-v2) · [Pinned CPU export](https://huggingface.co/mercxry/sherpa-onnx-gigaam-multilingual-v2-raw-int8/tree/d6293841e698179f1a714584d3c6690f230a6fe3)

### Inside the reader

With `VITE_KAZAKH_ASR=1`, a parent can turn on **Чтение по фразам на казахском** for an individual profile in the parent dashboard. A child reading a Kazakh book can then choose **Прочитать фразу на казахском**. Tapping again ends the recording, or the microphone stops after eight seconds. The phrase control uses MediaRecorder and also works in browsers without a Kazakh Web Speech engine. The existing continuous browser reading control remains available on compatible devices.

The authenticated callable checks the profile under the signed-in account. It decodes audio in memory, returns plain text to that reader and records only aggregate usage in a server-owned Firestore collection. The passage is never supplied to the recognizer. The existing word matcher handles repeats, cursor movement and the progress used in parent reports. Permission errors, network failures and empty results cannot award words. Leaving the page or turning off the setting discards pending feedback.

The service accepts WebM/Opus, fragmented MP4/AAC, Ogg and WAV. It enforces a 2 MiB upload cap and a 30-second decoded-audio cap. Each family has 3,600 seconds of inference per UTC calendar month, shared across profiles, with failed inference refunded. The function scales to zero, allows at most two instances and handles one request per instance. The Firebase region is `europe-west1` (Belgium). Cloud compute, builds and storage can incur charges. [Google Cloud locations](https://cloud.google.com/about/locations)

### Why this model

These are Bookser measurements on the same 64 public Kazakh FLEURS test recordings. Lower word and character error rates are better. The final column measures warm CPU inference time per clip.

| Recognizer | Word errors / 787 | WER | CER | Median / p95 |
| --- | ---: | ---: | ---: | ---: |
| GigaAM Multilingual v2, 776M, INT8 encoder | 39 | 4.96% | 1.65% | 775 / 939 ms |
| GigaAM Multilingual v1, 220M, INT8 CTC | 60 | 7.62% | 2.06% | 373 / 449 ms |
| Vosk Kazakh 0.42 | 96 | 12.20% | 3.73% | 643 / 859 ms |
| Vosk Small Kazakh 0.42 | 155 | 19.70% | 6.71% | 624 / 763 ms |

FLEURS revision `70bb2e84b976b7e960aa89f1c648e09c59f894dd` contains 856 Kazakh test entries. We kept recordings of 1–15 seconds, sorted by SHA-256 of `bookser-kk-v1:` plus the filename, and selected 32 recordings from each published speaker-sex group. The resulting 770.10 seconds contain 787 reference words and 5,141 letters/digits. All four recognizers received identical mono PCM16 audio at 16 kHz. Scoring uses Unicode NFKC, case folding and alphanumeric tokens. WER sums insertions, deletions and substitutions across the whole sample. CER scores the same tokens with spaces removed. Timings on an arm64 Mac exclude model load, audio conversion and network traffic. GigaAM used two CPU threads and greedy decoding, and Vosk used its default decoder. [Google FLEURS, CC BY 4.0](https://huggingface.co/datasets/google/fleurs) · [Vosk models](https://alphacephei.com/vosk/models)

This sample measures general read speech. Bookser still needs a consented evaluation of children reading its books, including hesitant speech and Kazakh–Russian code-switching. Measure false cursor advances and missed correct words by age, along with end-to-end latency on device. A Kazakh child-speech study describes the age-specific acoustic differences. Bookbot describes how it uses speech recognition to give feedback while reading. [Kazakh child-speech research](https://doi.org/10.3390/app15168989) · [Bookbot’s reading feedback](https://www.bookbotkids.com/en-gb/updates/edtech/safe-ai-for-children-policy/)

### Run locally

From the repository root, use Node 22, FFmpeg and Java 21 for the Firebase emulators. `BOOKSER_FFMPEG` can point to a local FFmpeg binary. `BOOKSER_ASR_MODEL_DIR` can point to a local weight cache. The installer checks the SHA-256 and size of all four model files (about 790 MB total).

```sh
npm ci --prefix speech
npm --prefix speech test

python3 speech/evaluation/fleurs.py prepare /tmp/bookser-fleurs
firebase emulators:exec --project demo-bookser --config firebase.speech.json \
  --only auth,firestore,functions \
  'node speech/test/emulator.cjs /tmp/bookser-fleurs/10928023288567270231.wav'
```

The emulator test signs in two fictional families, recognizes a public recording in both browser formats, checks opt-in and revocation, and races two requests against the final seconds of a family allowance.

### Reproduce the comparison

`prepare` downloads the public test archive (about 600 MiB), verifies both checksums and extracts the selected recordings. The GigaAM v1 baseline needs `model.int8.onnx` and `tokens.txt` from the pinned 220M export. For the Vosk baselines, unpack the two Kazakh 0.42 models and install Python Vosk (0.3.44 for the recorded Mac run). [GigaAM v1 weights](https://huggingface.co/i2z1/gigaam-multilingual-ctc-onnx-int8/tree/ba9011bfb2e52cacad5a12e5d9346392d7825c76) · [Vosk model downloads](https://alphacephei.com/vosk/models)

```sh
data=/tmp/bookser-fleurs
node speech/evaluation/giga.cjs v2 "$data" speech/models "$data/v2.json"
node speech/evaluation/giga.cjs v1 "$data" /path/to/giga-v1 "$data/v1.json"
python3 speech/evaluation/fleurs.py vosk "$data" /path/to/vosk-model-kz-0.42 "$data/vosk.json"
python3 speech/evaluation/fleurs.py vosk "$data" /path/to/vosk-model-small-kz-0.42 "$data/vosk-small.json"
python3 speech/evaluation/fleurs.py score "$data" "$data/v2.json" "$data/v1.json" "$data/vosk.json" "$data/vosk-small.json"
```

### Deploy the speech function separately

The speech codebase has its own Firebase config. Installing the speech package runs an npm `postinstall` hook that verifies and bakes the weights into the deployed image. The Firebase CLI disables the separate build-script phase. The runtime uses FFmpeg from the Google stack. The app switch defaults to off. To enable it for families, publish a frontend build with `VITE_KAZAKH_ASR=1` after the callable is available. [Cloud Functions system packages](https://docs.cloud.google.com/functions/docs/reference/system-packages) · [Node.js build steps](https://docs.cloud.google.com/run/docs/runtimes/nodejs-dependencies)

```sh
firebase deploy --project YOUR_PROJECT_ID --config firebase.speech.json --only functions:speech
```

Word pronunciation practice uses a separate parent permission for each reader. The service compares phone sequences inferred from a short recording with eSpeak NG pronunciations in Kazakh, Russian or English. A low-confidence or inaudible sample produces no judgement. A session stores practice counts and words to revisit. The audio is discarded. These are practice cues and have not been calibrated against expert ratings of children's speech.

The acoustic model is [Meta XLSR-53 eSpeak](https://huggingface.co/facebook/wav2vec2-xlsr-53-espeak-cv-ft), Apache-2.0, using the [pinned CPU ONNX export](https://huggingface.co/Dayfob/wav2vec2-xlsr-53-espeak-cv-ft-onnx/tree/a1d9b48992586e2d6c5b31e27bd3124d2a90277d). The installer verifies model and vocabulary checksums. Expected phones come from [eSpeak NG](https://github.com/espeak-ng/espeak-ng).

### Reading on the device

The reader first tries the browser's live recognition service. If the service is unavailable, or the browser has no such service, Bookser can recognize the current book's language locally with Vosk in a web worker. Pausing releases the microphone. This path runs independently of the family's setting for sending short recordings to the speech functions.

Before a web build, `scripts/prepare-device-speech.mjs` checks the SHA-256 of the original compact Russian, Kazakh and English model ZIPs and packages them for the browser. The page requests only the selected language when local reading starts. Its versioned archive is served from the app's own origin, and the worker caches the extracted model in IndexedDB. The model list and sizes are in `src/lib/deviceSpeechModels.json`.


Kazakh free retelling defaults to the locally hosted 220M GigaAM Multilingual CTC model running through Sherpa-ONNX in a browser worker. The first download is about 240 MB. The child can select the compact Kazakh pack instead. The recognizer receives microphone samples without the story or a prompt. Audio stays in memory. Detecting the room noise level in short frames helps the model hear quiet voices. Stopping flushes the last spoken segment before the answer is submitted. [GigaAM model](https://huggingface.co/ai-sage/GigaAM-Multilingual) · [Browser runtime](https://pub.dev/packages/sherpa_onnx_web)

The reading cursor compares final, confident words in order. Tentative words can guide the eye while speech continues. A mismatched or missing word holds the bookmark and the correct-word count. A manual skip is a separate metric. Individual sound practice checks the acoustic phone sequence against the word in the edition the child sees.
