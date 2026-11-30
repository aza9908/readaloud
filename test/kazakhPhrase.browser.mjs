import assert from "node:assert/strict";

export async function checkKazakhPhrase(page, base, profileId) {
  const setting = page.getByRole("checkbox", { name: "Чтение по фразам на казахском" });
  assert.equal(await setting.isChecked(), false);
  await setting.check();
  await setting.waitFor({ state: "visible" });
  await page.waitForFunction(() => !document.querySelector('[aria-describedby="kk-speech-detail"]').disabled);

  // Exercise reader state with an isolated microphone fixture. The callable test decodes real recordings in both formats.
  await page.evaluate(() => {
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: undefined });
    Object.defineProperty(window, "webkitSpeechRecognition", { configurable: true, value: undefined });
    const track = { readyState: "ended", stop() { this.readyState = "ended"; } };
    window.__phraseTrack = track;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async () => {
      track.readyState = "live";
      return { getTracks: () => [track] };
    } });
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
  });
  let sent = 0;
  let release;
  let secondSent;
  const submitted = new Promise(resolve => { secondSent = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  await page.route("**/europe-west1/transcribeKazakh", async route => {
    const headers = {
      "Access-Control-Allow-Origin": base, "Access-Control-Allow-Headers": "authorization,content-type,x-firebase-gmpid",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    };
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
  const start = page.getByRole("button", { name: "Прочитать фразу на казахском" });
  const stop = page.getByRole("button", { name: "Закончить фразу" });
  const meter = page.getByRole("progressbar", { name: "Прочитано" });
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
