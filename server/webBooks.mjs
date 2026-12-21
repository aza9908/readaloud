import { OCR_DAILY_LIMIT, OCR_PER_BOOK, pagePhoto } from "./books.mjs";
import { localOcr } from "./localOcr.mjs";
import { RequestError } from "./store.mjs";
import { taleProblem } from "./taleSafety.mjs";

// No provider key, external request or remote fallback. The API authenticates the
// family and refuses native app photo requests before reading a body.
export function webBooks({ counters = new Map(), recognize = localOcr,
  now = Date.now, dailyLimit = Number(process.env.BOOKS_DAILY_LIMIT) || 600 } = {}) {
  return async (uid, route, body) => {
    // A cached web client can still call these. Don't send the private draft anywhere.
    if (route === "cover" || route === "proofread") return { offline: true, reason: "unavailable" };
    if (route !== "ocr") throw new RequestError(404, "not-found");
    if (typeof body?.draftId !== "string" || !/^[\w-]{6,64}$/u.test(body.draftId)) {
      throw new RequestError(400, "invalid-argument");
    }
    const photo = pagePhoto(body.image);
    if (!photo) throw new RequestError(415, "unsupported-image");

    // Keep only counters. No photos, filenames, OCR text or exceptions are logged.
    const day = new Date(now()).toISOString().slice(0, 10);
    const limits = [
      [uid + "/ocr/" + body.draftId + "/" + day, OCR_PER_BOOK],
      [uid + "/ocr/" + day, OCR_DAILY_LIMIT],
      ["*/" + day, dailyLimit],
    ];
    if (limits.some(([key, limit]) => (counters.get(key) ?? 0) >= limit)) {
      return { offline: true, reason: "limit" };
    }
    if (counters.size > 5000) for (const key of counters.keys()) if (!key.endsWith(day)) counters.delete(key);
    for (const [key] of limits) counters.set(key, (counters.get(key) ?? 0) + 1);

    let result;
    try {
      result = await recognize(photo);
    } catch (error) {
      // Busy and unavailable decoders cost no page. Reject malformed uploads.
      if (error?.message === "invalid-image") throw new RequestError(415, "unsupported-image");
      for (const [key] of limits) counters.set(key, Math.max(0, (counters.get(key) ?? 1) - 1));
      return { offline: true, reason: "failed" };
    }
    const text = result.hasText ? result.text.trim() : "";
    const language = ["ru", "kk", "en"].includes(result.language) ? result.language : null;
    if (text && taleProblem(text)) {
      return { text: "", language, hasText: true, mature: true, unsafe: true, offline: false };
    }
    // Tesseract transcribes printed pages. It cannot judge age suitability.
    return { text, language, hasText: !!text, mature: !!text, offline: false };
  };
}
