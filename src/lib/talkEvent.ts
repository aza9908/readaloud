// Keep this schema in sync with server/talkTelemetry.mjs. Never spread a report into the request.
const causes = ["ok", "empty", "no-input", "denied", "transcribe-failed", "transcribe-timeout", "chat-failed", "chat-timeout"] as const;
const languages = ["ru", "kk", "en"] as const;
const codes = new Set(["busy", "unavailable", "unauthenticated", "resource-exhausted", "timeout", "network",
  "chat-unavailable", "chat-limit", "chat-credits", "chat-capacity", "chat-model", "chat-access",
  "permission-denied", "invalid-argument", "no-server", "other"]);
const times = ["listenMs", "speechMs", "transcribeMs", "chatMs", "turnaroundMs"] as const;

export type TalkCause = typeof causes[number];
export interface TalkReport extends Partial<Record<typeof times[number], number>> {
  cause: TalkCause;
  language: typeof languages[number];
  code?: string;
  historyTurns?: number;
  hasPage?: boolean;
}

export function safeTalkReport(input: TalkReport): TalkReport | null {
  if (!input || typeof input !== "object") return null;
  const {cause, language, code, historyTurns, hasPage} = input;
  if (!causes.includes(cause) || !languages.includes(language)) return null;
  const body: TalkReport = {cause, language};
  for (const key of times) {
    const value = input[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0)
      body[key] = Math.min(120000, Math.round(value));
  }
  if (code !== undefined) body.code = codes.has(code) ? code : "other";
  if (typeof historyTurns === "number" && Number.isFinite(historyTurns))
    body.historyTurns = Math.min(12, Math.max(0, Math.round(historyTurns)));
  if (typeof hasPage === "boolean") body.hasPage = hasPage;
  return body;
}
