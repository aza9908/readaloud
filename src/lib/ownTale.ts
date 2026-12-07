/**
 * ownTale.ts — the network side of «Своя сказка»: proofreading and a drawn cover.
 *
 * Both live on the Bookser server (books/proofread, books/cover; the VPS build, LOCAL_DATA) and
 * both are optional: elsewhere, offline, past the daily allowance or on any failure they answer
 * { offline: true } and the sheet saves the tale as it is, with the drawn BookJacket cover.
 */
import { LOCAL_DATA, localRequest } from "./localData";
import type { TaleChange } from "./talePrep";
import type { Language } from "./types";

export type OfflineReason = "unavailable" | "limit" | "failed" | "unsafe";

export interface ProofreadResult { changes: TaleChange[]; checkedPages: number; offline: boolean; reason?: OfflineReason }
export interface CoverResult { image?: string; offline: boolean; reason?: OfflineReason }

/** Is there a server to ask at all? Without it the sheet does not offer the buttons as working. */
export const ownTaleServer = LOCAL_DATA;

export async function proofreadTale(language: Language, pages: string[]): Promise<ProofreadResult> {
  if (!LOCAL_DATA) return { changes: [], checkedPages: 0, offline: true, reason: "unavailable" };
  try {
    const value = await localRequest<ProofreadResult>("books/proofread", { language, pages }, AbortSignal.timeout(65000));
    if (!value || !Array.isArray(value.changes)) throw new Error("malformed");
    const changes = value.changes.filter(change => typeof change?.original === "string" && typeof change?.corrected === "string" && typeof change?.id === "string");
    return { changes, checkedPages: Number(value.checkedPages) || 0, offline: !!value.offline, reason: value.reason };
  } catch {
    return { changes: [], checkedPages: 0, offline: true, reason: "failed" };
  }
}

export async function drawCover(args: { language: Language; title: string; firstPage: string; draftId: string; variant: number }): Promise<CoverResult> {
  if (!LOCAL_DATA) return { offline: true, reason: "unavailable" };
  try {
    const value = await localRequest<CoverResult>("books/cover", args, AbortSignal.timeout(80000));
    if (value?.image && /^data:image\/(?:png|jpeg|webp);base64,/.test(value.image)) {
      return { image: await toWebp(value.image), offline: false };
    }
    return { offline: true, reason: value?.reason ?? "failed" };
  } catch {
    return { offline: true, reason: "failed" };
  }
}

/**
 * The picture as a small WebP data URL (720×480, the jacket's 3:2), stored in the family's own
 * book document. Where the browser cannot encode WebP (older Safari) it becomes JPEG.
 */
export async function toWebp(source: string, width = 720, height = 480): Promise<string> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image-failed"));
    img.src = source;
  });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return source;
  // Cover-fit: crop the middle to 3:2 whatever the model returned.
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const w = width / scale, h = height / scale;
  context.drawImage(image, (image.naturalWidth - w) / 2, (image.naturalHeight - h) / 2, w, h, 0, 0, width, height);
  const webp = canvas.toDataURL("image/webp", 0.82);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
}
