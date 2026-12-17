// Bookser STANDS (owner, 2026-12-18): over 10 s of speech (a recorded-like voice envelope) and mood changes,
// rendered frame by frame at 60 fps, the bounding box of his body (alpha >= 0.97 so the pulsing glow around him does not count, below the flame tips) must not
// change by even 1 px, at 120 px and at 600 px display width. Also reports mouth/blink activity so a frozen rig
// cannot pass. Usage: node test/bookserStill.browser.mjs [chromium path]
import { build } from "esbuild";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium } from "playwright-core";

const root = new URL("..", import.meta.url).pathname;
const bundle = await build({ entryPoints: [join(root, "src/shyrak/bookserRig.ts")], bundle: true, format: "iife",
  globalName: "BookserRig", write: false, loader: { ".json": "json" } });
const js = bundle.outputFiles[0].text;
const page = `<!doctype html><html><meta charset="utf-8"><body style="margin:0;background:#1a100a">
<div id="a" style="width:120px;aspect-ratio:796/952;position:relative"><canvas style="position:absolute;inset:0;width:100%;height:100%"></canvas></div>
<div id="b" style="width:600px;aspect-ratio:796/952;position:relative"><canvas style="position:absolute;inset:0;width:100%;height:100%"></canvas></div>
<script>${js}</script></body></html>`;
const server = createServer(async (req, res) => {
  if (req.url === "/") { res.setHeader("content-type", "text/html"); return res.end(page); }
  try {
    const body = await readFile(join(root, "public", decodeURIComponent(req.url.split("?")[0])));
    res.setHeader("content-type", extname(req.url) === ".webp" ? "image/webp" : "application/octet-stream");
    res.end(body);
  } catch { res.statusCode = 404; res.end(); }
}).listen(0, "127.0.0.1");
await new Promise(r => server.once("listening", r));
const browser = await chromium.launch({ executablePath: process.argv[2] || process.env.CHROME || undefined });
const tab = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 800, height: 1400 } });
await tab.goto(`http://127.0.0.1:${server.address().port}/`);
const result = await tab.evaluate(async () => {
  const out = {};
  for (const id of ["a", "b"]) {
    const canvas = document.querySelector(`#${id} canvas`);
    const rig = window.BookserRig.createRig(canvas, { small: id === "a" });
    const t0 = performance.now();
    const moods = ["speaking", "idle", "happy", "speaking", "thinking", "sleepy", "speaking"];
    const boxes = new Set(); let mouthChanges = 0, prevMouth = null;
    for (let f = 0; f < 600; f++) {
      const t = f / 60;
      rig.setMood(moods[Math.floor(t / 1.5) % moods.length]);
      const pause = (t % 3.2) > 2.6;
      rig.setLevel(pause ? 0 : Math.max(0, Math.sin(t * Math.PI * 2 * 4.7)) * (0.6 + 0.4 * Math.abs(Math.sin(t * 13.1))));
      await rig.renderAt(t0 + f * 1000 / 60);
      const { width: W, height: H } = canvas;
      const data = canvas.getContext("2d").getImageData(0, 0, W, H).data;
      // the body: rows below 62 % of his height (the tips sway above), alpha >= 0.97 (the glow is softer)
      const top = Math.floor(H * 0.0968 + (H * 0.806) * 0.62);
      let x0 = W, x1 = -1, y0 = H, y1 = -1;
      for (let y = top; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] >= 248) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      boxes.add([x0, x1, y0, y1].join(","));
      // mouth region activity (a hash of a few rows through the mouth)
      const my = Math.floor(H * 0.0968 + H * 0.806 * 0.80), row = Array.from(data.subarray(my * W * 4, (my + 1) * W * 4)).join();
      if (prevMouth !== null && row !== prevMouth) mouthChanges++;
      prevMouth = row;
    }
    rig.destroy();
    out[id] = { boxes: [...boxes], mouthChanges, size: [canvas.width, canvas.height] };
  }
  return out;
});
await browser.close(); server.close();
let failed = false;
for (const [id, r] of Object.entries(result)) {
  const label = id === "a" ? "120 px" : "600 px";
  console.log(`${label}: canvas ${r.size.join("x")}, body boxes seen ${r.boxes.length} (${r.boxes.slice(0, 3).join(" | ")}), face changes ${r.mouthChanges}/599`);
  if (r.boxes.length !== 1) { console.error(`FAIL ${label}: his body moved or changed size`); failed = true; }
  if (r.mouthChanges < 100) { console.error(`FAIL ${label}: the face hardly moves (mouth/blink)`); failed = true; }
}
process.exit(failed ? 1 : 0);
