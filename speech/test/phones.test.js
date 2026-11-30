const { test }=require("node:test");
const assert=require("node:assert/strict");
const {assess,checkSounds}=require("../phones");
const heard=seq=>seq.map(phone=>({phone,confidence:0.95}));
test("preserves meaningful Kazakh sound distinctions and allows noncontrastive vowel length",()=>{
  assert.equal(assess([["q","ɑ","r"]],heard(["k","a","r"]),"kk").status,"practice");
  assert.equal(assess([["k","ɪ","t","ɑ","p"]],heard(["k","ɪː","t","a","p"]),"kk").status,"matched");
});
test("silence and uncertain audio do not produce a pronunciation judgement",async()=>{
  assert.equal((await checkSounds(new Float32Array(16000),"ана","kk")).status,"unclear");
  assert.equal(assess([["s"]],[{phone:"s",confidence:.1}],"en").status,"unclear");
});
