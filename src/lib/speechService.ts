import { bookserOrigin } from "./appAddress";
import { auth } from "./firebase";
import { LOCAL_DATA } from "./localData";
import type { Language } from "./types";
import type { RecordedSegment } from "./recordSegment";

export const SPEECH_SERVICE_ENABLED = import.meta.env.VITE_KAZAKH_ASR === "1";
export const PHRASE_SECONDS = 8;
export type PronunciationResult = { status: "matched" | "practice" | "unclear"; focus: string };
export interface TimedTranscript { text: string; tokens: string[]; timestamps: number[] }

async function requestSpeech<T>(route: "transcribe" | "pronunciation" | "reading", language: Language,
  { base64, mimeType }: RecordedSegment, signal: AbortSignal, word?: string): Promise<T> {
  const token = LOCAL_DATA ? undefined : await auth.currentUser?.getIdToken();
  if (!LOCAL_DATA && !token) throw Object.assign(new Error("Sign in to read."), { code: "unauthenticated" });
  const response = await fetch(bookserOrigin + "/api/speech/" + route, {
    method: "POST", headers: { ...(token && { Authorization: "Bearer " + token }), "Content-Type": "application/json" },
    body: JSON.stringify({ language, audioBase64: base64, mimeType, word }), signal, cache: "no-store",
    credentials: LOCAL_DATA ? "same-origin" : "omit", redirect: "error",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = data?.code ?? (response.status === 429 ? "busy" : "unavailable");
    throw Object.assign(new Error("Speech service failed."), { code });
  }
  return data as T;
}

export async function transcribeReading(language: Language, segment: RecordedSegment, signal: AbortSignal) {
  const result = await requestSpeech<TimedTranscript>("reading", language, segment, signal);
  if (typeof result?.text !== "string" || !Array.isArray(result.tokens) ||
      !Array.isArray(result.timestamps) || result.tokens.length !== result.timestamps.length) {
    throw new Error("Invalid reading response");
  }
  return result;
}

export async function transcribePhrase(language: Language, segment: RecordedSegment, signal: AbortSignal) {
  const result = await requestSpeech<{ transcript: string }>("transcribe", language, segment, signal);
  return result.transcript.trim();
}

export function checkPronunciation(word: string, language: Language, segment: RecordedSegment, signal: AbortSignal) {
  return requestSpeech<PronunciationResult>("pronunciation", language, segment, signal, word);
}
