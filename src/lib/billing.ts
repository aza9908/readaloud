/**
 * billing.ts — чистая логика подписки. SDK магазина сюда не попадает: на вход
 * приходят уже упрощённые тарифы (PlanInput), поэтому модуль покрыт тестами:
 * test/billing.test.mjs. Работа с самим SDK RevenueCat (покупки Apple) —
 * в purchases.ts.
 *
 * Здесь решается:
 *   - пускать ли в приложение (decideAccess) — пейвол жёсткий;
 *   - какие тарифы показать и какой выбрать заранее;
 *   - что написать на кнопке и мелким шрифтом — с пробным периодом и без.
 *
 * Набор тарифов и пробный период НЕ зашиты в код: они приходят из текущего
 * предложения (offering) RevenueCat. Поэтому A/B-тест «месяц против года» или
 * включение пробного периода делается в панели RevenueCat, без релиза.
 */

/** Ключ localStorage с последним подтверждением подписки. */
export const SUBSCRIPTION_CACHE_KEY = "bookser.subscription";

export type PeriodUnit = "day" | "week" | "month" | "year";

export interface Period {
  number: number;
  unit: PeriodUnit;
}

/** Тариф в том виде, к которому приводится ответ любого магазина. */
export interface PlanInput {
  /** Идентификатор пакета в RevenueCat: "$rc_monthly", "$rc_annual" или свой. */
  id: string;
  /** Период продления; null — разовая покупка навсегда. */
  period: Period | null;
  /** Цена за период в микро-единицах валюты (9.99 → 9_990_000). */
  priceMicros: number;
  /** Код валюты ISO 4217 ("KZT", "USD"). */
  currency: string;
  /** Готовая строка цены от магазина. Ей доверяем больше, чем своему форматированию. */
  formattedPrice: string;
  /** Бесплатный пробный период, если он настроен у продукта. */
  trial: Period | null;
}

export interface Plan extends PlanInput {
  /** Цена в пересчёте на месяц, микро-единицы; null для покупки навсегда. */
  monthlyMicros: number | null;
  /** На сколько процентов дешевле самого дорогого в пересчёте на месяц тарифа. */
  savingsPercent: number;
}

// ───────────────────────── Доступ ─────────────────────────

/**
 * open        — платежи не настроены: приложение работает как раньше;
 * checking    — ещё спрашиваем магазин, показывать нечего;
 * subscribed  — подписка есть, пускаем;
 * locked      — подписки нет: пейвол;
 * unreachable — магазин не ответил, а подтверждённой подписки нет: пейвол
 *               с кнопкой «повторить».
 */
export type Access = "open" | "checking" | "subscribed" | "locked" | "unreachable";

export interface AccessInput {
  /** Задан ли ключ RevenueCat. Без него пейвола нет вовсе. */
  billingEnabled: boolean;
  /** Что ответил магазин про текущего пользователя. */
  store: "pending" | "active" | "inactive" | "error";
  /** Запись на сервере (entitlements/{uid}), которую пишет вебхук RevenueCat. */
  serverActive: boolean;
  /** Подписка была подтверждена раньше и по сохранённой дате ещё действует. */
  cachedActive: boolean;
}

/**
 * Жёсткий пейвол, но без запирания платящих. Любой источник, подтвердивший
 * подписку, открывает доступ: магазин, серверная запись или сохранённое
 * подтверждение. Последнее нужно, чтобы подписчик не упирался в пейвол, когда
 * сервер оплаты недоступен, и не ждал проверки при каждом запуске.
 */
export function decideAccess(i: AccessInput): Access {
  if (!i.billingEnabled) return "open";
  if (i.store === "active" || i.serverActive) return "subscribed";
  if (i.store === "pending") return i.cachedActive ? "subscribed" : "checking";
  if (i.store === "error") return i.cachedActive ? "subscribed" : "unreachable";
  return "locked";
}

/** Запись о подписке: серверная (entitlements/{uid}) или сохранённая в браузере. */
export interface EntitlementRecord {
  active: boolean;
  /** Когда доступ закончится, мс; null — бессрочно. */
  expiresAt: number | null;
}

/**
 * Действует ли запись прямо сейчас. Дата окончания важнее флага: если вебхук
 * об истечении потерялся, запись всё равно перестанет действовать сама.
 */
export function isRecordActive(r: EntitlementRecord | null | undefined, now: number): boolean {
  if (!r || r.active !== true) return false;
  return r.expiresAt === null || r.expiresAt > now;
}

// ───────────────────────── Тарифы ─────────────────────────

const DAYS_IN: Record<PeriodUnit, number> = { day: 1, week: 7, month: 365.25 / 12, year: 365.25 };

/** Сколько месяцев в периоде: год — ровно 12, неделя — около 0,23. */
export function monthsIn(p: Period): number {
  return (p.number * DAYS_IN[p.unit]) / DAYS_IN.month;
}

/** Выгода меньше этой не показывается: «−2%» выглядит как уловка. */
export const MIN_SAVINGS_PERCENT = 5;

/**
 * Считает цену в месяц и выгоду каждого тарифа. Порядок НЕ меняем: его задают
 * в панели RevenueCat, и он тоже может быть предметом эксперимента.
 * Выгода округляется вниз, чтобы не обещать больше, чем есть на самом деле.
 */
export function buildPlans(inputs: PlanInput[]): Plan[] {
  const valid = inputs.filter((p) => Number.isFinite(p.priceMicros) && p.priceMicros >= 0);
  const withMonthly = valid.map((p) => ({
    ...p,
    monthlyMicros: p.period ? p.priceMicros / monthsIn(p.period) : null,
  }));
  return withMonthly.map((p) => {
    // Сравниваем только тарифы в одной валюте: рубли с тенге не сравнить.
    const peers = withMonthly.filter((q) => q.currency === p.currency && q.monthlyMicros !== null);
    const baseline = Math.max(0, ...peers.map((q) => q.monthlyMicros as number));
    let savingsPercent = 0;
    if (p.monthlyMicros !== null && baseline > 0 && p.monthlyMicros < baseline) {
      savingsPercent = Math.floor((1 - p.monthlyMicros / baseline) * 100);
      if (savingsPercent < MIN_SAVINGS_PERCENT) savingsPercent = 0;
    }
    return { ...p, savingsPercent };
  });
}

/**
 * Какой тариф выбран, когда пейвол открылся. Явное указание из метаданных
 * предложения RevenueCat (`default_package`) важнее всего — так эксперимент
 * может менять выбор по умолчанию без релиза. Иначе — самый выгодный тариф,
 * иначе — первый.
 */
export function pickDefaultPlan(plans: Plan[], preferredId?: string | null): Plan | null {
  if (plans.length === 0) return null;
  if (preferredId) {
    const preferred = plans.find((p) => p.id === preferredId);
    if (preferred) return preferred;
  }
  const best = plans.reduce((a, b) => (b.savingsPercent > a.savingsPercent ? b : a));
  return best.savingsPercent > 0 ? best : plans[0];
}

// ───────────────────────── Тексты ─────────────────────────

/** Русское множественное число: 1 день, 2 дня, 5 дней, 11 дней, 21 день. */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}

type Forms = [one: string, few: string, many: string];

// Падеж важен (см. инвариант про грамматику): «попробовать неделю», но
// «неделя бесплатно». Формы для чисел от двух совпадают в обоих падежах.
const NOMINATIVE: Record<PeriodUnit, Forms> = {
  day: ["день", "дня", "дней"],
  week: ["неделя", "недели", "недель"],
  month: ["месяц", "месяца", "месяцев"],
  year: ["год", "года", "лет"],
};
const ACCUSATIVE: Record<PeriodUnit, Forms> = {
  ...NOMINATIVE,
  week: ["неделю", "недели", "недель"],
};

function duration(p: Period, forms: Record<PeriodUnit, Forms>): string {
  const [one, few, many] = forms[p.unit];
  if (p.number === 1) return one;
  return `${p.number} ${pluralRu(p.number, one, few, many)}`;
}

/** «неделя», «7 дней», «3 месяца» — именительный падеж. */
export function durationNominative(p: Period): string {
  return duration(p, NOMINATIVE);
}

/** «неделю», «7 дней», «3 месяца» — винительный: «попробовать неделю». */
export function durationAccusative(p: Period): string {
  return duration(p, ACCUSATIVE);
}

const PER_ONE: Record<PeriodUnit, string> = {
  day: "в день",
  week: "в неделю",
  month: "в месяц",
  year: "в год",
};

/** «в месяц», «в год», «за 3 месяца». */
export function perPeriod(p: Period): string {
  return p.number === 1 ? PER_ONE[p.unit] : `за ${durationAccusative(p)}`;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Название тарифа на карточке: «Месяц», «Год», «3 месяца», «Навсегда». */
export function planTitle(plan: PlanInput): string {
  return plan.period ? capitalize(durationNominative(plan.period)) : "Навсегда";
}

/**
 * Сумма из микро-единиц. Нужна только для пересчёта «≈ в месяц»: основную
 * цену показываем строкой магазина. Крупные суммы — без копеек (1 666 ₸),
 * мелкие — с ними (3,33 $).
 */
export function formatMoney(micros: number, currency: string, locale = "ru-RU"): string {
  const amount = micros / 1_000_000;
  const digits = amount >= 100 ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      // «₸», а не «KZT»: в локали ru-RU обычный символ тенге — буквенный код.
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    // Магазин может вернуть символ вместо кода ISO — Intl его не примет.
    return `${amount.toFixed(digits)} ${currency}`;
  }
}

/** Строка «≈ 1 666 ₸ в месяц» — только для тарифов длиннее месяца. */
export function monthlyHint(plan: Plan): string | null {
  if (!plan.period || plan.monthlyMicros === null || monthsIn(plan.period) <= 1) return null;
  return `≈ ${formatMoney(plan.monthlyMicros, plan.currency)} в месяц`;
}

export interface OfferText {
  /** Текст главной кнопки. */
  cta: string;
  /** Метка пробного периода на карточке тарифа; null — пробного периода нет. */
  trialBadge: string | null;
  /** Мелкий шрифт под кнопкой: сколько, как часто и как отменить. */
  terms: string;
}

/**
 * Тексты для выбранного тарифа. Пробный период показываем, только если он
 * настроен у продукта И пользователь ещё имеет на него право — обещать
 * бесплатную неделю тому, с кого на кассе возьмут полную цену, нельзя.
 */
export function describeOffer(plan: Plan, trialEligible: boolean): OfferText {
  if (!plan.period) {
    return {
      cta: "Купить навсегда",
      trialBadge: null,
      terms: `Разовый платёж ${plan.formattedPrice}. Без продлений и новых списаний.`,
    };
  }
  const price = `${plan.formattedPrice} ${perPeriod(plan.period)}`;
  const trial = trialEligible ? plan.trial : null;
  if (trial) {
    return {
      cta: `Попробовать ${durationAccusative(trial)} бесплатно`,
      trialBadge: `${capitalize(durationNominative(trial))} бесплатно`,
      terms:
        `${capitalize(durationNominative(trial))} бесплатно, затем ${price}. ` +
        "Подписка продлевается автоматически. Отмените до конца пробного периода — и оплата не спишется.",
    };
  }
  return {
    cta: "Оформить подписку",
    trialBadge: null,
    terms: `${price}. Подписка продлевается автоматически, отменить можно в любой момент.`,
  };
}

// ───────────────────── Ответ App Store → тариф ─────────────────────

/** "P1M" → месяц, "P1Y" → год, "P7D" → 7 дней. Не разобрали — null. */
export function parseIsoPeriod(iso: string | null | undefined): Period | null {
  const m = /^P(\d+)([DWMY])$/.exec(iso ?? "");
  if (!m) return null;
  const unit = ({ D: "day", W: "week", M: "month", Y: "year" } as const)[m[2] as "D" | "W" | "M" | "Y"];
  return { number: Number(m[1]), unit };
}

/** Ровно те поля товара RevenueCat (PurchasesStoreProduct), что нам нужны. */
export interface StoreProductLike {
  price: number;
  priceString: string;
  currencyCode: string;
  subscriptionPeriod: string | null;
  introPrice: {
    price: number;
    periodUnit: string;
    periodNumberOfUnits: number;
    cycles: number;
  } | null;
}

/**
 * Товар App Store → тариф. Цена у Apple приходит в целых единицах валюты
 * (2990 — это 2 990 ₸), а не в микро-единицах. Бесплатный пробный период —
 * это вводное предложение с ценой 0; платное вводное предложение пробным
 * не считаем и бесплатным не называем.
 */
export function planInputFromStoreProduct(packageId: string, p: StoreProductLike): PlanInput {
  const intro = p.introPrice;
  const unit = intro?.periodUnit?.toLowerCase();
  const isFreeTrial =
    intro !== null && intro.price === 0 &&
    (unit === "day" || unit === "week" || unit === "month" || unit === "year");
  return {
    id: packageId,
    period: parseIsoPeriod(p.subscriptionPeriod),
    priceMicros: Math.round(p.price * 1_000_000),
    currency: p.currencyCode,
    formattedPrice: p.priceString,
    trial: isFreeTrial
      ? { number: intro.periodNumberOfUnits * Math.max(1, intro.cycles), unit: unit as PeriodUnit }
      : null,
  };
}

/**
 * Положен ли пробный период. Ответ StoreKit: 2 — да, 1 — нет, 3 — у товара
 * его нет, 0 — неизвестно. При «неизвестно» решаем по истории покупок: кто
 * уже платил, тому бесплатный период не обещаем.
 */
export function isTrialEligible(storeStatus: number | undefined, everPurchased: boolean): boolean {
  if (storeStatus === 2) return true;
  if (storeStatus === 0 || storeStatus === undefined) return !everPurchased;
  return false;
}

/**
 * Какой пейвол показать. Основной — нативный пейвол RevenueCat (его вид и
 * эксперименты настраиваются в панели RevenueCat). Наш экран — запасной:
 * если нативный не открылся, или в метаданных предложения стоит
 * `"paywall": "custom"` — так переключение делается из панели, без релиза.
 */
export function choosePaywall(
  metadata: Record<string, unknown> | null | undefined,
  nativeFailed: boolean,
): "native" | "custom" {
  if (nativeFailed) return "custom";
  return metadata?.paywall === "custom" ? "custom" : "native";
}
