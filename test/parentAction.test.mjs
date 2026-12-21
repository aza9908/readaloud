// Offline interaction tests. Render only the target React functions, with a fresh
// hook state per dialog. Neither a real clipboard nor a platform share sheet is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import * as gate from "../src/lib/parentGate.ts";
import { gateCopy } from "../src/lib/parentCopy.ts";
import { READER_COPY } from "../src/lib/readerCopy.ts";

const element = (type,props)=>({type,props});
const jsx = {jsx:element,jsxs:element,Fragment:"fragment"};

function component(name, props, deps, context) {
  let i;
  const values = [], effects = [];
  const hooks = {
    useState(initial) {
      const key = i++;
      if (!(key in values)) values[key] = typeof initial === "function" ? initial() : initial;
      return [values[key], next => { values[key] = typeof next === "function" ? next(values[key]) : next; }];
    },
    useRef: initial => values[i++] ??= {current: initial},
    useEffect() {},
    useLayoutEffect(fn, deps) {
      const key = i++;
      if (effects[key] && deps.every((dep,n)=>dep===effects[key].deps[n])) return;
      effects[key]?.close?.();
      effects[key] = {deps,close:fn()};
    },
  };
  const module = { exports: {} };
  const text = readFileSync(new URL("../src/components/" + name + ".tsx", import.meta.url),"utf8");
  const {code} = transformSync(text,{loader:"tsx",format:"cjs",jsx:"automatic"});
  runInNewContext(code,{...context, module, require:path=>({
    react: hooks,"react/jsx-runtime":jsx,"@/lib/parentGate":gate,"@/lib/parentCopy":{gateCopy},
    "@/lib/readerCopy":{READER_COPY}, ...deps,
  })[path] ?? {}});
  return {
    render() { i=0; return module.exports[name](props); },
    unmount() { for(const effect of effects) effect?.close?.(); },
  };
}

function find(node, match) {
  if (!node || typeof node!=="object") return;
  if (Array.isArray(node)) return node.map(n=>find(n,match)).find(Boolean);
  return match(node.props) ? node.props : find(node.props.children,match);
}

for (const language of ["ru","kk","en"]) test(language + ": import and sharing require separate PINs, share needs a single fresh tap",async()=>{
  const calls = [];
  const listeners = {};
  const events = {addEventListener:(name,fn)=>listeners[name]=fn,removeEventListener:name=>delete listeners[name]};
  const context = {
    navigator: language==="kk" ? {clipboard:{writeText:text=>calls.push(text)}} : {share:data=>calls.push(data.text)},
    document:{...events,hidden:false},window:events, setTimeout:()=>0,clearTimeout(){},
  };
  const uid = "fictional-family";
  const parent = {uid,access:{pinHash:await gate.hashPin("2580",uid),recovery:{}},
    gate:gate.initialGateState(),setGate:value=>parent.gate=value, unlock:()=>assert.fail("dashboard unlocked")};
  const deps = {
    "./ParentAccess":{useParentAccess:()=>parent},"./GuidePreferences":{useGuidePreferences:()=>({language})},
    "./Toast":{useToast:()=>()=>{}},"@/lib/auth":{hasParentSignIn:()=>false},
    "@/lib/parentBiometric":{hasBiometric:()=>false},
  };
  async function unlock(action,purpose,code="2580") {
    const input=find(action.render(),p=>p.purpose===purpose);
    assert.ok(input);
    let digest;
    const pin=component("ParentGate",input,{...deps,"@/lib/parentGate":{...gate,
      hashPin:(...args)=>(digest=gate.hashPin(...args)),
    }},context);
    const digit = d=>find(pin.render(),p=>p.children===d).onClick();
    for (const d of code) digit(d);
    assert.ok(digest);
    await digest;
    await new Promise(resolve=>setImmediate(resolve));
    pin.unmount();
    return action.render();
  }
  const upload=component("ParentAction",{purpose:"upload",children:approved=>jsx.jsx("button",{approved})},deps,context);
  assert.equal(find(await unlock(upload,"upload","0000"),p=>p.approved),undefined);
  const old = find(await unlock(upload,"upload"),p=>p.approved).approved;
  assert.equal(old(),true);
  listeners.pagehide();
  assert.equal(old(),false);
  const renewed=find(await unlock(upload,"upload"),p=>p.approved).approved;
  assert.equal(renewed(),true);
  assert.equal(old(),false);
  upload.unmount();
  assert.equal(renewed(),false);

  const view=component("ShareReadingResult",{language,wpm:37, name:"TestName", title:"TestTitle"},deps,context);
  find(view.render(),p=>p.className?.includes("finish-share")).onClick();
  const share=component("ParentAction", find(view.render(),p=>p.purpose==="share"),deps,context);
  assert.ok(find(await unlock(share,"share","0000"),p=>p.purpose==="share"));
  const preview=await unlock(share,"share");
  const text=find(preview,p=>typeof p.children==="string" && p.children.includes("37")).children;
  assert.doesNotMatch(text,/TestName|TestTitle|fictional-family/);
  assert.equal(text.endsWith("37 " + READER_COPY[language].pace),true);
  assert.deepEqual(calls,[]);
  const send=find(preview,p=>p.className?.includes("btn-primary")).onClick;
  context.document.hidden=true;
  send();
  assert.deepEqual(calls,[]);
  context.document.hidden=false;
  send();
  send();
  assert.deepEqual(calls,[text]);
  assert.equal(find(view.render(),p=>p.purpose==="share"),undefined);
  share.unmount();
  find(view.render(),p=>p.className?.includes("finish-share")).onClick();
  const reopened=component("ParentAction", find(view.render(),p=>p.purpose==="share"),deps,context);
  find(reopened.render(),p=>p.purpose==="share").onCancel();
  assert.deepEqual(calls,[text]);
});
