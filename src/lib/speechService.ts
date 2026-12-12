import { bookserOrigin } from "./appAddress";
import { sessionKey } from "./appSession";
import { auth } from "./firebase";
import { LOCAL_DATA } from "./localData";
import { isNativeApp } from "./platform";
import type { Language } from "./types";
import type { RecordedSegment } from "./recordSegment";
import { dropProfanity } from "../../server/profanity.mjs";

export const SPEECH_SERVICE_ENABLED = import.meta.env.VITE_KAZAKH_ASR === "1";
export const PHRASE_SECONDS = 8;
export type PronunciationResult = { status: "matched" | "practice" | "unclear"; focus: string };
export interface TimedTranscript {
  text: string; tokens: string[]; timestamps: number[];
  /** The server streams this language (native GigaAM streaming): seconds of audio per stream look. */
  stream?: number;
}

export function narrationChunks(text: string): string[] {
  const limit = 420;
  const parts: string[] = [];
  let remaining = text.replace(/\s+/gu, " ").trim();
  while (remaining.length > limit) {
    const window = remaining.slice(0, limit + 1);
    const sentences = [...window.matchAll(/[.!?…][»”"]? /gu)];
    const sentence = sentences[sentences.length - 1];
    const sentenceEnd = sentence ? sentence.index + sentence[0].length : 0;
    const wordEnd = window.lastIndexOf(" ");
    const end = sentenceEnd >= limit * .42 ? sentenceEnd : wordEnd > 0 ? wordEnd : limit;
    parts.push(remaining.slice(0, end).trim());
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

async function postSpeech(route: "transcribe" | "pronunciation" | "reading" | "speak" | "stream", data: object, signal: AbortSignal) {
  const token = LOCAL_DATA ? await sessionKey() : await auth.currentUser?.getIdToken();
  if (!LOCAL_DATA && !token) throw Object.assign(new Error("Sign in to read."), { code: "unauthenticated" });
  const response = await fetch(bookserOrigin + "/api/speech/" + route, {
    method: "POST", headers: { ...(token && { Authorization: "Bearer " + token }), "Content-Type": "application/json" },
    body: JSON.stringify(data), signal, cache: "no-store",
    credentials: LOCAL_DATA && !isNativeApp ? "same-origin" : "omit", redirect: "error",
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const code = error?.code ?? (response.status === 429 ? "busy" : "unavailable");
    // A full server says when to come back (503 + Retry-After, the same in retryAfterMs).
    const retryAfterMs = Number(error?.retryAfterMs) || Number(response.headers.get("Retry-After")) * 1000 || undefined;
    throw Object.assign(new Error("Speech service failed."), { code, retryAfterMs });
  }
  return response;
}

async function requestSpeech<T>(route: "transcribe" | "pronunciation" | "reading", language: Language,
  { base64, mimeType }: RecordedSegment, signal: AbortSignal, word?: string): Promise<T> {
  return (await postSpeech(route, { language, audioBase64: base64, mimeType, word }, signal)).json();
}

/**
 * Shyraq's voice for a text. `syllables`: the word said syllable by syllable with short pauses
 * (the server voices and joins them); `slow`: teaching speed.
 */
/** `mood`: how Shyraq feels in the line (the voice's settings or audio tag); none for page narration and taught words. */
export async function speakBookText(language: Language, text: string, slow: boolean, signal: AbortSignal, syllables?: string[], mood?: string) {
  const response = await postSpeech("speak", { language, text, slow, ...(syllables?.length && { syllables }), ...(mood && !slow && !syllables?.length && { mood }) }, signal);
  if (!/^audio\/(?:mpeg|wav)/i.test(response.headers.get("Content-Type") || "")) throw new Error("Guide audio unavailable");
  return response.arrayBuffer();
}

/**
 * Live reading sends only the audio that is new since the previous look: the server keeps the
 * last window of this session and joins `keep` samples from its end with the new tail.
 * Re-sending the whole window two or three times a second was too much for mobile uploads.
 */
export interface ReadingDelta {
  session: string; prevLength: number; keep: number; pcm: string;
  /** This window's number in the session, and the number of the window it builds on (looks overlap). */
  id?: number; prevId?: number;
  /** Page words around the cursor; a text-aware server biases its decoder towards them, older servers ignore the field. */
  expect?: string[];
}

export async function transcribeReading(language: Language, segment: RecordedSegment | ReadingDelta, signal: AbortSignal) {
  const result = "session" in segment
    ? await (await postSpeech("reading", { language, ...segment }, signal)).json() as TimedTranscript
    : await requestSpeech<TimedTranscript>("reading", language, segment, signal);
  if (typeof result?.text !== "string" || !Array.isArray(result.tokens) ||
      !Array.isArray(result.timestamps) || result.tokens.length !== result.timestamps.length) {
    throw new Error("Invalid reading response");
  }
  return result;
}

/**
 * New audio of the phrase being read, for the server's streaming model (only when a reading answer said
 * `stream`). `utterance` names the phrase, `offset` counts the 16 kHz samples of it sent before. The answer
 * holds the words heard so far with their times from the phrase start; they move the focus, never credit.
 * A 409 `restart` means the server lost the phrase.
 */
export interface StreamDelta { session: string; utterance: number; offset: number; pcm: string }

export async function streamReading(language: Language, delta: StreamDelta, signal: AbortSignal) {
  const result = await (await postSpeech("stream", { language, ...delta }, signal)).json() as { words: [string, number, number][]; received: number; heard?: number; next?: number };
  if (!Array.isArray(result?.words) || !result.words.every(word => Array.isArray(word) && typeof word[0] === "string" &&
      Number.isFinite(word[1]) && Number.isFinite(word[2]))) throw new Error("Invalid stream response");
  return result;
}

/**
 * A clip transcript (warm-up word, talk turn, retelling). The speech server already drops swear
 * words; they are dropped here too, so an older server never puts one on screen.
 */
export async function transcribePhrase(language: Language, segment: RecordedSegment, signal: AbortSignal) {
  const result = await requestSpeech<{ transcript: string }>("transcribe", language, segment, signal);
  return dropProfanity(String(result?.transcript ?? "")).replace(/\[unk\]/gu, " ").replace(/\s+/gu, " ").trim();
}

export function checkPronunciation(word: string, language: Language, segment: RecordedSegment, signal: AbortSignal) {
  return requestSpeech<PronunciationResult>("pronunciation", language, segment, signal, word);
}
