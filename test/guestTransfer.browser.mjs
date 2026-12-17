import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright-core";

// The two HTTPS origins serve the local frontend. All identities and books belong to the emulators.
export async function checkGuestTransfer({ base, db, auth, firestore }) {
  assert.match(auth, /^127\.0\.0\.1:\d+$/);
  assert.match(firestore, /^127\.0\.0\.1:\d+$/);
  const origin = "https://bookser.airl.kz", source = "https://readai-4f87b.web.app";
  const fixture = await build({ stdin: { contents: `
    import {initializeApp} from "firebase/app";
    import {connectAuthEmulator, getAuth, signInAnonymously} from "firebase/auth";
    const auth=getAuth(initializeApp({projectId:"demo-bookser",authDomain:"localhost",apiKey:"demo-key",appId:"1:123456789:web:001122334455"}));
    if (!auth.emulatorConfig) connectAuthEmulator(auth,"http://"+window.__FIREBASE_DEFAULTS__.emulatorHosts.auth,{disableWarnings:true});
    (async()=>{await auth.authStateReady(); const user=auth.currentUser || (await signInAnonymously(auth)).user;
      document.body.dataset.uid=user.uid;document.body.dataset.ready="yes";})().catch(e=>{
        document.body.textContent=e.code || e.name; document.body.dataset.ready="error";
      });
  `, resolveDir: process.cwd() }, bundle: true, write:false, logLevel:"silent" });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    // The campfire shell asks «Кто сейчас входит?» once per session first; this suite checks the reader cards.
    await context.addInitScript(() => sessionStorage.setItem("bookser.shyrak.entry", "1"));
    for (const site of [source,origin]) await context.grantPermissions(["local-network-access"],{origin:site});
    await context.addInitScript(({auth,firestore}) => { window.__FIREBASE_DEFAULTS__ = {emulatorHosts:{auth,firestore,functions:"127.0.0.1:5001"}}; },{auth,firestore});
    for (const originUnderTest of [source,origin]) await context.route(originUnderTest+"/**",async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==="/qa-identify") return route.fulfill({contentType:"text/html",body:'<!doctype html><body><script src="/qa-identity.js"></script></body>'});
      if(path==="/qa-identity.js") return route.fulfill({contentType:"application/javascript",body:fixture.outputFiles[0].text});
      const result=await fetch(base+path);
      return route.fulfill({status:result.status,contentType:result.headers.get("content-type"),body:Buffer.from(await result.arrayBuffer())});
    });
    const page=await context.newPage();
    page.on("pageerror",error=>console.warn("Guest fixture page error:",error.message.slice(0,240)));
    page.on("requestfailed",request=>console.warn("Guest fixture request failed:",new URL(request.url()).origin,request.failure()?.errorText));
    async function makeFamily(site,label) {
      await page.goto(site+"/qa-identify");
      await page.locator("body[data-ready]").waitFor({state:"attached",timeout:30000});
      assert.equal(await page.locator("body").getAttribute("data-ready"),"yes",await page.locator("body").innerText());
      const uid=await page.locator("body").getAttribute("data-uid");
      assert.ok(uid);
      await db.doc("users/"+uid+"/profiles/reader").set({name:label,age:8,defaultLanguage:"ru",avatar:"🦊",createdAt:1,totalMs:30000,totalWords:6,booksCompleted:0});
      return uid;
    }
    const other = await makeFamily(origin,"Семья на новом сайте");
    const guest = await makeFamily(source,"Семья до переноса");
    assert.notEqual(guest,other);
    await db.doc("books/migration-book").set({ownerId:guest,isCustom:true,title:"Книга из прежней семьи",language:"ru",band:"6-7",totalWords:7,pages:["Один два три четыре.","Пять шесть семь."]});
    await db.doc("users/"+guest+"/profiles/reader/sessions/bookmark").set({bookId:"migration-book",bookTitle:"Книга из прежней семьи",language:"ru",startedAt:1,updatedAt:2,currentPage:1,currentWordIndex:2,wordsRead:6,durationMs:30000,wpm:12,completed:false});
    const path="/read/migration-book?profile=reader";
    await page.goto(source+path);
    await page.getByRole("button",{name:"Перенести и продолжить"}).click({timeout:30000});
    const resume=page.getByRole("dialog",{name:"Продолжить чтение?"});
    await resume.getByRole("button",{name:"Продолжить",exact:true}).click({timeout:50000});
    assert.equal(page.url(),origin+path);
    assert.match(await page.locator(".word-current").first().innerText(),/семь/i);
    await page.getByRole("button",{ name: /^(Остановиться и продолжить позже|Тоқтап, кейін жалғастыру)$/ }).click();
    await page.goto(origin+"/profiles");
    await page.getByRole("button",{name:/Семья до переноса.*8 лет/}).waitFor();
    await page.getByRole("button",{name:"Семья на этом устройстве"}).click();
    await page.getByRole("button",{name:/Семья на новом сайте.*8 лет/}).waitFor();
    await page.goto(source+path);
    await resume.getByRole("button",{name:"Продолжить",exact:true}).click({timeout:30000});
    assert.equal(page.url(),origin+path);
    assert.match(await page.locator(".word-current").first().innerText(),/семь/i);
    console.log("Guest transfer and repeated bookmarks kept the private book, exact word, and both local families.");
  } finally { await browser.close(); }
}
