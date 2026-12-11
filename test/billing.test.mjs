// Подписка: жёсткий пейвол, тарифы из RevenueCat, пробный период по ситуации.
import { readFileSync } from "node:fs";
import { transform } from "esbuild";
const src = readFileSync("src/lib/billing.ts", "utf8");
const { code } = await transform(src, { loader: "ts", format: "esm" });
const m = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const { decideAccess, isRecordActive, buildPlans, pickDefaultPlan, monthsIn, pluralRu,
        durationNominative, durationAccusative, perPeriod, planTitle, formatMoney,
        monthlyHint, describeOffer, parseIsoPeriod, planInputFromStoreProduct,
        isTrialEligible, choosePaywall, parsePilotUntil, isPilotActive, describeSubscriptionCard } = m;

// Серверная функция живёт отдельно (server/), но правила у неё те же.
const { entitlementFromSubscriber } = await import("../server/entitlement.mjs");

let pass=0, fail=0;
const eq=(n,g,w)=>{const ok=JSON.stringify(g)===JSON.stringify(w);
  console.log(`${ok?"  ok  ":"  FAIL"} ${n}${ok?"":` — ${JSON.stringify(g)} ≠ ${JSON.stringify(w)}`}`);ok?pass++:fail++;};
// Intl ставит неразрывные пробелы между разрядами — сравниваем по смыслу.
const plain = (s) => s.replace(/[  ]/g, " ");

const monthly = { id: "$rc_monthly", period: { number: 1, unit: "month" }, priceMicros: 2_990_000_000,
  currency: "KZT", formattedPrice: "2 990 ₸", trial: null };
const annual = { id: "$rc_annual", period: { number: 1, unit: "year" }, priceMicros: 19_990_000_000,
  currency: "KZT", formattedPrice: "19 990 ₸", trial: { number: 7, unit: "day" } };

console.log("\n── доступ: без ключа RevenueCat приложение работает как раньше ──");
const base = { billingEnabled: true, store: "inactive", serverActive: false, cachedActive: false };
eq("ключа нет — пускаем без пейвола", decideAccess({ ...base, billingEnabled: false }), "open");
eq("ключа нет — даже если магазин молчит", decideAccess({ ...base, billingEnabled: false, store: "error" }), "open");

console.log("\n── доступ: жёсткий пейвол ──");
eq("подписки нет — пейвол", decideAccess(base), "locked");
eq("магазин подтвердил — пускаем", decideAccess({ ...base, store: "active" }), "subscribed");
eq("сервер подтвердил — пускаем", decideAccess({ ...base, serverActive: true }), "subscribed");
eq("проверка идёт — ждём", decideAccess({ ...base, store: "pending" }), "checking");

console.log("\n── доступ: платящего не запираем ──");
eq("проверка идёт, но подписка известна — сразу пускаем",
   decideAccess({ ...base, store: "pending", cachedActive: true }), "subscribed");
eq("магазин недоступен, подписка известна — пускаем",
   decideAccess({ ...base, store: "error", cachedActive: true }), "subscribed");
eq("магазин недоступен, подписки не знаем — пейвол с повтором",
   decideAccess({ ...base, store: "error" }), "unreachable");
eq("магазин недоступен, но сервер подтвердил — пускаем",
   decideAccess({ ...base, store: "error", serverActive: true }), "subscribed");
eq("сохранённое подтверждение не отменяет «нет» от магазина",
   decideAccess({ ...base, cachedActive: true }), "locked");

console.log("\n── запись о подписке истекает сама ──");
const now = 1_700_000_000_000;
eq("действующая", isRecordActive({ active: true, expiresAt: now + 1 }, now), true);
eq("истёкшая, хотя флаг ещё true", isRecordActive({ active: true, expiresAt: now - 1 }, now), false);
eq("бессрочная", isRecordActive({ active: true, expiresAt: null }, now), true);
eq("выключенная", isRecordActive({ active: false, expiresAt: now + 1e9 }, now), false);
eq("записи нет", isRecordActive(null, now), false);

console.log("\n── тарифы: цена в месяц и выгода ──");
eq("в году ровно 12 месяцев", monthsIn({ number: 1, unit: "year" }), 12);
eq("в месяце ровно 1", monthsIn({ number: 1, unit: "month" }), 1);
{
  const [a, mo] = buildPlans([annual, monthly]);
  eq("порядок из RevenueCat сохранён", [a.id, mo.id], ["$rc_annual", "$rc_monthly"]);
  // 19 990 / 12 = 1 665,83 в месяц против 2 990 → 44,3% → вниз до 44
  eq("годовой выгоднее на 44% (округление вниз)", a.savingsPercent, 44);
  eq("у помесячного выгоды нет", mo.savingsPercent, 0);
  eq("≈ в месяц для года", plain(monthlyHint(a)), "≈ 1 666 ₸ в месяц");
  eq("для месяца подсказки нет", monthlyHint(mo), null);
}
{
  const cheapYear = { ...annual, priceMicros: 34_000_000_000 }; // 2 833 в месяц — выгода 5,2%
  eq("выгода от 5% показывается", buildPlans([cheapYear, monthly])[0].savingsPercent, 5);
  const tinyYear = { ...annual, priceMicros: 35_000_000_000 }; // 2 916 в месяц — выгода 2,4%
  eq("выгода меньше 5% не показывается", buildPlans([tinyYear, monthly])[0].savingsPercent, 0);
}
{
  const usdYear = { ...annual, currency: "USD", priceMicros: 29_990_000 };
  eq("разные валюты не сравниваются", buildPlans([usdYear, monthly])[0].savingsPercent, 0);
}
eq("один тариф — без выгоды", buildPlans([monthly])[0].savingsPercent, 0);

console.log("\n── тариф по умолчанию ──");
{
  const plans = buildPlans([monthly, annual]);
  eq("самый выгодный", pickDefaultPlan(plans).id, "$rc_annual");
  eq("метаданные эксперимента важнее", pickDefaultPlan(plans, "$rc_monthly").id, "$rc_monthly");
  eq("неизвестный пакет в метаданных — игнор", pickDefaultPlan(plans, "nope").id, "$rc_annual");
  eq("без выгоды — первый", pickDefaultPlan(buildPlans([monthly])).id, "$rc_monthly");
  eq("тарифов нет", pickDefaultPlan([]), null);
}

console.log("\n── русская грамматика ──");
eq("1 день", pluralRu(1, "день", "дня", "дней"), "день");
eq("3 дня", pluralRu(3, "день", "дня", "дней"), "дня");
eq("7 дней", pluralRu(7, "день", "дня", "дней"), "дней");
eq("11 дней", pluralRu(11, "день", "дня", "дней"), "дней");
eq("14 дней", pluralRu(14, "день", "дня", "дней"), "дней");
eq("21 день", pluralRu(21, "день", "дня", "дней"), "день");
eq("именительный: неделя", durationNominative({ number: 1, unit: "week" }), "неделя");
eq("винительный: неделю", durationAccusative({ number: 1, unit: "week" }), "неделю");
eq("7 дней", durationNominative({ number: 7, unit: "day" }), "7 дней");
eq("в месяц", perPeriod({ number: 1, unit: "month" }), "в месяц");
eq("в год", perPeriod({ number: 1, unit: "year" }), "в год");
eq("за 3 месяца", perPeriod({ number: 3, unit: "month" }), "за 3 месяца");
eq("за 6 месяцев", perPeriod({ number: 6, unit: "month" }), "за 6 месяцев");
eq("за 2 недели", perPeriod({ number: 2, unit: "week" }), "за 2 недели");
eq("название: Год", planTitle(annual), "Год");
eq("название: 6 месяцев", planTitle({ ...monthly, period: { number: 6, unit: "month" } }), "6 месяцев");
eq("название: Навсегда", planTitle({ ...monthly, period: null }), "Навсегда");

console.log("\n── пробный период — только если настроен и положен ──");
{
  const [a, mo] = buildPlans([annual, monthly]);
  const withTrial = describeOffer(a, true);
  eq("кнопка с пробным", withTrial.cta, "Попробовать 7 дней бесплатно");
  eq("метка на карточке", withTrial.trialBadge, "7 дней бесплатно");
  eq("мелкий шрифт честно называет цену после пробного",
     withTrial.terms.startsWith("7 дней бесплатно, затем 19 990 ₸ в год."), true);
  eq("и говорит, как не заплатить", withTrial.terms.includes("Отмените до конца пробного периода"), true);

  const usedTrial = describeOffer(a, false);
  eq("пробный уже использован — обычная кнопка", usedTrial.cta, "Оформить подписку");
  eq("и без метки", usedTrial.trialBadge, null);
  eq("и без обещания бесплатного", usedTrial.terms.includes("бесплатно"), false);

  const noTrial = describeOffer(mo, true);
  eq("у тарифа нет пробного — обычная кнопка", noTrial.cta, "Оформить подписку");
  eq("мелкий шрифт без пробного", noTrial.terms,
     "2 990 ₸ в месяц. Подписка продлевается автоматически, отменить можно в любой момент.");

  const week = buildPlans([{ ...monthly, trial: { number: 1, unit: "week" } }])[0];
  eq("неделя: «попробовать неделю»", describeOffer(week, true).cta, "Попробовать неделю бесплатно");
  eq("неделя: «Неделя бесплатно»", describeOffer(week, true).trialBadge, "Неделя бесплатно");

  const lifetime = buildPlans([{ ...monthly, period: null }])[0];
  eq("навсегда", describeOffer(lifetime, true).cta, "Купить навсегда");
}

console.log("\n── деньги ──");
eq("крупная сумма без копеек", plain(formatMoney(1_665_833_333, "KZT")), "1 666 ₸");
eq("мелкая сумма с копейками", plain(formatMoney(3_332_500, "USD")), "3,33 $");
eq("символ вместо кода валюты не ломает", formatMoney(5_000_000, "₸"), "5.00 ₸");

console.log("\n── сервер: запись о подписке из ответа RevenueCat ──");
{
  const t = Date.parse("2026-09-28T12:00:00Z");
  const sub = (ent, subs = {}) => ({ entitlements: { premium: ent }, subscriptions: subs });
  const monthlySub = { store: "rc_billing", is_sandbox: true, unsubscribe_detected_at: null,
    billing_issues_detected_at: null };

  const active = entitlementFromSubscriber(
    sub({ expires_date: "2026-10-28T12:00:00Z", grace_period_expires_date: null,
          product_identifier: "monthly" }, { monthly: monthlySub }), "premium", t);
  eq("действующая подписка", [active.active, active.expiresAt, active.willRenew],
     [true, Date.parse("2026-10-28T12:00:00Z"), true]);
  eq("песочница помечена", active.isSandbox, true);

  const expired = entitlementFromSubscriber(
    sub({ expires_date: "2026-09-01T00:00:00Z", product_identifier: "monthly" },
        { monthly: monthlySub }), "premium", t);
  eq("истёкшая", [expired.active, expired.willRenew], [false, false]);

  const grace = entitlementFromSubscriber(
    sub({ expires_date: "2026-09-27T00:00:00Z", grace_period_expires_date: "2026-10-04T00:00:00Z",
          product_identifier: "monthly" },
        { monthly: { ...monthlySub, billing_issues_detected_at: "2026-09-27T00:00:00Z" } }), "premium", t);
  eq("льготный период при проблеме с картой — доступ сохраняется", grace.active, true);
  eq("и проблема с оплатой видна", grace.billingIssue, true);

  const cancelled = entitlementFromSubscriber(
    sub({ expires_date: "2026-10-28T12:00:00Z", product_identifier: "monthly" },
        { monthly: { ...monthlySub, unsubscribe_detected_at: "2026-09-20T00:00:00Z" } }), "premium", t);
  eq("отменённая действует до конца периода, но не продлится",
     [cancelled.active, cancelled.willRenew], [true, false]);

  const lifetime = entitlementFromSubscriber(
    sub({ expires_date: null, product_identifier: "lifetime" }), "premium", t);
  eq("бессрочная", [lifetime.active, lifetime.expiresAt], [true, null]);

  eq("подписки нет вовсе", entitlementFromSubscriber({ entitlements: {} }, "premium", t).active, false);
  eq("чужое право доступа не считается",
     entitlementFromSubscriber(sub({ expires_date: null }), "other", t).active, false);
  eq("пустой ответ не роняет", entitlementFromSubscriber(undefined, "premium", t).active, false);
}

console.log("\n── App Store: период из ISO 8601 ──");
eq("P1M — месяц", parseIsoPeriod("P1M"), { number: 1, unit: "month" });
eq("P1Y — год", parseIsoPeriod("P1Y"), { number: 1, unit: "year" });
eq("P6M — полгода", parseIsoPeriod("P6M"), { number: 6, unit: "month" });
eq("P7D — 7 дней", parseIsoPeriod("P7D"), { number: 7, unit: "day" });
eq("не подписка — null", parseIsoPeriod(null), null);
eq("мусор — null", parseIsoPeriod("1 month"), null);

console.log("\n── App Store: товар → тариф ──");
{
  const product = { price: 2990, priceString: "2 990,00 ₸", currencyCode: "KZT",
    subscriptionPeriod: "P1M", introPrice: null };
  const plan = planInputFromStoreProduct("$rc_monthly", product);
  eq("цена Apple в целых единицах → микро", plan.priceMicros, 2_990_000_000);
  eq("строку цены берём у магазина", plan.formattedPrice, "2 990,00 ₸");
  eq("период", plan.period, { number: 1, unit: "month" });
  eq("пробного нет", plan.trial, null);

  const withTrial = planInputFromStoreProduct("$rc_annual", { ...product, subscriptionPeriod: "P1Y",
    introPrice: { price: 0, periodUnit: "WEEK", periodNumberOfUnits: 1, cycles: 1 } });
  eq("бесплатное вводное предложение — это пробный период", withTrial.trial, { number: 1, unit: "week" });

  const paidIntro = planInputFromStoreProduct("$rc_annual", { ...product,
    introPrice: { price: 990, periodUnit: "MONTH", periodNumberOfUnits: 1, cycles: 3 } });
  eq("платное вводное предложение бесплатным не называем", paidIntro.trial, null);

  const cents = planInputFromStoreProduct("$rc_monthly", { ...product, price: 9.99, currencyCode: "USD" });
  eq("копейки не теряются при переводе в микро", cents.priceMicros, 9_990_000);

  const plans = buildPlans([
    planInputFromStoreProduct("$rc_annual", { ...product, price: 19990, subscriptionPeriod: "P1Y" }),
    planInputFromStoreProduct("$rc_monthly", product),
  ]);
  eq("выгода считается и для товаров App Store", plans[0].savingsPercent, 44);
}

console.log("\n── App Store: право на пробный период ──");
eq("StoreKit: положен", isTrialEligible(2, true), true);
eq("StoreKit: не положен", isTrialEligible(1, false), false);
eq("у товара нет пробного", isTrialEligible(3, false), false);
eq("неизвестно, новый покупатель — показываем", isTrialEligible(0, false), true);
eq("неизвестно, уже платил — не обещаем", isTrialEligible(0, true), false);
eq("ответа нет вовсе, новый покупатель", isTrialEligible(undefined, false), true);

console.log("\n── какой пейвол показать ──");
eq("по умолчанию — нативный RevenueCat", choosePaywall({}, false), "native");
eq("без метаданных — нативный", choosePaywall(null, false), "native");
eq("нативный не открылся — наш экран", choosePaywall({}, true), "custom");
eq("переключили в панели RevenueCat — наш экран", choosePaywall({ paywall: "custom" }, false), "custom");


console.log("\n── доступ: бесплатный пилот ──");
eq("пилот идёт, подписки нет — пускаем как пилот", decideAccess({ ...base, pilotActive: true }), "pilot");
eq("пилот идёт, магазин молчит — всё равно пускаем", decideAccess({ ...base, store: "error", pilotActive: true }), "pilot");
eq("пилот идёт, но подписка есть — это подписчик", decideAccess({ ...base, store: "active", pilotActive: true }), "subscribed");
eq("пилот кончился — пейвол", decideAccess({ ...base, pilotActive: false }), "locked");
eq("без ключа пилот ничего не меняет", decideAccess({ ...base, billingEnabled: false, pilotActive: true }), "open");

console.log("\n── пилот: дата из настроек ──");
{
  const end = parsePilotUntil("2027-01-31");
  const endOfDay = new Date(2027, 0, 31, 23, 59, 59, 999).getTime();
  eq("дата → конец дня по местному времени", end, endOfDay);
  eq("пусто — пилота нет", parsePilotUntil(""), null);
  eq("мусор — пилота нет", parsePilotUntil("скоро"), null);
  eq("до даты — активен", isPilotActive(end, endOfDay - 1), true);
  eq("после даты — нет", isPilotActive(end, endOfDay + 1), false);
  eq("без даты — нет", isPilotActive(null, 0), false);
}

console.log("\n── карточка подписки в кабинете ──");
{
  const t0 = new Date(2026, 11, 4).getTime();
  const pilotEnd = parsePilotUntil("2027-01-31");
  const card = (o) => describeSubscriptionCard({ platform: "ios", billingEnabled: true, status: null, storeFailed: false,
    pilotUntil: null, priceKzt: 2990, now: t0, ...o });
  eq("цена из настроек в тенге", plain(card({}).price), "2 990 ₸ в месяц");
  eq("пилот: текст с датой", card({ pilotUntil: pilotEnd }).status, "Пилот: бесплатно до 31 января 2027 г.");
  eq("пилот на iOS с ключом — можно оформить заранее", card({ pilotUntil: pilotEnd }).action, "subscribe");
  eq("пилот на iOS без ключа — кнопки нет", card({ pilotUntil: pilotEnd, billingEnabled: false }).action, "none");
  eq("пилот на сайте — объяснение", card({ pilotUntil: pilotEnd, platform: "web", billingEnabled: false }).action, "web-howto");
  eq("пилот кончился, сайт — объяснение", card({ pilotUntil: pilotEnd, platform: "web", billingEnabled: false, now: pilotEnd + 1 }).status,
     "Подписка оформляется в приложении Bookser для iPhone и iPad");
  eq("iOS без ключа RevenueCat", card({ billingEnabled: false }).status, "Оплата через App Store пока не подключена");
  eq("iOS, магазин ещё отвечает", card({}).status, "Проверяю подписку…");
  eq("iOS, магазин не ответил — повторить", card({ storeFailed: true }).action, "subscribe");
  eq("iOS, подписки нет — оформить", card({ status: { active: false, expiresAt: null, willRenew: false, isTrial: false } }),
     { plan: "Bookser Pro", price: card({}).price, status: "Подписка не активна", action: "subscribe", actionLabel: "Оформить подписку" });
  const sub = { active: true, expiresAt: new Date(2027, 0, 4).getTime(), willRenew: true, isTrial: false };
  eq("подписчик — продлится, управлять", card({ status: sub }), { plan: "Bookser Pro", price: card({}).price,
     status: "Подписка действует, продлится 4 января 2027 г.", action: "manage", actionLabel: "Управлять подпиской" });
  eq("подписчик важнее пилота", card({ status: sub, pilotUntil: pilotEnd }).action, "manage");
  eq("пробный период", card({ status: { ...sub, isTrial: true } }).status, "Пробный период до 4 января 2027 г.");
  eq("отменённая, но действующая", card({ status: { ...sub, willRenew: false } }).status, "Подписка действует до 4 января 2027 г., не продлится");
}

console.log(`\n${pass} прошло, ${fail} упало\n`);
if (fail) process.exit(1);
