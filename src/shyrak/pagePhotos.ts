/** Files from iCloud, Android storage and the camera may have no MIME
 * type, a generic binary one, or an HEIC name after conversion to JPEG.
 * Trust the bytes and let the device decode the picture locally. */
export const PHOTO_FILE_TYPES = "image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,.heic,.heif";

export async function photoMime(file: Blob) {
  const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  if (header.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (header.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return "image/webp";
  if (/^GIF8[79]a/.test(header)) return "image/gif";
  if (header.startsWith("BM") && bytes.length >= 26 && header.slice(6, 10) === "\0\0\0\0") return "image/bmp";
  if (header.startsWith("II*\0") || header.startsWith("MM\0*")) return "image/tiff";
  if (header.slice(4, 8) === "ftyp") {
    const brands = header.slice(8, 12) + header.slice(16, Math.min(bytes.length, new DataView(bytes.buffer).getUint32(0)));
    if (/avif|avis/.test(brands)) return "image/avif";
    if (/heic|heix|hevc|hevx/.test(brands)) return "image/heic";
    if (/mif1|msf1/.test(brands)) return "image/heif";
  }
  return null;
}

/** Slice changes only the MIME hint and avoids copying a 25 MB camera photo. */
export async function pagePhotoBlob(file: Blob) {
  const type = await photoMime(file);
  if (!type) throw new Error("unsupported-photo");
  return file.type === type ? file : file.slice(0, file.size, type);
}
