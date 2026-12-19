// Exercise the production purchase bridge and both screens without a network,
// native runtime, environment files, real family, StoreKit account or API key.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const parentPresent = () => true;
const stubs = {
  "@revenuecat/purchases-capacitor": "fixture.sdkLoads++; export const Purchases = fixture.sdk",
  "@revenuecat/purchases-capacitor-ui": `
    export const RevenueCatUI = fixture.ui;
    export const PaywallPresentationConfiguration = { FULL_SCREEN: "full" };
    export const PAYWALL_RESULT = { PURCHASED: "paid", CANCELLED: "cancel", RESTORED: "restored" };
  `,
  "./localData": "export const localRequest = fixture.request",
  "@/lib/localData": "export const localRequest = fixture.request",
  "./platform": "export const isIOSApp = fixture.ios",
  "@/lib/platform": "export const isIOSApp = fixture.ios",
  "@/components/ParentAccess": "export const useParentAccess = () => ({ unlocked: false, captureApproval: () => () => false })",
  "@/components/ParentGate": "export const ParentGate = () => null",
  "@/components/DeleteAccountCard": "export const DeleteAccountCard = () => null",
};

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(), loader: "tsx", contents: `
      export * from "./src/lib/purchases";
      export { SUBSCRIPTION_COPY } from "./src/lib/subscriptionCopy";
      import { renderToStaticMarkup } from "react-dom/server";
      import { GuideSettingsContext } from "./src/hooks/useGuidePreferences";
      import PaywallPage from "./src/pages/PaywallPage";
      import { SubscriptionCard } from "./src/components/SubscriptionCard";
      import { useSubscription } from "./src/hooks/useSubscription";
      function Access() { return <span>{useSubscription("family").access}</span>; }
      export function render(language, screen) {
        return renderToStaticMarkup(<GuideSettingsContext.Provider value={{ language }}>
          {screen === "paywall" ? <PaywallPage user={{uid:"family"}} unreachable /> :
           screen === "card" ? <SubscriptionCard uid="family" /> : <Access />}
        </GuideSettingsContext.Provider>);
      }`,
  },
  alias: { "@": resolve("src") }, platform: "node", format: "cjs", jsx: "automatic", bundle: true, write: false,
  define: { "import.meta.env": "fixture.env" },
  external: ["react", "react-dom", "lucide-react"],
  plugins: [{ name: "offline-store", setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path }) => Object.hasOwn(stubs, path) ? { path, namespace: "offline" } : undefined);
    b.onLoad({ filter: /.*/, namespace: "offline" }, ({ path }) => ({ contents: stubs[path] }));
  } }],
});

// Each test has its own module scope, including the bridge's cached SDK, uid and offering.
function store(ios = true, configured = true, launch = "1") {
  const info = active => ({ customerInfo: {
    entitlements: { active: active ? { bookser_pro: { isActive: true, willRenew: true, periodType: "TRIAL" } } : {}, all: {} },
    allPurchasedProductIdentifiers: active ? ["monthly"] : [], managementURL: null,
  } });
  const f = {
    ios, env: { VITE_IOS_BILLING_ENABLED: launch, VITE_REVENUECAT_IOS_API_KEY: configured ? "fixture" : "" },
    sdkLoads: 0, sessions: [], offers: [], paywalls: [], requests: [], centers: [],
    request: async (path, args) => { f.requests.push([path, args]); },
    sdk: {
      isConfigured: async () => ({ isConfigured: !!f.uid }),
      configure: async ({ appUserID }) => { f.uid = appUserID; f.sessions.push("configure:" + f.uid); },
      getAppUserID: async () => ({ appUserID: f.uid }),
      logIn: async ({ appUserID }) => { f.uid = appUserID; f.sessions.push("login:" + f.uid); },
      getCustomerInfo: async () => info(false),
      overridePreferredUILocale: async ({ locale }) => { f.locale = locale; },
      getOfferings: async () => {
        const identifier = f.uid + "/" + f.locale;
        f.offers.push(identifier);
        return { current: { identifier, metadata: {}, availablePackages: [{ identifier: "month",
          product: { identifier: "monthly", price: 100, priceString: "100 ₸", currencyCode: "KZT", subscriptionPeriod: "P1M", introPrice: null },
        }] } };
      },
      purchasePackage: async ({ aPackage }) => {
        assert.equal(aPackage.identifier, "month");
        if (f.cancel) throw { code: "1", userCancelled: true };
        return info(true);
      },
      restorePurchases: async () => info(true),
      addCustomerInfoUpdateListener: async callback => { f.notify = () => callback(info(true).customerInfo); return "listener"; },
      removeCustomerInfoUpdateListener: async ({ listenerToRemove }) => { f.removed = listenerToRemove; },
    },
    ui: {
      presentPaywall: async ({ offering, presentationConfiguration, displayCloseButton }) => {
        f.paywalls.push([offering.identifier, f.locale, presentationConfiguration, displayCloseButton]);
        return { result: f.result };
      },
      presentCustomerCenter: async () => { f.centers.push(f.locale); },
    },
  };
  const mod = { exports: {} };
  new Function("module", "require", "fixture", bundle.outputFiles[0].text)(mod, createRequire(import.meta.url), f);
  return { f, app: mod.exports };
}

test("one store login per family and no stale update after switching or unsubscribing", async () => {
  const { f, app } = store();
  assert.equal(app.billingEnabled, true);
  const updates = [];
  const [status, stop] = await Promise.all([
    app.getSubscriptionStatus("one"), app.observeSubscriptionStatus("one", s => updates.push(s.active)),
  ]);
  assert.equal(status.active, false);
  f.notify();
  await app.getSubscriptionStatus("two");
  f.notify();
  stop();
  assert.deepEqual(updates, [true]);
  assert.deepEqual(f.sessions, ["configure:one", "login:two"]);
  assert.equal(f.removed, "listener");
});

test("native paywall and Customer Center follow RU, KK and EN, sync only after purchase or restoration", async () => {
  const { f, app } = store();
  for (const [language, result, expected] of [["kk", "cancel", "cancelled"], ["en", "paid", "purchased"], ["ru", "restored", "restored"]]) {
    f.result = result;
    assert.equal(await app.presentNativePaywall("one", language, parentPresent), expected);
    assert.deepEqual(f.paywalls.at(-1), ["one/" + language, language, "full", true]);
    f.locale = "device";
    await app.openManageSubscription("one", language, parentPresent);
  }
  assert.deepEqual(f.offers, ["one/kk", "one/en", "one/ru"]);
  assert.deepEqual(f.centers, ["kk", "en", "ru"]);
  assert.deepEqual(f.requests, [["subscription/sync", {}], ["subscription/sync", {}]]);
  // Opening the Customer Center in a different language changes the SDK's locale
  // independently of the cached offering. Reusing that offering must restore it.
  await app.openManageSubscription("one", "kk", parentPresent);
  f.result = "cancel";
  assert.equal(await app.presentNativePaywall("one", "ru", parentPresent), "cancelled");
  assert.deepEqual(f.paywalls.at(-1), ["one/ru", "ru", "full", true]);
  assert.deepEqual(f.offers, ["one/kk", "one/en", "one/ru"]);
  assert.equal(await app.preferredPaywall("two", "ru"), "native");
  assert.equal(f.offers.at(-1), "two/ru");
});

test("custom purchase, cancellation, recovery, stale plan and localised billing failures", async () => {
  const { f, app } = store();
  const offer = await app.loadCustomPaywall("one", "kk");
  assert.equal(offer.defaultPlanId, "month");
  f.cancel = true;
  assert.deepEqual(await app.purchasePlan("one", "month", parentPresent), { kind: "cancelled" });
  assert.deepEqual(f.requests, []);
  f.cancel = false;
  const sale = await app.purchasePlan("one", "month", parentPresent);
  assert.equal(sale.kind, "purchased");
  assert.equal(sale.status.active, true);
  assert.equal(sale.status.isTrial, true);
  assert.deepEqual(await app.restorePurchases("one", parentPresent), sale.status);
  await assert.rejects(app.purchasePlan("another", "month", parentPresent), app.BillingError);
  assert.deepEqual(f.requests, [["subscription/sync", {}], ["subscription/sync", {}]]);
  for (const lang of ["kk", "ru", "en"]) {
    const e = new app.BillingError("test", undefined, "20");
    assert.equal(app.billingMessage(e, lang, "fallback"), app.SUBSCRIPTION_COPY[lang].approval);
  }
});

test("a locked screen cannot open the store or restore purchases", async () => {
  const { f, app } = store();
  const locked = () => false;
  assert.equal(await app.presentNativePaywall("one", "kk", locked), "cancelled");
  assert.equal(await app.restorePurchases("one", locked), null);
  assert.deepEqual(await app.purchasePlan("one", "month", locked), { kind: "cancelled" });
  await app.openManageSubscription("one", "kk", locked);
  assert.equal(f.sdkLoads, 0);
  assert.deepEqual(f.requests, []);
});

test("leaving the parent area during SDK preparation cancels pending dialogs and external fallback", async () => {
  const { f, app } = store();
  await app.loadCustomPaywall("one", "ru");
  let active = true;
  const approved = () => active;
  const actions = [
    app.presentNativePaywall("one", "ru", approved),
    app.purchasePlan("one", "month", approved),
    app.restorePurchases("one", approved),
    app.openManageSubscription("one", "ru", approved),
  ];
  active = false;
  assert.deepEqual(await Promise.all(actions), ["cancelled", { kind: "cancelled" }, null, undefined]);
  assert.deepEqual(f.paywalls, []);
  assert.deepEqual(f.centers, []);
  assert.deepEqual(f.requests, []);
  // If the native UI closes after a lock, opening its external fallback
  // would also fail this test (there is no browser window in this fixture).
  active = true;
  f.ui.presentCustomerCenter = async () => { active = false; throw new Error("closed"); };
  await app.openManageSubscription("one", "ru", approved);
  assert.equal(active, false);
});

test("web and unconfigured iOS also reject direct SDK access without calling the store or server", async () => {
  for (const [ios, configured] of [[false, true], [true, false]]) {
    const { f, app } = store(ios, configured);
    await assert.rejects(app.getSubscriptionStatus("family"), app.BillingError);
    await assert.rejects(app.preferredPaywall("family", "kk"), app.BillingError);
    await assert.rejects(app.restorePurchases("family", parentPresent), app.BillingError);
    await app.openManageSubscription("family", "en", parentPresent);
    await app.syncServerRecord();
    assert.deepEqual(f.centers, []);
    assert.equal(f.sdkLoads, 0);
    assert.deepEqual(f.requests, []);
  }
});

test("web and unconfigured iOS never require billing, configured iOS checks the store", () => {
  for (const [ios, configured] of [[false, true], [true, false], [true, true]]) {
    const { f, app } = store(ios, configured);
    assert.equal(app.billingEnabled, ios && configured);
    assert.equal(app.render("kk", "access"), ios && configured ? "<span>checking</span>" : "<span>open</span>");
    for (const lang of ["kk", "en", "ru"]) {
      const c = app.SUBSCRIPTION_COPY[lang];
      const card = app.render(lang, "card");
      assert.ok(card.includes(c.subscription));
      if (ios && configured) {
        const paywall = app.render(lang, "paywall");
        for (const label of [c.title, c.failed, c.retry, c.select, c.restore, c.parent]) assert.ok(paywall.includes(label), label);
        if (lang === "en") assert.doesNotMatch(card + paywall, /\p{Script=Cyrillic}/u);
      }
    }
    assert.equal(f.sdkLoads, 0);
    assert.deepEqual(f.requests, []);
  }
});

test("prelaunch billing keeps access free with a production key and stays informational in all languages", async () => {
  for (const ios of [false, true]) for (const launch of ["", "0", "true"]) {
    const { f, app } = store(ios, true, launch);
    assert.equal(app.billingEnabled, false);
    assert.equal(app.render("ru", "access"), "<span>open</span>");
    for (const language of ["ru", "kk", "en"]) {
      const card = app.render(language, "card"), c = app.SUBSCRIPTION_COPY[language];
      for (const text of [c.free, c.freeText, c.soon, c.future, c.approvalText]) assert.ok(card.includes(text), text);
      assert.doesNotMatch(card, /<(button|a|input|form)\b|₸|2990/);
      assert.ok(!card.includes(c.how));
    }
    await assert.rejects(app.getSubscriptionStatus("family"), app.BillingError);
    await assert.rejects(app.preferredPaywall("family", "ru"), app.BillingError);
    assert.equal(f.sdkLoads, 0);
    assert.deepEqual(f.requests, []);
  }
});
