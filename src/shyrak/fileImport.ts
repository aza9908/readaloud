/**
 * fileImport.ts — turns an uploaded file into readable text.
 *
 * Supported: .pdf with a text layer (pdf.js), .docx and .epub (zip + XML), .fb2, .txt / .md.
 * Everything runs in the browser, nothing is uploaded. A scanned PDF has pictures of pages
 * and no text layer: it comes back with `noTextLayer`, and the sheet renders its pages to
 * pictures (`pdfPagePictures`) for the same reading path as phone photos.
 */

/** Load matching iOS-compatible builds only after picking a PDF. Older Safari
 * lacks Promise.withResolvers and Promise.try in both the page and its worker. */
async function withPdf<T>(file: File, read: (doc: import("pdfjs-dist").PDFDocumentProxy) => Promise<T>) {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof window !== "undefined") {
    pdf.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")).default;
  }
  const task = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  try {
    return await read(await task.promise);
  } finally {
    // Each import owns a worker, including an invalid or password-protected file.
    await task.destroy();
  }
}

export interface ImportedFile {
  text: string;
  suggestedTitle: string;
  pageCount?: number;
  /** A PDF whose pages are pictures (a scan or photos): there is no text to take. */
  noTextLayer?: boolean;
  /** Text indexed by the original PDF page, so mixed books need OCR only on missing pages. */
  pdfPages?: string[];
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
  return withPdf(file, async doc => {
    const chunks: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, MAX_PDF_PAGES); i++) {
      const page = await doc.getPage(i);
      try {
        const content = await page.getTextContent();
        let lastY: number | null = null;
        let text = "";
        for (const item of content.items) {
          if (!("str" in item)) continue;
          const y = item.transform[5];
          if (lastY !== null && Math.abs(y - lastY) > 2) text += "\n";
          // PDF.js emits real and inferred spaces. Inserting more between
          // runs splits words at every font change, sometimes every letter.
          text += item.str;
          if (item.hasEOL) text += "\n";
          lastY = item.hasEOL ? null : y;
        }
        // A short picture book may have just one word per page. Keep it.
        // A page number or undecodable glyphs alone still need OCR.
        chunks.push(/\p{L}/u.test(text) ? tidyExtractedText(text) : "");
      } finally {
        page.cleanup();
      }
    }
    const text = chunks.filter(Boolean).join("\n\n");
    return {
      text,
      suggestedTitle: file.name.trim().replace(/\.pdf$/i, ""),
      pageCount: doc.numPages,
      noTextLayer: !text,
      pdfPages: chunks,
    };
  });
}

/** Read only text, never the author's full-resolution pictures. On phones
 * an otherwise small EPUB can expand to hundreds of megabytes. */
async function importArchive(file: File): Promise<ImportedFile> {
  const { unzipSync, strFromU8 } = await import("fflate");
  const buf = new Uint8Array(await file.arrayBuffer());
  let remaining = 16 * 1024 * 1024;
  const files = unzipSync(buf, { filter(entry) {
    if (!/^(?:word\/document\.xml|META-INF\/container\.xml)$|\.(?:opf|x?html?)$/iu.test(entry.name)) return false;
    remaining -= entry.originalSize;
    if (remaining < 0) throw new Error("book-too-large");
    return true;
  } });
  const word = files["word/document.xml"];
  if (word) return { text: docxText(strFromU8(word)), suggestedTitle: file.name.trim().replace(/\.docx$/i, "") };

  const entries = Object.keys(files);
  const container = files["META-INF/container.xml"];
  const root = container && /full-path\s*=\s*["']([^"']+)["']/iu.exec(strFromU8(container))?.[1];
  const manifest = root && files[root] ? root : entries.find(path => /\.opf$/iu.test(path));
  if (!manifest && !/\.epub$/iu.test(file.name.trim()) && file.type !== "application/epub+zip") throw new Error("UNSUPPORTED");

  // The EPUB spine orders chapters (e.g. 2 before 10) and excludes files
  // such as a table of contents that aren't part of the story.
  const chapters: string[] = [];
  if (manifest) {
    const opf = strFromU8(files[manifest]);
    const byId = new Map<string, string>();
    for (const [tag] of opf.matchAll(/<(?:opf:)?item\b[^>]*>/giu)) {
      const id = /\bid\s*=\s*["']([^"']+)["']/iu.exec(tag)?.[1];
      const href = /\bhref\s*=\s*["']([^"']+)["']/iu.exec(tag)?.[1];
      if (!id || !href) continue;
      try {
        // Resolve a path inside the archive only. Never fetch an EPUB link.
        const path = new URL(decodeXml(href), new URL(manifest, "https://epub.invalid/"));
        const key = decodeURIComponent(path.pathname.slice(1));
        if (path.origin === "https://epub.invalid" && /\.x?html?$/iu.test(key) && files[key]) byId.set(id, key);
      } catch { /* Ignore invalid references and keep readable chapters. */ }
    }
    for (const [tag] of opf.matchAll(/<(?:opf:)?itemref\b[^>]*>/giu)) {
      const id = /\bidref\s*=\s*["']([^"']+)["']/iu.exec(tag)?.[1];
      const path = id && byId.get(id);
      if (path && !chapters.includes(path)) chapters.push(path);
    }
  }

  const htmlNames = chapters.length ? chapters : entries.filter(n => /\.x?html?$/iu.test(n))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

  const texts = htmlNames.map((n) => {
    const html = strFromU8(files[n]);
    return html
      .replace(/<head\b[\s\S]*?<\/head>/gi, "")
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
    suggestedTitle: file.name.trim().replace(/\.epub$/i, ""),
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

/** FictionBook 2: the title from <book-title>, paragraphs of every <body> except notes. */
export function fb2Text(xml: string): { text: string; title: string } {
  const title = decodeXml(/<book-title>([\s\S]*?)<\/book-title>/.exec(xml)?.[1]?.replace(/<[^>]+>/g, "") ?? "").trim();
  const bodies = (xml.match(/<body\b[^>]*>[\s\S]*?<\/body>/g) ?? []).filter(body => !/^<body\b[^>]*name="notes"/.test(body));
  const paragraphs = bodies.flatMap(body => body.replace(/<binary\b[\s\S]*?<\/binary>/g, "").match(/<(p|v|subtitle)\b[^>]*>[\s\S]*?<\/\1>/g) ?? [])
    .map(p => decodeXml(p.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim()).filter(Boolean);
  return { text: paragraphs.join("\n\n"), title };
}

async function importFb2(file: File): Promise<ImportedFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const encoding = /encoding="([\w-]+)"/i.exec(head)?.[1] ?? "utf-8";
  let xml: string;
  try { xml = new TextDecoder(encoding).decode(bytes); } catch { xml = new TextDecoder().decode(bytes); }
  const { text, title } = fb2Text(xml);
  return { text, suggestedTitle: title || file.name.replace(/\.fb2$/i, "") };
}

/**
 * The pages of a scanned PDF as canvases (at most `max`, about 1600 px on the long side), for
 * the photo reading path. Each canvas is handed over one at a time and can be dropped after use.
 */
export async function pdfPagePictures(file: File, max: number, each: (canvas: HTMLCanvasElement, index: number, total: number) => Promise<void>) {
  return withPdf(file, async doc => {
    const total = Math.min(doc.numPages, max);
    const canvas = document.createElement("canvas");
    for (let i = 1; i <= total; i++) {
      const page = await doc.getPage(i);
      try {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(3, 1600 / Math.max(base.width, base.height)) });
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("no-canvas");
        await page.render({ canvasContext: context, viewport }).promise;
        await each(canvas, i - 1, doc.numPages);
      } finally {
        page.cleanup();
        // WebKit enforces a per-view canvas memory budget, even before GC.
        canvas.width = canvas.height = 0;
      }
    }
    return doc.numPages;
  });
}

export async function importFile(file: File): Promise<ImportedFile> {
  const name = file.name.trim().toLowerCase();
  // Files/iCloud and Android providers can lose either (or both) hints.
  // Check the signature before treating a mislabeled PDF as plain text.
  const mime = file.type.split(";")[0].trim().toLowerCase();
  const head = await file.slice(0, 1024).text();
  if (head.startsWith("PK\x03\x04")) return importArchive(file);
  if (name.endsWith(".pdf") || mime === "application/pdf" || mime === "application/x-pdf"
    || /%PDF-\d\.\d/.test(head)) return importPdf(file);
  if (name.endsWith(".fb2") || mime === "application/x-fictionbook+xml" || /<FictionBook\b/iu.test(head)) return importFb2(file);
  if (name.endsWith(".txt") || name.endsWith(".md") || mime === "text/plain" || mime === "text/markdown") {
    const text = await file.text();
    return {
      text: tidyExtractedText(text),
      suggestedTitle: file.name.trim().replace(/\.(txt|md)$/i, ""),
    };
  }
  throw new Error("UNSUPPORTED");
}

export const ACCEPTED_FILE_TYPES = ".pdf,.docx,.epub,.fb2,.txt,.md,text/plain,text/markdown,application/pdf,application/x-pdf,application/octet-stream,application/epub+zip,application/x-fictionbook+xml,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
