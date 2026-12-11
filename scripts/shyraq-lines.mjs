/**
 * shyraq-lines.mjs — every fixed line Shyraq says aloud, checked against the time the app gives it.
 *
 *   node --import tsx scripts/shyraq-lines.mjs --check   fails when a line does not fit (npm test)
 *   node --import tsx scripts/shyraq-lines.mjs --write   also writes docs/review/shyraq-lines-2026-12-10.md
 *
 * Owner review 2026-12-10: "иногда Шырак не договаривает свои слова, поэтому проверь все его
 * реплики". A line fails when
 *  - its synthesis would not fit its timeout (spokenTiming.synthesisTimeoutMs) with a 25% margin,
 *  - it is longer than the time its moment allows (a hint while the microphone waits, an idle line),
 *  - a talk line is longer than one breath (SPOKEN_CHARS), or a reply rule would cut it,
 *  - a synthesised fixed line is too long for the app's speech cache (160 characters), so it would be
 *    made again every time instead of starting at once,
 *  - a recorded clip has no quiet after its last word.
 * Durations are estimates from the recorded clips' speaking rate (spokenTiming.ts); recorded clips
 * are measured with ffprobe when it is installed.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { spokenMs, synthesisMs, synthesisTimeoutMs } = await import("../src/lib/spokenTiming.ts");
const shyraq = await import("../src/lib/shyraqLines.ts");
const { talkLines } = await import("../src/lib/talkSession.ts");
const { practiceLines } = await import("../src/lib/wordPractice.ts");
const { WARMUP_COPY } = await import("../src/lib/warmupCopy.ts");
const { shyraqCopy } = await import("../src/lib/shyraqDialogCopy.ts");
const { LINES, SPOKEN_CHARS, trimSpoken } = await import("../server/shyraq-talk.mjs");
const { TOPICS, RIDDLES, FUN_FACTS, GAMES } = await import("../server/shyraq-topics.mjs");
const { FEEDBACK, QUESTIONS, VERDICT } = await import("../server/retellGrade.mjs");
const guideLines = JSON.parse(readFileSync(join(root, "src/lib/guideLines.json"), "utf8"));

const LANGUAGES = ["ru", "kk", "en"];
/** The app's speech cache keeps lines up to this length (useGuideVoice textKey). */
const CACHE_CHARS = 160;
/** Sample values for lines built around a title, a word or a quote: long, but realistic. */
const SAMPLE = {
  ru: { title: "Как лисичка бычка обидела", word: "корзинка", quote: "Дед посадил репку и стал поливать её каждый день", scene: "дед тянет большую репку, а рядом стоят бабка и внучка", n: 12, said: "кошка мышка" },
  kk: { title: "Түлкі мен қарлығаш", word: "қарлығаш", quote: "Ата шалқан екті де, оны күнде суарып отырды", scene: "ата үлкен шалқанды тартып жатыр, қасында әже мен немересі тұр", n: 12, said: "мысық тышқан" },
  en: { title: "The Little Red Hen and the Grain", word: "basket", quote: "Grandpa planted a turnip and watered it every day", scene: "grandpa is pulling a big turnip while grandma and the girl watch", n: 12, said: "cat and mouse" },
};

/**
 * What each moment allows, in milliseconds of speech. A reading hint is said while the microphone
 * waits, so it stays short; an idle line must not outstay the quiet moment; the auto page turn waits
 * for the praise (AUTO_TURN_WAIT_LIMIT_MS for it to start), and so on.
 */
const BUDGET = {
  hint: 6000, praise: 8000, idle: 6000, firstRun: 10000, warmup: 8000, talk: 15000, practice: 8000,
  retell: 12000, dialog: 10000, intro: 20000,
};
const KIND_RU = {
  hint: "подсказка при чтении", praise: "похвала / кошелёк", idle: "реплика в тишине", firstRun: "первое знакомство",
  warmup: "разминка", talk: "разговор", practice: "тренировка слов", retell: "пересказ и вопросы", dialog: "окно «Спросить Шырака»",
  intro: "записанное приветствие",
};

const entries = [];
/** Add one spoken line. clip: a recorded file instead of synthesis; slow: a taught word. */
function add(source, key, language, text, kind, { clip, slow = false, talk = false } = {}) {
  if (typeof text !== "string" || !text.trim()) return;
  entries.push({ source, key, language, text: text.replace(/\s+/gu, " ").trim(), kind, clip, slow, talk });
}
const list = (value, fn) => (Array.isArray(value) ? value : [value]).forEach((item, i) => fn(item, i));

for (const language of LANGUAGES) {
  const s = SAMPLE[language];
  // Recorded clips (src/assets/guide).
  for (const [key, text] of Object.entries(guideLines[language])) {
    const kind = key === "praise" ? "praise" : key.startsWith("intro") ? "intro" : "hint";
    add("guideLines.json (запись)", key, language, text, kind, { clip: `src/assets/guide/${language}-${key}.mp3` });
  }
  // Reading hints and the bubble.
  list(shyraq.TRY_AGAIN[language], (t, i) => add("shyraqLines.ts", `TRY_AGAIN[${i}]`, language, t, "hint"));
  list(shyraq.DONT_GIVE_UP[language], (t, i) => add("shyraqLines.ts", `DONT_GIVE_UP[${i}]`, language, t, "hint"));
  for (const words of [5, 10, 20]) for (const seed of [0, 1]) add("shyraqLines.ts", `streakLine(${words + seed * 2})`, language, shyraq.streakLine(language, words + seed * 2), "hint");
  add("shyraqLines.ts", "WARMUP_INTRO", language, shyraq.WARMUP_INTRO[language], "warmup");
  add("shyraqLines.ts", "YOUR_TURN", language, shyraq.YOUR_TURN[language], "warmup");
  add("warmupCopy.ts", "silent", language, WARMUP_COPY[language].silent, "warmup");
  add("warmupCopy.ts", "heard()", language, WARMUP_COPY[language].heard(s.said) + " " + shyraq.stuckLine(language, 2, 0), "warmup");
  for (const key of ["hello", "tiyn", "opening"]) add("shyraqLines.ts", `FIRST_RUN.${key}`, language, shyraq.FIRST_RUN[language][key], "firstRun");
  add("shyraqLines.ts", "WALLET.line", language, shyraq.WALLET[language].line, "praise");
  const title = { ru: "Приключения маленького огонька в большом зимнем лесу у реки", kk: "Кішкентай шырақтың үлкен қысқы ормандағы шытырман оқиғалары",
    en: "The Adventures of a Little Flame in the Big Winter Forest by the River" }[language];
  for (const [key, context] of [
    ["idle profiles 0", { screen: "profiles", readers: 0 }], ["idle profiles", { screen: "profiles", readers: 2 }],
    ["idle mission", { screen: "library", mission: true, streak: 0 }],
    ["idle resume (длинное название)", { screen: "library", mission: false, streak: 0, resumeTitle: title }],
    ["idle streak", { screen: "library", mission: false, streak: 24 }],
    ["idle suggest (длинное название)", { screen: "library", mission: false, streak: 0, suggestTitle: title }],
    ["idle pick", { screen: "library", mission: false, streak: 0 }],
  ]) add("shyraqLines.ts", key, language, shyraq.idleLine(context, language), "idle");
  // The typed "Ask Shyraq" sheet.
  for (const key of ["hello", "unknown", "noWord", "noArt"]) add("shyraqDialogCopy.ts", key, language, shyraqCopy[language][key], "dialog");
  // The hands-free talk.
  const talk = talkLines[language];
  for (const key of ["greeting", "unheard", "goodbye", "goodbyeSilent", "noMicrophone", "noInput", "transcribeFailed", "goodbyeTrouble"]) {
    add("talkSession.ts", key, language, talk[key], "talk");
  }
  add("talkSession.ts", "greetingBook()", language, talk.greetingBook(s.title), "talk");
  // Word practice inside the talk.
  const practice = practiceLines[language];
  for (const key of ["start", "first", "next", "almost", "yourTurn", "silent", "more", "backToChat"]) add("wordPractice.ts", key, language, practice[key], "practice");
  list(practice.praise, (t, i) => add("wordPractice.ts", `praise[${i}]`, language, t, "practice"));
  list(practice.moveOn, (t, i) => add("wordPractice.ts", `moveOn[${i}]`, language, t, "practice"));
  add("wordPractice.ts", "summary()+cheer()", language, practice.summary(4, 5) + " " + practice.cheer(4, 5), "practice");
  // Scripted replies (shyraq-talk.mjs).
  const lines = LINES[language];
  for (const [key, value] of Object.entries(lines)) {
    if (value instanceof RegExp) continue;
    if (typeof value === "string") add("shyraq-talk.mjs", key, language, value, "talk", { talk: true });
    else if (Array.isArray(value)) value.forEach((item, i) => typeof item === "function"
      ? add("shyraq-talk.mjs", `${key}[${i}]()`, language, item(s.word), "talk", { talk: true })
      : add("shyraq-talk.mjs", `${key}[${i}]`, language, item, "talk", { talk: true }));
    else if (typeof value === "function") {
      const arg = key === "here" ? s.quote : key === "picture" ? s.scene + "." : key === "word" || key === "rhymeTry" ? s.word : s.title;
      const out = value(arg);
      if (Array.isArray(out)) out.forEach((item, i) => add("shyraq-talk.mjs", `${key}()[${i}]`, language, item, "talk", { talk: true }));
      else add("shyraq-talk.mjs", `${key}()`, language, out, "talk", { talk: true });
    } else if (value && typeof value === "object") {
      for (const [inner, item] of Object.entries(value)) {
        if (typeof item === "function") add("shyraq-talk.mjs", `${key}.${inner}()`, language, item(language === "kk" ? "мысығың Барсик" : language === "en" ? "your cat Barsik" : "твой кот Барсик"), "talk", { talk: true });
        else list(item, (t, i) => add("shyraq-talk.mjs", `${key}.${inner}[${i}]`, language, t, "talk", { talk: true }));
      }
    }
  }
  // The longest reaction with the longest question: the longest built-in reply of a chat turn.
  const longest = items => items.reduce((a, b) => (b.length > a.length ? b : a), "");
  const reactions = Object.values(lines.react).flat().concat(TOPICS[language].flatMap(topic => topic.reactions));
  const questions = lines.questions.concat(TOPICS[language].flatMap(topic => topic.questions));
  add("shyraq-talk.mjs", "реакция + вопрос (самые длинные)", language, longest(reactions) + " " + longest(questions), "talk", { talk: true });
  TOPICS[language].forEach(topic => {
    topic.reactions.forEach((t, i) => add("shyraq-topics.mjs", `${topic.id}.reactions[${i}]`, language, t, "talk", { talk: true }));
    topic.questions.forEach((t, i) => add("shyraq-topics.mjs", `${topic.id}.questions[${i}]`, language, t, "talk", { talk: true }));
  });
  RIDDLES[language].forEach((riddle, i) => add("shyraq-topics.mjs", `RIDDLES[${i}]`, language, riddle.q, "talk", { talk: true }));
  FUN_FACTS[language].forEach((fact, i) => add("shyraq-topics.mjs", `FUN_FACTS[${i}] + factFollow`, language, fact + " " + longest(lines.factFollow), "talk", { talk: true }));
  GAMES[language].rhymes.forEach((rhyme, i) => add("shyraq-topics.mjs", `GAMES.rhymes[${i}]`, language, rhyme.q, "talk", { talk: true }));
  GAMES[language].imagine.forEach((t, i) => add("shyraq-topics.mjs", `GAMES.imagine[${i}]`, language, t, "talk", { talk: true }));
  // Retelling feedback and questions (offline grader, also the server's fallback).
  for (const [key, text] of Object.entries(FEEDBACK[language])) {
    add("retellGrade.mjs", `FEEDBACK.${key}`, language, key === "hint" ? FEEDBACK[language].great + " " + text.replace("{point}", s.quote) : text, "retell");
  }
  for (const [key, text] of Object.entries(QUESTIONS[language])) add("retellGrade.mjs", `QUESTIONS.${key}`, language, text, "retell");
  VERDICT[language].right.forEach((t, i) => add("retellGrade.mjs", `VERDICT.right[${i}]`, language, t, "retell"));
  add("retellGrade.mjs", "VERDICT.partly", language, VERDICT[language].partly.replace("{answer}", s.quote), "retell");
  add("retellGrade.mjs", "VERDICT.wrong", language, VERDICT[language].wrong.replace("{answer}", s.quote), "retell");
}

/** Duration and the quiet after the last word of a recorded clip, or null without ffmpeg. */
function measureClip(file) {
  const run = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-v", "error", "-i", join(root, file), "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"], { maxBuffer: 1e8 });
  if (run.status !== 0 || !run.stdout?.length) return null;
  const pcm = run.stdout, frame = 160, db = [];
  for (let at = 0; at + frame * 2 <= pcm.length; at += frame * 2) {
    let energy = 0;
    for (let i = 0; i < frame; i++) { const v = pcm.readInt16LE(at + i * 2) / 32768; energy += v * v; }
    db.push(10 * Math.log10(energy / frame + 1e-12));
  }
  let last = db.length - 1;
  while (last >= 0 && db[last] < -45) last--;
  return { ms: db.length * 10, quietMs: (db.length - 1 - last) * 10 };
}

const problems = [];
for (const entry of entries) {
  const { language, text, kind, clip, slow } = entry;
  entry.chars = [...text].length;
  const measured = clip ? measureClip(clip) : null;
  entry.ms = measured ? measured.ms : spokenMs(text, language, slow);
  entry.measured = !!measured;
  entry.budget = BUDGET[kind];
  const issues = [];
  if (entry.ms > entry.budget) issues.push(`дольше бюджета (${(entry.ms / 1000).toFixed(1)} > ${entry.budget / 1000} с)`);
  if (measured && measured.quietMs < 200) issues.push(`после последнего слова тишины ${measured.quietMs} мс`);
  if (!clip) {
    const timeout = synthesisTimeoutMs({ text, language, slow });
    entry.timeout = timeout;
    if (synthesisMs(text, language, slow) * 1.25 > timeout) issues.push(`синтез не успевает за ${timeout / 1000} с`);
    if (kind !== "talk" && kind !== "retell" && entry.chars > CACHE_CHARS) issues.push(`длиннее ${CACHE_CHARS} символов: не кешируется`);
  }
  if (kind === "talk" && entry.chars > SPOKEN_CHARS) issues.push(`длиннее ${SPOKEN_CHARS} символов разговорной реплики`);
  if (entry.talk && trimSpoken(text, { keepQuestion: true, limit: 3 }) !== text) issues.push("правило ответа обрезало бы реплику");
  entry.issues = issues;
  if (issues.length) problems.push(`${entry.source} ${entry.key} [${language}]: ${issues.join("; ")} — «${text}»`);
}

const sorted = entries.slice().sort((a, b) => b.ms - a.ms);
const pipe = text => String(text).replace(/\|/gu, "\\|");
function table(language) {
  const rows = entries.filter(entry => entry.language === language).map(entry =>
    `| ${pipe(entry.source)} | ${pipe(entry.key)} | ${KIND_RU[entry.kind]} | ${pipe(entry.text)} | ${entry.chars} | ${(entry.ms / 1000).toFixed(1)}${entry.measured ? " (запись)" : ""} | ${entry.budget / 1000} | ${entry.timeout ? entry.timeout / 1000 : "запись"} | ${entry.issues.length ? "⚠ " + pipe(entry.issues.join("; ")) : "ок"} |`);
  return ["| Источник | Ключ | Момент | Реплика | Символов | ≈ секунд | Бюджет, с | Таймаут синтеза, с | Статус |",
    "|---|---|---|---|---:|---:|---:|---:|---|", ...rows].join("\n");
}

if (process.argv.includes("--write")) {
  const byLanguage = Object.fromEntries(LANGUAGES.map(language => [language, entries.filter(entry => entry.language === language).length]));
  const doc = `# Реплики Шырака: длина, время и обрывы (2026-12-10)

Запрос владельца: «иногда Шырак не договаривает свои слова, поэтому проверь все его реплики».
Таблица собрана скриптом \`node --import tsx scripts/shyraq-lines.mjs --write\`; тот же скрипт с \`--check\`
входит в \`npm test\` и падает, если реплика не помещается в отведённое ей время.

Всего реплик: ${entries.length} (ru ${byLanguage.ru}, kk ${byLanguage.kk}, en ${byLanguage.en}). Замечаний: ${problems.length}.

## Почему Шырак не договаривал и что исправлено

1. **Автоматическая реплика обрывала текущую.** Любой новый звук вызывал \`stop()\`. Похвала после страницы
   начиналась через ~0,7 с, длилась 1,8–2,8 с, а страница перелистывалась сама через 2,4 с и обрывала её.
   Так же подсказка, следующее слово разминки, вопрос после отзыва и звук перелистывания резали фразу.
   Теперь есть очередь голоса (\`src/lib/voiceQueue.ts\`): автоматическая реплика ждёт конца текущей,
   нажатие ребёнка прерывает сразу, \`stop()\` (перелистывание, уход с экрана) снимает ожидающие. Звуки
   эффектов играют поверх голоса. Автоперелистывание ждёт, пока Шырак договорит, и ещё 0,9 с (но не
   раньше 2,4 с после конца страницы, как и раньше).
2. **Записанные клипы без тишины в конце.** Все казахские и английские клипы заканчивались прямо на
   последней букве (0–30 мс тишины, у en-introHelp звук обрывался на −19 дБ). На iPhone переключение на
   запись с микрофона съедает ~200 мс вывода. Клипам добавлено 250 мс тишины с затуханием 30 мс, скрипт
   записи делает это сам, \`speech/test/guideClips.test.js\` проверяет хвосты через ffmpeg. Синтезированные
   строки получают те же 250 мс в приложении (\`withTail\`), поэтому \`ended\` и открытие микрофона приходят
   только после полного затухания голоса.
3. **Таймаут синтеза 5 с для всех строк.** Длинная строка пропускалась, а если не успевала вторая часть
   фразы, Шырак замолкал после первого предложения. Теперь таймаут растёт с длиной (5–12 с), следующие
   части ждут до 20 с и при сбое запрашиваются ещё раз.
4. **Обрезка текста посередине.** \`shortReply\` резал ответ на 240-м символе с «…», \`spokenReply\` мог
   потерять вопрос в конце, ответ Gemini обрезался \`slice(0, 400)\`, отзыв о пересказе \`slice(0, 300)\`,
   название книги в реплике в тишине \`slice(0, 48)\`. Теперь текст режется только между предложениями
   (\`trimSpoken\`), длинное название в реплику не вставляется.
5. **Ответ Gemini, обрезанный лимитом токенов.** \`finishReason: MAX_TOKENS\` не проверялся, оборванный
   JSON читался вслух до середины слова. Теперь остаются только законченные предложения; если их нет,
   берётся запасная модель, затем собственный ответ Шырака. Лимит 400 токенов при выключенном мышлении
   и 1024 для модели, которая думает.
6. **Последний слог в разминке по слогам.** Последняя буква обрезалась на 0,45 с. Теперь до 0,8 с, хвост
   0,3 с и 250 мс тишины; \`SYLLABLE_VERSION\` = aligned-v3, старые нарезки не отдаются.
7. **Строка без точки в конце.** Многословная строка без завершающего знака теперь уходит в ElevenLabs с
   точкой, чтобы голос не обрывал её как незаконченную.

8. **Сейчас у Gemini закончились кредиты (HTTP 402),** поэтому дети слышат встроенные ответы Шырака.
   Путь 402 отвечает 503 сразу, приложение говорит \`scriptedTurn\`; все его строки есть в таблице ниже,
   ответ «На картинке …» теперь закрывается точкой, цитата со страницы говорится целым предложением.
   Отзывы о пересказе при 402 берутся из офлайн-оценки (\`retellGrade.mjs\`), они тоже в таблице.

Проверено и не является причиной: пузырь Шырака не обрезает текст (нет line-clamp и ellipsis, фраза
показывается по частям караоке); звуки монет и наградного окна идут через отдельный AudioContext
(\`tapSound.ts\`) и смешиваются с голосом; караоке \`follow\` только подсвечивает слова, следующая часть
начинается по \`ended\`; остановка при сворачивании приложения (\`visibilitychange\`), уходе со страницы и
нажатии ребёнка остаётся намеренной.

Что осталось: en-introHelp записан с обрывом на последнем слове (correctly), паддинг его не восстановит.
Стоит перезаписать казахские и английские клипы workflow «Record guide lines» (теперь с паддингом).

## Как считается

- **≈ секунд**: для записанных клипов (\`src/assets/guide\`) это настоящая длина файла (ffmpeg), для остальных
  оценка: 0,35 с на вдох + символы / скорость речи (ru 14, kk 13, en 12,5 символа в секунду, самые медленные
  записанные клипы) + 0,25 с тишины в конце (\`spokenTiming.ts\`).
- **Бюджет**: сколько речи допускает момент. Подсказка при чтении 6 с (микрофон ждёт), реплика в тишине 6 с,
  похвала и кошелёк 8 с (перелистывание теперь ждёт конца фразы), разминка и тренировка 8 с, пересказ 12 с,
  окно «Спросить Шырака» 10 с, первое знакомство 10 с, разговор 15 с и не длиннее ${SPOKEN_CHARS} символов,
  записанное приветствие 20 с.
- **Таймаут синтеза**: сколько приложение ждёт озвучку строки (\`synthesisTimeoutMs\`). Было 5 с для всех
  строк; теперь 5 с для коротких подсказок и пропорционально длине до 12 с, для следующих частей фразы 20 с,
  для чтения страницы 30 с. Проверка: ожидаемое время синтеза × 1,25 не больше таймаута.
- Строки с подстановкой (название книги, слово, цитата) посчитаны на длинных примерах.
- «правило ответа обрезало бы реплику»: реплика разговора длиннее того, что пропускает \`trimSpoken\`.

## Самые длинные реплики

${sorted.slice(0, 12).map(entry => `- ${(entry.ms / 1000).toFixed(1)} с, ${entry.chars} симв. [${entry.language}] ${entry.source} \`${entry.key}\`: «${entry.text}»`).join("\n")}

## Русский

${table("ru")}

## Қазақша

${table("kk")}

## English

${table("en")}
`;
  writeFileSync(join(root, "docs/review/shyraq-lines-2026-12-10.md"), doc);
  console.log(`docs/review/shyraq-lines-2026-12-10.md: ${entries.length} lines`);
}

if (problems.length) {
  console.error(problems.map(problem => "✗ " + problem).join("\n"));
  if (process.argv.includes("--check")) process.exit(1);
}
console.log(`shyraq lines: ${entries.length} checked, ${problems.length} problems`);
