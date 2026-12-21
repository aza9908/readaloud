// Package only version-controlled editorial text with the server. No Firestore, profile or runtime user inputs.
import { readFileSync, writeFileSync } from "node:fs";
const books = ["libraryBooks","starterBooks"].flatMap(file =>
  JSON.parse(readFileSync(new URL("../src/lib/"+file+".json", import.meta.url), "utf8"))
).map(({id,title,language,pages,band}) => ({id,title,language,pages,band}));
if (new Set(books.map(b=>b.id)).size !== books.length || books.some(b =>
    !/^[a-z0-9-]+$/.test(b.id) || !["ru","kk","en"].includes(b.language) || !Array.isArray(b.pages) ||
    b.pages.some(page => typeof page !== "string" || /@|https?:|\d{7}/iu.test(page)))) throw Error("Review the bundled reading catalogue");
writeFileSync(new URL("../server/reading-public.json", import.meta.url), JSON.stringify(books)+"\n");
