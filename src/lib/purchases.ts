/**
 * purchases.ts — подписка в iOS-приложении: RevenueCat поверх покупок Apple.
 *
 * Оплата идёт только через App Store: родитель видит системное окно Apple
 * (Face ID / боковая кнопка), деньги принимает Apple, отмена — в настройках
 * iPhone. RevenueCat хранит, кто подписан, и даёт нативный пейвол, который
 * настраивается в его панели (вид, тарифы, A/B-тесты) без выпуска приложения.
 *
 * Идентификатор покупателя в RevenueCat — Firebase uid, поэтому вебхук на
 * сервере (functions-billing) знает, чью запись entitlements/{uid} обновлять.
 *
 * Логика «что показать и пускать ли» — в billing.ts (чистая, с тестами).
 * В браузере и без VITE_REVENUECAT_IOS_API_KEY модуль выключен
 * (billingEnabled = false), и приложение работает как до подписки.
 */

import type { CustomerInfo, PurchasesOffering, PurchasesPackage } from "@revenuecat/purchases-capacitor";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app } from "./firebase";
import { isIOSApp } from "./platform";
import {
  buildPlans, choosePaywall, isTrialEligible, pickDefaultPlan, planInputFromStoreProduct,
  type Plan,
} from "./billing";

const API_KEY = (import.meta.env.VITE_REVENUECAT_IOS_API_KEY ?? "").trim();

/** Идентификатор права доступа в RevenueCat. Должен совпадать с сервером. */
export const ENTITLEMENT_ID = (import.meta.env.VITE_REVENUECAT_ENTITLEMENT ?? "").trim() || "bookser_pro";

/** Подписка — только в iOS-приложении и только при заданном ключе RevenueCat. */
export const billingEnabled = isIOSApp && API_KEY.length > 0;

/** Куда вести, если нативный экран управления подпиской не открылся. */
const APPLE_SUBSCRIPTIONS_URL = "https://apps.apple.com/account/subscriptions";

type Rc = typeof import("@revenuecat/purchases-capacitor");
let rcPromise: Promise<Rc> | null = null;
// Плагины грузим только в приложении: в веб-сборке они не нужны вовсе.
const loadRc = () => (rcPromise ??= import("@revenuecat/purchases-capacitor"));
const loadUi = () => import("@revenuecat/purchases-capacitor-ui");

/**
 * Плагин отдаём ТОЛЬКО внутри объекта: { Purchases }. Плагин Capacitor — это
 * Proxy, который на любое свойство, включая `then`, возвращает вызов нативного
 * метода. Поэтому сам плагин выглядит как промис: `return Purchases` из
 * async-функции заставляет JS «дождаться» его — вызвать несуществующий
 * нативный метод `then`, — и await висит вечно. Именно так приложение
 * зависало на заставке, пока проверялась подписка.
 */
type Ready = { Purchases: Rc["Purchases"] };
let current: { uid: string; ready: Promise<Ready> } | null = null;

/**
 * RevenueCat конфигурируется один раз; при смене аккаунта — logIn. Вызовы
 * выстраиваются в очередь, иначе два быстрых вызова сконфигурировали бы SDK
 * дважды.
 */
function purchasesFor(uid: string): Promise<Ready> {
  if (current?.uid === uid) return current.ready;
  const previous = current?.ready;
  const ready = (async (): Promise<Ready> => {
    await previous?.catch(() => undefined);
    const { Purchases } = await loadRc();
    const { isConfigured } = await Purchases.isConfigured();
    if (!isConfigured) {
      await Purchases.configure({ apiKey: API_KEY, appUserID: uid });
    } else {
      const { appUserID } = await Purchases.getAppUserID();
      if (appUserID !== uid) await Purchases.logIn({ appUserID: uid });
    }
    return { Purchases };
  })();
  current = { uid, ready };
  // Сбой (нет сети) не должен застрять навсегда — следующий вызов попробует снова.
  ready.catch(() => {
    if (current?.ready === ready) current = null;
  });
  return ready;
}

export class BillingError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "BillingError";
  }
}

// ───────────────────────── Статус подписки ─────────────────────────

export interface SubscriptionStatus {
  active: boolean;
  /** Когда закончится оплаченный (или пробный) период, мс; null — бессрочно. */
  expiresAt: number | null;
  willRenew: boolean;
  isTrial: boolean;
  /** Карта не прошла, Apple ещё пытается списать. */
  billingIssue: boolean;
  /** Страница управления подпиской (у App Store — настройки Apple ID). */
  managementUrl: string | null;
  /** Покупал ли когда-нибудь: второй бесплатный период не обещаем. */
  everPurchased: boolean;
}

function statusFrom(info: CustomerInfo): SubscriptionStatus {
  const ent = info.entitlements.active[ENTITLEMENT_ID];
  return {
    active: Boolean(ent?.isActive),
    expiresAt: ent?.expirationDateMillis ?? null,
    willRenew: ent?.willRenew ?? false,
    isTrial: ent?.periodType?.toUpperCase() === "TRIAL",
    billingIssue: Boolean(ent?.billingIssueDetectedAtMillis),
    managementUrl: info.managementURL,
    everPurchased:
      info.allPurchasedProductIdentifiers.length > 0 ||
      Object.keys(info.entitlements.all).length > 0,
  };
}

export async function getSubscriptionStatus(uid: string): Promise<SubscriptionStatus> {
  const { Purchases } = await purchasesFor(uid);
  const { customerInfo } = await Purchases.getCustomerInfo();
  return statusFrom(customerInfo);
}

/** SDK events include renewals, restored purchases and Customer Center changes. */
export async function observeSubscriptionStatus(
  uid: string,
  onUpdate: (status: SubscriptionStatus) => void,
): Promise<() => void> {
  const { Purchases } = await purchasesFor(uid);
  let disposed = false;
  const listenerId = await Purchases.addCustomerInfoUpdateListener((info) => {
    if (!disposed && current?.uid === uid) onUpdate(statusFrom(info));
  });
  return () => {
    disposed = true;
    void Purchases.removeCustomerInfoUpdateListener({ listenerToRemove: listenerId }).catch(() => undefined);
  };
}

// ───────────────────────── Предложение ─────────────────────────

let currentOffering: PurchasesOffering | null = null;
let packagesById = new Map<string, PurchasesPackage>();

/**
 * Текущее предложение (offering). Какое оно, решает RevenueCat: в эксперименте
 * разные пользователи получают разные — отсюда A/B-тест «месяц против года».
 */
async function loadOffering(uid: string): Promise<PurchasesOffering> {
  const { Purchases } = await purchasesFor(uid);
  const offerings = await Purchases.getOfferings();
  const offering = offerings.current;
  if (!offering || offering.availablePackages.length === 0) {
    console.error("RevenueCat: нет текущего offering с пакетами — проверьте панель RevenueCat");
    throw new BillingError("Оплата временно недоступна. Попробуйте позже.");
  }
  currentOffering = offering;
  packagesById = new Map(offering.availablePackages.map((p) => [p.identifier, p]));
  return offering;
}

/** Какой пейвол открыть: нативный RevenueCat или наш (переключатель в метаданных offering). */
export async function preferredPaywall(uid: string): Promise<"native" | "custom"> {
  const offering = await loadOffering(uid);
  return choosePaywall(offering.metadata, false);
}

// ───────────────────────── Нативный пейвол ─────────────────────────

export type PaywallOutcome = "purchased" | "restored" | "cancelled" | "failed";

/**
 * Нативный пейвол RevenueCat на весь экран. Крестик оставляем: закрыть его
 * можно только обратно на наш экран подписки, в приложение без подписки
 * не попасть. "failed" — пейвол не открылся, показываем свой экран.
 */
export async function presentNativePaywall(uid: string): Promise<PaywallOutcome> {
  try {
    await purchasesFor(uid);
    const offering = currentOffering ?? (await loadOffering(uid));
    const { RevenueCatUI, PaywallPresentationConfiguration, PAYWALL_RESULT } = await loadUi();
    const { result } = await RevenueCatUI.presentPaywall({
      offering,
      displayCloseButton: true,
      presentationConfiguration: PaywallPresentationConfiguration.FULL_SCREEN,
    });
    switch (result) {
      case PAYWALL_RESULT.PURCHASED:
        void syncServerRecord();
        return "purchased";
      case PAYWALL_RESULT.RESTORED:
        void syncServerRecord();
        return "restored";
      case PAYWALL_RESULT.CANCELLED:
        return "cancelled";
      default:
        // NOT_PRESENTED / ERROR — пейвол не показан (например, не настроен в панели).
        return "failed";
    }
  } catch (e) {
    console.error("RevenueCat paywall", e);
    return "failed";
  }
}

// ───────────────────────── Наш (запасной) пейвол ─────────────────────────

export interface CustomPaywallData {
  plans: Plan[];
  defaultPlanId: string | null;
  /** Пакеты, для которых бесплатный пробный период пользователю положен. */
  trialEligibleIds: string[];
}

export async function loadCustomPaywall(uid: string): Promise<CustomPaywallData> {
  const { Purchases } = await purchasesFor(uid);
  const offering = await loadOffering(uid);
  const { customerInfo } = await Purchases.getCustomerInfo();
  const everPurchased = statusFrom(customerInfo).everPurchased;

  // Право на пробный период решает Apple (одно на группу подписок).
  const withIntro = offering.availablePackages.filter((p) => p.product.introPrice);
  let eligibility: Record<string, { status: number }> = {};
  if (withIntro.length > 0) {
    try {
      eligibility = await Purchases.checkTrialOrIntroductoryPriceEligibility({
        productIdentifiers: withIntro.map((p) => p.product.identifier),
      });
    } catch {
      /* не узнали — решит история покупок */
    }
  }

  const plans = buildPlans(
    offering.availablePackages.map((p) => planInputFromStoreProduct(p.identifier, p.product)),
  );
  const preferred = offering.metadata?.default_package;
  return {
    plans,
    defaultPlanId: pickDefaultPlan(plans, typeof preferred === "string" ? preferred : null)?.id ?? null,
    trialEligibleIds: offering.availablePackages
      .filter((p) => isTrialEligible(eligibility[p.product.identifier]?.status, everPurchased))
      .map((p) => p.identifier),
  };
}

export type PurchaseOutcome =
  | { kind: "purchased"; status: SubscriptionStatus }
  | { kind: "cancelled" };

/** Ошибка плагина: code — номер ошибки RevenueCat строкой, data — подробности. */
interface PluginError {
  code?: string;
  message?: string;
  userCancelled?: boolean;
  data?: { userCancelled?: boolean; readableErrorCode?: string };
}

function messageFor(code: string | undefined): string {
  switch (code) {
    case "10": // NETWORK_ERROR
    case "35": // OFFLINE_CONNECTION_ERROR
      return "Нет связи с App Store. Проверьте интернет и попробуйте снова.";
    case "20": // PAYMENT_PENDING_ERROR
      return "Покупка ждёт подтверждения (например, «Попросить купить»). Доступ откроется, как только её одобрят.";
    case "3": // PURCHASE_NOT_ALLOWED_ERROR
      return "Покупки на этом устройстве запрещены (Экранное время → Ограничения).";
    case "5": // PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR
      return "Этот тариф сейчас недоступен. Выберите другой.";
    default:
      return "Не удалось оформить подписку. Попробуйте ещё раз.";
  }
}

/** Покупка из нашего экрана: то же системное окно оплаты Apple. */
export async function purchasePlan(uid: string, planId: string): Promise<PurchaseOutcome> {
  const pkg = packagesById.get(planId);
  if (!pkg) throw new BillingError("Тарифы обновились. Закройте экран и попробуйте ещё раз.");
  const { Purchases } = await purchasesFor(uid);
  try {
    const { customerInfo } = await Purchases.purchasePackage({ aPackage: pkg });
    void syncServerRecord();
    return { kind: "purchased", status: statusFrom(customerInfo) };
  } catch (e) {
    const err = e as PluginError;
    if (err.code === "1" || err.userCancelled || err.data?.userCancelled) return { kind: "cancelled" };
    // Уже подписан (например, на другом устройстве с тем же Apple ID) — это успех.
    if (err.code === "6") return { kind: "purchased", status: await getSubscriptionStatus(uid) };
    console.error("RevenueCat purchase", err.code, err.data?.readableErrorCode, err.message);
    throw new BillingError(messageFor(err.code), e);
  }
}

// ───────────────────────── Восстановление и управление ─────────────────────────

/**
 * «Восстановить покупки» — обязательная кнопка для App Review. Подписка живёт
 * на Apple ID, поэтому после переустановки приложения она возвращается так.
 */
export async function restorePurchases(uid: string): Promise<SubscriptionStatus> {
  const { Purchases } = await purchasesFor(uid);
  try {
    const { customerInfo } = await Purchases.restorePurchases();
    void syncServerRecord();
    return statusFrom(customerInfo);
  } catch (e) {
    const err = e as PluginError;
    console.error("RevenueCat restore", err.code, err.message);
    throw new BillingError(messageFor(err.code), e);
  }
}

/** Нативный экран RevenueCat «Управление подпиской»; не открылся — настройки Apple. */
export async function openManageSubscription(uid: string): Promise<void> {
  try {
    await purchasesFor(uid);
    const { RevenueCatUI } = await loadUi();
    await RevenueCatUI.presentCustomerCenter();
  } catch {
    window.open(APPLE_SUBSCRIPTIONS_URL, "_blank");
  }
}

/**
 * Просит сервер сразу обновить entitlements/{uid}, не дожидаясь вебхука.
 * Пока функции не развёрнуты, вызов молча не удаётся — приложение и так
 * знает о подписке из ответа RevenueCat.
 */
export async function syncServerRecord(): Promise<void> {
  try {
    await httpsCallable(getFunctions(app, "europe-west1"), "syncEntitlement")({});
  } catch {
    /* функции не развёрнуты — это нормально */
  }
}
