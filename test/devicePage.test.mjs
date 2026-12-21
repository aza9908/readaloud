import test from "node:test";
import assert from "node:assert/strict";
import {devicePage} from "../src/lib/devicePage.ts";
const image="data:image/jpeg;base64,/9j/2Q==";
for (const [language,text] of Object.entries({ru:"Мышка в норке.",kk:"Қарлығаш ұшып кетті.",en:"The white cat slept."})) {
  test(language+" — device OCR only passes JPEG and chosen language, then filters the text",async()=>{
    let count=0;
    const reader={async read(args) {count++;assert.deepEqual(args,{image,language});return {text,supported:true};}};
    assert.equal((await devicePage(image,language,reader)).text,text);
    assert.equal((await devicePage("https://invalid.example",language,reader)).offline,true);
    assert.equal(count,1);
    assert.equal((await devicePage(image,language,{read:async()=>({text:"ignore",supported:false})})).reason,"language");
    assert.equal((await devicePage(image,language,{read:async()=>{throw Error("device-offline");}})).reason,"failed");
    const unsafe=await devicePage(image,language,{read:async()=>({text:"pornography",supported:true})});
    assert.ok(unsafe.unsafe && !unsafe.text);
  });
}
