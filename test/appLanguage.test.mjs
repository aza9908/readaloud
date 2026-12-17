import assert from "node:assert/strict";
import test from "node:test";
import { PROFILE_COPY, ageText, ageBandNote } from "../src/lib/profileCopy.ts";
import { FAMILY_PRIZES, prizeTitle, PARENT_COPY } from "../src/lib/parentDashboardCopy.ts";
import { SUBSCRIPTION_COPY } from "../src/lib/subscriptionCopy.ts";
import { describeOffer, planTitle } from "../src/lib/billing.ts";
import { savedPreferences, preferenceKey } from "../src/hooks/useGuidePreferences.ts";

test("one saved choice survives a reload without changing audio or reading preferences", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    for (const language of ["ru", "kk", "en", "unknown"]) {
      const value = { language, spoken: false, effects: true, warmup: false, fastHighlight: true };
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
        getItem: key => key === preferenceKey ? JSON.stringify(value) : null,
      } });
      if (language === "unknown") assert.equal(savedPreferences().language, "ru");
      else assert.deepEqual(savedPreferences(), value);
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  }
});

test("profile, subscription and parent screens have complete text for each language", () => {
  for (const copy of [PROFILE_COPY, SUBSCRIPTION_COPY, PARENT_COPY]) {
    for (const language of ["ru", "kk", "en"]) {
      assert.deepEqual(Object.keys(copy[language]).sort(), Object.keys(copy.ru).sort());
      assert.ok(Object.values(copy[language]).every(label => label.trim()));
    }
    assert.doesNotMatch(Object.values(copy.en).join(" "), /\p{Script=Cyrillic}/u);
  }
  // Owner, 2026-12-17: words are never split into syllables, so no age note promises it.
  for (const language of ["ru", "kk", "en"]) assert.doesNotMatch(ageBandNote(7, language), /слог|буын|syllab/iu);
  assert.equal(ageText(11, "en"), "11 years old");
});

test("standard prizes follow the interface, a family’s own names and photos do not", () => {
  for (const item of FAMILY_PRIZES) {
    const old = { ...item, title: item.title.ru };
    assert.equal(prizeTitle(old, "kk"), item.title.kk);
    const request = { rewardTitle: item.title.kk, rewardEmoji: item.emoji, price: item.price };
    assert.equal(prizeTitle(request, "en"), item.title.en);
    assert.equal(prizeTitle({ ...old, title: "Family day" }, "ru"), "Family day");
    assert.equal(prizeTitle({ ...old, photo: "custom" }, "en"), old.title);
  }
});

test("localized checkout always keeps Apple's price and gates a free trial on eligibility", () => {
  const product = { formattedPrice: "€9.99", period: { unit: "month", number: 3 }, trial: { unit: "day", number: 7 } };
  for (const language of ["kk", "ru", "en"]) {
    const eligible = describeOffer(product, true, language);
    const paid = describeOffer(product, false, language);
    assert.ok(eligible.terms.includes(product.formattedPrice) && paid.terms.includes(product.formattedPrice));
    assert.match(eligible.trialBadge, /7/);
    assert.equal(paid.trialBadge, null);
    assert.ok(planTitle(product, language).includes("3"));
  }
});
