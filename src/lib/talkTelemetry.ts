/**
 * talkTelemetry.ts — how each turn of the talk with Shyraq ended, sent anonymously to the data
 * server (server/talkTelemetry.mjs prints a summary every 50 turns).
 *
 * Only an outcome, a language, durations, an error code and two context flags: never audio,
 * never text, never who. Fire and forget: telemetry must not slow the talk or fail it.
 */
import { LOCAL_DATA, localRequest } from "./localData";
import { safeTalkReport, type TalkReport } from "./talkEvent";
export type { TalkCause, TalkReport } from "./talkEvent";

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
  const body = safeTalkReport(report);
  if (!body) return;
  void localRequest("talk/telemetry", body, undefined, true).catch(() => undefined);
}
