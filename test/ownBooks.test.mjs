// «Мои книги»: FB2 import, the copy in three languages, the mode routes and the listening cap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import { fb2Text, importFile } from "../src/lib/fileImport.ts";
import { pagePhotoBlob, photoMime } from "../src/lib/pagePhotos.ts";
import { myBooksCopy } from "../src/lib/myBooksCopy.ts";
import { readModePath, isOwnBook } from "../src/lib/myBooks.ts";

// Small real PDFs exercise both PDF.js modules, without network or customer files.
function pdfFixture(...pages) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const content of pages) {
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 240] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  let pdf = "%PDF-1.4\n";
  let xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  objects.forEach((object, i) => {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  return pdf + xref + `trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\nstartxref\n${pdf.length}\n%%EOF\n`;
}

test("PDF: short pages and split font runs survive missing or misleading file metadata", async () => {
  const pdf = pdfFixture("BT /F1 12 Tf 16 200 Td (Book) Tj (ser reads.) Tj ET");
  for (const [name, type] of [["Book.PDF", ""], ["Book", "application/pdf"], ["Book", ""],
    ["Book.bin", "application/octet-stream"], ["Book.txt", "text/plain"]]) {
    const result = await importFile(new File([pdf], name, { type }));
    assert.equal(result.text, "Bookser reads.");
    assert.equal(result.noTextLayer, false);
    assert.equal(result.pageCount, 1);
  }
});

test("PDF: image-only and mixed pages retain OCR positions without losing selectable text", async () => {
  const image = "q 100 0 0 100 0 0 cm BI /W 1 /H 1 /BPC 8 /CS /RGB /F /AHx ID 123456> EI Q";
  const scan = await importFile(new File([pdfFixture(image, image + " BT /F1 12 Tf 16 20 Td (2) Tj ET")], "Scan.pdf"));
  assert.equal(scan.noTextLayer, true);
  assert.equal(scan.text, "");
  const mixed = await importFile(new File([pdfFixture("BT /F1 12 Tf 16 200 Td (Title) Tj ET", image,
    "BT /F1 12 Tf 16 200 Td (The end.) Tj ET")], "Tale.pdf"));
  assert.deepEqual(mixed.pdfPages, ["Title", "", "The end."]);
  assert.equal(mixed.text, "Title\n\nThe end.");
  assert.equal(mixed.noTextLayer, false);
});

test("a damaged PDF reports a file error and does not block a second import", async () => {
  await assert.rejects(importFile(new File(["%PDF-1.5\nbroken"], "Bad.pdf")), { name: "InvalidPDFException" });
  const result = await importFile(new File(["A plain text book."], "Book.txt", { type: "text/plain" }));
  assert.equal(result.text, "A plain text book.");
});

test("phone photo types are selected by their bytes, including JPEG converted from HEIC", async () => {
  const formats = [
    ["\xff\xd8\xff\xe0", "image/jpeg"],
    ["\x89PNG\r\n\x1a\n", "image/png"],
    ["RIFF\x08\0\0\0WEBP", "image/webp"],
    ["\0\0\0\x18ftypmif1\0\0\0\0mif1heic", "image/heic"],
    ["\0\0\0\x10ftypmif1\0\0\0\0", "image/heif"],
    ["\0\0\0\x18ftypavif\0\0\0\0avifmif1", "image/avif"],
  ];
  for (const [header, type] of formats) {
    const bytes = Uint8Array.from(header, char => char.charCodeAt(0));
    for (const wrong of ["", "application/octet-stream", "image/heic"]) {
      const pic = await pagePhotoBlob(new File([bytes], "IMG_0001.HEIC", { type: wrong }));
      assert.equal(pic.type, type);
      assert.deepEqual(new Uint8Array(await pic.arrayBuffer()), bytes);
    }
  }
  for (const notPhoto of ["", "%PDF-1.3", "<svg/>", "BMW", "\0\0\0\x18ftypqt  \0\0\0\0qt  "]) {
    const file = new File([notPhoto], "image.jpg", { type: "image/jpeg" });
    assert.equal(await photoMime(file), null);
    await assert.rejects(pagePhotoBlob(file), /unsupported-photo/);
  }
});

test("unlabelled DOCX, FB2 and TXT picked from mobile storage keep the original text", async () => {
  const docx = zipSync({ "word/document.xml": strToU8("<w:p><w:r><w:t>Кішкентай аю.</w:t></w:r></w:p>") });
  for (const [bytes, type, expected] of [
    [docx, "application/octet-stream", "Кішкентай аю."],
    ["<FictionBook><body><p>Маленький медведь.</p></body></FictionBook>", "", "Маленький медведь."],
    ["Little bear.", "text/plain", "Little bear."],
  ]) {
    assert.equal((await importFile(new File([bytes], "document", { type }))).text, expected);
  }
  await assert.rejects(importFile(new File([zipSync({ "notes.txt": strToU8("not a book") })], "book.docx")), /UNSUPPORTED/);
});

test("EPUB respects the spine order, including relative links, without the navigation or repeated headings", async () => {
  const data = zipSync({
    "META-INF/container.xml": strToU8('<rootfile full-path="OPS/content.opf"/>'),
    "OPS/content.opf": strToU8('<manifest><item id="start" href="text/Z%20page.xhtml"/><item href="../last.xhtml" id="end"/></manifest><spine><itemref idref="start"/><itemref idref="end"/></spine>'),
    "OPS/text/Z page.xhtml": strToU8("<head><title>Header</title></head><p>First page.</p>"),
    "last.xhtml": strToU8("<p>Last page.</p>"),
    "OPS/nav.xhtml": strToU8("<p>Index</p>"),
    "OPS/illustrations.png": new Uint8Array(128),
  });
  assert.equal((await importFile(new File([data], "Book", { type: "application/octet-stream" }))).text, "First page.\n\nLast page.");
});

test("FB2: title, paragraphs and verse of the story bodies; notes and pictures left out", () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?><FictionBook><description><title-info><book-title>Колобок &amp; друзья</book-title></title-info></description>
<body><title><p>Колобок</p></title><section><p>Жили-были <emphasis>старик</emphasis> со старухой.</p><poem><stanza><v>Я Колобок, Колобок!</v></stanza></poem></section></body>
<body name="notes"><section><p>Примечание переводчика.</p></section></body><binary id="c.jpg">AAAA</binary></FictionBook>`;
  const { text, title } = fb2Text(xml);
  assert.equal(title, "Колобок & друзья");
  assert.equal(text, "Колобок\n\nЖили-были старик со старухой.\n\nЯ Колобок, Колобок!");
});

test("every «Мои книги» line exists in Russian, Kazakh and English; no Cyrillic in English, no Russian left in Kazakh", () => {
  const keys = Object.keys(myBooksCopy.ru);
  for (const language of ["kk", "en"]) assert.deepEqual(Object.keys(myBooksCopy[language]).sort(), [...keys].sort(), language);
  const sample = value => typeof value === "function" ? value(3, 5) : value;
  for (const key of keys) {
    assert.doesNotMatch(sample(myBooksCopy.en[key]), /[\u0400-\u04ff]/u, "en." + key);
    if (key !== "shelf") assert.notEqual(sample(myBooksCopy.kk[key]), sample(myBooksCopy.ru[key]), "kk." + key);
  }
});

test("own books open the chooser; the modes have their own addresses", () => {
  assert.equal(readModePath("b1", "aloud", "p 1"), "/read/b1?profile=p%201");
  assert.equal(readModePath("b1", "listen", "p"), "/read/b1/listen?profile=p");
  assert.equal(readModePath("b1", "self", "p"), "/read/b1/self?profile=p");
  assert.equal(isOwnBook({ isCustom: true }), true);
  assert.equal(isOwnBook({ isCustom: true, starterTag: "starter" }), false, "an installed starter is a library book");
  assert.equal(isOwnBook({ isCustom: false }), false);
});
