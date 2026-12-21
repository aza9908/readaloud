import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {configuredReadingServices} from "../server/readingAI.mjs";
import {publicWords} from "../server/publicWords.mjs";
import {readingPlan, passagesFor} from "../server/readingPlan.mjs";
import {privateReply} from "../src/lib/privateReply.ts";
import {makeLibraryReader} from "../src/lib/publicReading.ts";
import {storyQuestions,evaluateRetelling,checkStoryAnswer} from "../src/lib/retell.ts";
import {buildTasks} from "../src/lib/readingTasks.ts";

const books = JSON.parse(readFileSync(new URL("../server/reading-public.json",import.meta.url),"utf8"));
const env = {OPENAI_API_KEY:"synthetic-test", BOOKSER_PUBLIC_MATERIALS:"1", GEMINI_API_KEY:"unused"};
const data = {
  ru:["Почему небо голубое?","Синий свет рассеивается в воздухе.","На закате виден красный свет.","Мой выдуманный замок","Какого цвета небо?","зелёный","белый"],
  kk:["Аспан неге көк?","Ауада көк жарық көбірек шашырайды.","Күн батқанда аспан қызарады.","Менің ойдан шығарған сарайым","Аспан қандай түсті?","жасыл","ақ"],
  en:["Why is the sky blue?","Air scatters blue light more strongly.","At sunset the sky can look red.","My imaginary castle","What colour is the sky?","green","white"]
};
function harness(uid, model, options = env) {
  const requests=[], keys=[];
  async function send(url,init) {
    requests.push({url,method:init.method,headers:init.headers,body:init.body});
    if(url.endsWith("/moderations")) return Response.json({results:[{flagged:false}]});
    return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",
      text:JSON.stringify(model(JSON.parse(init.body)))}]}]});
  }
  const routes = configuredReadingServices(options,undefined,send);
  const reader = makeLibraryReader(async key=>{
    keys.push(key);
    return routes.retell(uid,"material",{key});
  });
  return {reader,requests,keys,routes};
}
for (const [language,[topic,answer,more,custom,q,wrongOne,wrongTwo]] of Object.entries(data)) {
  const library=books.filter(b=>b.language===language);
  const book=library.find(b=>language==="kk" ? b.id==="folk-kk-bauyrsaq" : b.band==="6-7");
  const text=book.pages.join("\n\n"), quote=passagesFor(text)[0].slice(0,64);
  const token=quote.match(/[\p{L}’'-]{3,}/u)[0];
  const word=publicWords(books)[language].keys().next().value;
  function model(request) {
    const props=request.text.format.schema.properties;
    if (props.more) return {answer,more};
    if (props.items) return {items:readingPlan(6).map(({task},i)=>({
      task,question:q+" "+token+" "+i,answer,wrongOne,wrongTwo,passage:0,word:token,otherText:""
    }))};
    if (props.cards) return {cards:["who","what","how"].map((kind,i)=>({
      kind,question:q+" "+i,quote,answer,hint:more
    }))};
    return {answer};
  }

  test(language+" — the same editorial job is byte-identical for two unrelated profiles",async()=>{
    const runs=[];
    for (const [name,age,coins] of [["PrivateMarkerLynx",6,825127],["PrivateMarkerSable",14,931927]]) {
      const {reader,keys,requests}=harness("profile-"+name,model);
      const history=[{role:"child",text:name+" "+custom}];
      const profile={language,name,age,coins,title:name,page:book.pages[0],scene:name,history,facts:[{value:name}]};
      const reply=await privateReply({...profile,question:name+" "+topic},reader);
      assert.equal(reply.text,answer);
      const next=await privateReply({...profile,question:topic,history:[...history,{role:"shyraq",text:answer}]},reader);
      assert.equal(next.text,more);
      const cards=await reader.guide(language,text);
      assert.equal(cards.length,3);
      const short=await storyQuestions({...profile,text},reader);
      assert.equal(short.length,3);
      const quiz=await reader.quiz(language,text);
      assert.equal(quiz.filter(Boolean).length,10);
      assert.equal(await reader.definition(language,word),answer);
      const scored=await evaluateRetelling({...profile,text,retelling:name+" "+custom},reader);
      assert.ok(scored.score<100);
      assert.equal(keys.length,4);
      assert.equal(requests.length,12); // four jobs, each with input and output moderation
      for (const r of requests) {
        assert.match(r.url,/^https:\/\/api\.openai\.com\/v1\/(moderations|responses)$/);
        if(r.url.endsWith("/responses")) {
          const body=JSON.parse(r.body);
          assert.equal(body.store,false);
          assert.equal(body.model,"gpt-5.4-mini");
          assert.equal(body.input.length,1);
        }
      }
      for(const forbidden of [name,custom,String(coins),"profile-"+name]) assert.ok(!JSON.stringify({requests,keys}).includes(forbidden));
      runs.push({keys,requests});
    }
    assert.deepEqual(runs[0],runs[1]);
  });

  test(language+" — private texts, answers, legacy clients and contact details never enter moderation or generation",async()=>{
    const {reader,requests,keys,routes}=harness("invented",model,{...env,BOOKSER_OPENAI_ZDR_CONFIRMED:"1"});
    const marker="PrivateMarkerLynx";
    const fiction={ru:"Кот нашёл клубок. Клубок упал под стол. Щенок принёс клубок.",kk:"Мысық жіп тапты. Жіп үстелдің астына түсті. Күшік жіпті әкелді.",en:"The cat found some yarn. The yarn fell under the table. The puppy brought it back."};
    const input={language,age:8,title:marker,text:fiction[language]+" "+custom+" "+marker+".",retelling:marker+" "+custom};
    const reply=await privateReply({...input,question:topic+" 12345678901",page:input.text},reader);
    assert.ok(reply.guarded);
    await privateReply({...input,question:marker+"?",page:input.text},reader);
    reader.warm(language,input.text);
    assert.deepEqual(await reader.quiz(language,input.text),[]);
    assert.deepEqual(await reader.guide(language,text+" "+marker),[]);
    assert.equal(await reader.definition(language,marker),undefined);
    const short=await storyQuestions(input,reader);
    assert.equal(short.length,3);
    await checkStoryAnswer({...input,question:short[0],answer:marker,turn:1});
    await evaluateRetelling(input,reader);
    const legacy=await routes.chat("invented",{...input,question:topic,page:marker,history:[{role:"child",text:marker}]});
    assert.ok(legacy.scripted && legacy.answer);
    assert.ok((await routes.retell("invented","evaluate",input)).offline);
    assert.ok((await routes.retell("invented","questions",input)).offline);
    await routes.retell("invented","check",{...input,expected:custom,answer:marker,question:q,kind:"what"});
    assert.deepEqual(keys,[]);
    assert.deepEqual(requests,[]);
  });
  test(language+" — local questions, ten assignments and exact reference answers across all books",async()=>{
    const reader=makeLibraryReader(async()=>({available:false}));
    assert.equal(library.length,language==="en"?25:24);
    for(const b of library) {
      const input={...b,text:b.pages.join("\n\n"),guideLanguage:language,age:parseInt(b.band,10)||9};
      const short=await storyQuestions(input,reader);
      assert.equal(short.length,3);
      for (const question of short) assert.equal((await checkStoryAnswer({...input,question,answer:question.answer,turn:1})).verdict,"right",b.id);
      const quiz=buildTasks(input);
      assert.equal(quiz.length,10);
      for(const q of quiz) assert.ok(q.question && q.answer && q.choices.includes(q.answer), b.id);
    }
  });
  test(language+" — rejection of a generated answer keeps local knowledge and never retries with child data",async()=>{
    const {reader,requests}=harness("family",()=>({answer:"https://invalid.example",more}));
    const result=await privateReply({language,question:topic},reader);
    assert.ok(result.text && !result.text.includes("invalid"));
    assert.equal(requests.length,2);
  });
}
test("unknown and extended keys are refused before any model call",async()=>{
  const {requests,routes}=harness("fictional",()=>null);
  for (const input of [{key:"topic/en/0",text:"PrivateMarker"},null,{}, {key:["topic/en/0"]},{key:"topic/en/0 "},{key:"__proto__"},{key:"guide/file:/tmp/test"},{key:"quiz/nonexistent"}]) {
    await assert.rejects(routes.retell("fictional","material",input),e=>e.status===400);
  }
  assert.equal(requests.length,0);
});
test("identical concurrent jobs are shared. No API key or no opt-in means zero traffic",async()=>{
  const {requests,routes}=harness("fictional",()=>({answer:data.en[1],more:data.en[2]}));
  const input={key:"topic/en/0"};
  const replies=await Promise.all(Array.from({length:12},(_,i)=>routes.retell(String(i),"material",input)));
  assert.ok(replies.every(r=>r.available));
  assert.equal(requests.length,3);
  for(const flags of [{OPENAI_API_KEY:"fake",BOOKSER_OPENAI_ZDR_CONFIRMED:"1"},{BOOKSER_PUBLIC_MATERIALS:"1",GEMINI_API_KEY:"fake"}]) {
    const {routes,requests}=harness("fictional",()=>null,flags);
    assert.deepEqual(await routes.retell("fictional","material",input),{available:false});
    assert.deepEqual(requests,[]);
  }
});
