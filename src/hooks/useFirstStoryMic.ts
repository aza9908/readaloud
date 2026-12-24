import { useEffect, useMemo, useState } from "react";
import { useForRecording } from "@/lib/audioSession";
import { CursorAuditor } from "@/lib/cursorAuditor";
import { DeviceSpeech, deviceSpeechAvailable, languageDownloadMB } from "@/lib/deviceSpeech";
import { ReadingMotion } from "@/lib/readingMotion";
import type { Language } from "@/lib/types";
import { VerifiedReadingCursor } from "@/lib/verifiedReading";

type Stage = "idle" | "ask" | "model" | "microphone" | "listening" | "done" | "quiet" |
  "unsupported" | "permission" | "download" | "failed" | "activation";
type Sample = { stage: Stage; mark: number; verified: number; retry: boolean };
const empty: Sample = { stage: "idle", mark: 0, verified: 0, retry: false };

/**
 * Short, unscored practice before sign-in. Only the compact on-device model.
 * No fallback to a browser dictation provider, server, account or saved results.
 * Keep the language warm for another attempt, never the microphone.
 */
export class StoryMic {
  private device?: DeviceSpeech;
  private cancel?: () => void;
  private loaded = false;
  private prompted = false;

  constructor(private lang: Language, private text: string, private publish: (value: Sample) => void) {}

  request() {
    if (this.cancel) return;
    if (!deviceSpeechAvailable()) this.stop("unsupported");
    else if (this.loaded) this.start();
    else this.stop("ask");
  }

  stop(stage: Stage = "idle") {
    this.cancel?.();
    this.prompted = stage === "ask";
    this.publish({ ...empty, stage });
  }

  dispose() {
    this.cancel?.();
    this.device?.dispose();
    this.device = undefined;
    this.loaded = this.prompted = false;
  }

  start() {
    if (this.cancel || document.hidden || (!this.prompted && !this.loaded)) return;
    this.prompted = false;
    const device = this.device ??= new DeviceSpeech(this.lang);
    const words = this.text.split(" ");
    const cursor = new VerifiedReadingCursor();
    cursor.setPage(words, 0, this.lang);
    const motion = new ReadingMotion(new CursorAuditor());
    motion.reset(0, words);
    let frame: number | undefined, timeout: number | undefined;
    let retry = false, live = false, closed = false, previous = "";
    const current = () => this.cancel === cancel;
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timeout);
      device.stop();
      useForRecording(false, "first-story");
    };
    const cancel = () => {
      this.cancel = undefined;
      if (frame !== undefined) cancelAnimationFrame(frame);
      close();
    };
    this.cancel = cancel;
    const publish = (stage: Stage) => {
      if (!current()) return;
      this.publish({ stage, mark: motion.index, verified: cursor.cursor, retry });
    };
    const paint = (now: number) => {
      frame = undefined;
      if (!current()) return;
      const from = motion.index;
      motion.step(now);
      if (motion.pending) frame = requestAnimationFrame(paint);
      else if (cursor.isPageComplete) { publish("done"); cancel(); return; }
      if (from !== motion.index) publish("listening");
    };
    const hear = (text: string, final: boolean) => {
      if (!current() || !live || closed) return;
      // The decoder may send the same partial on every audio block.
      if (!final && (!text.trim() || previous === text)) return;
      if (final && !text.trim() && !previous) return;
      previous = final ? "" : text;
      // Vosk replaces partial hypotheses, so don't add them together. A partial
      // can light the next word, never mark the last word or finish a sample.
      const before = cursor.cursor;
      const target = cursor.ahead(text);
      if (final) {
        const result = cursor.confirm(text);
        // In a short demo, don't skip a difficult word on a repeated miss.
        if (cursor.cursor !== target) cursor.seek(target);
        // A corrected final must point at the word the child needs to retry.
        // Only retract tentative highlights. Never undo a confirmed word.
        const corrected = target < motion.index;
        if (corrected) motion.reset(target);
        retry = !cursor.isPageComplete && (!!result.mismatch || target === before || corrected);
        if (cursor.isPageComplete) close();
        publish("listening");
      } else if (retry && target > before) {
        retry = false;
        publish("listening");
      }
      // One step at a time, only as far as the latest matched transcript.
      motion.aim(target, cursor.cursor, words.length);
      if (frame === undefined && motion.pending) frame = requestAnimationFrame(paint);
    };
    const fail = (stage: Stage) => {
      if (!current() || closed) return;
      this.stop(stage);
      if (stage === "download" || stage === "failed") this.dispose();
    };
    useForRecording(true, "first-story");
    publish(this.loaded ? "microphone" : "model");
    timeout = window.setTimeout(() => fail("download"), 165000);
    void device.start({
      stage: stage => {
        if (!current() || closed) return;
        if (stage === "microphone") {
          clearTimeout(timeout);
          this.loaded = true;
          timeout = window.setTimeout(() => fail("permission"), 45000);
        }
        publish(stage);
      },
      listening: () => {
        if (!current() || closed) return;
        live = true;
        clearTimeout(timeout);
        timeout = window.setTimeout(() => fail("quiet"), 60000);
        publish("listening");
      },
      transcript: hear, reading: hear,
      failed: (_, reason) => fail(reason === "model" ? "download" :
        reason === "permission" || reason === "activation" ? reason : "failed"),
    }, true).catch(() => fail("failed"));
  }
}

export function useFirstStoryMic(lang: Language, text: string) {
  const [value, publish] = useState(empty);
  const mic = useMemo(() => new StoryMic(lang, text, publish), [lang, text]);
  useEffect(() => {
    const end = () => { mic.dispose(); mic.stop(); };
    const hide = () => { if (document.hidden) end(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", end);
    window.addEventListener("bookser:end-review", end);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", end);
      window.removeEventListener("bookser:end-review", end);
      mic.dispose();
    };
  }, [mic]);
  return { ...value, mic, megabytes: languageDownloadMB(lang) };
}
