import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transform } from "esbuild";
import React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as catalog from "../src/shyrak/drawShyrak.ts";
import * as data from "../src/shyrak/skinPracticeData.ts";
import { SHYRAK_COPY } from "../src/shyrak/copy.ts";

const { stories, practiceCopy, grantSkin, ownedSkins, pick, steps } = data;
const paid = catalog.SKINS.filter(item => item.id !== "classic");
const profile = Object.freeze({ id: "a", coins: 400, unlockedAvatars: ["hero", "shyrak-skin-unknown"] });

test("only owned catalog skins open a task and duplicate grants preserve the transaction's balance", () => {
  assert.deepEqual(ownedSkins(profile).map(s => s.id), ["classic"]);
  for (const { id, price } of paid) {
    const purchased = grantSkin(profile, "a", id, profile.coins - price);
    assert.deepEqual(ownedSkins(purchased).map(s => s.id), ["classic", id]);
    assert.equal(purchased.coins, profile.coins - price);
    assert.deepEqual(grantSkin(purchased, "a", id), purchased);
    assert.equal(grantSkin(profile, "other", id, 0), profile);
    assert.ok(purchased.unlockedAvatars.includes("hero"));
  }
  assert.equal(grantSkin(null, "a", "moon", 10), null);
});

for (const language of ["ru", "kk", "en"]) {
  test(language + ": every skin offers three complete rounds, wrong and duplicate taps cannot advance", () => {
    assert.equal(stories[language].length, 3);
    for (const { id } of paid) {
      assert.ok(practiceCopy[language].benefit[id]);
      for (const story of stories[language]) {
        assert.equal(new Set(story.lines).size, 3);
        const question = story[id];
        if (question) {
          assert.equal(new Set(question.choices).size, 3);
          assert.ok(question.ask && question.choices[question.answer]);
        }
        let progress = { step: 0 };
        for (let i = 0; i < steps(id); i++) {
          const correct = question?.answer ?? i;
          const wrong = (correct + 1) % 3;
          assert.equal(pick(id, story, progress, wrong).step, i);
          assert.equal(pick(id, story, progress, -1), progress);
          const next = pick(id, story, progress, correct);
          assert.deepEqual(next, { step: i + 1 });
          assert.equal(pick(id, story, next, correct), next);
          progress = next;
        }
        assert.equal(pick(id, story, progress, 1), progress);
      }
    }
  });
}

// Render the actual component with a local, read-only account. No storage,
// account, network or microphone access is needed to inspect a task.
const { code } = await transform(readFileSync(new URL("../src/shyrak/SkinPractice.tsx", import.meta.url), "utf8"), {
  loader: "tsx", format: "cjs", jsx: "automatic",
});
const imports = {
  react: React, "react/jsx-runtime": jsx, "lucide-react": await import("lucide-react"),
  "@/hooks/useAuth": { useAuth: () => ({ user: { uid: "test" } }) },
  "@/lib/firestore": { purchaseAvatar: () => assert.fail("no spend on render") },
  "@/lib/childCopy": {}, "@/lib/haptics": {}, "./drawShyrak": catalog, "./skinPracticeData": data,
  "./copy": { SHYRAK_COPY }, "./state": { wornSkin: () => "moon" },
  "./FlamePortrait": { FlamePortrait: () => null }, "./ui": { Coin: () => null }, "./skin-practice.css": {},
};
const module = { exports: {} };
runInNewContext(code, { module, require: name => {
  assert.ok(Object.hasOwn(imports, name), name);
  return imports[name];
} });
const { SkinPractice, MarketSkins } = module.exports;
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));

test("the free and school shelf can unlock skins without links to other Market tabs", () => {
  for (const language of Object.keys(stories)) {
    const c = practiceCopy[language], props = { language, profile };
    assert.equal(render(SkinPractice, props), "");
    const shelf = render(SkinPractice, { ...props, shop: true });
    assert.ok(shelf.startsWith("<details"));
    assert.ok(shelf.includes(c.buy(120)));
    assert.ok(!shelf.includes("href="));
    assert.equal((shelf.match(/aria-pressed=/g) ?? []).length, 5);
    const owned = grantSkin(profile, profile.id, "moon", 280);
    const earned = render(SkinPractice, { language, profile: owned });
    assert.ok(earned.includes(c.benefit.moon));
    assert.ok(earned.includes(">" + c.open + "</button>"));
    assert.ok(!earned.includes(c.buy(160)));
    const market = render(MarketSkins, { language, profile: owned, skin: "moon" });
    for (const { id } of paid) assert.ok(market.includes(c.benefit[id]));
    assert.equal(market.split(">" + c.open + "</button>").length, 2);
  }
});
