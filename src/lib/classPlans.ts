import { educationStore, type EducationOffer } from "./appleMonthly";
import { localRequest } from "./localData";
import { isIOSApp } from "./platform";

export const EDUCATION = [
  { id: "bookser_class_monthly", plan: "class", kzt: 19990, classes: 1 },
  { id: "bookser_school_monthly", plan: "school", kzt: 149990, classes: 10 },
] as const;
type Grant = { plan: "class" | "school"; expiresAt: number; maxClasses: number };
type Setup = { account: string; grant: Grant | null };
export type Plans = Setup & { offers: EducationOffer[] };

export function validOffer(offer: EducationOffer) {
  const item = EDUCATION.find(x => x.id === offer.productId);
  return !!item && !!offer.price && /^[A-Z]{3}$/.test(offer.currency) &&
    Number.isFinite(Number(offer.amount)) && Number(offer.amount) > 0 &&
    (offer.currency !== "KZT" || Number(offer.amount) === item.kzt);
}

async function billing<T>(body: object) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 18000);
  try { return await localRequest<T>("classroom/billing", body, controller.signal); }
  finally { window.clearTimeout(timer); }
}

export async function prepareClassPlans(approved: () => boolean): Promise<Plans> {
  if (!isIOSApp || import.meta.env.VITE_IOS_STOREKIT_MONTHLY !== "1" || !approved()) throw Error("Unavailable");
  const setup = await billing<Setup>({ action: "prepare" });
  if (!approved() || !setup.account) throw Error("Unavailable");
  const { offers } = await educationStore.educationOffers({ account: setup.account });
  return { ...setup, offers: offers.filter(validOffer) };
}

// An Apple purchase is not an authorization to open a class on its own.
// Never finish the transaction or mark the teacher active before server verification.
export async function activateClassPlan(setup: Plans, selection: EducationOffer | "restore" | "resume", approved: () => boolean) {
  if (!approved()) return "cancelled";
  const account = setup.account;
  if (typeof selection !== "string" && (!setup.offers.includes(selection) || !validOffer(selection))) throw Error("Invalid plan");
  const result = typeof selection === "string"
    ? await educationStore.restoreEducation({ account, sync: selection === "restore" })
    : await educationStore.buyEducation({ account, productId: selection.productId, price: selection.price });
  if (result.cancelled) return "cancelled";
  if (result.empty) return "empty";
  const transactionId = result.transactionId;
  if (!transactionId || !EDUCATION.some(p => p.id === result.productId)) throw Error("Unverified");
  const { grant } = await billing<{ grant: Grant | null }>({ action: "sync", transactionId });
  if (!grant) return "empty";
  await educationStore.confirmEducation({ account, transactionId });
  return "active";
}
