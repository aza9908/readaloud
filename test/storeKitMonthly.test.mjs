import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const id = "bookser_pro_monthly";
const ok = () => true, denied = () => false;
const base = { productId: id, price: "2 990 ₸", priceMicros: 2990000000, currency: "KZT" };
const enabled = { active: true, productId: id, expiresAt: 2209000000000, willRenew: true };
const bundle = await build({
  entryPoints: ["src/lib/appleMonthly.ts"], format: "cjs", platform: "node", bundle: true, write: false,
  define: { "import.meta.env": "f.env" },
  plugins: [{ name: "fake-storekit", setup(b) {
    b.onResolve({ filter: /^(@capacitor\/core|\.\/platform)$/ }, a => ({path:a.path,namespace:"mock"}));
    b.onLoad({ filter: /.*/,namespace:"mock" }, a => ({contents:a.path === "./platform" ?
      "export const isIOSApp = f.ios" :
      "export const registerPlugin = name => { f.plugin=name; return f.store; }"}));
  }}],
});
function start(ios=true,flag="1") {
  const f = { ios, env: { VITE_IOS_BILLING_ENABLED:flag }, calls:[], store:{
    status:async()=>enabled, offer:async()=>base,
    purchase:async item=>{ f.calls.push(item);return enabled; },
    manage:async()=>{f.calls.push("manage");},
    restore:async()=>{f.calls.push("restore");return enabled;},
    addListener:async(name,cb)=>{assert.equal(name,"changed");f.update=cb;return {remove:async()=>{f.removed=true;}};},
  }};
  const mod = {exports:{}};
  new Function("module","f",bundle.outputFiles[0].text)(mod,f);
  assert.equal(f.plugin,"BookserSubscriptions");
  return {app:mod.exports,f};
}
test("StoreKit release binds only the monthly product, including the native target", async()=>{
  const {app}=start();
  const native=readFileSync("ios/App/App/BookserSubscriptions.swift","utf8");
  assert.ok(native.includes('"'+id+'"'));
  for(const marker of ["period.unit == .month", "period.value == 1", ".verified(let transaction)", "transaction.revocationDate == nil", "Transaction.currentEntitlements", "Transaction.updates"]) assert.ok(native.includes(marker));
  assert.equal(app.MONTHLY_PRODUCT,id);
  assert.equal(await app.preferredPaywall("family","ru"),"custom");
  const data=await app.loadCustomPaywall("family","kk");
  assert.equal(data.defaultPlanId,id);
  assert.equal(data.plans[0].formattedPrice,base.price);
  assert.deepEqual(data.plans[0].period,{number:1,unit:"month"});
  assert.equal(data.plans[0].trial,null);
});
test("only StoreKit supplies the localized price, and the native sheet receives that exact price", async()=>{
  const {app,f}=start();
  f.store.offer=async()=>({...base, currency:"USD",price:"$5.99",priceMicros:5990000});
  const data=await app.loadCustomPaywall("a","en");
  assert.equal(data.plans[0].formattedPrice,"$5.99");
  const result=await app.purchasePlan("a",id,ok);
  assert.ok(result.status.active);
  assert.deepEqual(f.calls,[{productId:id,price:"$5.99"}]);
});
test("parent approval, identity and displayed product are required for a purchase",async()=>{
  const {app,f}=start();
  await assert.rejects(app.purchasePlan("a",id,ok));
  await app.loadCustomPaywall("a","ru");
  await assert.rejects(app.purchasePlan("b",id,ok));
  for(const other of ["yearly","weekly"])await assert.rejects(app.purchasePlan("a",other,ok));
  assert.deepEqual(await app.purchasePlan("a",id,denied),{kind:"cancelled"});
  assert.equal(await app.restorePurchases("a",denied),null);
  await app.openManageSubscription("a","ru",denied);
  assert.deepEqual(f.calls,[]);
});
test("no stale offers or wrong, missing or zero prices can be purchased",async()=>{
  const {app,f}=start();
  await app.loadCustomPaywall("a","en");
  for(const x of [{productId:"yearly"},{price:""},{priceMicros:0}]){
    f.store.offer=async()=>({...base,...x});
    await assert.rejects(app.loadCustomPaywall("a","en"));
    await assert.rejects(app.purchasePlan("a",id,ok));
  }
  assert.deepEqual(f.calls,[]);
});
test("cancellation, Ask to Buy, missing entitlements and verification errors do not grant access",async()=>{
  const {app,f}=start();
  await app.loadCustomPaywall("a","ru");
  f.store.purchase=async()=>({cancelled:true});
  assert.equal((await app.purchasePlan("a",id,ok)).kind,"cancelled");
  f.store.purchase=async()=>({active:false});
  await assert.rejects(app.purchasePlan("a",id,ok),e=>e.code==="PENDING");
  for(const code of ["PENDING","UNVERIFIED"]){
    f.store.purchase=async()=>{throw {code};};
    await assert.rejects(app.purchasePlan("a",id,ok),e=>e.code===code);
  }
  for(const invalid of [{...enabled,productId:"weekly"},{...enabled,expiresAt:null},{active:false}]){
    f.store.status=async()=>invalid;
    assert.equal((await app.getSubscriptionStatus("a")).active,false);
  }
});
test("restoration, subscription management and Apple renewal notifications",async()=>{
  const {app,f}=start();
  assert.equal((await app.restorePurchases("a",ok)).active,true);
  await app.openManageSubscription("a","en",ok);
  assert.deepEqual(f.calls,["restore","manage"]);
  const results=[];
  const stop=await app.observeSubscriptionStatus("a",s=>results.push(s.active));
  await new Promise(setImmediate);
  f.store.status=async()=>({active:false});
  f.update();await new Promise(setImmediate);
  stop();f.update();await new Promise(setImmediate);
  assert.deepEqual(results,[true,false]);
  assert.equal(f.removed,true);
});
test("duplicate taps and non-native clients cannot open a second purchase",async()=>{
  const {app,f}=start();
  await app.loadCustomPaywall("a","en");
  const result=await Promise.all([app.purchasePlan("a",id,ok),app.purchasePlan("a",id,ok)]);
  assert.deepEqual(result.map(r=>r.kind),["purchased","cancelled"]);
  assert.equal(f.calls.length,1);
  for(const alt of [start(false),start(true,"0")]){
    assert.equal(alt.app.billingEnabled,false);
    await assert.rejects(alt.app.loadCustomPaywall("a","en"));
  }
});
