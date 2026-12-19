// Замок родительского дашборда: код из 4 цифр, блокировка при переборе.
import { readFileSync } from "node:fs";
import { transform } from "esbuild";
const src = readFileSync("src/lib/parentGate.ts", "utf8");
const { code } = await transform(src, { loader: "ts", format: "esm" });
const m = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const { isValidPin, initialGateState, registerFailure, registerSuccess, isLockedOut,
        attemptsLeft, MAX_ATTEMPTS, LOCKOUT_MS, isUnlockFresh, UNLOCK_TTL_MS, hashPin,
        BACKGROUND_GRACE_MS, unlockNow, unlockAfterHide, unlockAfterShow, isUnlockActive, canUseApproval,
        RECOVERY_QUESTIONS, isRecoveryQuestion, normaliseAnswer, isValidAnswer, hashAnswer, isHashLike,
        parseGateState, gateStorageKey, needsSetupAtSignIn } = m;
const bio = await import("data:text/javascript;base64," + Buffer.from((await transform(readFileSync("src/lib/parentBiometric.ts", "utf8"), { loader: "ts", format: "esm" })).code).toString("base64"));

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
  eq("срок не продлевается переводом часов назад", isUnlockActive(open, t-1), false);
  eq("возврат через минуту не оживляет истёкшее разрешение", unlockAfterShow(unlockAfterHide(open, t+UNLOCK_TTL_MS-1), t+UNLOCK_TTL_MS), null);
  eq("сейчас разрешено открыть магазин", canUseApproval(open, open, true, t+500), true);
  eq("ребёнок открыл профили", canUseApproval(open, null, true, t+500), false);
  eq("окно магазина не открывается в фоне", canUseApproval(open, open, false, t+500), false);
  eq("разрешение не действует на скрытом экране", canUseApproval(hidden, hidden, true, t+12_000), false);
  eq("старое окно не всплывает после короткого ухода", canUseApproval(open, unlockAfterShow(hidden, t+12_000), true, t+12_000), false);
  eq("новый вход не разрешает старый запрос", canUseApproval(open, unlockNow(t), true, t+500), false);
  eq("после срока запрос не проходит даже при задержке таймера", canUseApproval(open, open, true, t+UNLOCK_TTL_MS), false);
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

console.log("\n── пауза переживает закрытие окна ──");
{
  const t = 9_000_000;
  eq("пусто — свежее состояние", parseGateState(null, t), initialGateState());
  eq("мусор — свежее состояние", parseGateState("{oops", t), initialGateState());
  const locked = registerFailure({ attempts: MAX_ATTEMPTS - 1, lockedUntil: 0 }, t);
  eq("пауза сохраняется и читается", parseGateState(JSON.stringify(locked), t + 1000), locked);
  eq("истёкшая пауза снимается", parseGateState(JSON.stringify(locked), t + LOCKOUT_MS + 1).lockedUntil, 0);
  eq("пауза длиннее минуты не принимается", parseGateState(JSON.stringify({ attempts: 0, lockedUntil: t + 10 * LOCKOUT_MS }), t).lockedUntil, 0);
  eq("счётчик попыток сохраняется", parseGateState(JSON.stringify({ attempts: 3, lockedUntil: 0 }), t).attempts, 3);
  eq("счётчик не выходит за предел", parseGateState(JSON.stringify({ attempts: 99, lockedUntil: 0 }), t).attempts, MAX_ATTEMPTS - 1);
  eq("ключ у каждой семьи свой", gateStorageKey("a") === gateStorageKey("b"), false);
}

console.log("\n── шаг «Придумайте родительский код» при первом входе ──");
{
  eq("новая семья после входа — шаг до читателей", needsSetupAtSignIn({ signedIn: true, pinHash: null, profileCount: 0 }), true);
  eq("код уже есть — шага нет", needsSetupAtSignIn({ signedIn: true, pinHash: "a".repeat(64), profileCount: 0 }), false);
  eq("семья уже читает — шаг в родительском разделе", needsSetupAtSignIn({ signedIn: true, pinHash: null, profileCount: 2 }), false);
  eq("гость — шаг в родительском разделе", needsSetupAtSignIn({ signedIn: false, pinHash: null, profileCount: 0 }), false);
  eq("профили грузятся — ждём", needsSetupAtSignIn({ signedIn: true, pinHash: null, profileCount: null }), false);
  eq("код грузится — ждём", needsSetupAtSignIn({ signedIn: true, pinHash: undefined, profileCount: 0 }), false);
}

console.log("\n── Face ID: rpId и флаги ──");
{
  eq("сайт по https", bio.rpIdFor({ protocol: "https:", hostname: "bookser.airl.kz" }), "bookser.airl.kz");
  eq("localhost по http", bio.rpIdFor({ protocol: "http:", hostname: "localhost" }), "localhost");
  eq("приложение capacitor:// — к коду", bio.rpIdFor({ protocol: "capacitor:", hostname: "localhost" }), null);
  eq("IP-адрес — к коду", bio.rpIdFor({ protocol: "http:", hostname: "127.0.0.1" }), null);
  eq("чужой хост по http — к коду", bio.rpIdFor({ protocol: "http:", hostname: "bookser.test" }), null);
  const data = new Uint8Array(37);
  eq("без флагов — не подтверждено", bio.userVerified(data), false);
  data[32] = 0x01;
  eq("только присутствие — не подтверждено", bio.userVerified(data), false);
  data[32] = 0x05;
  eq("присутствие и проверка — подтверждено", bio.userVerified(data), true);
  eq("короткие данные — не подтверждено", bio.userVerified(new Uint8Array(10)), false);
  const id = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255, 62, 63]);
  eq("base64url туда и обратно", [...bio.fromBase64Url(bio.toBase64Url(id))], [...id]);
  eq("base64url без + / =", /[+/=]/.test(bio.toBase64Url(id)), false);
}

console.log(`\n${pass} прошло, ${fail} упало\n`);
process.exit(fail?1:0);
