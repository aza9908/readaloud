import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "esbuild";
import { isFrontDoor } from "../src/shyrak/state.ts";
import { FREE_COPY } from "../src/lib/freeReading.ts";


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
    import ReadingStart from "./src/pages/ReadingStart";
    import IntroStory from "./src/shyrak/IntroStory";
    import { FirstStory } from "./src/components/FirstStory";
    export { FirstStory };
    export { GoldButton } from "./src/shyrak/ui";
    export { WelcomeHeader } from "./src/components/WelcomeHeader";
    export const intro = () => renderToStaticMarkup(<IntroStory onDone={fixture.done} />);
    export const render = () => renderToStaticMarkup(<ReadingStart auth={fixture.auth} replay={fixture.replay} />);
  ` },
  bundle: true, platform: "node", format: "cjs", jsx: "automatic", write: false,
  external: ["react", "react-dom", "lucide-react"], alias: { "@": resolve("src") },
  loader: {".webp":"empty",".css":"empty",".svg":"empty"},
  plugins: [{name:"welcome-test",setup(b) {
    b.onResolve({filter:/.*/}, ({path}) => Object.hasOwn(stubs,path) ? {path, namespace:"mock"} : undefined);
    b.onLoad({filter:/.*/,namespace:"mock"}, ({path}) => ({contents:stubs[path]}));
  }}],
});

function preview(language, commands = [], {confirm=true, loading=false, film=false}={}) {
  const visits = [], authCalls = [];
  const fixture = {
    language, spoken: true, setLanguage: () => {}, done: () => visits.push(["done"]),
    go: (url, options) => visits.push([url, options]), replay: () => visits.push(["film"]),
    auth: {
      busy:false, loading, providerBusy:false,
      loginAsGuest: done => { authCalls.push("guest"); if (confirm) done(); },
      login: (name, done) => { authCalls.push(name); if (confirm) done(); },
    },
  };
  // Dispatch each choice once during rendering, using the real handlers and React state.
  const clicks = [...commands];
  const mod = {exports:{}};
  let firstStory, accountButton, tapped = false;
  const runtime = require("react/jsx-runtime");
  const intercept = create => (tag, props, key) => {
    if (tag === mod.exports.FirstStory) {
      firstStory = props;
      // The role menu changes parent state. Fire its callback while rendering the parent.
      if (clicks[0] === "roles" && !props.accountBusy) { clicks.shift(); props.onAccount(); }
    }
    if (tag === mod.exports.WelcomeHeader && clicks[0] === "back" && !props.disabled) { clicks.shift(); props.back(); }
    // Invoke the shared button's callback on the owning component's render pass.
    if (tag === mod.exports.GoldButton && props["data-open"] === "shelf" && !props.disabled && clicks[0] === "shelf") {
      clicks.shift(); props.onClick();
    }
    if (tag === "main") tapped = false;
    if (tag === "button" && props["data-open"] === "roles") accountButton = props;
    if (tag === "button" && !tapped && !props.disabled && !props["aria-disabled"] && clicks.length) {
      let name = props["data-open"] || props.className;
      if (props.onClick === fixture.replay) name = "replay";
      if (name === clicks[0]) { tapped = true; clicks.shift(); props.onClick(); }
    }
    return create(tag,props,key);
  };
  new Function("module","require","fixture","matchMedia",result.outputFiles[0].text)(mod, name =>
    name === "react/jsx-runtime" ? { ...runtime, jsx:intercept(runtime.jsx), jsxs:intercept(runtime.jsxs) } : require(name), fixture,
    () => ({matches: true}));
  const html = film ? mod.exports.intro() : mod.exports.render();
  assert.deepEqual(clicks, []);
  assert.doesNotMatch(html, /Bookser Pro|тариф|подписк|жазылым|subscription|₸|\$\d|19.?990|149.?990/i);
  return {html, visits, authCalls, firstStory, accountButton};
}

for (const language of ["ru", "kk", "en"]) {
  test(language + " can skip the real film before any media loads", () => {
    const first = preview(language, ["sh-wood sh-intro-skip"], {film:true});
    assert.ok(first.html.includes({ru:"Пропустить", kk:"Өткізу", en:"Skip"}[language]));
    assert.ok(first.html.includes("intro-story-" + language + ".m4a"));
    assert.deepEqual(first.visits, [["done"]]);
    assert.deepEqual(first.authCalls, []);
  });
  test(language + " shows the guide without asking the child to read or use the microphone", () => {
    const {html, authCalls, firstStory, accountButton} = preview(language);
    assert.doesNotMatch(html, /sign-in-apple|sign-in-google|<video|<audio|<article|<input|bs-paths|fs-words|fs-mic|[МM][БB]/);
    assert.doesNotMatch(result.outputFiles[0].text, /getUserMedia|useFirstStoryMic|vosk-browser|createMediaStreamSource/);
    assert.equal(accountButton.onClick, firstStory.onAccount);
    assert.ok(!accountButton.disabled);
    assert.deepEqual(authCalls, []);
    for (const label of [FREE_COPY[language].aloud, FREE_COPY[language].self]) assert.ok(html.includes(label));
    assert.equal(html.match(/<dt>/g).length, 2);
    assert.match(html, /shyrak\/bookser\/rig\/still.webp/);
    assert.doesNotMatch(html, /shyraq-flame|fs-reading/);
    assert.deepEqual(preview(language,["replay"]).visits,[["film"]]);
    const roles = preview(language,["roles"]);
    assert.equal(roles.html.match(/data-open=/g).length, 4);
    assert.deepEqual(roles.authCalls, []);
    const back = preview(language,["roles","back"]);
    assert.match(back.html, /fs-guide/);
    assert.deepEqual(back.authCalls, []);
  });
  test(language + " goes directly to the shelf on request, never to a microphone or a paywall", () => {
    for (const clicks of [["shelf"], ["roles","home"]]) {
      const reading = preview(language, clicks);
      assert.deepEqual(reading.visits,[["/library",{replace:true}]]);
      assert.deepEqual(reading.authCalls,["guest"]);
    }
  });
  test(language + " keeps children out of account selection and teachers out of the family flow", () => {
    const student = preview(language,["roles","student","bs-action"]);
    assert.doesNotMatch(student.html, /sign-in-apple|sign-in-google|type="email"/);
    assert.deepEqual(student.authCalls, ["guest"]);
    assert.deepEqual(student.visits, [["/profiles?class=1",{replace:true}]]);
    for (const path of ["teacher","account"]) for (const provider of ["google","apple"]) {
      const picked = preview(language,["roles",path,"sign-in-provider sign-in-" + provider]);
      assert.match(picked.html, /sign-in-apple.*sign-in-google/s);
      assert.deepEqual(picked.authCalls, [provider]);
      assert.deepEqual(picked.visits, [[path === "teacher" ? "/classroom" : "/",{replace:true}]]);
    }
  });
}
test("failed logins do not navigate and pending session lookup still allows the guide", () => {
  assert.deepEqual(preview("ru",["shelf"],{confirm:false}).visits,[]);
  for (const path of ["student","teacher","account"]) {
    const action = ["teacher","account"].includes(path) ? "sign-in-provider sign-in-apple" : "bs-action";
    assert.deepEqual(preview("ru",["roles",path,action],{confirm:false}).visits,[]);
  }
  const pending = preview("ru", [], {loading:true});
  assert.equal(pending.firstStory.busy, true);
  assert.ok(!pending.accountButton.disabled);
  const login = preview("ru",["roles","account","sign-in-provider sign-in-apple"],{loading:true});
  assert.deepEqual(login.authCalls, ["apple"]);
  const waiting = preview("ru",["roles","student"],{loading:true});
  assert.match(waiting.html, /class="bs-action"[^>]* disabled/);
  assert.match(pending.html, /fs-guide/);
  assert.deepEqual(pending.authCalls, []);
});
test("the native welcome cannot hijack sign-in returns, profiles, shared books or transfers", () => {
  for (const url of ["/","/index.html","/?lang=en","/?utm_source=store"])
    assert.ok(isFrontDoor(new URL(url,"capacitor://localhost")));
  for (const url of ["/?code=123","/?profile=family","/read/abc","/guest-transfer","/#oauth","/intro","/profiles?class=1"])
    assert.equal(isFrontDoor(new URL(url,"capacitor://localhost")), false);
});
