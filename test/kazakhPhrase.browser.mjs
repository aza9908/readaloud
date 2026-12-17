import { readAloudIfAsked } from "./fixtures/readMode.mjs";
import assert from "node:assert/strict";
import { openShelf } from "./childShell.browser.mjs";

export async function checkKazakhPronunciation(page, base, inspect) {
  assert.equal(await page.getByRole("checkbox", { name: /Чтение по фразам|проверка произношения/ }).count(), 0);

  // Exercise the child flow without a browser-native speech service or existing preferences.
  const installMicrophone = () => {
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: undefined });
    Object.defineProperty(window, "webkitSpeechRecognition", { configurable: true, value: undefined });
    const track = { readyState: "ended", stop() { this.readyState = "ended"; } };
    window.__phraseTrack = track;
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => {
      if (window.__refuseTestMic) {
        window.__refuseTestMic = false;
        throw new DOMException("Test permission denied", "NotAllowedError");
      }
      track.readyState = "live";
      return { getTracks: () => [track] };
    } } });
    class FixtureRecorder {
      static isTypeSupported(type) { return type === "audio/mp4"; }
      state = "inactive";
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        this.ondataavailable({ data: new Blob([new Uint8Array(256)], { type: "audio/mp4" }) });
        this.onstop();
      }
    }
    Object.defineProperty(window, "MediaRecorder", { configurable: true, value: FixtureRecorder });
  };
  await page.addInitScript(installMicrophone);
  await page.evaluate(installMicrophone);
  const headers = {
      "Access-Control-Allow-Origin": base, "Access-Control-Allow-Headers": "authorization,content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  let attempts = 0;
  await page.route("https://bookser.airl.kz/api/speech/pronunciation", async route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const data = route.request().postDataJSON();
    assert.match(route.request().headers().authorization, /^Bearer \S+$/);
    assert.equal(data.language, "kk");
    assert.equal(data.word, "Қоян");
    assert.equal(data.profileId, undefined);
    const result = ++attempts === 1 ? {status:"practice", focus:"q"} : {status:"matched", focus:""};
    return route.fulfill({json:result, headers});
  });
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await page.getByRole("button", { name: /Ару.*7 лет/ }).click();
  await openShelf(page);
  await page.getByRole("button", { name: /Қазақша/ }).first().click();
  await page.locator('[data-book-id="hare"] .shelf-choice').click(); await readAloudIfAsked(page);
  await page.evaluate(installMicrophone);
  await page.getByRole("button", { name: /^(Читать вслух|Дауыстап оқу)$/ }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Читать фразу" }).count(), 0);
  assert.equal(await page.evaluate(() => window.__phraseTrack.readyState), "ended");
  assert.equal(await page.getByRole("button", { name: "Подключить чтение вслух" }).count(), 0);
  if (inspect) {
    const book = page.locator(".reader-book h1");
    const width = await book.evaluate(el => el.getBoundingClientRect().width);
    if (page.viewportSize().width < 500) assert.ok(width >= 180, "The iPhone title has its own row");
    await inspect("kazakh-reader");
  }
  await page.getByRole("button", { name: /^(Проверить произношение слова|Сөздің айтылуын тексеру)$/ }).click();
  // A Kazakh book: the pronunciation sheet speaks Kazakh too.
  const practice = page.getByRole("dialog", {name:"Айтылуы"});
  await page.evaluate(() => { window.__refuseTestMic = true; });
  await practice.getByRole("button", {name:"Сөзді айту"}).click();
  await practice.getByText("Фразаны жазу үшін микрофонға рұқсат бер.", {exact:true}).waitFor();
  assert.equal(attempts, 0);
  for (const response of ["Тағы бір рет байқап көр. /q/ дыбысына назар аудар.", "Дыбыстар үлгіге ұқсас."]) {
    await practice.getByRole("button", {name:"Сөзді айту"}).click();
    await practice.getByRole("button", {name:"Жазбаны аяқтау"}).click();
    await practice.getByText(response, {exact:true}).waitFor();
  }
  await practice.getByRole("button", {name:"Жабу"}).click();
  assert.equal(attempts, 2);
  assert.equal(await page.evaluate(() => window.__phraseTrack.readyState), "ended");
  await page.getByRole("button", { name: /^(Остановиться и продолжить позже|Тоқтап, кейін жалғастыру)$/ }).click();
  await page.waitForURL("**/library?profile=*");
}
