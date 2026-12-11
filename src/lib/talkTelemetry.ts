/**
 * talkTelemetry.ts — how each turn of the talk with Shyraq ended, sent anonymously to the data
 * server (server/talkTelemetry.mjs prints a summary every 50 turns).
 *
 * Only an outcome, a language, durations, an error code and two context flags: never audio,
 * never text, never who. Fire and forget: telemetry must not slow the talk or fail it.
 */
import { LOCAL_DATA, localRequest } from "./localData";
import type { Language } from "./types";

export type TalkCause = "ok" | "empty" | "no-input" | "denied" | "transcribe-failed" | "transcribe-timeout" | "chat-failed" | "chat-timeout";

export interface TalkReport {
  cause: TalkCause;
  language: Language;
  listenMs?: number;
  speechMs?: number;
  transcribeMs?: number;
  chatMs?: number;
  turnaroundMs?: number;
  code?: string;
  historyTurns?: number;
  hasPage?: boolean;
}

/** The error code of a failed request, as one of the server's known words. */
export function failureCode(error: unknown, timedOut: boolean): string {
  if (timedOut) return "timeout";
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && code) return code;
  if (error instanceof TypeError) return "network";
  return "other";
}

export function reportTalkTurn(report: TalkReport): void {
  if (!LOCAL_DATA) return;
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(report)) if (value !== undefined) body[key] = typeof value === "number" ? Math.round(value) : value;
  void localRequest("talk/telemetry", body, undefined, true).catch(() => undefined);
}
