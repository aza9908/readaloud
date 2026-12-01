import { test } from "node:test";
import assert from "node:assert/strict";
import { ReadingAligner } from "../src/lib/alignment.ts";
import { readingReport } from "../src/lib/readingReport.ts";
import { readingReturnPath, bookserRedirect } from "../src/lib/appAddress.ts";

test("a corrected interim word advances once and recognizer restarts can repeat the same word", () => {
  const a = new ReadingAligner(); a.setPage(["дом","дом","сад"]);
  assert.equal(a.feed("","шум").matched,0);
  assert.equal(a.feed("","дом").matched,1);
  assert.equal(a.feed("дом","").advanced,0);
  a.beginRecognition();
  assert.equal(a.feed("дом","").matched,1);
  assert.equal(a.feed("дом сад","").matched,1);
});
test("skipped positions are separate from words actually matched", () => {
  const a = new ReadingAligner(); a.setPage(["книга","цветок","окно"]);
  const second=a.feedSegment("цветок");
  assert.equal(second.advanced,2); assert.equal(second.matched,1);
  a.seek(3); assert.equal(a.cursor,3);
});
test("migrated guest bookmarks go directly to the same book; only local reading routes can be restored", () => {
  const url=new URL("https://readai-4f87b.web.app/read/book?profile=child#pg");
  const redirect = new URL(bookserRedirect(url,false,{isAnonymous:true,uid:"guest-1"},false,true));
  assert.equal(redirect.origin + redirect.pathname,"https://bookser.airl.kz/guest-transfer");
  assert.equal(redirect.searchParams.get("next"),"/read/book?profile=child#pg");
  assert.equal(redirect.hash,"#family=guest-1");
  for (const path of ["//example.org","/guest-transfer","/math","/\\example.org"]) assert.equal(readingReturnPath(path),"/profiles");
});
test("day totals survive an old session resumed later and exclude inconclusive sound attempts from assessed results",()=>{
  const rows=[{startedAt:Date.UTC(2026,10,1,10),updatedAt:Date.UTC(2026,10,30,10),wordsRead:50,durationMs:120000,
    legacyDay:"2026-11-01",days:{"2026-11-30":{words:20,ms:60000,skipped:3,matched:2,practice:1,unclear:4}},
    completed:true,quiz:{correct:2,total:3}}];
  const recent=readingReport(rows,"2026-11-24","2026-11-30");
  assert.deepEqual([recent.words,recent.ms,recent.pace,recent.skipped,recent.books,recent.correct,recent.questions],[20,60000,20,3,1,2,3]);
  assert.deepEqual([recent.matched,recent.practice,recent.unclear],[2,1,4]);
  assert.equal(readingReport(rows).words,50); assert.equal(readingReport(rows).activeDays.size,2);
});

test("native result lists emit final utterances once and tolerate a renewed list after a pause", async () => {
  const { SpeechResults } = await import("../src/lib/speechResults.ts");
  const stream = new SpeechResults();
  const item = (text, isFinal) => ({0:{transcript:text},isFinal});
  const read = (resultIndex, ...results) => stream.read({resultIndex,results});
  assert.deepEqual(read(0,item("the book",false)),{utterances:[],interim:"the book"});
  assert.deepEqual(read(0,item("the book",true),item("is red",false)),{utterances:["the book"],interim:"is red"});
  assert.deepEqual(read(1,item("the book",true),item("is red",true)),{utterances:["is red"],interim:""});
  assert.deepEqual(read(1,item("the book",true),item("is red",true)),{utterances:[],interim:""});
  assert.deepEqual(read(0,item("and blue",true)),{utterances:["and blue"],interim:""});
});
