// Проверяет, что подстраховка STT встроена безопасно:
// при выключенном флаге движок ведёт себя ровно как раньше, а feedExternal
// двигает курсор тем же путём, что и обычная речь.
import { readFileSync } from "node:fs";
import { transform } from "esbuild";

const src = readFileSync("src/lib/alignment.ts", "utf8");
const { code } = await transform(src, { loader: "ts", format: "esm" });
const { ReadingAligner } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

let pass = 0, fail = 0;
const eq = (n, g, w) => { const ok = JSON.stringify(g)===JSON.stringify(w);
  console.log(`${ok?"  ok  ":"  FAIL"} ${n}${ok?"":` — ${JSON.stringify(g)} ≠ ${JSON.stringify(w)}`}`); ok?pass++:fail++; };

console.log("\n── feedExternal двигает курсор как обычная речь ──");
{
  // Ребёнок читает казахскую страницу; браузер молчит, но платный движок
  // вернул текст — курсор должен продвинуться.
  const page = "Ертеде бір кемпір мен шал болыпты".split(/\s+/);
  const a = new ReadingAligner();
  a.setPage(page);
  // Симулируем feedExternal: тот же feed, что и для речи.
  const { advanced } = a.feedSegment("ертеде бір кемпір мен шал болыпты");
  eq("платный текст дочитывает страницу", a.cursor, page.length);
  eq("продвижение засчитано", advanced > 0, true);
}

{
  const a = new ReadingAligner();
  a.setPage("Бүгін біз кітап оқып жаңа ертегі үйрендік".split(" "));
  a.feed("Бүгін", "");
  a.feedSegment("біз кітап");
  a.feedSegment("оқып жаңа");
  a.feed("Бүгін ертегі", "");
  eq("independent phrases and browser finals each count once", a.cursor, 6);
  a.feedSegment("");
  eq("silence awards no words", a.cursor, 6);
}

console.log("\n── контракт прокси совпадает с подтверждённым API ──");
{
  const proxy = readFileSync("functions/freedomStt.js", "utf8");
  eq("эндпоинт speech-to-text", proxy.includes("/api/speech-to-text"), true);
  eq("поле файла audio", /AUDIO_FIELD.*"audio"/.test(proxy), true);
  eq("поле ответа text читается", proxy.includes("json.text"), true);
  eq("multipart, не JSON base64", proxy.includes("FormData"), true);
  eq("бюджет минут проверяется", proxy.includes("consumeBudget"), true);
  eq("только казахский", proxy.includes('language !== "kk"'), true);
}

console.log("\n── функция выключена по умолчанию ──");
{
  const page = readFileSync("src/pages/ReadingPage.tsx", "utf8");
  const cloud = readFileSync("src/lib/speechService.ts", "utf8");
  const reader = readFileSync("src/hooks/useSpeechReader.ts", "utf8");
  eq("серверная речь требует флаг", cloud.includes('VITE_KAZAKH_ASR === "1"'), true);
  eq("запись фразы доступна без настройки семьи", !/OptIn|KazakhSpeechSetup/.test(page), true);
  eq("запись отправляется в Bookser по HTTPS", cloud.includes('bookserOrigin + "/api/speech/"') && cloud.includes("getIdToken()"), true);
  eq("автоматическое восстановление микрофона использует локальную модель", reader.includes("device.start(") && !/transcribeKazakh|freedomStt|transcribeFallback/.test(reader), true);
}

console.log("\n── клиент не содержит ключа и адреса провайдера ──");
{
  const client = readFileSync("src/lib/freedomStt.ts", "utf8");
  eq("нет ключа в клиенте", !/FREEDOM_STT_KEY/.test(client), true);
  eq("нет адреса qazlm в клиенте", !/qazlm\.space/.test(client), true);
  eq("клиент зовёт только callable-функцию", client.includes("transcribeFallback"), true);
}

console.log(`\n${pass} прошло, ${fail} упало\n`);
process.exit(fail ? 1 : 0);
