import assert from "node:assert/strict";

export async function checkKazakhPhrase(page, base, profileId, inspect) {
  const setting = page.getByRole("checkbox", { name: "Чтение по фразам на казахском" });
  assert.equal(await setting.isChecked(), false);
  await setting.check();
  await setting.waitFor({ state: "visible" });
  await page.waitForFunction(() => !document.querySelector('[aria-describedby="kk-speech-detail"]').disabled);
  const phonetics = page.getByRole("checkbox", { name: "Чтение по записи и проверка произношения" });
  assert.equal(await phonetics.isChecked(), false);
  await phonetics.check();
  await page.waitForFunction(() => !document.querySelector('[aria-describedby="phonetic-detail"]').disabled);

  // Exercise reader state with an isolated microphone fixture. The callable test decodes real recordings in both formats.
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
  let sent = 0;
  let release;
  let secondSent;
  const submitted = new Promise(resolve => { secondSent = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  const headers = {
      "Access-Control-Allow-Origin": base, "Access-Control-Allow-Headers": "authorization,content-type,x-firebase-gmpid",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  const attempts = new Set();
  await page.route("**/europe-west1/checkReadingSounds", async route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const { data } = route.request().postDataJSON();
    assert.equal(data.profileId, profileId);
    assert.equal(data.wordIndex, 0);
    assert.match(data.attemptId, /^[0-9a-f]{32}$/);
    attempts.add(data.attemptId);
    const result = attempts.size === 1 ? {status:"practice", focus:"q"} : {status:"matched", focus:""};
    return route.fulfill({json:{result}, headers});
  });
  await page.route("**/europe-west1/transcribeKazakh", async route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const { data } = route.request().postDataJSON();
    assert.equal(data.profileId, profileId);
    assert.equal(data.language, "kk");
    assert.ok(Buffer.from(data.audioBase64, "base64").length > 100);
    assert.match(data.mimeType, /^audio\/(webm|mp4|ogg)/);
    sent++;
    if (sent === 2) { secondSent(); await pending; }
    return route.fulfill({ json: { result: { ok: true, transcript: "Қоян үйіне келді" } }, headers });
  });
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await page.getByRole("button", { name: /Ару.*7 лет/ }).click();
  await page.getByRole("button", { name: /Қазақша/ }).first().click();
  await page.locator('[data-book-id="hare"] .shelf-choice').click();
  await page.evaluate(installMicrophone);
  const start = page.getByRole("button", { name: "Читать фразу" });
  const stop = page.getByRole("button", { name: "Закончить фразу" });
  const meter = page.getByRole("progressbar", { name: "Прочитано" });
  await start.waitFor();
  if (inspect) {
    const book = page.locator(".reader-book h1");
    const width = await book.evaluate(el => el.getBoundingClientRect().width);
    if (page.viewportSize().width < 500) assert.ok(width >= 180, "The iPhone title has its own row");
    await inspect("kazakh-reader");
  }
  await page.getByRole("button", {name:"Проверить произношение слова"}).click();
  const practice = page.getByRole("dialog", {name:"Произношение"});
  await page.evaluate(() => { window.__refuseTestMic = true; });
  await practice.getByRole("button", {name:"Произнести слово"}).click();
  await practice.getByText("Разреши доступ к микрофону, чтобы записать фразу.", {exact:true}).waitFor();
  assert.equal(attempts.size, 0);
  for (const response of ["Попробуй ещё раз. Обрати внимание на звук /q/.", "Звуки похожи на образец."]) {
    await practice.getByRole("button", {name:"Произнести слово"}).click();
    await practice.getByRole("button", {name:"Закончить запись"}).click();
    await practice.getByText(response, {exact:true}).waitFor();
  }
  await practice.getByRole("button", {name:"Закрыть"}).click();
  assert.equal(attempts.size, 2);
  assert.equal(await page.evaluate(() => window.__phraseTrack.readyState), "ended");
  for (let clip = 1; clip <= 2; clip++) {
    await start.click();
    await stop.waitFor();
    await page.waitForFunction(() => window.__phraseTrack?.readyState === "live");
    await stop.click();
    if (clip === 1) {
      await page.waitForFunction(() => document.querySelector('[role="progressbar"]').getAttribute("aria-valuenow") === "50");
      assert.equal(await meter.getAttribute("aria-valuenow"), "50");
      assert.equal(await page.evaluate(() => window.__phraseTrack.readyState), "ended");
    }
  }
  await page.getByRole("button", { name: "Распознаём фразу…" }).waitFor();
  await submitted;
  await page.getByRole("button", { name: "Остановиться и продолжить позже" }).click();
  await page.waitForURL("**/library?profile=*");
  release();
  assert.equal(sent, 2);
}
