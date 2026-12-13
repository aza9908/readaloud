import { RequestError } from "./store.mjs";

/**
 * Anonymous telemetry of the hands-free talk with Shyraq: how each turn ended and how long its
 * parts took. It exists to tell "Shyraq does not react" apart: no sound from the microphone,
 * the speech server failing or timing out, an empty transcript, or the chat route failing.
 *
 * Only an outcome, a language, a few durations, an error code and two context flags arrive. No
 * audio, no text, no uid: the route does not even need a session (a missing session is itself
 * one of the causes it has to see), and nothing is stored, only a summary line is printed every
 * `every` events.
 */
export const TALK_CAUSES = ["ok", "empty", "no-input", "denied", "transcribe-failed", "transcribe-timeout", "chat-failed", "chat-timeout"];
const CODES = ["busy", "unavailable", "unauthenticated", "resource-exhausted", "timeout", "network", "chat-unavailable", "chat-limit", "chat-credits", "chat-capacity", "chat-model", "chat-access",
  "permission-denied", "invalid-argument", "no-server", "other"];
const LANGUAGES = ["ru", "kk", "en"];
const DURATIONS = ["listenMs", "speechMs", "transcribeMs", "chatMs", "turnaroundMs"];
const MAX_MS = 120000;

/** The event as kept: unknown fields dropped, durations clamped, anything malformed refused. */
export function talkEvent(body, signedIn) {
  if (!body || typeof body !== "object" || !TALK_CAUSES.includes(body.cause) || !LANGUAGES.includes(body.language)) {
    throw new RequestError(400, "invalid-argument");
  }
  const event = { cause: body.cause, language: body.language, signedIn: !!signedIn };
  for (const name of DURATIONS) {
    const value = body[name];
    if (value === undefined || value === null) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new RequestError(400, "invalid-argument");
    event[name] = Math.min(MAX_MS, Math.round(value));
  }
  if (body.code !== undefined) event.code = CODES.includes(body.code) ? body.code : "other";
  if (body.historyTurns !== undefined) event.historyTurns = Math.max(0, Math.min(12, Math.round(Number(body.historyTurns) || 0)));
  if (body.hasPage !== undefined) event.hasPage = body.hasPage === true;
  return event;
}

function median(values) {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

const seconds = ms => ms === undefined ? "-" : (ms / 1000).toFixed(1) + "s";

/** One line for the journal: counts by cause, language and error code, median durations. */
export function summarizeTalk(events) {
  const count = (pick) => {
    const totals = new Map();
    for (const event of events) { const key = pick(event); if (key !== undefined) totals.set(key, (totals.get(key) ?? 0) + 1); }
    return [...totals].sort((a, b) => b[1] - a[1]).map(([key, n]) => `${key} ${n}`).join(", ") || "-";
  };
  const times = DURATIONS.map(name => `${name.replace(/Ms$/u, "")} ${seconds(median(events.map(e => e[name]).filter(v => v !== undefined)))}`).join(", ");
  const unsigned = events.filter(event => !event.signedIn).length;
  const withHistory = events.filter(event => event.historyTurns > 0).length;
  const withPage = events.filter(event => event.hasPage).length;
  return `Shyraq talk: ${events.length} turns; causes: ${count(e => e.cause)}; languages: ${count(e => e.language)}; ` +
    `codes: ${count(e => e.code)}; median ${times}; no session ${unsigned}; with history ${withHistory}; with page ${withPage}`;
}

/**
 * The route handler. `every` events make one summary line; at most `perMinute` events a minute
 * are counted, so a flood cannot fill the journal.
 */
export function talkTelemetry({ every = 50, perMinute = 600, log = line => console.log(line), now = () => Date.now() } = {}) {
  let batch = [];
  let minute = 0;
  let inMinute = 0;
  return (body, signedIn) => {
    const event = talkEvent(body, signedIn);
    const current = Math.floor(now() / 60000);
    if (current !== minute) { minute = current; inMinute = 0; }
    if (++inMinute > perMinute) return { ok: true };
    batch.push(event);
    if (batch.length >= every) {
      log(summarizeTalk(batch));
      batch = [];
    }
    return { ok: true };
  };
}
