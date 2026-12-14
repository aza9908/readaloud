"use strict";

// The stream is a second opinion for the marker. It cannot confirm text,
// award points or change a GigaAM window. Only the authenticated reader
// opens it, and the normal /reading calls retain their original quota.
const { randomUUID } = require("node:crypto");
const { existsSync } = require("node:fs");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { isProfane } = require("./profanity.mjs");
const { rateLimiter, clientAddress } = require("./ops");

const BYTES_PER_MS = 32; // mono 16 kHz signed little-endian PCM
const MAX_STREAMS = 8;
// A delayed 20 ms socket can deliver multiple microphone blocks at once.
// Only real elapsed time earns buffering room beyond the normal 360 ms.
// Limit the entire backlog to 38.4 KB of PCM per connection.
const STREAM_BUFFER_MS = 1200;
const failure = () => new Error("stream unavailable");

/** One isolated sub-process, three shared models, a separate recognizer per session.
 * Never retain microphone data for retries or send it to a new recognizer. */
function createStreamDecoder({ worker = path.join(__dirname, "reading-stream.py"),
    directory = "/opt/bookser-speech/stream-v1", library = path.join(directory, "libvosk.so"),
    python = "/usr/bin/python3" } = {}) {
  if (!existsSync(worker) || !existsSync(library) || !existsSync(python)) return null;
  let child, running, id = 0, retryAfter = 0;
  const pending = new Map();
  function stop() {
    const old = child;
    child = running = undefined;
    retryAfter = Date.now() + 5000;
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(failure());
    }
    pending.clear();
    old?.kill("SIGKILL");
  }
  function launch() {
    if (running) return running;
    if (Date.now() < retryAfter) return Promise.reject(failure());
    const proc = child = spawn(python, ["-I", "-u", worker, library, directory], {
      stdio: ["pipe", "pipe", "ignore"],
      env: { PATH: "/usr/bin:/bin", OPENBLAS_NUM_THREADS: "1", OMP_NUM_THREADS: "1", LC_ALL: "C.UTF-8" },
    });
    return running = new Promise((resolve, reject) => {
      const fail = () => {
        clearTimeout(timeout);
        reject(failure());
        if (child === proc) stop();
      };
      const timeout = setTimeout(fail, 5000);
      proc.on("error", fail);
      proc.once("exit", fail);
      proc.stdin.on("error", fail);
      proc.stdout.on("error", fail);
      const lines = createInterface({ input: proc.stdout });
      lines.on("line", line => {
        if (child !== proc) return;
        let data;
        try { data = JSON.parse(line); } catch { return fail(); }
        if (data?.ready) { clearTimeout(timeout); resolve(proc); return; }
        const request = pending.get(data?.id);
        if (!request) return;
        pending.delete(data.id);
        clearTimeout(request.timer);
        if (data.ok) request.resolve(data);
        else request.reject(failure());
      });
    });
  }
  async function send(sid, op, payload) {
    if (op !== "start" && !running) throw failure();
    const proc = await launch();
    if (proc !== child || pending.size >= 96 || proc.stdin.destroyed) throw failure();
    const key = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { if (child === proc) stop(); }, 6000);
      pending.set(key, { resolve, reject, timer });
      proc.stdin.write(JSON.stringify({ id: key, op, sid, ...payload }) + "\n");
    });
  }
  return { send, stop };
}

function attachReadingStream(server, { decoder, verifyToken, mayRead, origins, config, metrics, state }) {
  if (!decoder) return;
  // Existing dependency of the speech service, also pinned directly for fresh installs.
  let WebSocket;
  try { WebSocket = require("faye-websocket"); } catch { return; }
  const families = new Map(), sockets = new Set();
  // A companion channel cannot be used as an unmetered standalone API.
  // Allow a short opening and pauses across reconnects, then require
  // ongoing successful, metered reading by the same family.
  const unpaired = rateLimiter({ rate: 1 / 30, burst: 45 });
  const activeReading = new Map();
  const admission = rateLimiter({ rate: 2, burst: 12 });
  const starts = rateLimiter({ rate: 1, burst: 6 });
  const work = metrics.histogram("bookser_stream_frame_seconds", "Audio frame to streaming result including the worker queue.",
    [.005, .01, .02, .04, .06, .1, .2, .5, 1]);
  const backlog = metrics.histogram("bookser_stream_backlog_seconds", "Age of the oldest queued microphone frame when a waiting batch starts.",
    [.005, .01, .02, .04, .06, .1, .2, .5, .75, 1, 1.2]);
  const closures = metrics.counter("bookser_stream_closures_total", "Stream closures by internal reason.");
  metrics.gauge("bookser_stream_sessions", "Open streaming connections.", () => [[{}, sockets.size]]);
  server.once("close", () => decoder.stop());
  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    if (req.url !== "/api/speech/stream" || req.method !== "GET" || !origins.has(req.headers.origin) ||
        req.headers["sec-websocket-version"] !== "13" || !WebSocket.isWebSocket(req) || state.draining ||
        sockets.size >= MAX_STREAMS || admission.take(clientAddress(req, config.trustedProxies))) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    socket.setNoDelay(true);
    const ws = new WebSocket(req, socket, head, null, { maxLength: 8192 });
    const sid = randomUUID();
    let stage = "hello", family, token, seq = 0, inFlight = 0, last = "", validating = false;
    let lastFrame = Date.now(), lastCheck = lastFrame;
    let frameMs = 40, frames;
    let coalesce = false;
    const waiting = [];
    sockets.add(ws);
    // Fixed labels only. Never pass an error, remote close reason or
    // credentials into metrics. The public close code stays generic.
    function close(reason = "session") {
      if (stage === "closed") return;
      stage = "closed";
      closures.inc({ reason });
      clearInterval(timer);
      waiting.length = 0;
      sockets.delete(ws);
      if (family) {
        const n = families.get(family) - 1;
        if (n) families.set(family, n);
        else {
          families.delete(family);
          activeReading.delete(family);
        }
        void decoder.send(sid, "end").catch(() => {});
      }
      if (ws.readyState < 2) ws.close(4000);
    }
    const timer = setInterval(() => {
      const now = Date.now();
      if (state.draining) return close("drain");
      if (now - lastFrame > (stage === "live" ? 10000 : 5000)) return close("idle");
      if (stage === "live" && !validating && now - lastCheck >= 25000) {
        validating = true;
        lastCheck = now;
        void verifyToken(token, req.headers.cookie).then(uid => {
          if (uid !== family || !mayRead(uid)) close();
          validating = false;
        }).catch(() => close());
      }
    }, 1000);
    timer.unref();
    socket.once("close", () => close("transport"));
    ws.on("close", () => close("peer"));
    ws.on("error", () => close("transport"));
    const handle = async data => {
      if (stage === "hello") {
        stage = "starting";
        if (typeof data !== "string") return close();
        const hello = JSON.parse(data);
        if (!["ru", "kk", "en"].includes(hello?.language)) return close();
        token = hello.token;
        if ((token !== undefined && (typeof token !== "string" || !/^\S{1,4096}$/.test(token))) ||
            (!token && !req.headers.cookie)) return close();
        const uid = await verifyToken(token, req.headers.cookie);
        if (stage === "closed") return;
        if (!uid || !mayRead(uid) || starts.take(uid) || (families.get(uid) || 0) >= 2) return close();
        family = uid;
        families.set(uid, (families.get(uid) || 0) + 1);
        await decoder.send(sid, "start", { language: hello.language });
        if (stage !== "starting") return;
        // Negotiate only after authentication. A cached app still sends
        // 40 ms. Keep quotas and silence heartbeats in units of audio time.
        if (hello.frameMs === 20) frameMs = 20;
        coalesce = frameMs === 20;
        const burstMs = coalesce ? STREAM_BUFFER_MS : 360;
        frames = rateLimiter({ rate: 1040 / frameMs, burst: burstMs / frameMs });
        if (coalesce) frames.take(sid, (burstMs - 360) / frameMs);
        stage = "live";
        lastFrame = Date.now();
        ws.send(JSON.stringify({ ready: true, ...(frameMs === 20 && { frameMs }) }));
        return;
      }
      if (state.draining) return close("drain");
      if (stage !== "live" || !Buffer.isBuffer(data) || data.length !== frameMs * BYTES_PER_MS) return close("protocol");
      if (frames.take(sid)) return close("frame_rate");
      if ((inFlight + waiting.length) * frameMs >= (coalesce ? STREAM_BUFFER_MS : 320)) return close("backlog");
      lastFrame = Date.now();
      if ((seq * frameMs) % 1000 === 0 && (activeReading.get(family) ?? -Infinity) < lastFrame && unpaired.take(family)) return close("unpaired");
      const current = ++seq;
      if (coalesce && inFlight) {
        // Keep one decode in flight. A busy recognizer or a Wi-Fi burst
        // otherwise puts a separate Python request in the queue for every
        // 20 ms of speech. Never wait to form a batch on a healthy link.
        waiting.push({ data, queued: performance.now() });
        return;
      }
      await decode(data, current, 1);
      while (waiting.length && stage === "live" && !state.draining) {
        // At most 120 ms per call. Sequence numbers remain on the mic
        // clock, including at second boundaries. No audio is replayed.
        const parts = waiting.splice(0, 6);
        backlog.observe((performance.now() - parts[0].queued) / 1000);
        await decode(Buffer.concat(parts.map(part => part.data)), seq - waiting.length, parts.length);
      }
    };
    async function decode(data, current, count) {
      const started = performance.now();
      inFlight += count;
      const result = await decoder.send(sid, "audio", { pcm: data.toString("base64") });
      inFlight -= count;
      if (stage !== "live") return;
      const ms = performance.now() - started;
      work.observe(ms / 1000, {});
      const text = result.text.split(/\s+/u).map(w => isProfane(w) ? "[unk]" : w).join(" ");
      const changed = text !== last || result.final;
      const heartbeat = Math.floor(current * frameMs / 1000) > Math.floor((current - count) * frameMs / 1000);
      if (changed || current === 1 || heartbeat) {
        // Silence heartbeats and duplicate hypotheses carry no evidence.
        const retracted = changed && !text && !result.final;
        ws.send(JSON.stringify({ seq: current, text: changed ? text : "", final: result.final,
          ...(retracted && { retracted: true }), ms: +ms.toFixed(2) }));
      }
      last = result.final ? "" : text;
    }
    ws.on("message", event => {
      void handle(event.data).catch(() => close(stage === "live" ? "decoder" : "session"));
    });
  });
  return uid => {
    if (families.has(uid)) activeReading.set(uid, Date.now() + 15000);
  };
}

module.exports = { createStreamDecoder, attachReadingStream };
