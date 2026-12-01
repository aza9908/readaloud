import { bookserOrigin, oldBookserHost } from "./appAddress";

export const LOCAL_DATA = import.meta.env.VITE_BOOKSER_LOCAL_DATA === "1";
export const LEGACY_HOST = typeof window !== "undefined" && window.location.hostname === oldBookserHost;

export class LocalDataError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

export async function localRequest<T>(route: string, data?: unknown, signal?: AbortSignal, keepalive = false): Promise<T> {
  const response = await fetch("/api/bookser/" + route, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal, keepalive,
    ...(data !== undefined && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) throw new LocalDataError(response.status, result?.code ?? "unavailable");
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
