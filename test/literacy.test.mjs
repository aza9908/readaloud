import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { passagesFor, readingPlan, validItem } from "../server/readingPlan.mjs";
import { retellService } from "../server/retell.mjs";
import { saveCheckpoint } from "../server/checkpoint.mjs";
import { buildTasks, chapterTask, remainingTasks } from "../src/lib/readingTasks.ts";
import { canUseGradeFour, gradeFourLength, processes, retellCheckpoints, scoreSkills } from "../src/lib/literacy.ts";
import { MODO_MS, practicePaper, practiceScore, secondsLeft } from "../src/lib/modo.ts";
import { readingReport } from "../src/lib/readingReport.ts";

const books = JSON.parse(readFileSync(new URL("../seed/books.full.json", import.meta.url)));
const counts = list => processes.map(p => list.filter(q => q.process === p).length);
const input = (book, age) => ({ language: book.language, guideLanguage: book.language, age, title: book.title, text: book.pages.join("\n\n") });

test("each offline book uses four processes, verbatim evidence and age-appropriate vocabulary", () => {
  for (const book of books) {
    for (const age of [6, 7, 8, 9, 10, 14]) {
      const args = input(book, age);
      const tasks = buildTasks(args, book.glossary);
      assert.deepEqual(counts(tasks), age < 8 ? [4,3,1,2] : [2,3,3,2], book.title);
      for (const q of tasks) {
        assert.ok(q.answer && q.question && q.evidence, book.title + " " + q.task);
        assert.ok(q.evidence.split("\n\n").every(s => args.text.includes(s)), book.title);
        assert.equal(q.choices.filter(a => a === q.answer).length, 1);
        assert.ok(new Set(q.choices).size >= 2, book.title);
        if (["meaning", "synonym", "antonym"].includes(q.task)) {
          const word = /«([^»]+)»/u.exec(q.question)?.[1];
          assert.ok(word && q.evidence.toLowerCase().includes(word.toLowerCase()), book.title + " " + q.task);
        }
      }
      assert.equal(tasks.some(t => t.task === "meaning"), age >= 8);
      assert.equal(tasks.some(t => t.task === "compare"), age >= 10);
      if (age >= 10) assert.ok(tasks[6].otherText, book.title);
    }
  }
});

test("young readers see the actual illustrated scenes, no artwork invented for a plain text", () => {
  const args = input(books[0], 7);
  const scenes = books[0].pages.slice(0,2).map((passage,i) => ({ label: "scene " + i, src: "scene" + i + ".webp", passage }));
  const task = buildTasks(args, [], [], scenes)[8];
  assert.equal(task.pictures[task.answer], scenes[1].src);
  assert.equal(task.evidence, scenes[1].passage);
  assert.ok(!buildTasks(args)[8].pictures);
  const samples = passagesFor(Array.from({length:300},(_,i)=>"Фраза " + i + " " + "Книга ".repeat(75)).join("\n"));
  assert.ok(samples[0].startsWith("Фраза 0 ") && samples.at(-1).startsWith("Фраза 299 "));
  assert.ok(samples.length <= 80 && samples.join("").length <= 12000);
});

test("the server isolates languages and ages, checks evidence, and retains the legacy question contract", async () => {
  const passages = ["В поле росла репка.", "Дед позвал бабку."];
  const item = {task:"opening",question:"Где росла репка?",answer:"В поле",wrongOne:"На окне",wrongTwo:"В лесу",word:"",otherText:"",passage:0};
  const slot = readingPlan(7)[0];
  for (const bad of [{passage:-1},{passage:2},{wrongOne:"в поле!"},{task:"meaning"},{otherText:"лишний текст"},{question:"<script>"}]) {
    assert.equal(validItem({...item,...bad},slot,passages,()=>true),false);
  }
  assert.equal(validItem({...item,task:"synonym",word:"морковь"},readingPlan(9)[4],passages,()=>true),false);
  let calls = 0;
  const service = retellService({apiKey:"fixture", fetcher: async (_url,init) => {
    calls++;
    assert.ok(!init.body.includes("private-profile-name"));
    const value = { items:[item,{...item,task:"detail",question:"Что выросло?",passage:8}] };
    return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(value)}]}}]}));
  }});
  const body = { format:"reading-v2", age:7, language:"ru", text:passages[0], passages, title:"Репка", name:"private-profile-name" };
  const call = change => service("u","questions",{...body,...change});
  const answer = await call({});
  assert.equal(answer.items[0].answer,item.answer);
  assert.equal(answer.items[1],null);
  await call({}); await call({age:8}); await call({guideLanguage:"kk"});
  assert.equal(calls,3);
  await assert.rejects(call({passages:["x".repeat(561)]}));
  const old = await retellService({})("u","questions",{...body,format:undefined});
  assert.ok(Array.isArray(old.questions));
  const local = buildTasks({...body,guideLanguage:"ru",text:passages.join("\n")}, [], answer.items);
  assert.equal(local[0].evidence,passages[0]);
  assert.ok(local[1].evidence && local[1].question !== "Что выросло?");
});

test("two real grade four texts in each practice, 10 questions, comparison prompts and a real deadline", () => {
  for (const language of ["kk","ru"]) {
    const {texts,questions} = practicePaper(language);
    assert.equal(texts.length,2);
    for (const t of texts) assert.ok(gradeFourLength(t.paragraphs));
    assert.deepEqual(counts(questions),[2,3,3,2]);
    assert.equal(questions.filter(q=>q.evidence.length===2).length,2);
    assert.ok(questions.every(q=>q.evidence.every(Boolean) && q.choices.length===3 && q.choices.includes(q.answer)));
    assert.equal(practiceScore(language,questions.map(q=>q.answer)).correct,10);
    assert.equal(practiceScore(language,[]).correct,0);
  }
  for (const lang of ["ru","kk","en"]) assert.ok(books.some(b=>b.language===lang && b.band==="10-11" && gradeFourLength(b.pages)));
  assert.equal(MODO_MS, 1200000);
  assert.equal(secondsLeft(MODO_MS,1199999),1);
  assert.equal(secondsLeft(MODO_MS,1200500),0);
  for(let n=2;n<=100;n++) {
    const marks = [...retellCheckpoints(n)];
    assert.ok(marks.length>=1 && marks.length<=2 && marks.every(k=>k>=0 && k<n-1));
  }
  assert.equal(retellCheckpoints(1).size,0);
});

test("first answers, retries, silent practice, legacy books and oral accuracy are kept separate", () => {
  const score = scoreSkills(readingPlan(9), [{correct:true,retry:true},{correct:true}]);
  assert.deepEqual(score.skills.fact,{correct:1,corrected:1,total:2});
  assert.deepEqual([score.correct,score.corrected,score.total],[1,1,10]);
  const now = Date.UTC(2026,11,10,12);
  const session = {startedAt:now,updatedAt:now,wordsRead:40,durationMs:60000,quiz:score,completed:false,
    days:{"2026-12-10":{words:40,ms:60000,oralConfirmed:40,oralTotal:50,skipped:73}}};
  const stats = readingReport([session, {...session, wordsRead:0,durationMs:0,days:{},completed:true,quiz:{correct:2,total:3}}]);
  assert.deepEqual([stats.pace,stats.accuracy,stats.books,stats.skills.fact.correct,stats.skills.fact.corrected],[40,80,1,1,1]);
  assert.equal(readingReport([session],"2026-12-11").accuracy,null);
  assert.equal(readingReport([{...session, days:{}}]).accuracy,null);
});

test("server checkpoints do not count a repeated snapshot twice or let manual skips affect oral accuracy", () => {
  const data = { currentPage:0, currentWordIndex:12, wpm:30, wordsRead:3, skippedWords:9, durationMs:6000, oralConfirmed:3, oralTotal:4 };
  const snapshot = { uid:"u", profileId:"kid", sessionId:"s", capturedAt:Date.UTC(2026,11,14,12), offset:0, data };
  let saved;
  const store = {document:()=>({data:saved??{}}),commit:(_uid,_pre,writes)=>{saved=writes[0].data;}};
  saveCheckpoint(store,"u",snapshot);
  assert.equal(saved["days.2026-12-14.oralTotal"].amount,4);
  saveCheckpoint(store,"u",snapshot);
  assert.equal(saved["days.2026-12-14.oralTotal"],undefined);
  assert.throws(()=>saveCheckpoint(store,"u",{...snapshot,data:{...data,oralConfirmed:5}}));
});

test("both grade-four activities require the active reader to be at least ten", () => {
  for (const age of [undefined, null, NaN, Infinity, "10", 6, 7, 8, 9, 9.9]) assert.equal(canUseGradeFour(age), false);
  for (const age of [10, 11, 12, 13, 14]) assert.equal(canUseGradeFour(age), true);
});

test("in-story checkpoints use only the finished chapter and count once in the same ten tasks", () => {
  for (const age of [7,10]) for (const book of books) {
    const full = input(book,age), tasks = buildTasks(full,book.glossary);
    let from = 0;
    const attempted = [];
    for (const to of retellCheckpoints(book.pages.length)) {
      const chapter = book.pages.slice(from,to+1).join("\n\n");
      const q = chapterTask({...full, text:chapter},from===0);
      assert.ok(q, book.title);
      assert.ok(q.evidence.split("\n\n").every(p => chapter.includes(p)), book.title);
      assert.ok(q.choices.includes(q.answer), book.title);
      attempted.push(q);
      from = to + 1;
    }
    const combined = [...attempted,...remainingTasks(tasks, attempted)];
    assert.equal(combined.length, 10);
    assert.deepEqual(counts(combined), counts(tasks));
    assert.equal(new Set(combined.map(q=>q.task)).size,10);
    assert.equal(remainingTasks(tasks, []).length,10);
  }
});
