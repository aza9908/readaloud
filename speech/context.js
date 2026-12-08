// First word of a window: GigaAM emits the word-boundary token "▁" only between two words, and the
// sherpa-onnx hotword graph only matches phrases that start with "▁", so the first word of a
// window is never biased towards the page. Prepending a short piece of speech (the end of the
// last word this reading session heard, or a fixed spoken word) makes the first real word follow
// a boundary. The prepended words are then removed from the answer by their timestamps and the
// remaining timestamps are shifted back, so the client sees the window it sent.
//
// The session tail lives only in memory, next to the reading window the server already holds for
// the session, and is dropped with it. Nothing here is written to disk or logged.
const SAMPLE_RATE = 16000;
// Silence between the context and the window (the same gap the client puts after a previous word).
const GAP_SECONDS = 0.16;
// A context word emitted late (RNN-T emits a token a little after its sound) still belongs to the
// context when its first piece comes within this margin after the join.
const LATE_EMISSION = 0.08;
// Session tail: at most this much speech, and only while it is recent. 0.45 s credits almost as
// many first words as 0.9 s and costs +28 % decode time on a 2 s window instead of +50 %.
const TAIL_SECONDS = 0.45;
const TAIL_TTL_MS = 30000;

/** [context, gap, window] and where the window starts in it (seconds). */
function prependContext(samples, context, gapSeconds = GAP_SECONDS) {
  if (!context?.length) return { samples, offset: 0 };
  const gap = Math.round(gapSeconds * SAMPLE_RATE);
  const joined = new Float32Array(context.length + gap + samples.length);
  joined.set(context, 0);
  joined.set(samples, context.length + gap);
  return { samples: joined, offset: (context.length + gap) / SAMPLE_RATE };
}

/** Words of a timed transcript: tokens that are only whitespace separate words, a leading space starts one. */
function timedWords(tokens, timestamps) {
  const words = [];
  let current;
  tokens.forEach((token, i) => {
    const piece = String(token);
    if (!piece.trim()) { current = undefined; return; }
    if (!current || /^\s/u.test(piece)) { current = { first: i, last: i, start: timestamps[i] }; words.push(current); }
    else current.last = i;
  });
  return words;
}

/**
 * Removes the words heard in the prepended context and shifts the timestamps back by `offset`.
 * A word belongs to the context when its first piece was emitted before the join (plus a small
 * margin for late emission). The answer keeps the shape sherpa-onnx gives: tokens, timestamps, text.
 */
function stripContext(result, offset, margin = LATE_EMISSION) {
  if (!offset) return result;
  const tokens = result.tokens ?? [];
  const timestamps = result.timestamps ?? [];
  const keepFrom = timedWords(tokens, timestamps).find(word => word.start >= offset + Math.min(margin, offset))?.first ?? tokens.length;
  const kept = tokens.slice(keepFrom);
  const times = timestamps.slice(keepFrom).map(time => Math.max(0, +(time - offset).toFixed(3)));
  const stripped = { ...result, text: kept.join("").replace(/\s+/gu, " ").trim(), tokens: kept, timestamps: times };
  if (Array.isArray(result.ys_log_probs) && result.ys_log_probs.length === tokens.length) stripped.ys_log_probs = result.ys_log_probs.slice(keepFrom);
  return stripped;
}

/** The voiced part of a stretch of audio: leading and trailing quiet (below a share of the peak) removed. */
function voiced(samples) {
  const frame = SAMPLE_RATE / 50;
  const energies = [];
  for (let at = 0; at + frame <= samples.length; at += frame) {
    let sum = 0;
    for (let i = at; i < at + frame; i++) sum += samples[i] * samples[i];
    energies.push(sum / frame);
  }
  const peak = Math.max(0, ...energies);
  if (peak < 1e-6) return undefined;
  const loud = energies.map(energy => energy >= peak * 0.02);
  const first = loud.indexOf(true), last = loud.lastIndexOf(true);
  if (first < 0) return undefined;
  return samples.slice(first * frame, (last + 1) * frame);
}

/**
 * The end of the last word heard in a window, as context for the session's next window: from a
 * little before the last word's first piece, at most TAIL_SECONDS of voiced audio.
 */
function sessionTail(samples, result) {
  const words = timedWords(result?.tokens ?? [], result?.timestamps ?? []);
  const last = words.at(-1);
  if (!last || !Number.isFinite(last.start)) return undefined;
  const from = Math.max(0, Math.round((last.start - 0.12) * SAMPLE_RATE));
  const to = Math.min(samples.length, from + Math.round((TAIL_SECONDS + 0.4) * SAMPLE_RATE));
  const speech = voiced(samples.subarray(from, to));
  if (!speech || speech.length < SAMPLE_RATE * 0.15) return undefined;
  return speech.slice(Math.max(0, speech.length - Math.round(TAIL_SECONDS * SAMPLE_RATE)));
}

/**
 * Per-session memory of the last word heard: kept briefly, in memory only. The context for an
 * utterance is frozen when it begins, so the later, longer windows of the same utterance never
 * get a copy of their own words in front.
 */
class SessionContext {
  constructor(now = () => Date.now()) { this.now = now; }
  /** A new utterance starts (the app sent a fresh window): its context is the last word heard before it. */
  begin() {
    this.current = this.tail && this.now() - this.at <= TAIL_TTL_MS ? this.tail : undefined;
  }
  remember(samples, result) {
    const tail = sessionTail(samples, result);
    if (tail) { this.tail = tail; this.at = this.now(); }
  }
  recent() { return this.current; }
}

module.exports = { prependContext, stripContext, timedWords, sessionTail, SessionContext, GAP_SECONDS, SAMPLE_RATE };
