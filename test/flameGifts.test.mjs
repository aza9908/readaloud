import { test } from "node:test";
import assert from "node:assert/strict";
import { gifts, giftCopy, wearable, loadWardrobe, saveWardrobe, xpNeeded } from "../src/shyrak/flameGifts.ts";
import { levelFor } from "../src/shyrak/progress.ts";

test("XP gifts only unlock at the same XP threshold as the level badge, in all three languages", () => {
  assert.equal(new Set(gifts.map(g => g.id)).size, gifts.length);
  assert.deepEqual([...new Set(gifts.map(g => g.slot))].sort(), ["charm","glow"]);
  for (const gift of gifts) {
    const required = xpNeeded(gift.level, 0);
    assert.equal(xpNeeded(gift.level, required - 1), 1);
    assert.equal(xpNeeded(gift.level, required), 0);
    assert.equal(levelFor(required).level, gift.level);
    const outfit = { [gift.slot]: gift.id };
    assert.deepEqual(wearable(outfit, levelFor(required - 1).level), {});
    assert.deepEqual(wearable(outfit, gift.level), outfit);
    for (const lang of ["kk","ru","en"]) {
      assert.ok(gift[lang].length && giftCopy[lang][gift.slot].length);
      assert.match(giftCopy[lang].experience, /1 XP/);
    }
  }
});

test("an accessory and a glow can be equipped together or removed independently, per reader", () => {
  const data = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      setItem: (k,v) => data.set(k,v), getItem: k => data.get(k) ?? null,
    } });
    const look = { charm: "bow", glow: "aurora" };
    saveWardrobe("a", 5, look);
    assert.deepEqual(loadWardrobe("a", 8), { outfit: look, seen: 5 });
    assert.deepEqual(loadWardrobe("a", 3).outfit, { charm: "bow" });
    assert.deepEqual(loadWardrobe("b", 8).outfit, {});
    saveWardrobe("a", 5, { glow: "aurora" });
    assert.deepEqual(loadWardrobe("a", 5).outfit, { glow: "aurora" });
    saveWardrobe("a", 5, {});
    assert.deepEqual(loadWardrobe("a", 5).outfit, {});
    assert.deepEqual(wearable({ charm: "aurora", glow: "bow", coins: 500 }, 99), {});
    assert.deepEqual(wearable({ charm: "bow", glow: "rainbow" }, 1), {});
    data.set([...data.keys()][0], "{broken");
    assert.deepEqual(loadWardrobe("a", 5).outfit, {});
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});

test("the collection progresses from first steps to a long-term reading goal with no skipped or duplicate unlocks", async () => {
  const { giftTier, tierNames } = await import("../src/shyrak/flameGifts.ts");
  assert.equal(gifts.length, 26);
  const levels = gifts.map(g => g.level);
  assert.ok(levels.every((n, i) => n <= 99 && (!i || levels[i-1] < n)));
  for (const slot of ["charm","glow"]) {
    const items = gifts.filter(g => g.slot === slot);
    assert.equal(items.length, 13);
    assert.deepEqual([...new Set(items.map(g => giftTier(g.level)))], [0,1,2,3]);
  }
  for (const lang of ["kk","ru","en"]) assert.equal(new Set(tierNames[lang]).size, 4);
  const outfit = {charm:"crown", glow:"galaxy"};
  assert.deepEqual(wearable(outfit, 44), {});
  assert.deepEqual(wearable(outfit, 45), {glow:"galaxy"});
  assert.deepEqual(wearable(outfit, 50), outfit);
  assert.equal(xpNeeded(50, 0), 24990);
});

test("saved headgear becomes light charms at the original levels without changing the glow or seen level", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const replacements = [
    ["cat", "wisps", 13], ["headphones", "crescent", 15], ["pirate", "polaris", 19],
    ["dino", "lotus", 23], ["wizard", "orbit", 27],
  ];
  try {
    for (const [old, charm, level] of replacements) {
      const entry = JSON.stringify({ charm: old, glow: "snow", seen: 9 });
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => entry } });
      assert.deepEqual(loadWardrobe("a", level), { outfit: { charm, glow: "snow" }, seen: 9 });
      assert.deepEqual(loadWardrobe("a", level - 1), { outfit: { glow: "snow" }, seen: 9 });
    }
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});
