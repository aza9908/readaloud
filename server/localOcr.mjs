/** OCR for printed pages. The client already reduces page photos to 1600 px.
 * Keep the decoder local, single-threaded and bounded independently of the HTTP route.
 * Ubuntu packages: tesseract-ocr tesseract-ocr-kaz tesseract-ocr-rus tesseract-ocr-eng.
 */
import childProcess from "node:child_process";

const MAX_BYTES = 1024 * 1024;
const MAX_SIDE = 1600;
const MAX_OUTPUT = 64 * 1024;
const TIMEOUT_MS = 15000;
const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const fits = (w, h) => w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE;

function pngOk(b) {
  if (!b.subarray(0, 8).equals(PNG) || b.length < 45 || b.readUInt32BE(8) !== 13 ||
      b.toString("latin1", 12, 16) !== "IHDR" || !fits(b.readUInt32BE(16), b.readUInt32BE(20))) return false;
  let pixels = false;
  for (let p = 33; p + 12 <= b.length;) {
    const length = b.readUInt32BE(p);
    const tag = b.toString("latin1", p + 4, p + 8);
    p += length + 12;
    if (p > b.length) return false;
    if (tag === "IEND") return pixels && !length && p === b.length;
    // No animation, duplicate dimensions or compressed metadata.
    if (["IHDR", "acTL", "fcTL", "fdAT", "iCCP", "zTXt", "iTXt"].includes(tag)) return false;
    if (tag === "IDAT" && length) pixels = true;
  }
  return false;
}

function jpegOk(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8 || b.at(-2) !== 0xff || b.at(-1) !== 0xd9) return false;
  let frame = false;
  for (let p = 2; p < b.length;) {
    if (b[p++] !== 0xff) return false;
    while (b[p] === 0xff) p++;
    const tag = b[p++];
    if (p + 2 > b.length) return false;
    const len = b.readUInt16BE(p);
    if (len < 2 || p + len > b.length) return false;
    if (tag === 0xda) return frame && len >= 6 && p + len + 2 < b.length;
    if (tag >= 0xc0 && tag <= 0xcf && tag !== 0xc4) {
      if (frame || tag > 0xc2 || len < 11 || b[p + 2] !== 8 ||
          !fits(b.readUInt16BE(p + 5), b.readUInt16BE(p + 3))) return false;
      frame = true;
    }
    p += len;
  }
  return false;
}

function webpOk(b) {
  if (b.length < 26 || b.toString("latin1", 0, 4) !== "RIFF" ||
      b.toString("latin1", 8, 12) !== "WEBP" || b.readUInt32LE(4) !== b.length - 8) return false;
  let canvas, pixels = false;
  for (let i = 12; i < b.length;) {
    if (i + 8 > b.length) return false;
    const tag = b.toString("latin1", i, i + 4);
    const n = b.readUInt32LE(i + 4), p = i + 8;
    i = p + n + (n & 1);
    if (i > b.length || tag === "ANIM" || tag === "ANMF") return false;
    if (tag === "VP8X") {
      if (p !== 20 || n !== 10 || (b[p] & 2)) return false;
      canvas = [b.readUIntLE(p + 4, 3) + 1, b.readUIntLE(p + 7, 3) + 1];
      if (!fits(...canvas)) return false;
    }
    if (tag !== "VP8 " && tag !== "VP8L") continue;
    if (pixels) return false;
    let w, h;
    if (tag === "VP8L") {
      if (n < 5 || b[p] !== 0x2f) return false;
      const size = b.readUInt32LE(p + 1);
      w = (size & 0x3fff) + 1;
      h = ((size >>> 14) & 0x3fff) + 1;
    } else {
      if (n < 10 || b.readUIntBE(p + 3, 3) !== 0x9d012a) return false;
      w = b.readUInt16LE(p + 6) & 0x3fff;
      h = b.readUInt16LE(p + 8) & 0x3fff;
    }
    if (!fits(w, h) || (canvas && (w !== canvas[0] || h !== canvas[1]))) return false;
    pixels = true;
  }
  return pixels;
}

function pageBytes(photo) {
  const data = photo?.data;
  if (typeof data !== "string" || data.length > 4 * Math.ceil(MAX_BYTES / 3)) return null;
  const b = Buffer.from(data, "base64");
  if (!b.length || b.length > MAX_BYTES || b.toString("base64") !== data) return null;
  switch (photo.mimeType) {
    case "image/jpeg": return jpegOk(b) ? b : null;
    case "image/png": return pngOk(b) ? b : null;
    case "image/webp": return webpOk(b) ? b : null;
    default: return null;
  }
}

// Avoid command lines, files, process logs and inherited application secrets.
// Only the trusted server configuration can supply another Tesseract binary.
function recognize(bytes, signal) {
  const binary = process.env.BOOKSER_TESSERACT_BIN || "/usr/bin/tesseract";
  if (!binary.startsWith("/")) throw new Error("ocr-unavailable");
  return new Promise((resolve, reject) => {
    const child = childProcess.spawn(binary, ["stdin", "stdout", "-l", "kaz+rus+eng", "--psm", "3"], {
      shell: false, cwd: "/", stdio: ["pipe", "pipe", "ignore"],
      env: { OMP_THREAD_LIMIT: "1", LANG: "C.UTF-8" },
    });
    const chunks = [];
    let failed = false, size = 0;
    const stop = () => {
      if (failed) return;
      failed = true;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(stop, TIMEOUT_MS);
    signal?.addEventListener("abort", stop, { once: true });
    child.once("error", stop);
    child.stdin.once("error", stop);
    child.stdout.once("error", stop);
    child.stdout.on("data", chunk => {
      size += chunk.length;
      if (size > MAX_OUTPUT) return stop();
      if (!failed) chunks.push(chunk);
    });
    child.once("close", code => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      if (failed || code !== 0) reject(new Error("ocr-unavailable"));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    child.stdin.end(bytes);
  });
}

// A script-based hint only. The parent can still select the book's language.
function languageHint(text) {
  const cyr = (text.match(/[а-яёәғқңөұүһі]/giu) ?? []).length;
  const lat = (text.match(/[a-z]/giu) ?? []).length;
  if (lat > cyr) return "en";
  if (!cyr) return "other";
  return /[әғқңөұүһі]/iu.test(text) ? "kk" : "ru";
}

let busy = false;
export async function localOcr(photo, { signal } = {}) {
  if (signal != null && !(signal instanceof AbortSignal)) throw new Error("invalid-signal");
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  if (busy) throw new Error("ocr-busy");
  const bytes = pageBytes(photo);
  if (!bytes) throw new Error("invalid-image");
  busy = true;
  try {
    const result = await recognize(bytes, signal);
    const text = result.normalize("NFC").replace(/\r\n?/gu, "\n")
      .replace(/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/gu, "")
      .replace(/[ \t]+/gu, " ").replace(/^ *\d{1,4} *$/gmu, "")
      .replace(/\n{3,}/gu, "\n\n").trim();
    if (text.length > 8000 || text.includes("\ufffd")) throw new Error("ocr-unavailable");
    if (!/\p{L}{2}/u.test(text)) return { hasText: false, text: "", language: "other", mature: false };
    // Tesseract has no visual age classification. Route every import to parent review.
    return { hasText: true, text, language: languageHint(text), mature: true };
  } catch {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    throw new Error("ocr-unavailable");
  } finally {
    busy = false;
  }
}
