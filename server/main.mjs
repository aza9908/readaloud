import cluster from "node:cluster";
import { createServer } from "node:http";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createApp, firebaseIdentity } from "./app.mjs";
import { telegramIdentity } from "./telegram.mjs";
import { shyraqChat } from "./shyraqChat.mjs";
import { retellService } from "./retell.mjs";
import { booksService } from "./books.mjs";
import { fetchSubscriber } from "./subscriptions.mjs";
import { sharedCounters } from "./counters.mjs";
import { storageSettings } from "./storage.mjs";
import ops from "./ops.cjs";

// Processes answering the data API. 1 (the default) is the single process the VPS has always run.
// More processes share the port (node:cluster) and the SQLite file (WAL); allowances move to
// the file too (counters.mjs), so a family's daily limits hold across processes.
const workers = Math.max(1, Math.min(32, Number(process.env.BOOKSER_DATA_WORKERS) || 1));
const host = process.env.BOOKSER_DATA_HOST || "127.0.0.1";
const port = Number(process.env.BOOKSER_DATA_PORT || 8798);
const drainMs = Number(process.env.BOOKSER_DRAIN_MS) || 10000;
const log = ops.createLogger("data");

if (workers > 1 && cluster.isPrimary) runPrimary();
else runWorker();

function runPrimary() {
  // Each worker sends its metrics every few seconds; the primary serves their sum on its own port.
  const snapshots = new Map();
  const fork = () => {
    const worker = cluster.fork();
    worker.on("message", message => { if (message?.type === "bookser-metrics") snapshots.set(worker.id, message.snapshot); });
    return worker;
  };
  for (let i = 0; i < workers; i++) fork();
  let stopping = false;
  cluster.on("exit", (worker, code, signal) => {
    snapshots.delete(worker.id);
    if (stopping) return;
    log("data.worker.exit", { worker: worker.id, code: String(code ?? ""), signal: signal ?? "" });
    setTimeout(fork, 1000);
  });
  const metricsPort = Number(process.env.BOOKSER_DATA_METRICS_PORT || 0);
  const metricsServer = metricsPort ? createServer((req, res) => {
    if (req.url !== "/metrics") { res.statusCode = 404; return res.end(); }
    const token = process.env.BOOKSER_METRICS_TOKEN;
    if (token && req.headers.authorization !== "Bearer " + token) { res.statusCode = 401; return res.end(); }
    res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    res.end(ops.renderSnapshot(ops.mergeSnapshots([...snapshots.values()])) + `# TYPE bookser_data_workers gauge\nbookser_data_workers ${Object.keys(cluster.workers ?? {}).length}\n`);
  }).listen(metricsPort, host) : undefined;
  log("data.primary", { workers, port, host });
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    log("shutdown.begin", { signal, workers: Object.keys(cluster.workers ?? {}).length });
    metricsServer?.close();
    for (const worker of Object.values(cluster.workers ?? {})) worker?.process.kill("SIGTERM");
    const deadline = setTimeout(() => process.exit(0), drainMs + 2000);
    deadline.unref();
    cluster.on("exit", () => { if (!Object.keys(cluster.workers ?? {}).length) process.exit(0); });
  };
  process.once("SIGTERM", () => stop("SIGTERM"));
  process.once("SIGINT", () => stop("SIGINT"));
}

function runWorker() {
  const projectId = process.env.BOOKSER_FIREBASE_PROJECT || "readai-4f87b";
  const auth = getAuth(initializeApp({ projectId }));
  const revenueCatKey = process.env.REVENUECAT_SECRET_API_KEY;
  const file = process.env.BOOKSER_DATA_FILE;
  // Throws for a driver that is not ready yet (Postgres): production stays on SQLite.
  storageSettings(process.env);
  const shared = workers > 1 || process.env.BOOKSER_SHARED_ALLOWANCES === "1";
  const counters = name => shared && file ? sharedCounters(file, name) : undefined;
  const metrics = ops.createMetrics();
  const server = createApp({
    file,
    origin: process.env.BOOKSER_DATA_ORIGIN,
    verifyIdentity: firebaseIdentity(auth),
    // Telegram Login needs the bot token in /etc/bookser-data.env; without it the route answers 503.
    verifyTelegram: telegramIdentity(process.env.TELEGRAM_BOT_TOKEN),
    // Gemini Flash for free conversation with Shyraq; without GEMINI_API_KEY the app uses built-in replies.
    chat: shyraqChat({ apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || undefined, counters: counters("chat_allowance") }),
    // Retelling and questions checked by meaning; without the key the offline grader answers.
    retell: retellService({ apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || undefined, counters: counters("retell_allowance") }),
    // Own tales: proofreading and drawn covers; without the key the app saves without them.
    books: booksService({ apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || undefined,
      imageModel: process.env.GEMINI_IMAGE_MODEL || undefined, counters: counters("books_allowance") }),
    billing: {
      subscriber: revenueCatKey && fetchSubscriber(revenueCatKey),
      webhookAuth: process.env.REVENUECAT_WEBHOOK_AUTH,
    },
    requireSnapshot: process.env.BOOKSER_REQUIRE_SNAPSHOT !== "0",
    metrics,
    log,
    keepAliveMs: Number(process.env.BOOKSER_KEEPALIVE_MS) || 5000,
    metricsToken: process.env.BOOKSER_METRICS_TOKEN || "",
  }).listen(port, host, () => {
    console.log("Bookser data ready");
    log("data.ready", { host, port, workers, worker: cluster.worker?.id ?? 0 });
  });
  if (cluster.isWorker) {
    const timer = setInterval(() => process.send?.({ type: "bookser-metrics", snapshot: metrics.snapshot() }), 5000);
    timer.unref();
  }
  // systemd sends SIGTERM: finish the requests in flight (a cover may take 35 s; drainMs caps the wait).
  ops.gracefulShutdown(server, {
    timeoutMs: drainMs,
    busy: () => server.inflight(),
    onDrain: () => { server.dataState.draining = true; },
    done: () => process.exit(0),
    log,
  });
}
