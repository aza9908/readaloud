import { getFunctions, httpsCallable } from "firebase/functions";
import { app } from "./firebase";
import type { Language } from "./types";
import type { RecordedSegment } from "./recordSegment";

export const KAZAKH_SPEECH_ENABLED = import.meta.env.VITE_KAZAKH_ASR === "1";
const transcribe = httpsCallable<
  { language: Language; profileId: string; audioBase64: string; mimeType: string },
  { ok: boolean; transcript: string }
>(getFunctions(app, "europe-west1"), "transcribeKazakh", { timeout: 65000 });

export async function transcribeKazakhPhrase(profileId: string, segment: RecordedSegment, language: Language = "kk"): Promise<string> {
  const { data } = await transcribe({ profileId, language, audioBase64: segment.base64, mimeType: segment.mimeType });
  return data.transcript.trim();
}
