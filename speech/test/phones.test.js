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

test("one substituted, lost or added sound in a long word cannot pass", () => {
  const target = ["s","t","a","r","l","a","ɪ","t"];
  for (const attempt of [["s","t","a","r","l","a","ɪ","d"], target.slice(1), [...target,"s"]]) {
    assert.equal(assess([target], heard(attempt), "en").status, "practice");
  }
  const ambiguous = heard(target);
  ambiguous[0] = {phone:"z",confidence:.55,alternatives:[["s",.41]]};
  assert.equal(assess([target], ambiguous, "en").status, "unclear");
  const quiet = heard(target);
  quiet[1].confidence = .24;
  assert.equal(assess([target], quiet, "en").status, "unclear");
});
