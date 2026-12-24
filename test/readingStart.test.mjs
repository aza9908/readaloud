import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "esbuild";
import { isFrontDoor } from "../src/shyrak/state.ts";
import { FREE_BOOK_IDS, freeStoryLink } from "../src/lib/freeReading.ts";

const catalogue = JSON.parse(readFileSync("src/lib/libraryBooks.json", "utf8"));
const require = createRequire(import.meta.url);
const stubs = {
  "wouter": "export const useLocation = () => ['/', fixture.go]",
  "@/hooks/useGuidePreferences": "export const useGuidePreferences = () => fixture",
  "@/lib/platform": "export const isNativeApp = true, isIOSApp = true",
  "@/lib/parentSignIn": 'export const providerOrder = () => ["apple","google"], prepareTelegram = null, TELEGRAM_BOT_ID = 0',
  "@/lib/webIdentity": "export const directWebSignIn = false",
};
const result = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import {renderToStaticMarkup} from "react-dom/server";
    import ReadingStart, {samples} from "./src/pages/ReadingStart";
    export {samples};
    export const render = () => renderToStaticMarkup(<ReadingStart auth={fixture.auth} replay={fixture.replay} />);
  ` },
  bundle: true, platform: "node", format: "cjs", jsx: "automatic", write: false,
  external: ["react", "react-dom", "lucide-react"], alias: { "@": resolve("src") },
  loader: {".webp":"empty",".css":"empty"},
  plugins: [{name:"welcome-test",setup(b) {
    b.onResolve({filter:/.*/}, ({path}) => Object.hasOwn(stubs,path) ? {path, namespace:"mock"} : undefined);
    b.onLoad({filter:/.*/,namespace:"mock"}, ({path}) => ({contents:stubs[path]}));
  }}],
});

function preview(language, path, action, {confirm=true, loading=false}={}) {
  const visits = [], authCalls = [];
  const fixture = {
    language, go: (url, options) => visits.push([url, options]), replay: () => visits.push(["film"]),
    auth: {
      busy:false, loading, providerBusy:false,
      loginAsGuest: done => { authCalls.push("guest"); if (confirm) done(); },
      login: (name, done) => { authCalls.push(name); if (confirm) done(); },
    },
  };
  // Dispatch each choice once during rendering, using the real handlers and React state.
  const clicks = [path, action].filter(Boolean);
  const runtime = require("react/jsx-runtime");
  const intercept = create => (tag, props, key) => {
    if (tag === "button" && !props.disabled && clicks.length) {
      const name = props["data-open"] || props.className;
      if (name === clicks[0]) { clicks.shift(); props.onClick(); }
    }
    return create(tag,props,key);
  };
  const mod = {exports:{}};
  new Function("module","require","fixture",result.outputFiles[0].text)(mod, name =>
    name === "react/jsx-runtime" ? { ...runtime, jsx:intercept(runtime.jsx), jsxs:intercept(runtime.jsxs) } : require(name), fixture);
  const html = mod.exports.render();
  assert.deepEqual(clicks, []);
  assert.doesNotMatch(html, /Bookser Pro|тариф|подписк|жазылым|subscription|₸|\$\d|19.?990|149.?990/i);
  return {html, visits, authCalls, story:mod.exports.samples[language]};
}

for (const language of ["ru", "kk", "en"]) {
  test(language + " opens with three paths and a local sample matching the free edition", () => {
    const front = preview(language);
    assert.equal(front.html.match(/data-open=/g).length, 4);
    assert.doesNotMatch(front.html, /sign-in-apple|sign-in-google|<video/);
    assert.deepEqual(front.authCalls, []);
    const {html,authCalls,story} = preview(language,"home");
    assert.deepEqual(authCalls, []);
    assert.ok(FREE_BOOK_IDS.includes(story.id));
    const edition = catalogue.find(book => "bookser-library-" + book.id === story.id);
    assert.equal(edition.language,language);
    assert.equal(edition.title,story.title);
    assert.ok(edition.pages[0].startsWith(story.text));
    assert.ok(html.includes(story.title));
    assert.equal(html.match(/aria-pressed="true"/g).length, 1);
    assert.equal(html.match(/aria-pressed=/g).length,story.text.split(" ").length);
    const reading = preview(language,"home","bs-action");
    assert.deepEqual(reading.visits,[[freeStoryLink(story.id,false),{replace:true}]]);
    assert.deepEqual(reading.authCalls,["guest"]);
    assert.deepEqual(preview(language,"home","bs-link").visits,[["/",{replace:true}]]);
  });
  test(language + " keeps children out of account selection and teachers out of the family flow", () => {
    const student = preview(language,"student","bs-action");
    assert.doesNotMatch(student.html, /sign-in-apple|sign-in-google|type="email"/);
    assert.deepEqual(student.authCalls, ["guest"]);
    assert.deepEqual(student.visits, [["/profiles?class=1",{replace:true}]]);
    for (const path of ["teacher","account"]) for (const provider of ["google","apple"]) {
      const picked = preview(language,path,"sign-in-provider sign-in-" + provider);
      assert.match(picked.html, /sign-in-apple.*sign-in-google/s);
      assert.deepEqual(picked.authCalls, [provider]);
      assert.deepEqual(picked.visits, [[path === "teacher" ? "/classroom" : "/",{replace:true}]]);
    }
  });
}
test("failed logins do not navigate and pending session lookup still allows the local sample", () => {
  for (const path of ["home","student","teacher","account"]) {
    const action = ["teacher","account"].includes(path) ? "sign-in-provider sign-in-apple" : "bs-action";
    assert.deepEqual(preview("ru",path,action,{confirm:false}).visits,[]);
  }
  assert.match(preview("ru","home",null,{loading:true}).html,/class="bs-action" disabled/);
});
test("the native welcome cannot hijack sign-in returns, profiles, shared books or transfers", () => {
  for (const url of ["/","/index.html","/?lang=en","/?utm_source=store"])
    assert.ok(isFrontDoor(new URL(url,"capacitor://localhost")));
  for (const url of ["/?code=123","/?profile=family","/read/abc","/guest-transfer","/#oauth","/intro","/profiles?class=1"])
    assert.equal(isFrontDoor(new URL(url,"capacitor://localhost")), false);
});
