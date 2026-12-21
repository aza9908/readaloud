/**
 * ownTale.ts — the network side of «Своя сказка»: proofreading and a drawn cover.
 *
 * Both live on the Bookser server (books/proofread, books/cover; the VPS build, LOCAL_DATA) and
 * both are optional: elsewhere, offline, past the daily allowance or on any failure they answer
 * { offline: true } and the sheet saves the tale as it is, with the drawn BookJacket cover.
 */
import {registerPlugin} from "@capacitor/core";
import {isIOSApp} from "./platform";
import {devicePage} from "./devicePage";
import { LOCAL_DATA, localRequest } from "./localData";
import { pagePhotoBlob } from "./pagePhotos";
import type { TaleChange } from "./talePrep";
import type { Language } from "./types";

export type OfflineReason = "unavailable" | "limit" | "failed" | "unsafe";

export interface ProofreadResult { changes: TaleChange[]; checkedPages: number; offline: boolean; reason?: OfflineReason }
export interface CoverResult { image?: string; offline: boolean; reason?: OfflineReason }

/** Is there a server to ask at all? Without it the sheet does not offer the buttons as working. */
export const onDeviceBooks = import.meta.env.VITE_IOS_DEVICE_BOOKS === "1" || isIOSApp;
const scanner = registerPlugin<Parameters<typeof devicePage>[2]>("BookserPageReader");
export const ownTaleServer = LOCAL_DATA && !onDeviceBooks;

export async function proofreadTale(language: Language, pages: string[]): Promise<ProofreadResult> {
  if (!ownTaleServer) return { changes: [], checkedPages: 0, offline: true, reason: "unavailable" };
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
  if (!ownTaleServer) return { offline: true, reason: "unavailable" };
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

/** What the server read on one page photo (books/ocr). */
export interface PageReading {
  text: string;
  language: Language | null;
  hasText: boolean;
  /** Frightening or adult for 6–14 by the model's judgement: saving then needs the parent code. */
  mature: boolean;
  /** Swearing or adult words (taleSafety): the page is refused. */
  unsafe?: boolean;
  offline: boolean;
  reason?: OfflineReason | "too-big" | "language";
}

/** Long side of a page photo sent for reading: enough for small print, about 200–500 KB as JPEG. */
export const PHOTO_SIDE = 1600;
/** The server refuses more (OCR_MAX_BYTES in server/books.mjs). */
export const PHOTO_BYTES = 1024 * 1024;
/** Pages of one book from photos or a scanned PDF (OCR_PER_BOOK on the server). */
export const MAX_PHOTO_PAGES = 40;
/** A photo straight from a phone camera is 3–12 MB; anything far past that is not a photo. */
export const MAX_PHOTO_FILE = 25 * 1024 * 1024;

function loadPicture(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image-failed"));
    img.src = source;
  });
}

/**
 * A page photo shrunk in the browser before upload: at most PHOTO_SIDE px on the long side, JPEG,
 * quality lowered until it fits PHOTO_BYTES. The original never leaves the phone.
 */
export async function shrinkPhoto(source: Blob | HTMLCanvasElement): Promise<string> {
  let url: string | null = null;
  let bitmap: ImageBitmap | undefined;
  const canvas = document.createElement("canvas");
  try {
    let picture: HTMLCanvasElement | HTMLImageElement | ImageBitmap;
    if (source instanceof Blob) {
      const photo = await pagePhotoBlob(source);
      url = URL.createObjectURL(photo);
      try {
        picture = await loadPicture(url);
      } catch (error) {
        // Some web views can decode a camera blob but not its object URL.
        if (typeof createImageBitmap !== "function") throw error;
        bitmap = await createImageBitmap(photo);
        picture = bitmap;
      }
    } else picture = source;
    const width = "naturalWidth" in picture ? picture.naturalWidth : picture.width;
    const height = "naturalHeight" in picture ? picture.naturalHeight : picture.height;
    if (!width || !height) throw new Error("image-failed");
    const scale = Math.min(1, PHOTO_SIDE / Math.max(width, height, 1));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no-canvas");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.7, 0.58, 0.45]) {
      const jpeg = canvas.toDataURL("image/jpeg", quality);
      if (!jpeg.startsWith("data:image/jpeg;base64,")) throw new Error("no-canvas");
      if (jpeg.length * 0.75 < PHOTO_BYTES) return jpeg;
    }
    throw new Error("too-big");
  } finally {
    bitmap?.close();
    canvas.width = canvas.height = 0;
    if (url) URL.revokeObjectURL(url);
  }
}

/** Reads one page photo on the server. Offline, past the allowance or on failure: { offline: true }. */
export async function readPagePhoto(image: string, draftId: string, language:Language): Promise<PageReading> {
  if(onDeviceBooks) return devicePage(image,language,scanner);
  const empty = { text: "", language: null, hasText: false, mature: false };
  if (!ownTaleServer) return { ...empty, offline: true, reason: "unavailable" };
  // AbortSignal.timeout isn't present on all supported iOS 15 versions.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const value = await localRequest<PageReading>("books/ocr", { image, draftId }, controller.signal);
    if (!value || typeof value.offline !== "boolean") throw new Error("malformed");
    if (value.offline) return { ...empty, offline: true, reason: value.reason ?? "failed" };
    const language = value.language === "ru" || value.language === "kk" || value.language === "en" ? value.language : null;
    return { text: typeof value.text === "string" ? value.text : "", language, hasText: !!value.hasText, mature: !!value.mature,
      unsafe: !!value.unsafe, offline: false };
  } catch {
    return { ...empty, offline: true, reason: "failed" };
  } finally {
    clearTimeout(timer);
  }
}
