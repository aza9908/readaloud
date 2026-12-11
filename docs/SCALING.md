# Scaling Bookser to 1,000 and 10,000 simultaneous users

Status: December 2026. Production is one 4-core VPS (nginx, website, data server, speech server).
This document is the capacity model, the target architecture, what to buy and when, the runbooks
and the SLOs. The code side (admission control, metrics, cluster mode, sticky routing, images,
load test) is in the repository and switched off by default; the single VPS runs as before.

Every number is marked **measured** (with where), **derived** (arithmetic on measured numbers) or
**assumption** (needs a check before money is spent on it).

## 1. Where the load is

```
                 children's devices (browser, iPhone app)
                    │  reading looks: ~1.1 a second per reading child, 16 kHz PCM deltas
                    │  data API: ~0.12-0.43 requests a second per family
                    ▼
        ┌──────── nginx / load balancer (TLS, per-address limits) ────────┐
        │ /api/speech/reading|transcribe|pronunciation   hash(reader key) │
        │ /api/speech/speak, /api/speech/voice/*         voice node       │
        │ /api/bookser/*                                 least_conn       │
        │ /assets/* (hashed, immutable)                  CDN              │
        └───────┬──────────────────────────┬─────────────────────┬────────┘
                ▼                          ▼                     ▼
     ASR workers (N, stateless      voice node (1+)        data server
     apart from the last 3 audio    ElevenLabs + cache     BOOKSER_DATA_WORKERS
     windows of a reader: sticky)   Piper fallback         processes, SQLite now,
     GigaAM RNN-T, 1 core/decode    content-hash URLs      Postgres later
                │                          │                     │
                └── /internal/speech-session (who holds this key, cached 20 s) ──┘
                         Prometheus scrapes /metrics on every node (private network)
```

The ASR workers are the cost. Everything else is small next to them (section 3).

Why reading is expensive: GigaAM Multilingual v2 is an offline transducer. Every look re-decodes
its whole window (about 2.1-2.4 s of audio) to answer for the 0.3-0.6 s of new speech, so one
second of a child reading costs about 2.4 s of audio decoded. A streaming model, or a cache of
encoder states, would cut the CPU per reader by roughly 3x; that is the largest lever of all and
sits with the reading-engine work (speech/evaluation/README.md, "Cursor latency").

## 2. Measurements

### 2.1 ASR per worker (measured, `.github/workflows/scale-test.yml`, 11 Dec 2026)

`speech/evaluation/scale-load.mjs` plays children reading with the app's pacing: 40-120 words a
minute, phrases of 3-8 words, 0.8-2 s quiet between phrases, a page turn every 4-6 phrases, a look
every max(0.25-0.35 s, 0.45-0.6 x word time, 1-1.15 x last answer) while speaking, one look in
flight, windows sent as deltas and trimmed at 4.8 s (src/lib/readingAudio.ts tuning). Real Kazakh
speech from test/fixtures, page words as hotwords. The worker is the real speech/kazakhstan.js
with the real decoder. GitHub runners have 4 vCPU; their speed differs by about 2x between
machines, so both kinds are listed (the decode cost per audio second tells them apart).

| Setup (4 vCPU runner) | Readers | Answer p50 / p95 | Looks per reader per s | CPU-s per reader-minute | Worker RSS |
| --- | --- | --- | --- | --- | --- |
| 1 worker x 4 decodes, fast runner (decode 0.21-0.26 s per audio s) | 4 | 0.45 / 0.98 s | 1.15 | 30.0 | 1.07 GB |
| same | **8** | 0.75 / **1.43 s** | 0.80 | 26.5 | 1.12 GB |
| same | 12 | 1.36 / 2.26 s | 0.51 | 18.7 (saturated) | 1.16 GB |
| same | 16 | 1.88 / 2.82 s | 0.40 | 14.1 (saturated) | 1.20 GB |
| 1 worker x 4 decodes, slow runner (decode 0.36-0.50 s per audio s) | **2** | 0.84 / **1.39 s** | 0.83 | 37.0 | 1.04 GB |
| same | 4 | 1.04 / 2.01 s | 0.63 | 37.4 | 1.09 GB |
| same | 8 | 1.69 / 3.92 s | 0.42 | 29.3 (saturated) | 1.14 GB |
| 2 workers x 2 decodes behind nginx (hash), slow runner | **2** | 0.89 / **1.26 s** | 0.71 | 34.6 | 1.03 GB each |
| same | 4 | 1.11 / 2.00 s | 0.60 | 38.3 | 1.05 GB |
| same | 8 | 2.33 / 5.27 s | 0.33 | 24.1 (saturated) | 1.08 GB |

Findings:

- **Per-worker capacity (knee, reading answer p95 <= 1.5 s): 8 readers on 4 fast vCPU, 2-3 on 4
  slow vCPU.** Past the knee the cores are full; looks slow down (the app waits for an answer
  before the next look), windows grow and p95 climbs to 3-13 s.
- **Cost of a reading child: 25-30 CPU-seconds a minute on a fast vCPU** (0.45-0.5 of a core),
  35-38 on a slow one. It follows the decode cost: about 2.4 s of audio decoded per second.
- **RAM: 1.0-1.3 GB per worker process**, one model per process whatever the number of decodes; it
  grows by about 15 MB per 4 more readers (windows). A 3 GB limit per process is ample.
- **Splitting cores into processes costs nothing** (2 x 2 behaves as 1 x 4 on the same machine),
  and with nginx hashing on the reader no reader lost its window (0 resends in about 970 looks).
- The production number agrees: 16 readers on the VPS give p95 1.7-2.8 s (the fast runner: 2.8 s
  at 16) while the speech service is capped at 2.5 cores (`CPUQuota=250%` in
  speech/deploy/bookser-speech.service). So **one VPS core is about 1.6 fast-runner vCPUs**
  (derived; the decode model of the scorecard gives 1.75).
- With the data server on the same 4 vCPU (400 families polling), reading capacity was the same
  (8 readers at p95 1.43 s) and the data API stayed at p95 5-8 ms: the single VPS is ASR-bound.

**Planning unit (derived):** 3 reading children per VPS-class core at the SLO, i.e. 0.33 of a
core each with the closed-loop pacing. A modern dedicated core is assumed to be at least a VPS core
(assumption: measure the first new box with the scale test before buying the second, section 6).

### 2.2 Admission control (measured, same workflow, `asr-1x4-admission`, two runs)

`BOOKSER_DECODE_MAX_WAIT_MS=1500`, `BOOKSER_DECODE_WAITING=16`, one worker x 4 decodes:

| Readers | Fast runner: accepted p95, refused | Slow runner: accepted p95, refused |
| --- | --- | --- |
| 8 | 1.43 s, 0 % | 3.34 s, 1 % |
| 16 | 2.35 s, 9 % | 3.89 s, 38 % |
| 24 | 2.66 s, 32 % | 4.21 s, 58 % |
| 48 | 3.03 s, 68 % | 4.46 s, 82 % |

Without admission control, 16 readers gave p95 2.8 s on a fast runner and 10.4-10.9 s on a slow
one (12.8 s at 20), for everyone. With it, accepted looks stay bounded (2.4-3.0 s on fast, about
4-4.5 s on slow hardware) even at 6x the knee, and the rest are told when to come back (the app waits Retry-After with jitter,
retries three times, reconnects once, and English goes on with the device recogniser). The 503 is
answered at once, usually before the request body is read, and never takes a decoder slot. For the 1.5 s SLO on accepted
looks, lower `BOOKSER_DECODE_MAX_WAIT_MS` to about 800 ms: the limit is on the expected queue wait,
and the decode itself comes on top.

### 2.3 Data API (measured, `data-1-process` and `data-4-processes`)

Families split half reading (a checkpoint every 15 s, a document read every 20 s; ReadingPage
autosave) and half browsing (the parent dashboard polls the profiles list every 2.5 s,
src/lib/bookserStore.ts). That is **0.27 requests a second per family** on average (derived from
the client code: 0.12 reading, 0.43 browsing).

| Families | Requests/s | 1 process p95 | 4 processes p95 | Checkpoint p95 (1 / 4) |
| --- | --- | --- | --- | --- |
| 500 | 133 | 2 ms | 2 ms | 3 / 4 ms |
| 2,000 | 533 | 5 ms | 5 ms | 10 / 12 ms |
| 4,000 | 1,063 | 119 ms | 40 ms | 167 / 101 ms |

The load generator ran on the same 4 vCPU, so these are lower bounds. One process holds about
1,000 requests a second inside the 300 ms SLO; four processes keep p95 at 40 ms. The limit after
that is SQLite's single writer: checkpoints are commits with `synchronous=FULL`.

### 2.4 TTS and egress

- Voice cache hit rate: **not measurable yet** (no access to production). `/metrics` now exports
  `bookser_voice_cache_total{result="hit|miss|piper"}` and the minute summary in the journal
  carries hits and misses. Assumption until then: page narration and scripted lines are shared
  by every child (hit rate above 90 % once warm); chat replies are new every time (miss).
- ElevenLabs spend is already bounded in code: 60,000 characters per family a month and 600,000 a
  day for everyone (speech/usage.js); past that Shyraq speaks with Piper. At 10k users the daily
  cap will bind (decision for the owner, section 7).
- Upload from a reading child (derived): about 1.1 looks a second carrying about 0.6 s of new
  16-bit PCM in base64 JSON, so **about 30 KB/s (240 kbit/s) per reading child**. 1k users: about
  100 Mbit/s into the ASR fleet; 10k users: about 1 Gbit/s, more than one 1 Gbit/s port. Sending
  binary instead of base64 saves 25 %; Opus would save about 90 % (engine decision).
- Download: Shyraq's voice is 64 kbit/s MP3. Assumption: a user hears Shyraq 15 % of the time,
  so about 10 kbit/s per user; 10k users about 100 Mbit/s at peak. Device speech models (40-240 MB)
  and the 95 MB site are hashed, immutable files: put them on a CDN.

## 3. Capacity model

"Simultaneous user" (assumption, to be replaced by the production metrics): of the people with
the app open at the same moment,

- **40 % read aloud with server recognition** (the costly part),
- **10 % talk to Shyraq, do the warm-up or word practice** (short clips, decoded once: about
  0.03 core each, derived from the decode model),
- **50 % browse the library, listen to Shyraq reading, or are parents on the dashboard.**

| | 1,000 users | 10,000 users |
| --- | --- | --- |
| Reading children on the server | 400 | 4,000 |
| ASR cores (VPS-class, 3 readers a core) | 134 | 1,334 |
| Clips (Shyraq talk, warm-up) | 100 users, 3 cores | 1,000 users, 27 cores |
| **ASR total** | **~140 VPS-class cores**; one speech process per box, ~1.5 GB RAM each | **~1,360 VPS-class cores**; same, ~1.5 GB per box |
| Data API | 270 req/s: one process, 1 core, 0.5 GB | 2,700 req/s: 4-8 processes, 4-8 cores; past SQLite's writer, Postgres |
| Voice node | 1 x 2 cores, cache on disk | 2 x 2 cores sharing one cache volume or object storage |
| Upload to ASR | ~100 Mbit/s | ~1 Gbit/s (2-3 load balancers or DNS shards) |
| Download (voice, app) | ~10 Mbit/s + CDN | ~100 Mbit/s + CDN |

## 4. Options and monthly cost

Prices: Hetzner after the 15 June 2026 adjustment, EUR a month without VAT, Germany/Finland
([price list](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)):
CCX63 (48 dedicated vCPU) 853.49; AX102-1 (Ryzen 9 7950X3D, 16 cores / 32 threads) 257.30;
AX162-1 (EPYC, 48 cores) 612.30; AX42-1 97.30; GEX44-1 (RTX 4000 SFF Ada, 20 GB) 232.30 plus a
one-time setup fee; dedicated servers also charge a one-time setup fee and IPv4. DigitalOcean
dedicated vCPU is about $21 per vCPU a month (CPU-Optimized 32 vCPU $672).

Throughput per box (assumptions to verify with the scale test on the box):
AX102 = 21 VPS-core equivalents (16 fast cores plus 30 % from SMT) = 60 readers;
CCX63 = 48 vCPU at fast-runner speed = 96 readers;
GEX44 with GPU batching = 300 readers (range 150-600: GigaAM's encoder is about 240 M
parameters; RNN-T models of that size run at 1,000x real time and more on data-centre GPUs with
batching, an RTX 4000 Ada is about a quarter of those, and every look re-decodes 2.4 s per second).

| Option | 1,000 users | 10,000 users | Notes |
| --- | --- | --- | --- |
| (a) CPU workers on AX102 (N+1) | 8 x AX102 = **€2.1k** | 65 + 5 spare AX102 = **€18k** | Works today with this PR (compose or systemd per node). Cheapest per reader on CPU (~€4.3). |
| (a') CPU on CCX63 cloud (N+1) | 6 x CCX63 = €5.1k | 47 x CCX63 = €40k | Hourly, rescalable, twice the price per reader. Good for peaks only. |
| (a'') DigitalOcean dedicated vCPU (assumed CCX speed) | ~€4.5k | ~€42k | No region near Kazakhstan; no price advantage. |
| (b) GPU batch: sherpa-onnx CUDA or Triton (dynamic batching) | 3 x GEX44 = **€0.7k** | 16 x GEX44 = **€3.7k** | Needs work: a CUDA build of sherpa-onnx or Triton with the encoder in fp16, a batcher (20-40 ms window) in front, the beam search with hotwords on the CPU. 2-4 weeks and a benchmark first. |
| (c) On device, server as fallback | server load x (1 - share on device) | same | The app already ships on-device models: Kazakh GigaAM CTC (240 MB, WASM), Russian Zipformer (44 MB), English Vosk (40 MB). Russian Zipformer credited 43 % of words against GigaAM's 83 % (speech/evaluation), so device-first costs accuracy unless the device model is as good. |
| (d) Hybrid (recommended) | 8 x AX102 (€2.1k), 1 GEX44 to benchmark | 12-16 x GEX44 + 6 x AX102 overflow + device share = **€4.5-5.5k** | CPU now, GPU once proven, device for capable phones on Wi-Fi with server fallback, admission control throughout. |

Common to every option: a load balancer (Hetzner LB or 1-2 x CPX22 with nginx, €20-40 each), one
data node (AX42 €97, or CCX23 €86), Postgres at 10k (2 x AX42 with streaming replication, or a
managed Postgres, €200-400), monitoring (Prometheus + Grafana on a CX33, €8), a CDN for assets and
voice (Bunny or Cloudflare, about €10-100 at these volumes). About €250 at 1k and €800 at 10k.

**Kazakhstan.** Children and parents are in Kazakhstan: a German data centre adds about 60-80 ms to
every look (assumption: measure from Astana), and Kazakhstan's personal-data law requires personal
data of its citizens to be kept on servers in the country. The data server (accounts, progress)
must stay where it is legally allowed (as we read the law; check with a lawyer); ASR nodes store nothing (no audio, no transcripts are kept
or logged), but whether they may run abroad is a legal question for the owner, not an engineering
one. Kazakh providers price differently: re-run section 4 with their quotes.

## 5. Recommended target architecture

1. **Now, single VPS, no purchase.** Deploy this PR (all switches off, identical behaviour). Turn
   on, one at a time: the minute summary is already on; `BOOKSER_DECODE_MAX_WAIT_MS=1500` and
   `BOOKSER_DECODE_WAITING=16` on the speech service (fast 503 instead of 10 s answers); scrape
   `/metrics` from loopback. Measure the real user mix and cache hit rate for two weeks.
2. **Up to ~150 users (60 readers): one dedicated ASR box.** Move speech to an AX102 (or a
   Kazakhstan equivalent with 16 modern cores). The VPS keeps nginx, the site and the data server;
   `BOOKSER_DATA_INTERNAL_URL` points the speech box at it over a private network or WireGuard.
3. **1,000 users: CPU fleet.** 7 + 1 ASR boxes behind nginx with `hash $bookser_reader consistent`
   (deploy/scale/nginx), each box running one speech process with as many decodes as cores
   (`BOOKSER_DECODE_CONCURRENCY`), one voice node with the cache (`BOOKSER_SPEECH_ROLE=voice`,
   `BOOKSER_VOICE_PUBLIC=1` behind a CDN), the data server with `BOOKSER_DATA_WORKERS=4`.
   Rent one GEX44 for a month and run the GPU spike.
4. **10,000 users: hybrid.** GPU pool for reading looks if the spike gives 250+ readers per GPU,
   CPU boxes as overflow and for clips, device recognition first on capable devices, Postgres
   behind the storage interface, two load balancers, alerts paging a person.

Engine work that changes these numbers more than hardware does: a streaming model or encoder-state
cache (about 3x), binary or Opus uploads (bandwidth), fewer looks for slow readers (each look is a
full re-decode). These belong to the reading-engine work, not to this document.

## 6. Rollout plan (what to buy and when)

| Phase | Trigger (from /metrics) | Buy | Monthly | Do |
| --- | --- | --- | --- | --- |
| 0 | now | nothing | 0 | Deploy this PR. Enable admission control on the speech service. Prometheus (on the VPS or a CX33) with deploy/scale/prometheus/alerts.yml. Collect the user mix for 2 weeks. |
| 1 | reading answer p95 > 1.5 s for 10 min at peak, or > 10 readers at once | 1 x AX102 (or KZ equivalent) | ~€260 | Install speech there (deploy/docker/speech.Dockerfile or the systemd unit), run the scale test on it (section 8), point nginx at it. Remove `CPUQuota=250%` from the speech unit once speech has its own box. |
| 2 | > 50 readers at peak | +1 ASR box each time peak readers pass 50 x boxes (N+1 kept) | +€260 each | Switch nginx to deploy/scale/nginx (upstream with hashing). Voice node with the shared cache. `BOOKSER_DATA_WORKERS=4`. Rent 1 GEX44 for the GPU spike. |
| 3 | ~1,000 users, ~400 readers | 8 ASR boxes, LB, CDN, monitoring box | ~€2.4k | Data server on its own box; nightly SQLite backups off-site. Start the Postgres repository layer (server/storage.mjs). |
| 4 | GPU spike passed (>= 250 readers per GEX44 at p95 <= 1.5 s) | GEX44s instead of new CPU boxes | €232 per 300 readers | GPU pool for /api/speech/reading, CPU for clips and overflow. |
| 5 | > 3,000 users or checkpoint p95 > 100 ms | Postgres (2 x AX42 or managed) | €200-400 | BOOKSER_STORAGE=postgres after the copy and a dual-run week. Data server on 2+ nodes. |
| 6 | 10,000 users | ~16 GEX44 + 6 CPU + 2 LB + Postgres | ~€5-6k (GPU) or ~€19k (CPU only) | Two load balancers (DNS), on-call rota. |

## 7. Decisions and purchases for the owner

1. **Legal: where may children's data and recognition run?** (Kazakhstan personal-data
   localisation). This decides the provider before anything is bought.
2. **Phase 1 box**: an AX102-class dedicated server (or local equivalent), about €260 a month.
3. **GPU spike**: one GEX44 for a month (€232 plus setup) and 2-4 weeks of engineering.
4. **On-device first?** Accept lower credit on Russian device reading for capable devices, or keep
   server-first and pay for servers. Prefetching the device model on Wi-Fi would let overload fall
   back to the device for Kazakh and Russian too (today only English falls back).
5. **AI budgets at scale**: the global caps (ElevenLabs 600k characters a day, Gemini chat 3,000
   and retelling 3,000 turns a day) will bind long before 10k users; raise them with a budget, or
   accept Piper and offline replies for the rest of the day.
6. **Admission control on production**: `BOOKSER_DECODE_MAX_WAIT_MS=1500`, `BOOKSER_DECODE_WAITING=16`.
7. **Who is paged** when an alert fires, and the availability target (section 9).

## 8. Runbooks

All services: `/healthz` (alive), `/readyz` (takes traffic), `/metrics` (Prometheus). They are
never proxied to the internet. Logs are JSON lines with an allow-list of fields: never audio,
transcripts, page words, tokens or user ids (speech/ops.js `createLogger`, tested).

<a id="runbook-reading-is-slow"></a>
**Reading is slow** (ReadingAnswerSlow). Check `bookser_speech_queue_depth` and CPU per node. All
nodes busy: add a node (below) or lower load with admission control. One node busy: a few heavy
readers hash to it; restart it during a quiet minute (its readers move, one resend each). Decode
time up with low CPU: a noisy neighbour on a cloud vCPU; move to dedicated.

<a id="runbook-overload"></a>
**Overload** (SpeechShedding, SpeechQueueDeep). Children see "wait" and English falls back to the
device. Short term: `BOOKSER_DECODE_MAX_WAIT_MS` keeps answers usable for the rest. Then add
capacity. Never raise `BOOKSER_DECODE_CONCURRENCY` above the core count: it adds latency, not
throughput (4 decodes x 1 thread beat 2 x 3 threads, model.js).

<a id="runbook-node-down"></a>
**Node down.** nginx skips a node that refuses connections (`proxy_next_upstream error timeout`);
its readers move to the next node on the hash ring and resend their window once. Check
`journalctl -u bookser-speech`, `free -m` (OOM), disk. A data server down means no sign-in or
progress: restore from the newest backup if the SQLite file is damaged (vps-apply.sh keeps two).

<a id="runbook-errors"></a>
**Errors** (SpeechErrors, DataApiErrors). `journalctl -u bookser-speech -o cat | grep speech.error`
shows the error code per route, never the content. A deploy just happened: roll back
(scripts/vps-apply.sh restores automatically when /healthz fails; otherwise redeploy the previous
release branch).

<a id="runbook-data-is-slow"></a>
**Data is slow** (DataApiSlow). `bookser_data_request_seconds` by route. Checkpoints slow: SQLite
writer contention, check disk latency (`iostat -x 1`); more processes do not help writes. Store
queries slow: dashboard polling; raise `BOOKSER_DATA_WORKERS`. Persistent: phase 5 (Postgres).

**Add an ASR node.** Install the speech service (image or systemd unit) with
`BOOKSER_SPEECH_HOST` on the private address, `BOOKSER_DATA_INTERNAL_URL`, the decode settings and
the same `ELEVENLABS_API_KEY` only if it serves voice. Wait for `/readyz` 200. Add one `server`
line to `upstream bookser_asr`, `nginx -t && systemctl reload nginx`. About 1/N of readers move
(consistent hashing) and resend one window each.

**Drain a node** (deploy, maintenance). `systemctl stop bookser-speech` sends SIGTERM: readiness
fails, new looks get 503 with Retry-After 1 s, looks in flight finish (up to `BOOKSER_DRAIN_MS`,
10 s), then it exits. Remove the server line first for a planned removal.

**Rolling deploy across ASR nodes.** One node at a time: drain, update, start, wait for `/readyz`.
The app's delta protocol tolerates the move (409 "resend").

**Cluster mode for the data server on the VPS.** Add `Environment=BOOKSER_DATA_WORKERS=2` and
`Environment=BOOKSER_DATA_METRICS_PORT=9798` to a drop-in of bookser-data.service, raise
`MemoryMax` to 1G, restart. Allowances move to the SQLite file automatically. Undo: remove the
drop-in.

**Measure a new box before trusting it.** On the box: `npm ci --prefix speech`, then
`node speech/evaluation/scale-worker.cjs 9001` and
`node speech/evaluation/scale-load.mjs --speech http://127.0.0.1:9001 --metrics http://127.0.0.1:9001 --steps 8,16,24,32,48,64 --step-seconds 45`.
The SCALE-SUMMARY knee is the number of readers the box takes. Update section 4.

## 9. SLOs

| SLO | Target | Measured by |
| --- | --- | --- |
| Reading answer, p95 (server part of the cursor lag) | <= 1.5 s at the server | `bookser_speech_answer_seconds{route="reading"}` |
| Cursor credit, p95, fluent reading (word end to cursor past it) | <= 2.5 s (today 1.2-2.2 s p90) | speech/evaluation/cursor-latency.mjs on each engine change; production proxy is the line above |
| Looks refused as overloaded | < 2 % of looks per 5 min | `bookser_speech_rejected_total{reason="overloaded"}` |
| Data API p95, fast routes (session, store, checkpoint, auth) | <= 300 ms | `bookser_data_request_seconds` |
| Availability, reading (answers or a graceful fallback) | 99.5 % a month (3.6 h) | `up`, 5xx ratio, `bookser_speech_ready` |
| Availability, data API | 99.9 % a month (43 min) | `up`, 5xx ratio |

Alert rules for all of these: deploy/scale/prometheus/alerts.yml.

## 10. What is in the repository

| Piece | Where | Default |
| --- | --- | --- |
| Admission control: 503 + Retry-After when the queue is full or the expected wait > `BOOKSER_DECODE_MAX_WAIT_MS` | speech/kazakhstan.js | queue limit 40 as before (now 503 instead of 429); wait limit off |
| Per-address and per-family token buckets | `BOOKSER_IP_RATE`/`_BURST`, `BOOKSER_USER_RATE`/`_BURST` | off (nginx limits addresses) |
| `/readyz`, `/metrics`, graceful drain on SIGTERM, keep-alive | both services | on; drain 10 s |
| Bind address, data server URL, identity cache, voice-only role | `BOOKSER_SPEECH_HOST`, `BOOKSER_DATA_INTERNAL_URL`, `BOOKSER_IDENTITY_CACHE_MS`, `BOOKSER_SPEECH_ROLE` | 127.0.0.1, 127.0.0.1:8798, 20 s, all |
| Content-hash voice URLs for a CDN | `BOOKSER_VOICE_PUBLIC=1` | off |
| Privacy-safe JSON logs and a minute summary | speech/ops.js (copied to server/ops.cjs) | on |
| Data server cluster mode, shared allowances, summed metrics | `BOOKSER_DATA_WORKERS`, `BOOKSER_DATA_METRICS_PORT` | 1 process |
| Storage switch and Postgres plan | server/storage.mjs, server/postgres/schema.sql | SQLite; Postgres refused |
| Client: honours Retry-After (with jitter) before its reconnect/fallback | src/lib/speechService.ts, src/lib/serverReading.ts | on |
| Images, compose, nginx, k8s + HPA, Prometheus rules | deploy/docker, deploy/scale, deploy/k8s | not used by the VPS deploy |
| Scale test | .github/workflows/scale-test.yml, speech/evaluation/scale-load.mjs | push to eval/scale-test |
