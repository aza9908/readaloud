import test from "node:test";
import assert from "node:assert/strict";
import {ServerResponse} from "node:http";
import {Readable} from "node:stream";
import {createApp} from "../app.mjs";
import {configuredReadingServices} from "../readingAI.mjs";

for(const origin of ["capacitor://localhost","http://localhost"]) {
  test(origin+" requires a current family session, ignores stale ZDR and sends no personal requests",async t=>{
    let external=0;
    const services=configuredReadingServices({OPENAI_API_KEY:"test",BOOKSER_PUBLIC_MATERIALS:"1",
      GEMINI_API_KEY:"legacy",BOOKSER_OPENAI_ZDR_CONFIRMED:"1"},undefined,async()=>{external++;throw Error("test");});
    const server=createApp({file:":memory:",origin:"http://localhost",...services,
      verifyIdentity:async()=>({uid:"fictional-family",isAnonymous:true})});
    t.after(()=>server.emit("close"));
    let auth={};
    async function post(path,body) {
      const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{
        url:"/api/bookser/"+path,method:"POST",headers:{origin,"content-type":"application/json",...auth}
      });
      const res=new ServerResponse(req);
      let data;
      res.end=value=>{data=value?JSON.parse(value):{};res.emit("close");};
      await server.listeners("request")[0](req,res);
      const cookie=res.getHeader("set-cookie");
      if(cookie) auth={cookie:String(cookie).split(";")[0]};
      if(data?.token) auth={authorization:"Bearer "+data.token};
      return {status:res.statusCode,data};
    }
    const material={key:"topic/en/0"};
    for(const path of ["shyraq/chat","retell/material","retell/evaluate","retell/check","retell/questions"])
      assert.equal((await post(path,material)).status,401);
    assert.equal((await post("auth/exchange",{token:"invented"})).status,200);
    if(origin==="capacitor://localhost") for(const path of ["books/ocr","books/proofread","books/cover"]) {
      const blocked=await post(path,{image:"invented"});
      assert.equal(blocked.status,403);
      assert.equal(blocked.data.code,"device-only");
    }
    assert.equal((await post("retell/material",{...material,name:"SecretMarker"})).status,400);
    for(const [language,question,text] of [
      ["ru","Привет","Кот нашёл мяч. Мяч упал. Щенок принёс мяч."],
      ["kk","Сәлем","Мысық доп тапты. Доп жерге түсті. Күшік допты әкелді."],
      ["en","Hi","The cat found a ball. The ball fell. The dog brought it back."],
    ]) {
      const talk=await post("shyraq/chat",{language,question});
      assert.ok(talk.data.scripted && talk.data.answer);
      const quiz=await post("retell/questions",{language,text});
      assert.equal(quiz.data.offline,true);
      const first=quiz.data.questions[0];
      const result=await post("retell/check",{language,text,...first,expected:first.answer});
      assert.equal(result.data.verdict,"right");
      assert.equal((await post("retell/evaluate",{language,text,retelling:text})).data.offline,true);
    }
    assert.equal(external,0);
    const response=await post("retell/material",material);
    assert.equal(response.status,200);
    assert.equal(response.data.available,false);
    assert.equal(external,1);
    const session=auth;
    await post("auth/logout",{});
    auth=session;
    assert.equal((await post("retell/material",material)).status,401);
  });
}
