import { saveSessionKey, sessionKey } from "./appSession";
import { bookserOrigin, oldBookserHost } from "./appAddress";
import { isIOSApp, isNativeApp, serverOrigin } from "./platform";
import { reviewPermits, reviewSession } from "./reviewSession";

export const LOCAL_DATA = import.meta.env.VITE_BOOKSER_LOCAL_DATA === "1";
export const LEGACY_HOST = typeof window !== "undefined" && window.location.hostname === oldBookserHost;

export class LocalDataError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

// This is a routing decision, never a grant. Only Apple's sandbox verifier
// may accept a test purchase, and only in the separate classroom database.
async function classroomTarget(route: string, data: unknown) {
  const { educationStore } = await import("./appleMonthly");
  const app = await educationStore.educationEnvironment();
  if (app.environment === "Production") return { route, data };
  if (app.environment !== "Sandbox" || !app.proof) throw new LocalDataError(403, "unverified-app");
  return {
    route: route === "classroom" ? "classroom/sandbox" : "classroom/sandbox/billing",
    data: { proof: app.proof, request: data },
  };
}

export async function localRequest<T>(route: string, data?: unknown, signal?: AbortSignal, keepalive = false): Promise<T> {
  const review = reviewSession();
  const key = await sessionKey();
  if (!reviewPermits(isIOSApp, route, review, data)) throw new LocalDataError(403, "review-required");
  const target = isIOSApp && (route === "classroom" || route === "classroom/billing")
    ? await classroomTarget(route, data) : { route, data };
  if (!reviewPermits(isIOSApp, route, review, data)) throw new LocalDataError(403, "review-required");
  const response = await fetch(serverOrigin + "/api/bookser/" + target.route, {
    credentials: isNativeApp ? "omit" : "same-origin", cache: "no-store", redirect: "error", signal, keepalive,
    headers: { ...(key && { Authorization: "Bearer " + key }), ...(data !== undefined && { "Content-Type": "application/json" }) },
    ...(data !== undefined && { method: "POST", body: JSON.stringify(target.data) }),
  });
  const result = await response.json().catch(() => null);
  // Discard replies delivered after the tester left or switched families.
  if (!reviewPermits(isIOSApp, route, review, data)) throw new LocalDataError(403, "review-required");
  if (!response.ok || result === null) throw new LocalDataError(response.status, result?.code ?? "unavailable");
  if (typeof result.token === "string") {
    if (result.token !== key) await saveSessionKey(result.token);
    delete result.token;
  }
  return result as T;
}

export async function issueTransfer(token: string, challenge: string) {
  const response = await fetch(bookserOrigin + "/api/bookser/transfer/issue", {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ challenge }),
  });
  if (!response.ok) throw new LocalDataError(response.status, "transfer-failed");
  return (await response.json()) as { ticket: string };
}
