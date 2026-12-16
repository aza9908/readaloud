import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { chromium, webkit, devices } from "playwright-core";
import { preview } from "vite";
import { shelfLanguages, dismissRewards, openShelf } from "./childShell.browser.mjs";

const firestore = process.env.FIRESTORE_EMULATOR_HOST;
const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
for (const host of [firestore, auth]) assert.match(host ?? "", /^127\.0\.0\.1:\d+$/);
const app = initializeApp({ projectId: "demo-bookser" });
const db = getFirestore(app);
const accounts = getAuth(app);
const base = "http://127.0.0.1:4173";
const downloads = [];
let holdNext;
const server = await preview({
  build: { outDir: process.env.BOOKSER_PREVIEW_DIR || "dist" },
  logLevel: "error", preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  plugins: [{
    name: "observe-model-downloads",
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/assets/speech/")) return next();
        downloads.push(req.url);
        if (holdNext) {
          const hold = holdNext;
          holdNext = undefined;
          hold(() => { if (!res.destroyed) next(); });
        } else next();
      });
    },
  }],
});

const samples = [
  { lang: "ru", pack: "/ru-zipformer-", text: "Книга лежит рядом.", file: "kniga", before: 0 },
  { lang: "en", pack: "en-us", text: "My book opens.", file: "book", before: 1 },
];

const conversations = {
  ru: {
    passage: "Причиной дебатов стали разногласия относительно затрат.",
    following: ["Вышло солнце.", "Настал вечер."],
    first: /(?:местах|рима)/iu, last: /церемони[\p{L}]*$/iu,
    buttons: ["Перескажи своими словами", "Рассказать", "Готово", "Рассказать ещё раз", "Пропустить"],
  },
  en: {
    passage: "However, due to the slow communication channels.",
    following: ["The sun rose.", "Evening came."],
    first: /internet/iu, last: /communication$/iu,
    buttons: ["Retell it in your own words", "Start telling", "Done", "Tell it again", "Skip"],
  },
};

// English live reading goes to the speech server. Its mock answers from what the window holds:
// the words of the clip being played that have started before the end of the received audio,
// timed from the first voiced frame. No wall-clock timing, so the step is deterministic.
const ENGLISH_SERVER_DOWN = "bookser.reading-server-down.en";
/**
 * Where the clip starts in this window: the first sounding frame after the last 0.3 s of digital
 * silence. The virtual microphone is exactly silent between clips, while a recording never is, so
 * quiet stretches inside speech (a stop before "channels") cannot move the start.
 */
function voicedFrom(samples) {
  let onset = -1, quiet = Infinity;
  for (let at = 0; at + 320 <= samples.length; at += 320) {
    let energy = 0;
    for (let k = 0; k < 320; k++) energy += samples[at + k] ** 2;
    if (Math.sqrt(energy / 320) < 0.0001) { quiet++; continue; }
    // A word kept as context before a word read alone ends 0.4 s before the new speech.
    if (quiet >= 15) onset = at / 16000;
    quiet = 0;
  }
  return onset;
}
function englishAnswer(samples, speech) {
  const onset = voicedFrom(samples);
  const seconds = samples.length / 16000;
  const words = onset < 0 || !speech ? [] : speech.filter(word => onset + word.at + 0.15 <= seconds);
  const tokens = words.flatMap((word, i) => i ? [" ", word.text] : [word.text]);
  const timestamps = words.flatMap((word, i) => i ? [onset + word.at - 0.01, onset + word.at] : [onset + word.at]);
  return { text: words.map(word => word.text).join(" "), tokens, timestamps };
}

async function play(page, file, startSeconds = 0, gain = 1, endSeconds = Infinity) {
  const pcm = await readFile(new URL("./fixtures/device-speech/" + file + ".s16", import.meta.url));
  const bytes = pcm.subarray(2 * Math.floor(16000 * startSeconds), Math.min(pcm.length, 2 * Math.floor(16000 * endSeconds))).toString("base64");
  await page.evaluate(({bytes,gain}) => window.micTest.speak(bytes,gain), {bytes,gain});
}

// Only the platform service and the microphone input are substituted. The worker,
// model files, decoded PCM, Web Audio graph, aligner, controls and persistence are real.
function installTestAudio({ firestore, auth }) {
  window.__FIREBASE_DEFAULTS__ = { emulatorHosts: { firestore, auth } };
  localStorage.setItem("bookser.guide.preferences", JSON.stringify({ language: "ru", spoken: false, effects: false }));
  // The sign-up path below goes straight to the shelf: the first-run intro has its own harness.
  localStorage.setItem("bookser.onboarding", "off");
  window.micTest = { attempts: 0, tracks: [], calls: 0, processors: 0, nativeError: "network" };
  const state = window.micTest;
  const createProcessor = AudioContext.prototype.createScriptProcessor;
  AudioContext.prototype.createScriptProcessor = function (...args) {
    state.processors++;
    return createProcessor.apply(this, args);
  };
  let virtualContext;
  window.addEventListener("click", () => {
    if (!virtualContext) {
      virtualContext = new AudioContext();
      if (virtualContext.audioWorklet) {
        const proto = Object.getPrototypeOf(virtualContext.audioWorklet);
        const addModule = proto.addModule;
        proto.addModule = function (...args) {
          return state.breakWorklet ? Promise.reject(new Error("Worklet unavailable")) : addModule.apply(this, args);
        };
      }
    }
    void virtualContext.resume();
  }, { capture: true });
  state.dictationWorkers = 0;
  state.russianFinals = 0;
  const PlatformWorker = window.Worker;
  window.Worker = class extends PlatformWorker {
    constructor(url, options) {
      super(url, options);
      this.dictation = String(url).includes("kazakhDictation.worker-");
      if (this.dictation) state.dictationWorkers++;
      this.addEventListener("message", ({ data }) => {
        if (data?.event === "error") console.error("Speech worker:", data.error);
        if (state.traceRussian && data?.type === "text" && String(url).includes("russianReading.worker-")) {
          if (data.final) state.russianFinals++;
          console.info("Russian microphone fixture:", data.final ? "final" : "stream", data.text);
        }
      });
      this.addEventListener("error", event => console.error("Speech worker:", event.message));
    }
    terminate() {
      if (this.dictation) { state.dictationWorkers--; this.dictation = false; }
      super.terminate();
    }
  };
  Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: class {
    get processLocally() { return this.local; }
    set processLocally(value) { this.local = value; }
    start() {
      if (!this.local) throw new Error("Speech must stay on the device");
      state.attempts++;
      if (state.nativeMode === "manual") {
        state.native = this;
        this.onstart?.();
        return;
      }
      if (state.prefix) {
        this.onstart?.();
        this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: state.prefix, confidence: .99 }, isFinal: true }] });
      }
      setTimeout(() => this.onerror?.({ error: state.nativeError }), 100);
    }
    stop() {
      if (state.nativeMode === "manual") {
        if (state.lastFinal) {
          this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: state.lastFinal, confidence:.99 }, isFinal: true }] });
          state.lastFinal = "";
        }
        this.onend?.();
        return;
      }
      this.onend?.();
      setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: "лежит opens үлкен", confidence:.99 }, isFinal: true }] }), 50);
    }
  }});
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
    async getUserMedia() {
      state.calls++;
      if (state.refuseMic) {
        state.refuseMic = false;
        throw new DOMException("Microphone refused for the fixture", "NotAllowedError");
      }
      const context = virtualContext;
      await context.resume();
      const output = context.createMediaStreamDestination();
      const tracks = output.stream.getAudioTracks();
      state.tracks.push(...tracks);
      state.speak = (encoded, gain = 1) => {
        const bytes = Uint8Array.from(atob(encoded), x => x.charCodeAt(0));
        const samples = new DataView(bytes.buffer);
        const buffer = context.createBuffer(1, bytes.length / 2, 16000);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = samples.getInt16(i * 2, true) / 32768 * gain;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(output);
        return new Promise(resolve => {
          source.onended = () => { source.disconnect(); resolve(); };
          source.start(context.currentTime + 0.15);
        });
      };
      // Keep silent frames flowing before and after the pronunciation.
      const silence = context.createConstantSource();
      silence.offset.value = 0;
      silence.connect(output);
      silence.start();
      return output.stream;
    },
  }});
}

// The shelf selects the app language, so «listening on this device» comes in RU, KK or EN.
const LISTENING_ON_DEVICE = ["Слушаю на устройстве", "Құрылғыда тыңдап тұрмын", "Listening on this device"];
async function waitForListening(page) {
  await page.waitForFunction(labels => labels.includes(document.querySelector(".reader-controls .eyebrow")?.textContent)
    || Boolean(document.querySelector(".reader-controls [role=alert]")), LISTENING_ON_DEVICE, { timeout: 150000 });
  const alert = page.locator(".reader-controls [role=alert]");
  if (await alert.count()) {
    assert.match(await alert.innerText(), /Язык готов|Тіл дайын|The language is ready/u);
    await page.getByRole("button", { name: /^(Читать на устройстве|Құрылғыда оқу|Read on this device)$/u }).click();
  }
  await page.getByText(new RegExp("^(" + LISTENING_ON_DEVICE.join("|") + ")$", "u")).waitFor();
}

async function check(engine) {
  const browser = await (engine === "webkit" ? webkit : chromium).launch(
    engine === "chromium" ? { executablePath: process.env.BOOKSER_CHROMIUM_PATH } : {},
  );
  const context = await browser.newContext(engine === "webkit" ? devices["iPhone 13"] : {});
  await context.addInitScript(installTestAudio, { firestore, auth });
  await context.route("https://europe-west1-demo-bookser.cloudfunctions.net/evaluateRetell", route => route.abort());
  const page = await context.newPage();
  // Shyraq opens a tricky-word warm-up before a new book; openStory closes it explicitly.
  let warmups = 0;
  process.on("exit", () => { if (warmups) console.log(`warm-up shown ${warmups} time(s)`); });
  // The language selected on the shelf also applies to reader controls.
  const READER = { "Послушать страницу": ["Бетті тыңдау", "Listen to the page"], "Продолжить чтение": ["Оқуды жалғастыру", "Continue reading"],
    "Читать вслух": ["Дауыстап оқу", "Read aloud"], "Читать на устройстве": ["Құрылғыда оқу", "Read on this device"],
    "Пауза": ["Үзіліс", "Pause"], "Следующая страница": ["Келесі бет", "Next page"], "Предыдущая страница": ["Алдыңғы бет", "Previous page"],
    "Закончить книгу": ["Кітапты аяқтау", "Finish the book"], "Дальше без проверки": ["Тексерусіз әрі қарай", "Go on without checking"],
    "Пропустить": ["Өткізу", "Skip"], "Остановиться и продолжить позже": ["Тоқтап, кейін жалғастыру", "Stop and continue later"],
    "Словарик трудных слов": ["Қиын сөздер сөздігі", "Tricky words glossary"], "Проверить произношение слова": ["Сөздің айтылуын тексеру", "Check how you say a word"],
    "Отмена": ["Болдырмау", "Cancel"] };
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const anyOf = names => new RegExp("^(?:" + names.map(escape).join("|") + ")$");
  const button = name => page.getByRole("button", { name: READER[name] ? anyOf([name, ...READER[name]]) : name, exact: !READER[name] });
  /** «Page 2 of 3» in the book's language. */
  // On a phone the header shows «n / total» beside the turn buttons and hides the caption (literacy.css, c03a738).
  const pageLabel = (n, total) => page.locator(".reader-turns span:visible, .reader-page-caption:visible")
    .filter({ hasText: anyOf([`Страница ${n} из ${total}`, `${total} беттің ${n}-беті`, `Page ${n} of ${total}`, `${n} / ${total}`]) }).first();
  /** The «Continue reading?» sheet's continue button, in the book's language. */
  const resumeButton = () => page.getByRole("dialog", { name: anyOf(["Продолжить чтение?", "Оқуды жалғастырамыз ба?", "Continue reading?"]) })
    .getByRole("button", { name: anyOf(["Продолжить", "Жалғастыру", "Continue"]) });
  const network = [];
  context.on("request", req => network.push(req.url()));
  page.on("console", msg => {
    if (msg.type() === "error" || msg.text().startsWith("Russian microphone fixture:")) console.log(engine, msg.text().slice(0,450));
  });
  page.on("pageerror", err => console.error(engine, "page error", err.message));
  page.setDefaultTimeout(65000);
  await dismissRewards(page);
  try {
    const firstDownload = downloads.length;
    const previous = new Set((await accounts.listUsers()).users.map(user => user.uid));
    await page.goto(base);
    // The emulator injects a fixed footer over phone controls.
    await page.addStyleTag({ content: ".firebase-emulator-warning { pointer-events: none !important; }" });
    // The speech server is not mocked yet: English reads on the device here, as it does once the
    // server has failed in this tab. The server path for English is checked with the stories below.
    await page.evaluate(key => sessionStorage.setItem(key, "1"), ENGLISH_SERVER_DOWN);
    await button("Продолжить к входу").click();
    await button("Попробовать без входа").click();
    await page.getByText("Добавь свой первый профиль", { exact: false }).waitFor();
    const uid = (await accounts.listUsers()).users.find(user => !previous.has(user.uid))?.uid;
    assert.ok(uid);
    const profile = db.collection("users").doc(uid).collection("profiles").doc("reader-" + engine);
    await profile.set({ name: "Тест чтения", age: 8, avatar: "🦊", defaultLanguage: "ru",
      totalWords: 0, totalMs: 0, booksCompleted: 0, createdAt: Date.now() });
    await page.getByRole("dialog", { name: "Новый профиль" }).getByRole("button", { name: "Закрыть", exact: true }).click();
    for (const { lang, text } of samples) {
      const id = "device-" + engine + "-" + lang;
      await db.doc("books/" + id).set({ ownerId: uid, isCustom: true, title: id, language: lang,
        coverUrl: null, coverEmoji: "📖", band: "8-9", pages: [text], totalWords: 3, createdAt: Date.now() });
    }
    await page.getByRole("button", { name: /Тест чтения/ }).click();
    await openShelf(page);
    const languageGroups = shelfLanguages(page);
    const names = { ru: /Русский/, kk: /Қазақша/, en: /English/ };
    for (const { lang, pack, file, before } of samples) {
      const id = "device-" + engine + "-" + lang;
      await page.evaluate(() => { window.micTest.prefix = ""; window.micTest.calls = 0; });
      await languageGroups.getByRole("button", { name: names[lang] }).click();
      await page.locator('[data-book-id="' + id + '"] .shelf-choice').click();
      if (lang === "en") await button("Читать вслух").waitFor();
      assert.equal(await page.evaluate(() => window.micTest.calls), 0, "Opening a book never starts a second microphone");
      if (lang === "ru") {
        const downloading = new Promise(resolve => { holdNext = resolve; });
        await button("Читать на устройстве").click();
        const resumeResponse = await Promise.race([
          downloading,
          new Promise((_, reject) => { const t = setTimeout(() => reject(Error("Model request did not arrive")), 45000); t.unref(); }),
        ]);
        try {
          await button("Отмена").click();
          await button("Читать на устройстве").waitFor();
          assert.equal(await page.evaluate(() => window.micTest.calls), 0, "Cancelling never opens the mic");
        } finally { resumeResponse(); }
      }
      if (before) await page.evaluate(() => { window.micTest.prefix = "My"; });
      await button(lang === "en" ? "Читать вслух" : "Читать на устройстве").click();
      await waitForListening(page);
      const word = page.locator(".word-current");
      await page.waitForTimeout(1100);
      assert.equal(await word.getAttribute("data-word-index"), String(before), "Silence and late native results preserve the cursor");
      const pcm = await readFile(new URL("./fixtures/device-speech/" + file + ".s16", import.meta.url));
      await page.evaluate(encoded => window.micTest.speak(encoded), pcm.toString("base64"));
      await page.locator('.word-current[data-word-index="' + (before + 1) + '"]').waitFor({ timeout: 18000 });
      // The focus moves on a partial result; the word is credited when the result is final.
      await page.locator('.word-verified[data-word-index="' + before + '"]').waitFor({ timeout: 18000 });
      await button("Пауза").click();
      assert.equal(await page.evaluate(() => window.micTest.tracks.every(track => track.readyState === "ended")), true);
      const attempts = await page.evaluate(() => window.micTest.attempts);
      const packsBeforeRestart = downloads.length;
      assert.ok(downloads.slice(firstDownload).some(url => url.includes(lang !== "en" ? pack : "small-" + pack + "-")));
      await button("Читать на устройстве").click();
      await waitForListening(page);
      assert.equal(await page.evaluate(() => window.micTest.attempts), attempts);
      assert.equal(downloads.length, packsBeforeRestart);
      await button("Пауза").click();
      await button("Остановиться и продолжить позже").click();
      await page.waitForURL("**/library?profile=*");
      const records = await profile.collection("sessions").where("bookId", "==", id).get();
      assert.equal(records.size, 1);
      const saved = records.docs[0].data();
      assert.equal(saved.wordsRead, before + 1);
      assert.equal(saved.skippedWords ?? 0, 0);
      assert.equal(saved.currentWordIndex, before + 1);
      assert.ok(saved.durationMs > 0);
      console.log(engine, lang, "real pronunciation advanced and saved", saved.wordsRead, "word(s), skipped 0;", pack);
    }
    async function openStory(id, lang, pages) {
      await db.doc("books/" + id).set({ ownerId: uid, isCustom: true, title: id, language: lang,
        coverEmoji: "📖", band: "8-9", pages, totalWords: pages.join(" ").split(/\s+/u).length, createdAt: Date.now() });
      // The shelf is fetched on entering the library, so reopen it after the fixture is saved.
      await page.getByRole("button", { name: /^(Читатели|Оқырмандар|Readers)$/ }).click();
      await page.getByRole("button", { name: /Тест чтения/ }).click();
      await openShelf(page);
      await languageGroups.getByRole("button", { name: names[lang] }).click();
      await page.locator('[data-book-id="' + id + '"] .shelf-choice').click();
      // A fresh book opens with Shyraq's warm-up; while it is open the reader is hidden from
      // assistive tech, so close it here rather than waiting for an action to trigger the handler.
      const warmup = page.getByRole("dialog", { name: /^(Разминка: трудные слова|Жаттығу: қиын сөздер|Warm-up: tricky words)$/ });
      if (await warmup.waitFor({ timeout: 4000 }).then(() => true, () => false)) {
        warmups++;
        await warmup.getByRole("button", { name: /^(Читать книгу|Кітапты оқу|Read the book)$/ }).click();
        await warmup.waitFor({ state: "hidden" });
      }
    }
    const shortPrepositionBook = "russian-preposition-" + engine;
    const restored = profile.collection("sessions").doc("russian-second-page");
    await restored.set({bookId:shortPrepositionBook, bookTitle:shortPrepositionBook, language:"ru", pageCount:3,
      startedAt:Date.now(), updatedAt:Date.now(), currentPage:1, currentWordIndex:0,
      wordsRead:1, durationMs:4000, completed:false});
    await openStory(shortPrepositionBook,"ru",["Утро.","На заводе были обнаружены следы.","Вечер."]);
    await resumeButton().click();
    await pageLabel(2, 3).waitFor();
    await button("Читать на устройстве").click();
    await waitForListening(page);
    await page.evaluate(() => { window.micTest.traceRussian = true; });
    await play(page,"russian-no-na");
    // While listening, the guide offers the held word as a «Вернуться к слову «…»» button (044de74).
    await page.locator(".reader-live-hint").filter({hasText:/(Повтори|Вернуться к слову) «На»/i}).waitFor({timeout:10000});
    assert.equal(await page.locator("[aria-current=true].karaoke-word").innerText(),"На");
    assert.equal(await page.locator(".word-read").count(),0);
    const current = page.locator(".reading-canvas [aria-current=true]");
    for (let attempt = 0; attempt < 2; attempt++) {
      const beforeRetry = await page.evaluate(() => window.micTest.russianFinals);
      await play(page,"russian-na");
      await page.waitForFunction(n => window.micTest.russianFinals > n, beforeRetry, {timeout:10000});
      if (Number(await current.getAttribute("data-word-index")) > 0 || attempt === 1) break;
      await button("Пауза").click();
      await button("Читать на устройстве").click();
      await waitForListening(page);
    }
    // The clip ends mid-sentence, so only the confirmed prefix is saved.
    assert.equal(await current.count(),1);
    const accepted = Number(await current.getAttribute("data-word-index"));
    assert.ok(accepted >= 1 && accepted <= 4);
    await button("Пауза").click();
    await button("Остановиться и продолжить позже").click();
    await page.waitForURL("**/library?profile=*");
    const resumed = (await restored.get()).data();
    assert.deepEqual([resumed.currentPage,resumed.currentWordIndex,resumed.wordsRead,resumed.skippedWords || 0],[1,accepted,accepted+1,0]);
    await page.evaluate(() => { window.micTest.traceRussian = false; });
    console.log(engine,"Russian page two holds on omitted «на», then advances on",accepted,"heard words");

    const kazakhPages = ["Ағаларын іздеуге шығады.", "Ол үйіне келді.", "Күн шықты."];
    const manualBook = "kazakh-manual-" + engine;
    const approvedBook = "kazakh-recorded-" + engine;
    const parentSetup = button("Подключить чтение вслух");
    await openStory(manualBook, "kk", kazakhPages.slice(0,2));
    await button("Читать вслух").waitFor();
    const callsBeforeRecording = await page.evaluate(() => window.micTest.calls);
    assert.equal(await parentSetup.count(), 0);
    await button("Дальше без проверки").click();
    await pageLabel(2, 2).waitFor();
    await button("Остановиться и продолжить позже").click();
    await page.waitForURL("**/library?profile=*");
    const savedManual = (await profile.collection("sessions").where("bookId","==",manualBook).get()).docs[0].data();
    // Turning an untouched page before reading starts is browsing: no missed words (abb0fea).
    assert.deepEqual([savedManual.wordsRead,savedManual.skippedWords || 0,savedManual.currentPage],[0,0,1]);
    assert.equal(await page.evaluate(() => window.micTest.calls), callsBeforeRecording);

    const readingWindows = [];
    const clips = [];
    const englishClips = [];
    const narrated = [];
    const sampleAudio = await readFile(new URL("../src/assets/guide/kk-praise.mp3", import.meta.url));
    let wordPlayback;
    const transcripts = ["Құстар туралы айтты", "Суды бір минут қайнату қажет"];
    const speechHeaders = {"Access-Control-Allow-Origin":base, "Access-Control-Allow-Headers":"authorization,content-type",
      "Access-Control-Allow-Methods":"POST, OPTIONS"};
    let liveTranscript = "ағаларының іздеуге шығады";
    const readingSessions = new Map();
    const englishWindows = new Map();
    const englishRequests = [];
    // What the English clip being played says, with each word's start after the first voiced frame.
    let englishSpeech;
    let delayReading;
    await context.route("https://bookser.airl.kz/api/speech/speak", async route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({status:204,headers:speechHeaders});
      assert.match(route.request().headers().authorization, /^Bearer \S+$/);
      const payload = route.request().postDataJSON();
      assert.ok(["kk", "ru", "en"].includes(payload.language));
      assert.equal(payload.profileId, undefined);
      narrated.push(payload);
      if (payload.slow) await wordPlayback;
      return route.fulfill({body:sampleAudio,contentType:"audio/mpeg",headers:speechHeaders});
    });
    await context.route("https://bookser.airl.kz/api/speech/reading", async route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({status:204,headers:speechHeaders});
      const data = route.request().postDataJSON();
      assert.match(route.request().headers().authorization, /^Bearer \S+$/);
      assert.equal(data.profileId, undefined);
      assert.ok(["kk", "en"].includes(data.language));
      // Live reading sends only new 16 kHz PCM; the server joins it to the session's last window.
      assert.match(data.session, /^[a-f0-9]{16,64}$/);
      const previous = readingSessions.get(data.session) ?? 0;
      if (data.prevLength && data.prevLength !== previous) {
        return route.fulfill({status:409,json:{code:"resend"},headers:speechHeaders});
      }
      assert.ok(data.keep >= 0 && data.keep <= data.prevLength);
      // Text-aware decoding: the page words around the cursor, plain lowercase, at most twelve.
      assert.ok(Array.isArray(data.expect) && data.expect.length >= 1 && data.expect.length <= 12, "expected words travel with the window");
      for (const word of data.expect) assert.match(word, /^[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*$/u);
      const tail = Buffer.from(data.pcm,"base64");
      assert.ok(tail.length % 2 === 0);
      // The app's warm-up look opens the connection with an empty window; the server answers it at once.
      if (!data.prevLength && !tail.length) {
        readingSessions.set(data.session, 0);
        return route.fulfill({json:{text:"",tokens:[],timestamps:[]},headers:speechHeaders}).catch(() => {});
      }
      readingSessions.set(data.session, data.keep + tail.length / 2);
      // The window itself, joined like the server does: the kept end of the last one and the new tail.
      const before = englishWindows.get(data.session) ?? new Float32Array(0);
      const window = new Float32Array(data.keep + tail.length / 2);
      window.set(before.subarray(before.length - data.keep));
      for (let i = 0; i < tail.length / 2; i++) window[data.keep + i] = tail.readInt16LE(2 * i) / 32768;
      englishWindows.set(data.session, window);
      if (data.language === "en") {
        englishRequests.push(data.expect);
        return route.fulfill({json:englishAnswer(window, englishSpeech),headers:speechHeaders}).catch(() => {});
      }
      assert.ok(data.keep > 0 || tail.some(byte=>byte!==0));
      const seconds = (data.keep + tail.length / 2) / 16000;
      assert.ok(seconds <= 7.2);
      const words = liveTranscript.split(" ").slice(0, seconds > 1.6 ? 3 : seconds > 1.1 ? 2 : 1);
      const text = words.join(" ");
      const tokens = words.flatMap((word, i) => i ? [" ", word] : [word]);
      const timestamps = tokens.map((_, i) => 0.15 + 0.28 * i);
      readingWindows.push(seconds);
      if (delayReading) await delayReading;
      return route.fulfill({json:{text,tokens,timestamps},headers:speechHeaders}).catch(() => {});
    });
    await context.route("https://bookser.airl.kz/api/speech/transcribe", async route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({status:204,headers:speechHeaders});
      const data = route.request().postDataJSON();
      assert.match(route.request().headers().authorization, /^Bearer \S+$/);
      assert.equal(data.profileId, undefined);
      assert.ok(["kk", "en"].includes(data.language));
      const audio = Buffer.from(data.audioBase64,"base64");
      assert.ok(audio.length >= 1024, "The real recorder supplies microphone bytes");
      assert.match(data.mimeType, /^audio\/(wav|mp4|webm|ogg)/u);
      if (engine === "webkit") {
        assert.equal(data.mimeType,"audio/wav");
        assert.equal(audio.toString("ascii",0,4),"RIFF");
        assert.equal(audio.readUInt32LE(24),16000);
        assert.ok(audio.subarray(44).some(byte=>byte!==0));
      }
      if (data.language === "en") {
        englishClips.push(data.mimeType);
        return route.fulfill({json:{transcript:"people on the internet complain about slow communication"},headers:speechHeaders});
      }
      const transcript = transcripts[clips.length];
      assert.ok(transcript);
      clips.push(data.mimeType);
      return route.fulfill({json:{transcript},headers:speechHeaders});
    });

    await openStory(approvedBook,"kk",[kazakhPages[0] + " " + kazakhPages[0], ...kazakhPages.slice(1)]);
    const startReading = button("Читать вслух");
    await startReading.waitFor();
    assert.equal(await button("Читать фразу").count(),0);
    if (engine === "webkit") {
      await page.evaluate(() => {
        Object.defineProperty(window,"MediaRecorder",{configurable:true,value:undefined});
        window.micTest.breakWorklet = true;
      });
    }
    await page.evaluate(() => { window.micTest.refuseMic = true; });
    await startReading.click();
    await page.locator(".reader-controls [role=alert]").filter({hasText:/доступ к микрофону|микрофонды қолдануға рұқсат/u}).waitFor();
    assert.equal(readingWindows.length,0);
    const beforeStart = await page.evaluate(() => window.micTest.calls);
    await startReading.click();
    await button("Пауза").waitFor();
    await play(page,"kazakh-wrong-ending");
    await page.locator(".reader-live-hint").filter({hasText:/Қайта айтып көр|Осы сөзге орал/u}).waitFor();
    assert.equal(await page.locator(".word-current").getAttribute("data-word-index"),"0");
    assert.equal(await page.evaluate(() => window.micTest.tracks.at(-1).readyState),"live");
    liveTranscript = "ағаларын іздеуге шығады";
    let releaseWord;
    wordPlayback = new Promise(resolve => { releaseWord = resolve; });
    const wordButton = page.locator('button[data-word-index="1"]');
    if (engine === "webkit") await wordButton.tap();
    else await wordButton.click();
    const guideAudio = page.locator('.reader-guide[data-speaking="true"]');
    await guideAudio.waitFor();
    assert.equal(await wordButton.getAttribute("data-pronouncing"), "true");
    const windowCount = readingWindows.length;
    try {
      await play(page,"kazakh-target-normal");
      assert.equal(readingWindows.length, windowCount, "Prompt audio is excluded from speech recognition");
      assert.equal(await page.locator(".word-current").getAttribute("data-word-index"),"0");
    } finally { releaseWord(); }
    await page.waitForFunction(() => Number(document.querySelector(".reader-guide .shyraq-rig")
      ?.style.getPropertyValue("--voice-level")) >= .10);
    await guideAudio.waitFor({state:"hidden"});
    assert.equal(narrated[0].text,"іздеуге");
    assert.equal(narrated[0].language,"kk");
    assert.equal(await page.locator(".word-current").getAttribute("data-word-index"),"0");
    const hoverAudio = await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
    if (hoverAudio) {
      const firstWord = page.locator('button[data-word-index="0"]');
      await firstWord.hover();
      await guideAudio.waitFor();
      assert.equal(await firstWord.getAttribute("data-pronouncing"), "true");
      await guideAudio.waitFor({state:"hidden"});
      assert.equal(narrated.at(-1).text,"Ағаларын");
      assert.equal(await page.locator(".word-current").getAttribute("data-word-index"),"0");
    }
    await play(page,"kazakh-target-normal");
    await page.waitForFunction(() => document.querySelector(".word-current")?.dataset.wordIndex === "3");
    // The focus moves on as soon as a word is heard; credit follows verification.
    await page.waitForFunction(() => document.querySelectorAll(".word-read").length === 3);
    const pageCoins = page.getByRole("progressbar", { name: "Беттегі сөздер" });
    assert.equal(await pageCoins.getAttribute("aria-valuenow"), "3");
    assert.equal(await page.evaluate(() => window.micTest.calls), beforeStart + 1);
    await button("Послушать страницу").click();
    await page.getByText("Енді сенің кезегің", { exact: false }).waitFor();
    assert.equal(narrated.at(-1).text,kazakhPages[0] + " " + kazakhPages[0]);
    assert.equal(await page.locator(".word-current").getAttribute("data-word-index"),"0");
    // The microphone was already allowed in this session, so listening resumes by itself after "your turn".
    await button("Пауза").waitFor();
    await play(page,"kazakh-target-normal");
    // Wait for the phrase to be verified (no word only "heard"), as a child pauses before repeating.
    await page.waitForFunction(() => document.querySelector(".word-current")?.dataset.wordIndex === "3" &&
      !document.querySelector(".word-heard"));
    await play(page,"kazakh-target-normal",0,.7);
    await page.getByText(/Қоржынға түсті\s*\+6/u).waitFor();
    assert.equal(await pageCoins.getAttribute("aria-valuenow"), "6");
    await button("Следующая страница").click();

    const kazakhRetell = page.getByRole("dialog",{name:"Өз сөзіңмен айтып бер"});
    await kazakhRetell.waitFor();
    assert.equal(await page.evaluate(() => window.micTest.tracks.every(track => track.readyState === "ended")),true);
    assert.ok(readingWindows.length >= 4);
    if (engine === "webkit") await page.evaluate(() => { window.micTest.breakWorklet = false; });
    const retellAction = name => kazakhRetell.getByRole("button",{name,exact:true});
    await retellAction("Айту").click();
    await retellAction("Дайын").waitFor();
    await play(page,"retell-kk");
    await retellAction("Дайын").click();
    await kazakhRetell.locator("[data-retell-transcript]").filter({hasText:"Құстар туралы айтты"}).waitFor();
    await retellAction("Тағы айтып беру").click();
    await retellAction("Дайын").waitFor();
    await play(page,"quiet-kk",4.8);
    await retellAction("Дайын").click();
    const both = "Құстар туралы айтты Суды бір минут қайнату қажет";
    await kazakhRetell.locator("[data-retell-transcript]").filter({hasText:both}).waitFor();
    await retellAction("Жауапты аяқтау").click();
    await kazakhRetell.locator('p[lang="kk"]').filter({hasText:both}).waitFor();
    // The retelling is checked by meaning: stars and Shyraq's feedback in Kazakh.
    await kazakhRetell.locator(".retell-stars").waitFor();
    await kazakhRetell.locator('.shyraq-reply[lang="kk"]').filter({hasText:/\p{L}{3}/u}).waitFor();
    await retellAction("Әрі қарай оқу").click();
    await pageLabel(2, 3).waitFor();
    await button("Остановиться и продолжить позже").click();
    await page.waitForURL("**/library?profile=*");
    const savedKazakh = (await profile.collection("sessions").where("bookId","==",approvedBook).get()).docs[0].data();
    assert.deepEqual([savedKazakh.wordsRead,savedKazakh.skippedWords || 0,savedKazakh.currentPage],[6,0,1]);
    assert.equal(clips.length,2);
    assert.equal(await page.evaluate(() => window.micTest.dictationWorkers),0);
    assert.equal(downloads.some(url=>url.endsWith("/model.int8.onnx") || url.includes("small-kz")),false);
    console.log(engine,"Kazakh karaoke used one mic capture, held on the wrong ending, and released the mic for retelling.");

    await openStory("kazakh-pause-" + engine,"kk",kazakhPages);
    let releaseReading;
    delayReading = new Promise(resolve => { releaseReading = resolve; });
    await startReading.click();
    await button("Пауза").waitFor();
    const pendingReading = page.waitForRequest(request => request.url().endsWith("/api/speech/reading") && request.method() === "POST" &&
      !!request.postDataJSON()?.pcm);
    await play(page,"kazakh-target-normal");
    await pendingReading;
    await button("Пауза").click();
    assert.equal(await page.evaluate(() => window.micTest.tracks.at(-1).readyState),"ended");
    releaseReading();
    delayReading = undefined;
    assert.equal(await page.locator(".word-current").getAttribute("data-word-index"),"0");
    await button("Остановиться и продолжить позже").click();
    await page.waitForURL("**/library?profile=*");

    for (const { lang } of samples) {
      const { buttons: copy, passage, following, first, last } = conversations[lang];
      const id = "retell-" + engine + "-" + lang;
      const english = lang === "en";
      // English reads through the speech server (mocked above), Russian on the device.
      if (english) await page.evaluate(key => sessionStorage.removeItem(key), ENGLISH_SERVER_DOWN);
      await openStory(id, lang, [passage, ...following]);
      if (english) {
        await button("Читать вслух").click();
        await button("Пауза").waitFor();
        englishSpeech = "people everywhere share pictures online every single day".split(" ").map((text, i) => ({ text, at: 0.1 + 0.6 * i }));
      } else {
        await button("Читать на устройстве").click();
        await waitForListening(page);
      }
      await play(page, "sentence-" + lang);
      await page.locator(".reader-controls [role=status]").filter({hasText:/Повтори|Try once more|Say “|Вернуться к слову|Go back to|Осы сөзге орал/u}).waitFor({timeout:15000});
      assert.equal(await page.locator(".word-current").getAttribute("data-word-index"), "0", "A fluent but different passage earns nothing");
      const dialog = page.getByRole("dialog", { name: copy[0], exact: true });
      const next = button("Следующая страница");
      if (english) {
        // "However," then a pause, then the rest of the sentence: two phrases, as the clip is spoken.
        // The second starts more than 3 s later, so it is decoded without the first as context.
        englishSpeech = [{ text: "however", at: 0 }];
        await play(page, "fluent-en", 0, 1, 0.95);
        await page.locator('.word-current[data-word-index="1"]').waitFor({ timeout: 15000 });
        await page.waitForTimeout(3500);
        englishSpeech = [["due", 0], ["to", 0.11], ["the", 0.23], ["slow", 0.34], ["communication", 0.58], ["channels", 1.36]]
          .map(([text, at]) => ({ text, at }));
        await play(page, "fluent-en", 1.05);
        await next.waitFor({ timeout: 20000 });
        englishSpeech = undefined;
        assert.ok(englishRequests.length >= 3);
        // Text-aware decoding: the page words travel with every English window.
        assert.ok(englishRequests.every(expect => expect.includes("communication") || expect.includes("channels")));
      } else {
        await play(page, "fluent-" + lang);
        // Device reading decodes real audio in real time. On a busy runner WebKit sometimes loses
        // one long word («разногласия») and the page holds, as it would for a mumbled word.
        // A child would read the sentence again, so the check does too, once; nothing is skipped.
        if (!await next.waitFor({ timeout: 20000 }).then(() => true, () => false)) {
          console.log(engine, lang, "page held after the first reading; reading the sentence again");
          await play(page, "fluent-" + lang);
        }
      }
      await next.click({ timeout: 20000 });
      await dialog.waitFor({ timeout: 20000 });
      assert.equal(await page.evaluate(() => window.micTest.tracks.every(t => t.readyState === "ended")), true);
      const modelRequests = downloads.length;
      const tell = name => dialog.getByRole("button", { name, exact: true });
      if (english) {
        // Reading was on the server, so the retelling is recorded and transcribed there too.
        await tell(copy[1]).click();
        await tell(copy[2]).waitFor();
        await play(page, "retell-en");
        await tell(copy[2]).click();
        await dialog.locator("[data-retell-transcript]").filter({ hasText: first }).waitFor({ timeout: 20000 });
        assert.equal(englishClips.length, 1);
        const voiceReply = page.waitForRequest(request => request.url().endsWith("/api/speech/speak") &&
          request.method() === "POST" && request.postDataJSON().language === lang);
        await tell("Finish retelling").click();
        await voiceReply;
        const answer = await dialog.locator('p[lang="en"]').filter({ hasText: first }).first().innerText();
        assert.match(answer, first);
        assert.match(answer, last);
        assert.equal(await page.evaluate(() => window.micTest.tracks.every(t => t.readyState === "ended")), true);
        await tell("Keep reading").click();
        await pageLabel(2, 3).waitFor();
        assert.equal(await page.locator(".word-current").getAttribute("data-word-index"), "0");
        assert.equal(downloads.length, modelRequests, "Server reading downloads no language pack");
        await button("Остановиться и продолжить позже").click();
        await page.waitForURL("**/library?profile=*");
        const saved = (await profile.collection("sessions").where("bookId", "==", id).get()).docs[0].data();
        assert.equal(saved.wordsRead, passage.split(/\s+/u).length);
        assert.equal(saved.skippedWords || 0, 0);
        console.log(engine, "en server reading", saved.wordsRead, "confirmed, 0 skipped; retelling transcribed on the server:", answer);
        // The English stories below use the browser engine, as after a server failure in this tab.
        await page.evaluate(key => sessionStorage.setItem(key, "1"), ENGLISH_SERVER_DOWN);
        continue;
      }
      await tell(copy[1]).click();
      await tell(copy[2]).waitFor();
      await page.waitForTimeout(900);
      assert.doesNotMatch(await dialog.locator("[data-retell-transcript]").innerText(), first);
      await Promise.all([play(page, "retell-" + lang),
        dialog.locator("[data-retell-transcript]").filter({ hasText: first }).waitFor({ timeout: 20000 })]);
      const voiceReply = page.waitForRequest(request => request.url().endsWith("/api/speech/speak") &&
        request.method() === "POST" && request.postDataJSON().language === lang);
      await tell(copy[2]).click();
      await tell(copy[3]).waitFor();
      await voiceReply;
      const answer = await dialog.locator('p[lang="' + lang + '"]').filter({ hasText: first }).innerText();
      assert.match(answer, first);
      assert.match(answer, last);
      assert.ok(answer.trim().split(/\s+/u).length >= 6);
      assert.equal(await page.evaluate(() => window.micTest.tracks.every(t => t.readyState === "ended")), true);
      await tell(copy[3]).click();
      await tell(copy[1]).click();
      await tell(copy[2]).click();
      await dialog.getByRole("alert").waitFor();
      await tell(copy[1]).click();
      await tell(copy[2]).waitFor();
      await tell(copy[4]).click();
      await pageLabel(2, 3).waitFor();
      assert.equal(await page.locator(".word-current").getAttribute("data-word-index"), "0");
      assert.equal(await page.evaluate(() => window.micTest.tracks.every(t => t.readyState === "ended")), true);
      assert.equal(downloads.length, modelRequests, "Retelling reuses the active language pack");
      await button("Остановиться и продолжить позже").click();
      await page.waitForURL("**/library?profile=*");
      const saved = (await profile.collection("sessions").where("bookId", "==", id).get()).docs[0].data();
      assert.equal(saved.wordsRead, passage.split(/\s+/u).length);
      assert.equal(saved.skippedWords || 0, 0);
      assert.equal(saved.wordsRead + (saved.skippedWords || 0), passage.split(/\s+/u).length);
      console.log(engine, lang, "continuous reading", saved.wordsRead, "confirmed,", saved.skippedWords || 0,
        "skipped; retelling preserved through the final word:", answer);

    }
    await page.evaluate(() => {
      sessionStorage.removeItem("bookser.read-on-device.en");
      window.micTest.nativeMode = "manual";
    });
    await openStory("native-" + engine, "en", ["The door opened. We saw a garden.", ...conversations.en.following]);
    const modelRequests = downloads.length;
    const microphones = await page.evaluate(() => window.micTest.calls);
    await button("Читать вслух").click();
    await button("Пауза").waitFor();
    function nativeEvent(resultIndex, entries) {
      return page.evaluate(({resultIndex, entries}) => {
        window.micTest.native.onresult({resultIndex, results: entries.map(([transcript, isFinal]) => ({0: {transcript, confidence:.99}, isFinal}))});
        return document.querySelector(".word-current")?.getAttribute("data-word-index");
      }, {resultIndex, entries});
    }
    assert.equal(await nativeEvent(0, [["noise the door", false]]), "0");
    // A partial result moves the purple focus at once (credit still waits for the final result).
    assert.equal(await nativeEvent(0, [["the door", false]]), "2");
    assert.equal(await page.locator(".word-heard").count(),2);
    assert.equal(await page.locator(".reading-canvas [aria-current=true]").count(),1);
    assert.equal(await nativeEvent(0, [["we saw a garden", true]]), "0", "Words from later in the story must not advance the cursor");
    assert.equal(await page.locator(".word-heard").count(),0, "a final result that does not confirm them takes the focus back");
    assert.equal(await nativeEvent(0, [["the door opened", true]]), "3");
    await page.locator(".reader-controls .eyebrow + p").filter({hasText: /^We$/u}).waitFor();
    await nativeEvent(1, [["the door opened", true], ["we saw a garden", true]]);
    await button("Следующая страница").click();
    const dlg = page.getByRole("dialog", {name: conversations.en.buttons[0]});
    const tell = name => dlg.getByRole("button", {name, exact: true});
    const nativeAnswer = dlg.locator('p[lang="en"]:not(.shyraq-reply)');
    await tell("Start telling").click();
    await tell("Done").waitFor();
    await nativeEvent(0, [["the children opened the door", true]]);
    const starts = await page.evaluate(() => { const s = window.micTest.attempts; window.micTest.native.onend(); return s; });
    await page.waitForFunction(n => window.micTest.attempts > n, starts);
    await nativeEvent(0, [["they saw", false]]);
    await page.evaluate(() => { window.micTest.lastFinal = "they saw a green garden"; });
    await tell("Done").click();
    await tell("Tell it again").waitFor();
    assert.equal(await nativeAnswer.innerText(), "the children opened the door they saw a green garden");
    assert.equal(await page.evaluate(() => window.micTest.calls), microphones);
    assert.equal(downloads.length, modelRequests);
    // A silent native service combined with an unavailable audio worklet still has to capture the whole answer.
    await tell("Tell it again").click();
    const processors = await page.evaluate(() => { window.micTest.breakWorklet = true; return window.micTest.processors; });
    await tell("Start telling").click();
    await page.waitForFunction(n => window.micTest.calls > n, microphones, {timeout: 40000});
    await tell("Use browser recognition").waitFor();
    await tell("Done").waitFor();
    await play(page, "retell-en");
    await tell("Done").click();
    await tell("Keep reading").waitFor();
    assert.match(await nativeAnswer.innerText(), conversations.en.last);
    assert.ok(await page.evaluate(n => window.micTest.processors > n, processors));
    await tell("Keep reading").click();
    await pageLabel(2, 3).waitFor();
    console.log(engine, "native word corrections repaint immediately, two-part retelling survives a pause and a silent service recovers");
    await button("Остановиться и продолжить позже").click();
    await page.waitForURL("**/library?profile=*");
    const boundaryBook = "bookmark-" + engine;
    const boundary = profile.collection("sessions").doc("paused-at-retell");
    await boundary.set({bookId: boundaryBook, bookTitle: boundaryBook, language: "en", pageCount: 3,
      startedAt: Date.now(), updatedAt: Date.now(), currentPage: 0, currentWordIndex: 3,
      wordsRead: 3, durationMs: 4000, completed: false});
    await openStory(boundaryBook, "en", Array(3).fill("We saw flowers."));
    await resumeButton().click();
    await button("Следующая страница").click();
    await tell("Skip").click();
    await pageLabel(2, 3).waitFor();
    assert.equal(await page.locator(".word-current").getAttribute("data-word-index"), "0");
    await button("Продолжить чтение").click();
    await button("Пауза").waitFor();
    assert.equal(await nativeEvent(0, [["saw flowers", true]]), "0", "Page two holds when the first word is omitted");
    assert.equal(await nativeEvent(0, [["we flowers", true]]), "1", "Only the first spoken word counts");
    await nativeEvent(0, [["we saw flowers", true]]);
    await button("Следующая страница").click();
    await pageLabel(3, 3).waitFor();
    assert.equal(await page.locator(".word-current").getAttribute("data-word-index"), "0");
    await button("Остановиться и продолжить позже").click();
    await page.waitForURL("**/library?profile=*");
    assert.equal((await boundary.get()).get("wordsRead"), 6);
    console.log(engine, "an end-of-page bookmark restores the retelling and identical successive pages reset the cursor");
    assert.equal(network.some(url => /checkReadingSounds|transcribeFallback/.test(url)), false);
  } catch (error) {
    console.error(engine, new URL(page.url()).pathname, (await page.locator("body").innerText()).slice(-900));
    throw error;
  } finally {
    await browser.close();
  }
}

try {
  for (const engine of process.argv.slice(2).length ? process.argv.slice(2) : ["chromium", "webkit"]) await check(engine);
} finally {
  await new Promise(resolve => server.httpServer.close(resolve));
}
