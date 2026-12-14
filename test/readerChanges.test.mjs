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

import { VerifiedReadingCursor, UNKNOWN_WORD } from "../src/lib/verifiedReading.ts";
test("reading holds on omissions, sound substitutions and guesses in all three languages", () => {
  // The heard word is the next page word here; with ruReadOn (off by default) a Russian page follows a
  // reader who goes on to it at once, never crediting the word left out: checked both ways.
  const ruReadOn = VerifiedReadingCursor.rules.ruReadOn;
  const pairs = [["кот","кит"],["дом","дым"],["қол","кол"],["ұн","үн"],["тіл","тил"],["coat","goat"],["всё","все"],["осёл","осел"],["нёбо","небо"],["bird","birds"],["кітап","кіта"]];
  VerifiedReadingCursor.rules.ruReadOn = 0;
  for (const [reference, heard] of pairs) {
    const c = new VerifiedReadingCursor(); c.setPage([reference, heard]);
    assert.equal(c.preview(heard),0); assert.equal(c.confirm(heard).matched,0);
    assert.equal(c.cursor,0); assert.equal(c.confirm(reference).matched,1);
  }
  VerifiedReadingCursor.rules.ruReadOn = 1;
  for (const [reference, heard] of pairs) {
    const c = new VerifiedReadingCursor(); c.setPage([reference, heard]);
    const result = c.confirm(heard);
    assert.ok(!(result.matched && !result.skipped.includes(0) && c.cursor >= 1 && result.skipped.length === 0), `${reference} is never credited from «${heard}»`);
    if (result.advanced) assert.deepEqual(result.skipped, [0]);
  }
  VerifiedReadingCursor.rules.ruReadOn = 0;
  const readOn = VerifiedReadingCursor.rules.readOn;
  VerifiedReadingCursor.rules.readOn = 0;
  const c = new VerifiedReadingCursor(); c.setPage("в лесу под елью спал серый ёж".split(" "));
  assert.equal(c.confirm("серый ёж").advanced,0);
  assert.equal(c.confirm("в лесу елью спал серый ёж").advanced,2);
  assert.equal(c.confirm("[unk] елью").matched,0);
  assert.equal(c.confirm("под елью спал серый еж").matched,5);
  // readOn: the omission holds the page once; on the next attempt the reader is followed past «под».
  VerifiedReadingCursor.rules.readOn = readOn;
  const r = new VerifiedReadingCursor(); r.setPage("в лесу под елью спал серый ёж".split(" "));
  assert.equal(r.confirm("в лесу елью спал серый ёж").advanced,2);
  const on = r.confirm("[unk] елью");
  assert.deepEqual(on.skipped,[2]); assert.equal(on.matched,1);
  VerifiedReadingCursor.rules.ruReadOn = ruReadOn;
});
test("interim corrections, repeated words, late page events and punctuation do not inflate metrics", () => {
  const c = new VerifiedReadingCursor(); c.setPage(["«Дом,", "дом!", "—", "из-за", "ели»"]);
  assert.equal(c.preview("дом дом"),3); assert.equal(c.cursor,0);
  assert.equal(c.confirm("том").matched,0); assert.equal(c.cursor,0);
  assert.equal(c.confirm("дом дом").matched,2); assert.equal(c.cursor,3);
  assert.equal(c.confirm("из").matched,0);
  assert.equal(c.confirm("из за ели").matched,2); assert.equal(c.isPageComplete,true);
  c.setPage(["один","два"]); c.preview("один"); c.setPage(["один","три"]);
  assert.equal(c.confirm("один").matched,0);
  assert.equal(c.confirm("один").matched,1);
});
test("a low-confidence native final cannot become reading credit", async () => {
  const { SpeechResults } = await import("../src/lib/speechResults.ts");
  for (const confidence of [undefined,0,0.52,NaN,0.99]) {
    const track = new SpeechResults();
    assert.deepEqual(track.read({ resultIndex:0, results:[{0:{transcript:"кот",confidence},isFinal:true}]},.82).utterances, [confidence === .99 ? "кот" : "[unk]"]);
  }
});

test("a revised native result list cannot replay its preceding confirmed words", async () => {
  const { SpeechResults } = await import("../src/lib/speechResults.ts");
  const stream = new SpeechResults();
  const item = transcript => ({0:{transcript,confidence:.99},isFinal:true});
  stream.read({resultIndex:0,results:[item("мама"),item("дом")]});
  assert.deepEqual(stream.read({resultIndex:1,results:[item("мама"),item("сад")]}).utterances,["сад"]);
  assert.deepEqual(stream.read({resultIndex:0,results:[item("мама")]}).utterances,[]);
});

test("restarting a line can repeat confirmed words without granting double credit or jumping forward", () => {
  const c = new VerifiedReadingCursor(); c.setPage(["в","лесу","—","под","елью","спал","ёж"]);
  assert.equal(c.confirm("в лесу елью спал ёж").matched,2);
  assert.equal(c.preview("в лесу под елью"),5); assert.equal(c.cursor,3);
  assert.equal(c.confirm("в лесу под елью").matched,2, "the repeated «в лесу» is not credited again");
  assert.equal(c.confirm("елью").matched,0);
  assert.equal(c.confirm("елью спал ёж").matched,2);
  // After a failed attempt the reader follows a child who reads on, crediting only what was heard.
  const on = new VerifiedReadingCursor(); on.setPage(["в","лесу","—","под","елью","спал","ёж"]);
  assert.equal(on.confirm("в лесу елью спал ёж").matched,2);
  const followed = on.confirm("в лесу спал ёж");
  assert.equal(followed.matched,2); assert.deepEqual(followed.skipped,[3,4]);
  c.setPage(["дом","кот","кит"]);c.confirm("дом");c.seek(2);
  assert.equal(c.confirm("кот кит").matched,0);
});

test("a short word the recogniser did not hear does not stop the reader, and is never credited", () => {
  // Said on their own, «на», «и», «в» often come back as nothing at all. Freezing on them stopped
  // children mid-page, so the reader follows when the next word is heard exactly.
  const cursor = new VerifiedReadingCursor();
  cursor.setPage("Братья присели на корточки и посмотрели на ворота.".split(" "));
  assert.equal(cursor.confirm("братья присели",false).matched,2);
  const read = cursor.confirm("братья присели корточки и посмотрели на ворота");
  assert.equal(cursor.isPageComplete,true);
  assert.deepEqual(read.skipped,[2], "«на» is skipped, not credited");
  assert.equal(read.matched,5);
  // A longer word that was not read still stops the reader.
  const hold = new VerifiedReadingCursor();
  hold.setPage("Братья присели на корточки и посмотрели".split(" "));
  assert.equal(hold.confirm("братья присели на и посмотрели").matched,3);
  assert.equal(hold.wordAt(hold.cursor),"корточки");
});

test("a cumulative stream adds words once and clears buffered speech at a new page", () => {
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(["кот","кит","кот"]);
  assert.equal(cursor.confirm("кот",false).matched,1);
  assert.equal(cursor.confirm("кот кот",false).matched,0);
  assert.equal(cursor.confirm("кот кот кот").matched,0);
  assert.equal(cursor.confirm("кит",false).matched,1);
  assert.equal(cursor.confirm("кит",false).matched,0);
  cursor.setPage(["кит","в","лесу"]);
  assert.equal(cursor.confirm("кит кот").matched,0);
  assert.equal(cursor.confirm("кит в лесу").matched,3);
});

test("Kazakh ASR word breaks preserve full words and case endings", () => {
  const c = new VerifiedReadingCursor();
  c.setPage("Ер Төстік ержеткенде ағаларын іздеуге шығады.".split(" "));
  const wrong = c.confirm("ертөстік ер жеткенде ағаларының іздеуге шығады");
  assert.equal(wrong.matched,3);
  assert.equal(wrong.accepted,false);
  assert.equal(c.wordAt(c.cursor),"ағаларын");
  const second = c.confirm("аға лары");
  assert.equal(second.matched,0);
  // A word that failed twice is left behind, remembered as a struggle and never credited.
  assert.deepEqual(second.skipped,[3]);
  assert.deepEqual(second.struggled,[3]);
  assert.equal(second.advanced,1);
  assert.equal(c.wordAt(c.cursor),"іздеуге");
  assert.equal(c.confirm("іздеуге шығады").matched,2);
  assert.equal(c.isPageComplete,true);
  c.seek(3);
  assert.equal(c.confirm("аға ларын").matched, 1, "the full case ending can arrive in a separate token");
});
test("a word that fails twice is passed over so the page keeps moving, in every language", () => {
  const en = new VerifiedReadingCursor(); en.setPage("The squirrel gathered acorns.".split(" "));
  assert.equal(en.confirm("the").advanced, 1);
  assert.equal(en.confirm("skewer").advanced, 0, "first miss: the child tries again");
  const pass = en.confirm("squeal");
  assert.equal(pass.advanced, 1);
  assert.deepEqual(pass.skipped, [1]);
  assert.equal(pass.mismatch, "", "no retry hint once the word is left behind");
  assert.equal(en.wordAt(en.cursor), "gathered");
  assert.equal(en.confirm("gathered acorns").matched, 2);
  // Silence or an unrecognisable sound is not an attempt.
  const kk = new VerifiedReadingCursor(); kk.setPage("Бүркіт биік ұшады.".split(" "));
  kk.confirm("бүркіш"); kk.confirm(UNKNOWN_WORD); kk.confirm(UNKNOWN_WORD);
  assert.equal(kk.wordAt(kk.cursor), "Бүркіт");
  assert.equal(kk.confirm("бүркім").advanced, 1);
  assert.equal(kk.wordAt(kk.cursor), "биік");
});

test("Kazakh reading adapts the pause and refresh timing to new acoustic word intervals", async () => {
  const { ReadingPace, CtcReading } = await import("../src/lib/kazakhReadingPace.js");
  const pace = new ReadingPace();
  const words = (interval) => Array.from({length:6}, (_,i)=>({text:"сөз",start:interval*i}));
  const baseline = pace.waitForPause;
  pace.observe(words(.24),0);
  const fast = {pause: pace.waitForPause, probe: pace.probeInterval};
  assert.ok(fast.pause < baseline);
  pace.observe(words(1.18),5);
  assert.ok(pace.waitForPause > fast.pause + 0.2);
  assert.ok(pace.waitForPause < 1);
  assert.ok(pace.probeInterval > fast.probe);
  const slow = pace.waitForPause;
  pace.observe(words(.22),12);
  pace.observe(words(.22),16);
  assert.ok(pace.waitForPause < slow);
  assert.ok(pace.probeInterval < 0.7);
  const rapid = pace.waitForPause;
  pace.observe([{text:"ағаларын",start:.15,end:1.18}],20,true);
  assert.ok(pace.waitForPause > rapid);

  const reading = new CtcReading(new ReadingPace());
  const result = (text) => ({text, tokens:[...text], timestamps:[...text].map((_,i)=>i*.04)});
  assert.equal(reading.read(result("ағаларын ізд"),0,1.2,0,false).text,undefined);
  assert.equal(reading.read(result("ағаларын іздеуге шы"),0,2.3,0,false).text,"ағаларын");
  assert.equal(reading.read(result("ағаларын іздеуге шығады"),0,3.2,0,true).text,"ағаларын іздеуге шығады");
});

test("Kazakh live reading trims credited audio and can revise an unaccepted hypothesis", async () => {
  const { ReadingPace, CtcReading } = await import("../src/lib/kazakhReadingPace.js");
  const reading = new CtcReading(new ReadingPace());
  const cursor = new VerifiedReadingCursor();
  cursor.setPage("бала ағаларын іздеуге шығады бала үйіне келді".split(" "));
  const result = (text, start = 0) => {
    const tokens = [...text];
    let word = start, i = 0;
    const timestamps = tokens.map(token => {
      if (token === " ") { word += 0.8; i = 0; return word - 0.05; }
      return word + 0.035*i++;
    });
    return {text, tokens, timestamps};
  };
  const wrong = reading.read(result("бала ағаларының іздеуге"),0,3,0,false);
  assert.equal(cursor.confirm(wrong.text,false).accepted,false);
  assert.equal(reading.closed.length,0);
  const corrected = reading.read(result("бала ағаларын іздеуге шығады бала"),0,4,0,false);
  assert.equal(cursor.confirm(corrected.text,false).accepted,true);
  assert.ok(corrected.cut > 0);
  reading.closed = corrected.verified;
  assert.equal(cursor.cursor,4);
  // The repeated “бала” is new speech after the credited time, not the earlier word.
  const completed = reading.read(result("іздеуге шығады бала үйіне келді"),1.6,6,0,true);
  assert.equal(cursor.confirm(completed.text).matched,3);
  assert.equal(cursor.isPageComplete,true);
});
test("ё written as е and numbers written as digits still verify the same word", () => {
  const c = new VerifiedReadingCursor(); c.setPage("Он пошёл к трём поросятам и нашёл ещё 2 яблока".split(" "));
  assert.equal(c.confirm("он пошел к 3 поросятам").matched, 5);
  assert.equal(c.confirm("и нашел еще два яблока").matched, 5);
  assert.equal(c.isPageComplete, true);
  const kk = new VerifiedReadingCursor(); kk.setPage("Олардың сегіз ұлы бар еді".split(" "));
  assert.equal(kk.confirm("олардың 8 ұлы бар еді").matched, 5);
  const en = new VerifiedReadingCursor(); en.setPage("I saw 3 little pigs".split(" "));
  assert.equal(en.confirm("i saw three little pigs").matched, 5);
  for (const [reference, heard] of [["три","4"],["2","три"],["всё","все"],["один","одна"],["семью","7"]]) {
    const w = new VerifiedReadingCursor(); w.setPage([reference]);
    assert.equal(w.confirm(heard).matched, 0, `${reference} must not verify ${heard}`);
  }
});
test("the reading streak counts verified words, celebrates milestones once and resets on a miss", async () => {
  const { createComboStore, pageStars, comboHeat } = await import("../src/lib/readingCombo.ts");
  const combo = createComboStore(); let calls = 0; combo.subscribe(() => calls++);
  assert.equal(combo.add(3), null); assert.equal(combo.add(2), 5); assert.equal(combo.add(4), null);
  assert.equal(combo.add(12), 20); assert.equal(combo.get(), 21); assert.equal(comboHeat(combo.get()), 3);
  combo.reset(); assert.equal(combo.get(), 0); assert.equal(combo.best(), 21); combo.reset();
  assert.equal(calls, 5); assert.equal(combo.add(0), null);
  assert.equal(pageStars(32, 32, 0), 3); assert.equal(pageStars(32, 32, 3), 2);
  assert.equal(pageStars(27, 32, 2), 2); assert.equal(pageStars(15, 32, 9), 1); assert.equal(pageStars(0, 32, 0), 0);
});
test("Shyraq encourages in Russian, Kazakh and English and never repeats the scolding kind", async () => {
  const { stuckLine, streakLine, TRY_AGAIN, DONT_GIVE_UP } = await import("../src/lib/shyraqLines.ts");
  for (const language of ["ru", "kk", "en"]) {
    assert.ok(TRY_AGAIN[language].includes(stuckLine(language, 2, 4)));
    assert.ok(DONT_GIVE_UP[language].includes(stuckLine(language, 3, 4)));
    assert.equal(stuckLine(language, 5, 9), stuckLine(language, 5, 9));
    assert.match(streakLine(language, 20), /20/);
  }
  assert.match(stuckLine("ru", 3, 0) + stuckLine("ru", 3, 1) + stuckLine("ru", 3, 2), /Не сдавайся/);
  assert.match(DONT_GIVE_UP.kk.join(" "), /Берілме/);
});
test("a stray short sound between words does not stop the cursor, an omitted word still does", () => {
  const c = new VerifiedReadingCursor(); c.setPage("работа моряков традиционно заключается в том".split(" "));
  assert.equal(c.confirm("работа моряков с традиционно заключается").matched, 4);
  const omit = new VerifiedReadingCursor(); omit.setPage("в лесу под елью".split(" "));
  assert.equal(omit.confirm("в лесу ну елью").matched, 2, "a stray sound does not replace the skipped «под»");
  const wrong = new VerifiedReadingCursor(); wrong.setPage(["на", "столе"]);
  const followed = wrong.confirm("а столе");
  assert.equal(followed.matched, 0, "«а» is not «на»: never credited");
});
test("words heard after the verified ones are reported as a tail for instant feedback", async () => {
  const { ReadingPace, CtcReading } = await import("../src/lib/kazakhReadingPace.js");
  const timed = (words, gap) => {
    const tokens = [], timestamps = [];
    words.forEach((word, w) => { if (w) { tokens.push(" "); timestamps.push(w * gap - .05); }
      [...word].forEach((ch, i) => { tokens.push(ch); timestamps.push(w * gap + .035 * i); }); });
    return { text: words.join(" "), tokens, timestamps };
  };
  const update = new CtcReading(new ReadingPace()).read(timed(["бала", "үйіне"], .8), 0, 1.0, 0, false);
  assert.equal(update.verified?.map(w => w.text).join(" "), "бала");
  assert.deepEqual(update.tail, ["үйіне"], "the word still being spoken is shown, not credited");
});
test("one misheard word does not freeze the page: the reader follows the child, without credit", () => {
  const c = new VerifiedReadingCursor();
  c.setPage("Интернет жалпы және адамдар арасындағы байланыс элементтерін біріктіреді".split(" "));
  c.confirm("интернет жалпы және адамдар", true);
  assert.equal(c.cursor, 4);
  // «арасындағы» was heard as «басындағы»: no credit, cursor waits.
  assert.equal(c.confirm("басындағы", true).advanced, 0);
  // The child reads on: the next utterance starts with the following page words.
  const next = c.confirm("байланыс элементтерін", true);
  assert.equal(c.cursor, 7);
  assert.deepEqual(next.skipped, [4], "«арасындағы» is skipped, not credited");
  assert.equal(next.matched, 2, "only the words actually heard are credited");
});
test("a misread word is skipped only after it failed once and the child clearly reads on", () => {
  const c = new VerifiedReadingCursor();
  c.setPage("Дед посадил репку и стал её поливать".split(" "));
  const first = c.confirm("дед посадил ретку и стал", true);
  assert.equal(c.cursor, 2, "the first misread holds on «репку»");
  assert.equal(first.matched, 2);
  const r = c.confirm("ретку и стал её", true);
  assert.equal(c.wordAt(c.cursor), "поливать");
  assert.deepEqual(r.skipped, [2], "after a failed attempt the reader follows the child");
  assert.equal(r.matched, 3, "«и стал её» credited, «репку» not");
});
test("a short chance match never skips a word", () => {
  const c = new VerifiedReadingCursor();
  c.setPage("Мама мыла раму и пела".split(" "));
  const r = c.confirm("папа и", true);
  assert.equal(c.cursor, 0, "«и» alone is not evidence that «Мама мыла» were read");
  assert.equal(r.advanced, 0);
  // Reading a different text entirely credits nothing.
  const other = new VerifiedReadingCursor();
  other.setPage("Мама мыла раму".split(" "));
  assert.equal(other.confirm("кошка спит на окне", true).advanced, 0);
});
test("after a failed first word, the reader finds where the child is and follows", () => {
  const c = new VerifiedReadingCursor();
  c.setPage("Старуха наскребла муки, замесила тесто и испекла румяный колобок.".split(" "));
  assert.equal(c.confirm("старува", true).advanced, 0);
  const r = c.confirm("замесила", true);
  assert.equal(c.wordAt(c.cursor), "тесто");
  assert.deepEqual(r.skipped, [0, 1, 2]);
  assert.equal(r.matched, 1);
  // The same long word earlier in the skipped stretch is not evidence.
  const twice = new VerifiedReadingCursor();
  twice.setPage("колобок катится колобок поёт".split(" "));
  twice.confirm("колобак", true);
  assert.equal(twice.confirm("колобок", true).advanced, 1, "this is the first «колобок», read again");
});
test("an unheard «со» between two words is passed when the next word is heard", () => {
  const c = new VerifiedReadingCursor();
  c.setPage("Жили-были старик со старухой.".split(" "));
  c.confirm("жили были старик", true);
  const r = c.confirm("старухой", true);
  assert.equal(c.isPageComplete, true);
  assert.deepEqual(r.skipped, [2]);
});
test("in English an omitted short first word still holds the page", () => {
  const c = new VerifiedReadingCursor(); c.setPage("We saw flowers.".split(" "));
  assert.equal(c.confirm("saw flowers").advanced, 0);
  assert.equal(c.confirm("we flowers").matched, 1);
});
