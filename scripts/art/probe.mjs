// Temporary probe (illustrate/library-v2 only): which prompt shape gives the library style on Pollinations.
import { mkdirSync, writeFileSync } from "node:fs";
const sleep = ms => new Promise(r => setTimeout(r, ms));
mkdirSync("probe", { recursive: true });
for (const u of ["https://image.pollinations.ai/models"]) {
  const r = await fetch(u); console.log(u, r.status, (await r.text()).slice(0, 1500));
}
const style = "children's picture-book illustration, soft watercolour and gouache, thin brown ink outlines, warm cream textured paper, gentle honey yellow, sage green and sky blue palette, soft daylight, cosy and calm, kind faces";
const variants = {
  a: `${style}. A kind old fisherman with a long white beard, grey linen shirt with rope belt, patched blue trousers, barefoot, kneels on a sandy shore by the calm blue sea and holds out his open hands to a small shining golden fish rising from the water; a poor turf hut behind him. No text.`,
  b: `Watercolour storybook painting: a kind old Russian fisherman with a long white beard and a small shining golden fish at the calm sea shore, turf hut behind, ${style}, no text, no watermark`,
  c: `A children's book watercolor illustration of a fox in a red meadow sitting with a brown clay jug on her head, a kind Russian village woman in a red headscarf with a wooden rake smiling nearby, ${style}, single scene, no text`,
};
for (const [name, prompt] of Object.entries(variants)) {
  for (const model of ["flux"]) {
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=960&height=640&model=${model}&seed=4242&nologo=true&enhance=false&private=true`;
    for (let i = 0; i < 4; i++) {
      const r = await fetch(url);
      const b = Buffer.from(await r.arrayBuffer());
      console.log(name, model, r.status, r.headers.get("content-type"), b.length, [...r.headers].filter(([k]) => /model|x-|seed/i.test(k)).map(x => x.join("=")).join(" ").slice(0, 400));
      if (r.ok) { writeFileSync(`probe/${name}-${model}.jpg`, b); await sleep(50000); break; }
      console.log(b.toString().slice(0, 200)); await sleep(50000);
    }
  }
}
