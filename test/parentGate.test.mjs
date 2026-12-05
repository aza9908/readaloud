// Замок родительского дашборда: код из 4 цифр, блокировка при переборе.
import { readFileSync } from "node:fs";
import { transform } from "esbuild";
const src = readFileSync("src/lib/parentGate.ts", "utf8");
const { code } = await transform(src, { loader: "ts", format: "esm" });
const m = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const { isValidPin, initialGateState, registerFailure, registerSuccess, isLockedOut,
        attemptsLeft, MAX_ATTEMPTS, LOCKOUT_MS, isUnlockFresh, UNLOCK_TTL_MS, hashPin,
        BACKGROUND_GRACE_MS, unlockNow, unlockAfterHide, unlockAfterShow, isUnlockActive,
        RECOVERY_QUESTIONS, isRecoveryQuestion, normaliseAnswer, isValidAnswer, hashAnswer, isHashLike } = m;

let pass=0, fail=0;
const eq=(n,g,w)=>{const ok=JSON.stringify(g)===JSON.stringify(w);
  console.log(`${ok?"  ok  ":"  FAIL"} ${n}${ok?"":` — ${JSON.stringify(g)} ≠ ${JSON.stringify(w)}`}`);ok?pass++:fail++;};

console.log("\n── код только из 4 цифр ──");
eq("1234 подходит", isValidPin("1234"), true);
eq("0000 подходит", isValidPin("0000"), true);
eq("три цифры — нет", isValidPin("123"), false);
eq("пять цифр — нет", isValidPin("12345"), false);
eq("буквы — нет", isValidPin("12a4"), false);
eq("пусто — нет", isValidPin(""), false);

console.log("\n── защита от подбора ──");
{
  let s = initialGateState();
  const now = 1_000_000;
  eq("сначала не заблокирован", isLockedOut(s, now), false);
  eq("попыток в запасе", attemptsLeft(s), MAX_ATTEMPTS);

  for (let i = 1; i < MAX_ATTEMPTS; i++) s = registerFailure(s, now);
  eq("до предела ещё пускает", isLockedOut(s, now), false);

  s = registerFailure(s, now);
  eq("после предела блокирует", isLockedOut(s, now), true);
  eq("блокировка снимается со временем", isLockedOut(s, now + LOCKOUT_MS + 1), false);

  // Верный ввод обнуляет счётчик — родитель, ошибшийся пару раз, не наказан.
  eq("успех сбрасывает счётчик", attemptsLeft(registerSuccess()), MAX_ATTEMPTS);
}

console.log("\n── разрешение живёт ограниченное время ──");
{
  const t = 5_000_000;
  eq("сразу после ввода действует", isUnlockFresh(t, t + 1000), true);
  eq("через 5 минут ещё действует", isUnlockFresh(t, t + 5*60_000), true);
  eq("после срока — нет", isUnlockFresh(t, t + UNLOCK_TTL_MS + 1), false);
  eq("без ввода — нет", isUnlockFresh(null, t), false);
}

console.log("\n── код не хранится открытым текстом ──");
{
  if (globalThis.crypto?.subtle) {
    const h1 = await hashPin("1234", "acc-a");
    const h2 = await hashPin("1234", "acc-b");
    const h3 = await hashPin("1234", "acc-a");
    eq("хеш не содержит сам код", h1.includes("1234"), false);
    eq("одинаковый код в разных семьях даёт разные хеши", h1 === h2, false);
    eq("тот же код и та же семья — тот же хеш", h1, h3);
    eq("хеш нормальной длины", h1.length, 64);
  } else {
    console.log("  (crypto.subtle недоступен в этой среде — пропущено)");
  }
}

console.log("\n── разрешение снимается после долгого фона и при открытии ребёнка ──");
{
  const t = 7_000_000;
  const open = unlockNow(t);
  eq("сразу после ввода действует", isUnlockActive(open, t + 1000), true);
  const hidden = unlockAfterHide(open, t + 10_000);
  eq("уход в фон запоминает момент", hidden.hiddenAt, t + 10_000);
  eq("повторный уход в фон не сдвигает момент", unlockAfterHide(hidden, t + 20_000).hiddenAt, t + 10_000);
  eq("в фоне 30 секунд — ещё действует", isUnlockActive(hidden, t + 40_000), true);
  eq("в фоне больше минуты — уже нет", isUnlockActive(hidden, t + 10_000 + BACKGROUND_GRACE_MS + 1), false);
  eq("короткий фон: разрешение возвращается", unlockAfterShow(hidden, t + 30_000), { unlockedAt: t, hiddenAt: null });
  eq("долгий фон: разрешение снято", unlockAfterShow(hidden, t + 10_000 + BACKGROUND_GRACE_MS + 1), null);
  eq("срок 10 минут действует и без фона", isUnlockActive(open, t + UNLOCK_TTL_MS + 1), false);
  eq("без разрешения фон ничего не меняет", unlockAfterHide(null, t), null);
  eq("без разрешения возврат ничего не меняет", unlockAfterShow(null, t), null);
  eq("null не активен", isUnlockActive(null, t), false);
}

console.log("\n── контрольный вопрос ──");
{
  eq("три вопроса", RECOVERY_QUESTIONS.length, 3);
  eq("известный вопрос проходит", isRecoveryQuestion("birth-city"), true);
  eq("чужой вопрос — нет", isRecoveryQuestion("pet-name"), false);
  eq("регистр не важен", normaliseAnswer("Алма-Ата"), "алма-ата");
  eq("пробелы по краям и внутри схлопываются", normaliseAnswer("  Нур   Султан "), "нур султан");
  eq("ё равна е", normaliseAnswer("Семёнова"), "семенова");
  eq("точка в конце не мешает", normaliseAnswer("Караганда."), "караганда");
  eq("кавычки не мешают", normaliseAnswer("«Казахтелеком»"), "казахтелеком");
  eq("пустой ответ не годится", isValidAnswer("   "), false);
  eq("одна буква не годится", isValidAnswer("а"), false);
  eq("нормальный ответ годится", isValidAnswer("Астана"), true);
  if (globalThis.crypto?.subtle) {
    const a = await hashAnswer("Алма-Ата", "acc-a");
    eq("хеш ответа не зависит от регистра и пробелов", await hashAnswer("  алма-ата  ", "acc-a"), a);
    eq("хеш ответа зависит от семьи", (await hashAnswer("Алма-Ата", "acc-b")) === a, false);
    eq("хеш ответа не равен хешу кода с тем же текстом", (await hashPin("Алма-Ата", "acc-a")) === a, false);
    eq("хеш ответа выглядит как хеш", isHashLike(a), true);
  }
  eq("не хеш — не проходит", isHashLike("1234"), false);
  eq("заглавные hex — не наш формат", isHashLike("A".repeat(64)), false);
}

console.log(`\n${pass} прошло, ${fail} упало\n`);
process.exit(fail?1:0);
