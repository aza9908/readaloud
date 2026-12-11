// Экономика монет: щедрость по ходу чтения + защита от накрутки.
import { readFileSync } from "node:fs";
import { transform } from "esbuild";

const src = readFileSync("src/lib/coins.ts", "utf8").replace(/import type \{[^}]*\} from "[^"]*";/g, "");
const { code } = await transform(src, { loader: "ts", format: "esm" });
const m = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const { awardForPage, awardForCompletion, awardForVerifiedWords, goldenWordIndexes,
        streakMultiplier, DAILY_SOFT_CAP, STREAK_MULTIPLIER_CAP, readerWordValue, WORD_VALUE_BY_AGE, MIN_PAGES_BY_BAND } = m;

let pass = 0, fail = 0;
const eq = (n, g, w) => { const ok = JSON.stringify(g)===JSON.stringify(w);
  console.log(`${ok?"  ok  ":"  FAIL"} ${n}${ok?"":` — ${JSON.stringify(g)} ≠ ${JSON.stringify(w)}`}`); ok?pass++:fail++; };
const P = (o) => awardForPage({ wordsOnPage:22, goldenWordsRead:1, alreadyAwarded:false,
  fit:"match", streakDays:1, earnedToday:0, ...o });

console.log("\n── ГЛАВНОЕ: длинная книга платит СРАЗУ, а не в конце ──");
{
  // Это и была причина, по которой дети бросали чтение: книга на 10 000 слов
  // не приносила ничего до самого конца.
  const first = P({});
  eq("первая же страница приносит монеты", first.coins > 0, true);
  eq("причина — новая страница", first.reason, "new_page");

  // 455 страниц большой книги — каждая платит.
  let total = 0, earned = 0;
  for (let i = 0; i < 50; i++) {
    const r = P({ earnedToday: earned });
    total += r.coins; earned += r.coins;
  }
  eq("50 страниц длинной книги приносят заметную сумму", total > 300, true);
}

console.log("\n── перечитывание не приносит ничего ──");
{
  const again = P({ alreadyAwarded: true });
  eq("уже пройденная страница = 0 монет", again.coins, 0);
  eq("причина объяснена", again.reason, "already_read");
}

console.log("\n── награда стала заметно щедрее ──");
{
  // Типичная сказка ~130 слов = 6 страниц.
  let total = 0, earned = 0;
  for (let i = 0; i < 6; i++) { const r = P({ earnedToday: earned }); total += r.coins; earned += r.coins; }
  const done = awardForCompletion({ wordsRead:130, band:"6-7", fit:"match",
    previousCompletions:0, earnedToday:earned, streakDays:1 });
  const sum = total + done.coins;
  console.log(`    типичная сказка: ${sum} монет (раньше было 50)`);
  eq("сказка приносит существенно больше прежнего", sum > 100, true);
}

console.log("\n── серия дней увеличивает награду ──");
{
  // Надбавка начисляется по ПОЛНЫМ неделям: +0.2 за каждую.
  eq("день 1 без множителя", streakMultiplier(1), 1);
  eq("шесть дней — ещё без надбавки", streakMultiplier(6), 1);
  eq("неделя даёт +0.2", Number(streakMultiplier(7).toFixed(1)), 1.2);
  eq("две недели дают +0.4", Number(streakMultiplier(14).toFixed(1)), 1.4);
  eq("месяц даёт +0.8", Number(streakMultiplier(28).toFixed(1)), 1.8);
  eq("множитель ограничен сверху", streakMultiplier(365), 3);
  const d1 = P({ streakDays: 1 }).coins;
  const d14 = P({ streakDays: 14 }).coins;
  eq("на серии платят больше", d14 > d1, true);
}

console.log("\n── золотые слова ──");
{
  const page = "Ертеде бір кемпір мен шал болыпты жақсы өмір сүрді бақытты".split(" ");
  const a = [...goldenWordIndexes("b1", 0, page)].sort();
  const b = [...goldenWordIndexes("b1", 0, page)].sort();
  eq("выбор стабилен между заходами", a, b);
  eq("на странице есть хотя бы одно", a.length >= 1, true);
  // Короткие слова не должны попадать: бонус за настоящее слово.
  for (const i of a) {
    eq(`слово «${page[i]}» достаточно длинное`, page[i].replace(/[^\p{L}\p{N}]/gu,"").length >= 4, true);
  }
  const withGold = P({ goldenWordsRead: 3 }).coins;
  const noGold = P({ goldenWordsRead: 0 }).coins;
  eq("золотые слова прибавляют монет", withGold > noGold, true);
}

console.log("\n── лёгкая книга для старшего платит меньше ──");
{
  eq("ниже уровня — меньше", P({ fit:"below" }).coins < P({ fit:"match" }).coins, true);
  eq("выше уровня — больше", P({ fit:"above" }).coins > P({ fit:"match" }).coins, true);
}

console.log("\n── дневной порог мягкий ──");
{
  const over = P({ earnedToday: DAILY_SOFT_CAP });
  eq("за порогом всё ещё платят", over.coins > 0, true);
  eq("но меньше", over.coins < P({}).coins, true);
}

console.log("\n── бонус за книгу: повтор обесценивается ──");
{
  const B = (n) => awardForCompletion({ wordsRead:130, band:"6-7", fit:"match",
    previousCompletions:n, earnedToday:0, streakDays:1 }).coins;
  eq("второй раз меньше первого", B(1) < B(0), true);
  eq("третий раз ноль", B(2), 0);
  eq("за книгу без подтверждённых слов нет бонуса", awardForCompletion({
    wordsRead:0, band:"6-7", fit:"match", previousCompletions:0, earnedToday:0,
  }).coins, 0);
}

{
  const first = awardForVerifiedWords([0, 2, 2, 3], [], 0);
  eq("монеты только за разные подтверждённые слова", first.credited, [0, 2, 3]);
  const retry = awardForVerifiedWords([0, 1, 2, 3], first.paid, first.coins);
  eq("за исправленное слово платим только один раз", retry.credited, [1]);
  eq("повтор всей страницы не начисляет монеты", awardForVerifiedWords([0, 1, 2, 3], retry.paid, 0).coins, 0);
}

console.log("\n── цена слова по возрасту: минута чтения приносит примерно одинаково ──");
{
  eq("6 лет: 2 монеты за слово", readerWordValue(6), 2);
  eq("6–7 лет: 2 монеты", readerWordValue(7), 2);
  eq("с 8 лет: 1 монета, как раньше", readerWordValue(8), 1);
  eq("10–11 лет: 1 монета", readerWordValue(11), 1);
  eq("12–14 лет: 1 монета", readerWordValue(13), 1);
  eq("старый профиль 5 лет читает как 6-летний: 2 монеты", readerWordValue(5), 2);
  eq("возраст неизвестен: 1 монета", readerWordValue(undefined), 1);
  // Примерная скорость чтения вслух по возрасту (слов в минуту) и цена минуты.
  const perMinute = { 6: 25, 7: 35, 9: 75, 13: 120 };
  const rates = Object.entries(perMinute).map(([age, wpm]) => wpm * readerWordValue(Number(age)));
  console.log(`    монет за минуту чтения: ${rates.join(" / ")}`);
  eq("минута малыша оплачивается не меньше половины минуты 8–9 лет", rates[0] >= rates[2] / 2, true);
  eq("младшие никогда не зарабатывают в минуту больше самых старших", rates.every(r => r <= rates[3]), true);
  eq("верхняя ставка (8+) не изменилась: цены героев остаются как есть", WORD_VALUE_BY_AGE.at(-1).value, 1);

  const young = awardForVerifiedWords([0, 1, 2], [], 0, 2);
  eq("три слова младшего = 6 монет", young.coins, 6);
  eq("оплачены все три слова", young.credited, [0, 1, 2]);
  eq("повтор тех же слов младшему не платит", awardForVerifiedWords([0, 1, 2], young.paid, 6, 2).coins, 0);
  // Мягкий дневной порог действует и на дорогие слова.
  const capped = awardForVerifiedWords([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [], DAILY_SOFT_CAP - 8, 2);
  eq("сверх порога ставка снижается и для младшего", capped.coins, 8 + Math.floor(12 * 0.25));
  eq("отмечены слова, за которые пришли монеты", capped.credited.length, Math.ceil(capped.coins / 2));
  eq("без цены слова всё как раньше", awardForVerifiedWords([0, 1, 2], [], 0).coins, 3);
}

console.log("\n── минимум страниц по возрасту ──");
{
  eq("группы 6–7, 8–9, 10–11: от 6 страниц", ["6-7", "8-9", "10-11"].every(b => MIN_PAGES_BY_BAND[b] === 6), true);
  eq("12–14 лет: длинные книги, от 10 страниц", MIN_PAGES_BY_BAND["12-14"], 10);
  eq("группы 4–5 больше нет", "4-5" in MIN_PAGES_BY_BAND, false);
}

console.log(`\n${pass} прошло, ${fail} упало\n`);
process.exit(fail ? 1 : 0);
