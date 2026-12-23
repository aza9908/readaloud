import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { buildPlans } from "./billing";
import { isIOSApp } from "./platform";
import { SUBSCRIPTION_COPY } from "./subscriptionCopy";
import type { Language } from "./types";
import type { CustomPaywallData, PurchaseOutcome, SubscriptionStatus } from "./purchases";

export const MONTHLY_PRODUCT = "bookser_pro_monthly";
type Approval = () => boolean;
type Offer = { productId: string; price: string; currency: string; priceMicros: number };
type State = {
  active?: boolean; productId?: string; expiresAt?: number; willRenew?: boolean;
  billingIssue?: boolean; cancelled?: boolean;
};
type Bridge = {
  status(): Promise<State>;
  offer(): Promise<Offer>;
  purchase(item: { productId: string; price: string }): Promise<State>;
  restore(): Promise<State>;
  manage(): Promise<void>;
  addListener(event: "changed", callback: () => void): Promise<PluginListenerHandle>;
};
export type EducationOffer = { productId: string; price: string; currency: string; amount: string };
type EducationResult = { transactionId?: string; productId?: string; empty?: boolean; cancelled?: boolean };
type EducationBridge = {
  educationEnvironment(): Promise<{ environment: "Production" } | { environment: "Sandbox"; proof: string }>;
  educationOffers(input: { account: string }): Promise<{ offers: EducationOffer[] }>;
  buyEducation(input: { account: string; productId: string; price: string }): Promise<EducationResult>;
  restoreEducation(input: { account: string; sync: boolean }): Promise<EducationResult>;
  confirmEducation(input: { account: string; transactionId: string }): Promise<void>;
};
const store = registerPlugin<Bridge & EducationBridge>("BookserSubscriptions");
export const educationStore: EducationBridge = store;
export const billingEnabled = isIOSApp && import.meta.env.VITE_IOS_BILLING_ENABLED === "1";
export const subscriptionsLaunched = billingEnabled;

const ensureIOS = (uid: string) => {
  if (!uid || !billingEnabled) throw new Error("StoreKit unavailable");
};
const statusFrom = (result: State): SubscriptionStatus => {
  const active = result.active === true && result.productId === MONTHLY_PRODUCT &&
    Number.isFinite(result.expiresAt) && (result.expiresAt ?? 0) > 0;
  return {
    active, expiresAt: active ? result.expiresAt! : null, willRenew: result.willRenew === true,
    renewalKnown: typeof result.willRenew === "boolean", isTrial: false,
    billingIssue: result.billingIssue === true, managementUrl: null, everPurchased: active,
  };
};
export async function getSubscriptionStatus(uid: string): Promise<SubscriptionStatus> {
  ensureIOS(uid);
  return statusFrom(await store.status());
}
export async function observeSubscriptionStatus(uid: string, onUpdate: (status: SubscriptionStatus) => void) {
  ensureIOS(uid);
  let stopped = false;
  let generation = 0;
  const refresh = () => {
    const n = ++generation;
    void getSubscriptionStatus(uid).then(s => {
      if (!stopped && generation === n) onUpdate(s);
    }).catch(() => { /* The next foreground event retries the native check. */ });
  };
  const handle = await store.addListener("changed", refresh);
  refresh();
  return () => { stopped = true; void handle.remove().catch(() => undefined); };
}
export async function preferredPaywall(uid: string, _language: Language) {
  ensureIOS(uid);
  return "custom" as const;
}
let last: { uid: string; price: string } | null = null;
let offers = 0;
export async function loadCustomPaywall(uid: string, _language: Language): Promise<CustomPaywallData> {
  ensureIOS(uid);
  const attempt = ++offers;
  last = null;
  const p = await store.offer();
  if (attempt !== offers || p.productId !== MONTHLY_PRODUCT || !p.price?.trim() ||
      !p.currency || !Number.isSafeInteger(p.priceMicros) || p.priceMicros <= 0) {
    throw new Error("Monthly product unavailable");
  }
  const plans = buildPlans([{
    id: p.productId, period: { number: 1, unit: "month" }, formattedPrice: p.price,
    currency: p.currency, priceMicros: p.priceMicros, trial: null,
  }]);
  last = { uid, price: p.price };
  return { plans, defaultPlanId: MONTHLY_PRODUCT, trialEligibleIds: [] };
}
let purchasing = false;
export async function purchasePlan(uid: string, id: string, approved: Approval): Promise<PurchaseOutcome> {
  ensureIOS(uid);
  if (purchasing || !approved()) return { kind: "cancelled" };
  if (id !== MONTHLY_PRODUCT || last?.uid !== uid) throw new Error("Refresh the offer");
  purchasing = true;
  try {
    const result = await store.purchase({ productId: id, price: last.price });
    if (result.cancelled) return { kind: "cancelled" };
    const status = statusFrom(result);
    if (!status.active) throw Object.assign(new Error("Pending verification"), { code: "PENDING" });
    return { kind: "purchased", status };
  } finally { purchasing = false; }
}
export async function restorePurchases(uid: string, approved: Approval) {
  ensureIOS(uid);
  if (purchasing || !approved()) return null;
  return statusFrom(await store.restore());
}
export async function openManageSubscription(uid: string, _language: Language, approved: Approval) {
  ensureIOS(uid);
  if (!approved()) return;
  try { await store.manage(); }
  catch {
    if (approved()) window.open("https://apps.apple.com/account/subscriptions", "_blank", "noopener,noreferrer");
  }
}
// Only the family plan is shown on the localized parent screen. From
// an unlocked dashboard the native sheet only manages an existing subscription.
export async function presentNativePaywall(uid: string, language: Language, approved: Approval) {
  await openManageSubscription(uid, language, approved);
  return "cancelled" as const;
}
export function billingMessage(error: unknown, language: Language, fallback: string) {
  const code = (error as { code?: string } | null)?.code;
  if (code === "PENDING") return SUBSCRIPTION_COPY[language].approval;
  if (code === "UNAVAILABLE") return SUBSCRIPTION_COPY[language].loadFailed;
  return fallback;
}
