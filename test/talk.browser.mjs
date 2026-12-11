/**
 * Screenshots and turnaround of the hands-free talk with Shyraq, at 390x844.
 *
 * Runs the built app (VITE_KAZAKH_ASR=1 VITE_BOOKSER_LOCAL_DATA=1 npx vite build) against the real
 * data server with a throwaway SQLite store and a fake chat, intercepts the speech server (transcription
 * answers from a script, speech is a synthesised tone), and feeds the microphone from an oscillator the
 * script switches on and off, so the voice detector hears real "speech" and real silence.
 *
 *   node test/talk.browser.mjs       → screens/talk-{listening,thinking,speaking}.png + timings,
 *                                      then the word game: screens/talk-practice-{word,retry,summary}.png
 *
 * The microphone also carries steady room noise (TALK_NOISE, default 0.02 amplitude) so the voice
 * detector's adaptive floor is exercised, and one turn's transcription fails on purpose to check
 * that Shyraq names the failure instead of answering. Anonymous telemetry is collected and printed.
 */
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { createApp } from "../server/app.mjs";
import { createStore, openDatabase, RequestError } from "../server/store.mjs";
import { talkEvent } from "../server/talkTelemetry.mjs";

const base = "http://127.0.0.1:4174";
const output = "screens";
await mkdir(output, { recursive: true });
const uid = "talk-fixture";
const profilePath = `users/${uid}/profiles/talker`;
const story = "talk-story";
const pages = ["Посадил дед репку. Выросла репка большая-пребольшая. Пошёл дед репку тянуть."];
const dir = await mkdtemp(join(tmpdir(), "bookser-talk-"));
const file = join(dir, "records.sqlite");
const db = openDatabase(file);
const now = Date.now() - 10000;
createStore(db).commit(uid, [], [
  { kind: "set", path: `users/${uid}`, data: { parentPinHash: createHash("sha256").update(`bookser:${uid}:2580`).digest("hex") } },
  { kind: "set", path: profilePath, data: { name: "Аружан", age: 7, defaultLanguage: "ru", avatar: "🦊", coins: 12,
    totalWords: 40, totalMs: 75000, booksCompleted: 1, createdAt: now } },
  { kind: "set", path: `books/${story}`, data: { title: "Репка", language: "ru", ownerId: uid, isCustom: true, pages, band: "6-7",
    ageMin: 6, ageMax: 7, totalWords: 11, estimatedMinutes: 1, level: "custom", coverEmoji: "🌱", coverUrl: null, createdAt: now } },
]);
db.close();

/** The fake model: answers after a realistic delay and records the history it was given. */
const asked = [];
const CHAT_DELAY_MS = Number(process.env.TALK_CHAT_MS ?? 600);
const chat = async (_uid, body) => {
  asked.push(body);
  await new Promise(resolve => setTimeout(resolve, CHAT_DELAY_MS));
  const n = asked.length;
  return { answer: n === 1 ? "Репку посадил дед. А ты любишь сказки?" : "Потом дед позвал бабку. Как думаешь, вытянут они репку?" };
};
const telemetry = [];
const app = createApp({ file, origin: base, chat, telemetry: (body, signedIn) => { telemetry.push(talkEvent(body, signedIn)); return { ok: true }; },
  verifyIdentity: async (token, googleOnly) => {
  if (token === "fixture-guest" && !googleOnly) return { uid, isAnonymous: true };
  throw new RequestError(401, "unauthenticated");
} });
app.listen(0, "127.0.0.1");
await once(app, "listening");
const vite = await preview({ logLevel: "error", preview: { port: 4174, strictPort: true, host: "127.0.0.1",
  proxy: { "/api/bookser": `http://127.0.0.1:${app.address().port}` } } });

/** A 16 kHz mono WAV of a soft tone, about as long as the line would take to say. */
function toneWave(text, slow) {
  const rate = 16000;
  const seconds = Math.min(6, Math.max(.5, text.length * (slow ? .12 : .055)));
  const count = Math.round(rate * seconds);
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write("RIFF", 0); buffer.writeUInt32LE(36 + count * 2, 4); buffer.write("WAVE", 8);
  buffer.write("fmt ", 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36); buffer.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const t = i / rate;
    const envelope = Math.min(1, t * 20, (seconds - t) * 20) * (.6 + .4 * Math.sin(t * 9));
    buffer.writeInt16LE(Math.round(Math.sin(t * 2 * Math.PI * 220) * envelope * 9000), 44 + i * 2);
  }
  return buffer;
}
/** Loudness of a recorded WAV (base64), to tell a silent listen from a spoken one. */
function rmsOf(base64) {
  const bytes = Buffer.from(base64, "base64");
  const start = bytes.indexOf("data") + 8;
  let energy = 0, n = 0;
  for (let i = start; i + 1 < bytes.length; i += 2) { const s = bytes.readInt16LE(i) / 32768; energy += s * s; n++; }
  return n ? Math.sqrt(energy / n) : 0;
}

const TRANSCRIBE_DELAY_MS = Number(process.env.TALK_ASR_MS ?? 500);
const NOISE = Number(process.env.TALK_NOISE ?? 0.02);
let failedOnce = false;
const script = ["Кто посадил репку?", "А что было потом?"];
let heardTurns = 0;
const timeline = [];
/** In the word game the test says which word the "child" said; null keeps the chat script. */
let override = null;
const mark = (what) => timeline.push([Date.now(), what]);

const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--no-sandbox"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: "ru-RU", reducedMotion: "no-preference" });
  const post = (route, data) => context.request.post(base + "/api/bookser/" + route, { headers: { Origin: base }, data });
  if ((await post("auth/exchange", { token: "fixture-guest" })).status() !== 200) throw new Error("guest sign-in failed");

  // The microphone: an oscillator the script turns on ("the child speaks") and off ("quiet").
  await context.addInitScript(noise => {
    const mic = { context: null, gain: null, calls: 0 };
    window.talkMic = mic;
    const open = async () => {
      mic.calls++;
      mic.context ??= new AudioContext({ sampleRate: 48000 });
      await mic.context.resume();
      if (!mic.gain) {
        const osc = mic.context.createOscillator();
        osc.frequency.value = 180;
        const lfo = mic.context.createOscillator();
        lfo.frequency.value = 4;
        const depth = mic.context.createGain();
        depth.gain.value = .45;
        lfo.connect(depth);
        const voice = mic.context.createGain();
        voice.gain.value = .55;
        depth.connect(voice.gain);
        mic.gain = mic.context.createGain();
        mic.gain.gain.value = 0;
        osc.connect(voice).connect(mic.gain);
        osc.start(); lfo.start();
        // Steady room noise under the voice, always on: a fan or a TV in the next room.
        const hiss = mic.context.createBuffer(1, mic.context.sampleRate * 2, mic.context.sampleRate);
        const data = hiss.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * noise;
        mic.noise = mic.context.createBufferSource();
        mic.noise.buffer = hiss;
        mic.noise.loop = true;
        mic.noise.start();
      }
      const destination = mic.context.createMediaStreamDestination();
      mic.gain.connect(destination);
      mic.noise.connect(destination);
      return destination.stream;
    };
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: open, enumerateDevices: async () => [] } });
    mic.say = seconds => new Promise(resolve => {
      mic.gain.gain.setValueAtTime(.4, mic.context.currentTime);
      setTimeout(() => { mic.gain.gain.setValueAtTime(0, mic.context.currentTime); resolve(); }, seconds * 1000);
    });
  }, NOISE);
  // The speech server: scripted transcripts, tone speech. Both take as long as the real ones roughly do.
  await context.route("https://bookser.airl.kz/api/speech/**", async route => {
    const url = new URL(route.request().url());
    const body = route.request().postDataJSON();
    if (url.pathname.endsWith("/speak")) {
      mark("speak:" + (body.syllables ? "syllables:" : body.slow ? "slow:" : "") + body.text.slice(0, 24));
      await new Promise(resolve => setTimeout(resolve, 350));
      return route.fulfill({ status: 200, contentType: "audio/wav", body: toneWave(body.text, body.slow) });
    }
    if (url.pathname.endsWith("/transcribe")) {
      const loud = rmsOf(body.audioBase64) > .02 + NOISE / 2;
      mark("transcribe:" + (loud ? "speech" : "quiet"));
      await new Promise(resolve => setTimeout(resolve, TRANSCRIBE_DELAY_MS));
      // After the scripted questions, the next spoken turn meets a broken speech server.
      if (loud && heardTurns === script.length && !failedOnce) {
        failedOnce = true;
        return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "unavailable" }) });
      }
      if (loud && override !== null) {
        const transcript = override;
        override = null;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript }) });
      }
      const transcript = loud && heardTurns < script.length ? script[heardTurns++] : "";
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ transcript }) });
    }
    return route.fulfill({ status: 404, body: "{}" });
  });

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.stack || error.message));
  // The 503 of the deliberately broken transcription is expected; anything else is an error.
  page.on("console", message => { if (message.type() === "error" && !/status of 503/u.test(message.text())) errors.push(message.text()); });
  await page.addLocatorHandler(page.getByRole("dialog", { name: /^(Разминка: трудные слова|Жаттығу: қиын сөздер|Warm-up: tricky words)$/ }), async dialog => {
    await dialog.getByRole("button", { name: /^(Читать книгу|Кітапты оқу|Read the book)$/ }).click();
  });
  await page.goto(`${base}/read/${story}?profile=talker`);
  await page.getByRole("heading", { name: "Репка" }).first().waitFor();
  await page.getByRole("button", { name: "Поговорить с Шыраком" }).click();
  const talk = page.locator(".shyraq-talk");
  const state = () => talk.getAttribute("data-state");
  const waitState = (wanted, timeout = 15000) => page.waitForFunction(s => document.querySelector(".shyraq-talk")?.dataset.state === s, wanted, { timeout });
  const statusText = () => talk.locator(".shyraq-talk-status").innerText().catch(() => "");

  await waitState("greeting");
  await page.waitForTimeout(400);
  await waitState("listening");
  mark("listening-1");
  await page.waitForTimeout(300);
  await talk.screenshot({ path: `${output}/talk-listening.png` });
  // The child asks. The glow follows the voice: the level variable must move.
  const speaking = page.evaluate(() => window.talkMic.say(1.6));
  await page.waitForTimeout(600);
  const level = await talk.evaluate(el => el.style.getPropertyValue("--voice-level"));
  await speaking;
  const spokeEndAt = Date.now();
  // Thinking shows the moment the pause is detected (transcription in flight).
  await page.waitForFunction(() => document.querySelector(".shyraq-talk-status")?.dataset.state === "thinking", undefined, { timeout: 8000 });
  const thinkingAt = Date.now();
  await talk.screenshot({ path: `${output}/talk-thinking.png` });
  await waitState("speaking");
  // The first word lights when the audio starts: that is the end of the wait.
  await page.waitForFunction(() => document.querySelector(".shyraq-talk .word-narrated"), undefined, { timeout: 8000 });
  const answerAt = Date.now();
  const turnaround = await talk.getAttribute("data-turnaround");
  await page.waitForTimeout(250);
  await talk.screenshot({ path: `${output}/talk-speaking.png` });
  const answer = await talk.locator(".guide-karaoke").innerText();
  const caption = await talk.locator(".shyraq-talk-heard").innerText();
  // Barge-in: a tap on Shyraq while he talks opens the microphone at once.
  await talk.locator(".shyraq-talk-art").click();
  await waitState("listening", 3000);
  const bargeIn = (await statusText()).trim();
  // Second question, with the first turn in the history.
  await page.evaluate(() => window.talkMic.say(1.4));
  await waitState("thinking", 8000).catch(() => {});
  await waitState("speaking");
  await page.waitForFunction(() => document.querySelector(".shyraq-talk .word-narrated"), undefined, { timeout: 8000 });
  const turnaround2 = await talk.getAttribute("data-turnaround");
  const history = asked[1]?.history;
  const context0 = { title: asked[0]?.title, page: !!asked[0]?.page?.includes("репку") };
  // A third question meets a failing speech server: Shyraq says so and the screen names it.
  await waitState("listening", 20000);
  await page.evaluate(() => window.talkMic.say(1.2));
  await page.waitForFunction(() => document.querySelector(".shyraq-talk-trouble")?.dataset.trouble === "transcribe", undefined, { timeout: 15000 });
  const trouble = await talk.locator(".shyraq-talk-trouble").innerText();
  const spokenAfterFailure = timeline.filter(([, what]) => what.startsWith("speak:")).at(-1)?.[1];
  // Then two silent listens: goodbye and the screen closes by itself.
  await waitState("speaking", 20000);
  await waitState("listening", 20000);
  await waitState("speaking", 20000); // "I didn't catch that"
  await waitState("listening", 20000);
  await waitState("goodbye", 20000);
  await page.waitForFunction(() => !document.querySelector(".shyraq-talk"), undefined, { timeout: 20000 });
  const microphones = await page.evaluate(() => window.talkMic.calls);

  // The word game: the button starts it, a wrong word gets syllables, two misses move on, five words sum up.
  await page.getByRole("button", { name: "Поговорить с Шыраком" }).click();
  await waitState("greeting");
  await talk.getByRole("button", { name: "Тренируем слова" }).click();
  await page.waitForFunction(() => document.querySelector(".shyraq-talk")?.dataset.mode === "practice", undefined, { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector(".shyraq-talk .word-narrated"), undefined, { timeout: 8000 });
  await page.waitForTimeout(300);
  await talk.screenshot({ path: `${output}/talk-practice-word.png` });
  const bubbleText = () => talk.locator(".shyraq-talk-bubble").innerText();
  const practiceTurn = async (said) => {
    await waitState("listening", 30000);
    override = said;
    const before = await talk.locator(".shyraq-talk-bubble").innerText();
    await page.evaluate(() => window.talkMic.say(1.0));
    await page.waitForFunction(text => document.querySelector(".shyraq-talk")?.dataset.state === "speaking"
      && document.querySelector(".shyraq-talk-bubble")?.innerText !== text, before, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector(".shyraq-talk .word-narrated"), undefined, { timeout: 8000 });
    return bubbleText();
  };
  const cardWord = () => talk.locator(".shyraq-practice-word").getAttribute("aria-label");
  const practiceWords = [await cardWord()];
  const firstReply = await practiceTurn(practiceWords[0]);
  practiceWords.push(await cardWord());
  const retry = await practiceTurn("ворона");
  await page.waitForTimeout(250);
  await talk.screenshot({ path: `${output}/talk-practice-retry.png` });
  const movedOn = await practiceTurn("ворона");
  let summary = "";
  for (let i = 0; i < 3; i++) {
    const word = await cardWord();
    practiceWords.push(word);
    summary = await practiceTurn(word);
  }
  await page.waitForTimeout(300);
  await talk.screenshot({ path: `${output}/talk-practice-summary.png` });
  const modeAfter = await talk.getAttribute("data-mode");
  const syllableSpeech = timeline.some(([, what]) => what.startsWith("speak:syllables:"));
  const slowSpeech = timeline.some(([, what]) => what.startsWith("speak:slow:"));
  await talk.getByRole("button", { name: "Хватит" }).click();
  await page.waitForFunction(() => !document.querySelector(".shyraq-talk"), undefined, { timeout: 5000 });

  console.log(JSON.stringify({
    answer, bargeIn, level,
    turnaround_ms: Number(turnaround), turnaround2_ms: Number(turnaround2),
    detected_pause_ms: thinkingAt - spokeEndAt, answer_after_speech_ms: answerAt - spokeEndAt,
    simulated: { asr_ms: TRANSCRIBE_DELAY_MS, chat_ms: CHAT_DELAY_MS, tts_first_ms: 350 },
    history, microphones, errors, caption, context: context0, trouble, spokenAfterFailure,
    telemetry: telemetry.map(event => event.cause + (event.code ? ":" + event.code : "")),
    practice: { practiceWords, firstReply, retry, movedOn, summary, modeAfter, syllableSpeech, slowSpeech },
  }, null, 2));
  const failures = [
    caption !== "Я услышал: «Кто посадил репку?»" && "caption",
    !context0.page || context0.title !== "Репка" ? "page context" : "",
    !(history?.length >= 2) && "history",
    !/распознать/u.test(trouble) && "trouble copy",
    !telemetry.some(event => event.cause === "transcribe-failed") && "telemetry",
    telemetry.filter(event => event.cause === "ok").length < 2 && "telemetry ok",
    !/Молодец|Отлично|Здорово|Вот это да/u.test(firstReply) && "practice praise",
    !/Почти! Послушай по слогам/u.test(retry) && "practice retry",
    !/трудное|Не страшно/u.test(movedOn) && "practice move on",
    !/Правильно 4 из 5/u.test(summary) && "practice summary",
    modeAfter !== "chat" && "practice back to chat",
    !syllableSpeech && "syllable speech",
    !slowSpeech && "slow speech",
    telemetry.some(event => !["ok", "empty", "no-input", "denied", "transcribe-failed", "transcribe-timeout", "chat-failed", "chat-timeout"].includes(event.cause)) && "telemetry causes",
  ].filter(Boolean);
  if (failures.length) console.error("talk harness failed:", failures.join(", "));
  if (errors.length || failures.length) process.exitCode = 1;
} finally {
  await browser.close();
  await vite.close();
  app.close();
  await rm(dir, { recursive: true, force: true });
}
