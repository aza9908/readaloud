# Kazakh read-aloud speech

Bookser uses the raw-text RNN-T head of GigaAM Multilingual v2 for reading aloud and retelling. The quantized model and its verified weights run on the Bookser VPS in Astana. [Model card](https://huggingface.co/ai-sage/GigaAM-Multilingual-v2) · [Pinned CPU export](https://huggingface.co/mercxry/sherpa-onnx-gigaam-multilingual-v2-raw-int8/tree/d6293841e698179f1a714584d3c6690f230a6fe3)

### Live word hints on the VPS

The same microphone also sends 16 kHz mono signed PCM16LE frames over
`wss://bookser.airl.kz/api/speech/stream` after microphone permission. Authenticate
with an allowed Origin and the existing session cookie or a token inside the first
JSON message with `language` (`ru`, `en` or `kk`). Wait for `ready` before sending
binary frames. Frames default to 40 ms (1280 bytes). Readers in all three languages can request
`frameMs: 20` in the first message. Use 640 bytes only if the ready response
echoes that option. Older clients and servers keep 40 ms frames. The worker
holds one stateful Vosk decoder per session. A changed
hypothesis carries the cumulative text for this utterance, endpoint flag, frame
number and server processing time. Frames and transcript text stay out of logs.
Guest and signed-in sessions use the same quota check and the ordinary reading
windows continue to account for the microphone time. Reconnecting does not
reset the separate allowance for unpaired audio.

The optional stream can only adjust the display. The primary reading service
checks credit and completes the page. The browser discards stale hints and
closes the decoder on pause, page change or overload. If the socket cannot open,
the regular reading path continues. `BOOKSER_STREAM=0` disables the companion
at service startup. The release installer in `server/deploy` verifies the pinned
Linux x86-64 library, checks all three models from the web build and installs the
exact nginx upgrade location. A fresh speech installation needs the dependencies
from `speech/package-lock.json` and Python 3.

To check a rollout, run the speech tests and verify one authenticated, changing
hypothesis per language over the public WebSocket. HTTP health checks only cover
the primary service. The histogram `bookser_stream_frame_seconds` includes the
worker queue. Compare it with the primary response's `Server-Timing` and with word
end to visible marker time on a recorded replay. These measure different delays.

### Inside the reader

With `VITE_KAZAKH_ASR=1`, **Читать вслух** opens one microphone stream. Web Audio sends overlapping samples while the child continues reading. The reader uses acoustic timings to confirm stable words in order and avoid counting the overlap twice. It adapts to the pace of the reader and finalizes an utterance during a natural pause. A mismatched or missing word holds the cursor. Manual skips count separately.

The speech service verifies the Bookser session on the VPS or checks a Firebase ID token in the legacy app. `/api/speech/reading` returns text and token timings from audio and language; the optional `expect` list (the page words around the cursor, at most twelve) biases the decoder towards the text being read (see [evaluation/README.md](evaluation/README.md) for the measurements). `/api/speech/transcribe` returns the transcript for retelling. `/api/speech/pronunciation` also receives the word being practised. The service processes audio in memory. Recordings and transcripts stay out of storage and logs. The VPS data service stores reading progress and report metrics.

Numbered live windows also return `stablePrefix`, the number of consecutive leading words whose spelling and timings agree across two decodes of the same audio. Count words before removing left context, joining token pieces between standalone whitespace tokens. The count starts at zero on a first look, a full resend or when the previous decode is still pending. A changed word, an unknown or an ambiguous repeat ends the prefix. The client requires agreement before giving credit on a numbered partial or closing early on a pause. Final results still require alignment to the page. While reading continuously, the on-device model can estimate word endings before verification. Both acoustic paths share a single pacing check. Recent short breaks survive decoder resets in the same capture. When the reader pauses or sounds words out separately, the marker waits for matching text. A forced 7.2-second endpoint excludes the unfinished last token and any words inside the end guard. Unnumbered requests keep their original response format.

The service accepts WebM/Opus, fragmented MP4/AAC, Ogg and WAV. It enforces a 2 MiB audio upload cap. Continuous reading sends PCM WAV windows of up to 7.2 seconds. The server allows up to nine decoded seconds for a retelling clip to accommodate recorder timing. Each family has 3,600 decoded seconds per UTC calendar month in a local SQLite ledger, including overlap. The service limits parallel work and keeps the transcription model warm.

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

From the repository root, use Node 22 and FFmpeg. `BOOKSER_FFMPEG` can point to a local FFmpeg binary. `BOOKSER_ASR_MODEL_DIR` and `BOOKSER_PHONE_MODEL_DIR` can point to local weight caches. The installer verifies the SHA-256 and size of the model files.

```sh
npm ci --prefix speech
npm --prefix speech test
BOOKSER_SPEECH_USAGE_FILE=/tmp/bookser-speech.sqlite node speech/kazakhstan.js
```

Run `node scripts/verify-kazakh-release.cjs` to check the live API with public recordings and a disposable guest account.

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

### Deploy the speech service

On the Bookser VPS, install the locked dependencies and verified weights with Node 22 and FFmpeg. Point `/opt/bookser-speech/current` to the release. Install [the systemd unit](deploy/bookser-speech.service) and enable the service. Check `http://127.0.0.1:8797/healthz`, then install [the Nginx limits](deploy/bookser-speech-limits.nginx.conf) under `conf.d` and include [the proxy location](deploy/bookser-speech.nginx.conf) in the `bookser.airl.kz` HTTPS server. Validate the Nginx configuration, reload and run the production smoke check before publishing a frontend with `VITE_KAZAKH_ASR=1`.

Word pronunciation practice compares phone sequences from a short recording with eSpeak NG pronunciations in Kazakh, Russian or English. A low-confidence or inaudible sample produces no judgement. A session stores practice counts and words to revisit. The audio is discarded. These practice cues have yet to be calibrated against expert ratings of children's speech.

The acoustic model is [Meta XLSR-53 eSpeak](https://huggingface.co/facebook/wav2vec2-xlsr-53-espeak-cv-ft), Apache-2.0, using the [pinned CPU ONNX export](https://huggingface.co/Dayfob/wav2vec2-xlsr-53-espeak-cv-ft-onnx/tree/a1d9b48992586e2d6c5b31e27bd3124d2a90277d). The installer verifies model and vocabulary checksums. Expected phones come from [eSpeak NG](https://github.com/espeak-ng/espeak-ng).

### Reading on the device

Kazakh uses GigaAM on the VPS. The primary Bookser site also runs Russian on the VPS with the pinned [Alpha Cephei Zipformer model](https://huggingface.co/alphacep/vosk-model-small-streaming-ru/tree/5fbd908cb21cbd585fa21461f463ba41fbcbcb68). Put its flat ONNX files and tokens in `ru-zipformer-5fbd908` under `BOOKSER_ASR_MODEL_DIR`. The assets prepared by `scripts/prepare-kazakh-dictation.mjs` use that layout and verify the checksums in `src/lib/russianReadingModel.json`. Zipformer kept the cursor from crediting the omitted «на» on the Bookser regression fixture.

English and fallback Russian reading support an on-device recognizer. The browser's native recognizer uses local processing. Pausing releases the microphone.

### Shyraq's voice

`/api/speech/speak` uses the Bookser session or a Firebase ID token to authorize narration. It receives the displayed text and its language. Piper and FFmpeg synthesize the MP3 on the Astana VPS. The response uses `Cache-Control: no-store`. Reading audio and book text stay within the Bookser speech service. The microphone input to recognition pauses during guide audio.

Install [Piper 2023.11.14-2](https://github.com/rhasspy/piper/releases/tag/2023.11.14-2) and the voice checkpoints under `BOOKSER_GUIDE_VOICES`. A speech release can carry its own `guide-voices` directory or symlink so rolling back the release also restores its voices. The default shared directory is `/opt/bookser-speech/guide-voices`. Put the executable in `piper/piper` and each checkpoint with its JSON config in `ru/voice.onnx`, `kk/voice.onnx`, or `en/voice.onnx`. The production voices are [FR6800 Russian, Apache 2.0](https://huggingface.co/rraaww/ru_piper/tree/ba4a8c784ff536f71e4dd48bd6815092fb02cd65), [ISSAI KazakhTTS2 F3 in Piper ISSAI High, CC BY 4.0](https://huggingface.co/rhasspy/piper-voices/tree/49a0d23f04e055f1766e5ad15ea2d121a90fa17a/kk/kk_KZ/issai/high), and [Cori, LibriVox](https://huggingface.co/rhasspy/piper-voices/tree/c10ece1aade47bb51c153c893d14e5bf8e5b7117/en/en_GB/cori/medium).

Keep the downloaded FR6800 config as `ru/voice.original.onnx.json`. Piper 2023.11.14-2 reads phonemes as individual Unicode code points. FR6800 also includes five diphthong entries that contain two code points and prevent this runtime from loading the config. From the voice directory, generate the compatible config with the command below. This keeps the checkpoint and all single-code-point IDs intact.

```sh
node -e '
  const fs = require("node:fs");
  const config = JSON.parse(fs.readFileSync("ru/voice.original.onnx.json", "utf8"));
  config.phoneme_id_map = Object.fromEntries(
    Object.entries(config.phoneme_id_map).filter(([phoneme]) => [...phoneme].length === 1),
  );
  fs.writeFileSync("ru/voice.onnx.json", JSON.stringify(config, null, 2) + "\n");
'
```

The bundled Russian and Kazakh greeting and coaching clips use ElevenLabs Eleven v3, with the Marina and Jessica voices respectively. The app plays the bundled MP3s and uses their companion `.timing.json` character intervals for Shyraq's mouth. The source is `src/lib/guideLines.json`. Page and coin sounds come from `scripts/render-guide-effects.py`.

Set `ELEVENLABS_API_KEY`, `ELEVENLABS_GUIDE_VOICE_RU` and `ELEVENLABS_GUIDE_VOICE_KK` on the machine rendering the clips. Run `node scripts/record-guide-intro.mjs ru kk --all` and rebuild. Omit `--all` to render only the introduction. The tool sends the fixed guide scripts to ElevenLabs at build time. On-demand book, word and chat narration uses Piper on the VPS, with mouth timing estimated from the text and decoded audio. Bookser serves the prepared voice clips without an ElevenLabs credential in production.

### Visible word motion

From the repository root, run the scripted microphone and browser scenarios with

```sh
node --import tsx speech/evaluation/focus-stability.mjs --backend --motion --fast --check
node --import tsx speech/evaluation/focus-stability.mjs --backend --motion --steady --check
```

Use `--clips` with ffmpeg for the recorded guide controls. The motion check exercises the visible marker with 8 ms audio blocks, including a rewritten tail, a long vowel, silence and delayed verification. Without `--motion` the report measures revisable internal hypotheses. The 60 ms minimum spacing applies to successive visible steps in a burst. It is not a measurement of microphone-to-screen latency. Neither display mode awards reading credit.

## Hotword decode speed-up (optional, off by default)

`BOOKSER_CONTEXT_EARLY_STOP=ru,en` makes those languages' reading decodes keep the beam search's same-frame
early stop with page-word hotwords (`speech/sherpa/`, measurements in `speech/evaluation/README.md`). It needs the
patched `libsherpa-onnx-c-api.so` in `sherpa-patched/` next to the stock package (`speech/sherpa/build.sh`,
`assemble-patched.sh`; the VPS deploy builds and installs it when the repository variable
`BOOKSER_CONTEXT_EARLY_STOP` is set). Unset or empty: only the stock library is loaded, exactly as before. If the
patched library is missing or does not load, the server uses the stock one and logs `speech.sherpa` with the reason.
A language not listed (Kazakh) never gets the option and decodes on the stock code path.
