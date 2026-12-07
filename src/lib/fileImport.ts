/**
 * fileImport.ts — turns an uploaded file into readable text.
 *
 * Supported: .pdf with a text layer (pdf.js), .docx and .epub (zip + XML), .txt / .md.
 * Everything runs in the browser, nothing is uploaded. A scanned PDF has pictures of pages
 * and no text layer: it comes back with `noTextLayer`, and the sheet says so plainly.
 */

/**
 * pdf.js is ~380 KB, so it is loaded only when someone actually picks a PDF.
 * Everyone else never downloads it.
 */
async function loadPdfjs() {
  const [pdfjsLib, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjsLib;
}

export interface ImportedFile {
  text: string;
  suggestedTitle: string;
  pageCount?: number;
  /** A PDF whose pages are pictures (a scan or photos): there is no text to take. */
  noTextLayer?: boolean;
}

const MAX_PDF_PAGES = 60;

/** Re-joins hyphenated line breaks and collapses PDF line noise into paragraphs. */
function tidyExtractedText(raw: string): string {
  return raw
    .replace(/-\n(\p{Ll})/gu, "$1")     // wrap-hyphenation: "при-\nключение"
    .replace(/([^\n])\n(?!\n)/g, "$1 ") // single newline = soft wrap
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\f/g, "\n\n")
    .trim();
}

async function importPdf(file: File): Promise<ImportedFile> {
  const pdfjsLib = await loadPdfjs();
  const buf = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: buf }).promise;
  const pageCount = Math.min(doc.numPages, MAX_PDF_PAGES);
  const chunks: string[] = [];

  for (let i = 1; i <= pageCount; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    // Rebuild lines using the y-coordinate so sentences don't run together.
    let lastY: number | null = null;
    let line = "";
    const lines: string[] = [];
    for (const item of content.items as { str: string; transform: number[] }[]) {
      const y = item.transform?.[5];
      if (lastY !== null && Math.abs(y - lastY) > 2) {
        lines.push(line.trim());
        line = "";
      }
      line += item.str + " ";
      lastY = y;
    }
    if (line.trim()) lines.push(line.trim());
    chunks.push(lines.join("\n"));
    page.cleanup();
  }

  const text = tidyExtractedText(chunks.join("\n\n"));
  // A few stray characters per page (page numbers, a running head) still mean a scan.
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  return {
    text: letters < 25 * pageCount ? "" : text,
    suggestedTitle: file.name.replace(/\.pdf$/i, ""),
    pageCount: doc.numPages,
    noTextLayer: letters < 25 * pageCount,
  };
}

/** Minimal EPUB reader: unzip, read XHTML in spine order, strip tags. */
async function importEpub(file: File): Promise<ImportedFile> {
  const { unzipSync, strFromU8 } = await import("fflate");
  const buf = new Uint8Array(await file.arrayBuffer());
  const files = unzipSync(buf);

  const htmlNames = Object.keys(files)
    .filter((n) => /\.x?html?$/i.test(n))
    .sort();

  const texts = htmlNames.slice(0, 40).map((n) => {
    const html = strFromU8(files[n]);
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<\/(p|div|h[1-6]|li)>/gi, "\n\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&laquo;/g, "«")
      .replace(/&raquo;/g, "»");
  });

  return {
    text: tidyExtractedText(texts.join("\n\n")),
    suggestedTitle: file.name.replace(/\.epub$/i, ""),
  };
}

const xmlEntities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decodeXml = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, name: string) =>
  name[0] === "#" ? String.fromCodePoint(name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1)))
    : xmlEntities[name.toLowerCase()] ?? match);

/** Word document: paragraphs of word/document.xml, runs joined, tabs and breaks kept as spaces and lines. */
export function docxText(xml: string): string {
  const body = xml.replace(/<w:(?:del|instrText)\b[\s\S]*?<\/w:(?:del|instrText)>/g, "");
  const paragraphs = body.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) ?? [];
  return paragraphs.map(p => {
    let line = "";
    for (const token of p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>/g)) {
      line += token[1] !== undefined ? decodeXml(token[1]) : token[0].startsWith("<w:tab") ? " " : "\n";
    }
    return line.trim();
  }).filter(Boolean).join("\n\n");
}

async function importDocx(file: File): Promise<ImportedFile> {
  const { unzipSync, strFromU8 } = await import("fflate");
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: entry => entry.name === "word/document.xml" });
  const xml = files["word/document.xml"];
  if (!xml) throw new Error("UNSUPPORTED");
  return { text: docxText(strFromU8(xml)), suggestedTitle: file.name.replace(/\.docx$/i, "") };
}

export async function importFile(file: File): Promise<ImportedFile> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return importPdf(file);
  if (name.endsWith(".epub")) return importEpub(file);
  if (name.endsWith(".docx")) return importDocx(file);
  if (name.endsWith(".txt") || name.endsWith(".md")) {
    const text = await file.text();
    return {
      text: tidyExtractedText(text),
      suggestedTitle: file.name.replace(/\.(txt|md)$/i, ""),
    };
  }
  throw new Error("UNSUPPORTED");
}

export const ACCEPTED_FILE_TYPES = ".pdf,.docx,.epub,.txt,.md,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
