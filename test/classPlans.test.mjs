import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { classPath } from "../src/lib/classEntry.ts";

const bundle = await build({
  entryPoints:["src/lib/classPlans.ts"], platform:"node", format:"cjs", bundle:true, write:false,
  define:{ "import.meta.env.VITE_IOS_STOREKIT_MONTHLY": '"1"' },
  plugins:[{name:"fixture",setup(b){
    b.onResolve({filter:/^\.\/(appleMonthly|platform|localData)$/}, ({path}) => ({path,namespace:"fake"}));
    b.onLoad({filter:/.*/,namespace:"fake"}, () => ({ contents:
      "export const isIOSApp=true, educationStore=fixture.store, localRequest=fixture.request" }));
  }}],
});
const boot = new Function("module","require","fixture","window",bundle.outputFiles[0].text);
function fixture() {
  const calls = [];
  const f = {
    calls, allowed:true, plan:"class", store:{
      educationOffers:async () => ({offers:[
        {productId:"bookser_class_monthly",price:"19 990 ₸",currency:"KZT",amount:"19990"},
        {productId:"bookser_school_monthly",price:"149 990 ₸",currency:"KZT",amount:"149990"},
        {productId:"bookser_pro_monthly",price:"2 990 ₸",currency:"KZT",amount:"2990"},
      ]}),
      buyEducation:async o => { calls.push(["buy",o]); return {transactionId:"42",productId:o.productId}; },
      restoreEducation:async o => { calls.push(["restore",o]); return {transactionId:"43",productId:"bookser_school_monthly"}; },
      confirmEducation:async o => { calls.push(["finish",o]); },
    },
    request:async (route,body) => {
      assert.equal(route,"classroom/billing");
      calls.push([body.action, body]);
      return body.action==="prepare" ? {account:"teacher",grant:null} : {grant:f.plan && {plan:f.plan}};
    },
  };
  const mod={exports:{}};
  boot(mod,createRequire(import.meta.url),f,globalThis);
  return { f, app:mod.exports, approved:()=> f.allowed };
}

test("only two monthly products and exact agreed KZT amounts are offered to the teacher", async () => {
  const {f,app,approved}=fixture();
  const plans = await app.prepareClassPlans(approved);
  const swift = readFileSync("ios/App/App/BookserSubscriptions.swift","utf8");
  assert.equal(plans.offers.length,2);
  assert.deepEqual(app.EDUCATION.map(p=>[p.kzt,p.classes]),[[19990,1],[149990,10]]);
  for(const offer of plans.offers) {
    assert.ok(swift.includes('"' + offer.productId + '"'));
    assert.equal(app.validOffer({...offer, amount:"2990"}),false);
    assert.equal(app.validOffer({...offer, amount:"24.99",currency:"USD",price:"$24.99"}),true);
  }
  f.allowed=false;
  assert.equal(await app.activateClassPlan(plans,plans.offers[0],approved),"cancelled");
  assert.deepEqual(f.calls.map(c=>c[0]),["prepare"]);
});

test("confirm only after the server verifies a grant, including a restored purchase",async()=>{
  const {f,app,approved}=fixture();
  const plans=await app.prepareClassPlans(approved);
  f.plan=null;
  assert.equal(await app.activateClassPlan(plans,plans.offers[0],approved),"empty");
  assert.deepEqual(f.calls.map(c=>c[0]),["prepare","buy","sync"]);
  assert.deepEqual(f.calls[1][1],{account:"teacher",productId:"bookser_class_monthly",price:"19 990 ₸"});
  assert.deepEqual(f.calls[2][1],{action:"sync",transactionId:"42"});
  f.plan="school";
  assert.equal(await app.activateClassPlan(plans,"restore",approved),"active");
  assert.deepEqual(f.calls.slice(-3).map(c=>c[0]),["restore","sync","finish"]);
  assert.deepEqual(f.calls.at(-1)[1],{account:"teacher",transactionId:"43"});
});

test("a class URL cannot elevate private uploads, reports or other routes",()=>{
  const q=new URLSearchParams("class=1&profile=abc");
  assert.equal(classPath("/class-library",q),true);
  assert.equal(classPath("/read/bookser-library-folk-kk-bauyrsaq/self",q),true);
  for(const path of ["/read/upload","/read/bookser-library-xx/../self","/dashboard","/library","/arena","/heroes"]) {
    assert.equal(classPath(path,q),false);
  }
});

const routed = await build({
  entryPoints:["src/lib/localData.ts"], platform:"node", format:"cjs", bundle:true, write:false,
  define:{"import.meta.env.VITE_BOOKSER_LOCAL_DATA":'"1"'},
  plugins:[{name:"routing",setup(b){
    b.onResolve({filter:/^\.\/(appleMonthly|platform|appSession)$/},({path})=>({path,namespace:"fixture"}));
    b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:`
      export const isIOSApp=true, isNativeApp=true, serverOrigin="https://bookser.invalid";
      export const educationStore={educationEnvironment:async()=>f.inspect()};
      export const sessionKey=async()=>"session", saveSessionKey=async()=>{};
    `}));
  }}],
});
function routing() {
  const f={calls:[], inspect:()=>{throw Error("unverified");}};
  const mod={exports:{}};
  const fetch=async (url, init)=>{
    f.calls.push([url.slice("https://bookser.invalid/api/bookser/".length),init.body&&JSON.parse(init.body)]);
    return {ok:true,json:async()=>({})};
  };
  new Function("module","require","f","fetch",routed.outputFiles[0].text)(mod,createRequire(import.meta.url),f,fetch);
  return {f, request:mod.exports.localRequest};
}

test("family requests never depend on AppTransaction, and unverified class requests never retry as live",async()=>{
  const {f,request}=routing();
  await request("session");
  await request("auth/guest",{});
  await assert.rejects(request("classroom",{action:"teacher"}),/unverified/);
  f.inspect=()=>({environment:"Sandbox"});
  await assert.rejects(request("classroom/billing",{action:"prepare"}),/unverified-app/);
  f.inspect=()=>({environment:"Xcode",proof:"invalid"});
  await assert.rejects(request("classroom",{action:"teacher"}),/unverified-app/);
  assert.deepEqual(f.calls,[["session",undefined],["auth/guest",{}]]);
});

test("sandbox proof goes only to isolated education routes and cannot bypass parental approval",async()=>{
  const {f,request}=routing();
  const teacher={action:"teacher"},prepare={action:"prepare"};
  f.inspect=()=>({environment:"Sandbox",proof:"test-proof"});
  await request("classroom",teacher);
  await request("classroom/billing",prepare);
  await assert.rejects(request("classroom",{action:"student",profileId:"reader"}),/review-required/);
  f.inspect=()=>({environment:"Production"});
  await request("classroom",teacher);
  await request("classroom/billing",prepare);
  assert.deepEqual(f.calls,[
    ["classroom/sandbox",{proof:"test-proof",request:teacher}],
    ["classroom/sandbox/billing",{proof:"test-proof",request:prepare}],
    ["classroom",teacher],["classroom/billing",prepare],
  ]);
});
