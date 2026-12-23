import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { atomic, createStore, openDatabase, RequestError } from "./store.mjs";
import { createSessions } from "./sessions.mjs";
import { saveCheckpoint } from "./checkpoint.mjs";
import { createClassrooms } from "./classroom.mjs";
import { createClassBilling } from "./classroomBilling.mjs";
import { createSandboxClassrooms } from "./classroomSandbox.mjs";
import { createSubscriptions } from "./subscriptions.mjs";
import { telegramIdentity } from "./telegram.mjs";
import { shyraqChat } from "./shyraqChat.mjs";
import { talkTelemetry } from "./talkTelemetry.mjs";
import { retellService } from "./retell.mjs";
import { booksService } from "./books.mjs";
import ops from "./ops.cjs";

const { createMetrics, processMetrics, createLogger } = ops;
/** Route names for metrics; anything else is counted as "other" so a scan cannot grow the label set. */
const ROUTES = new Set(["session", "auth/guest", "auth/exchange", "auth/telegram", "auth/select", "auth/confirm", "auth/logout",
  "account/delete", "shyraq/chat", "retell/evaluate", "retell/questions", "retell/check", "retell/material", "books/proofread", "books/cover", "books/ocr",
  "talk/telemetry", "subscription", "subscription/sync", "transfer/issue", "transfer/redeem", "checkpoint", "store", "revenuecat", "classroom", "classroom/billing",
  "classroom/sandbox", "classroom/sandbox/billing"]);

const primary = "https://bookser.airl.kz";
const mirror = "https://readai-4f87b.web.app";
// The page inside the Capacitor iPhone app.
const iphone = "capacitor://localhost";
const base = "/api/bookser/";
const maxBody = 2 * 1024 * 1024;
const unauthorized = () => new RequestError(401, "unauthenticated");

async function readBody(req, max) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) throw new RequestError(415, "invalid-argument");
  if (Number(req.headers["content-length"]) > max) throw new RequestError(413, "payload-too-large");
  const pieces = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    if ((size += chunk.length) > max) throw new RequestError(413, "payload-too-large");
    pieces.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(pieces).toString("utf8"));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* Report a malformed JSON request below. */ }
  throw new RequestError(400, "invalid-argument");
}

function send(res, status, value) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.statusCode = status;
  if (value === undefined) return res.end();
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.end(JSON.stringify(value));
}

export function createApp({ file, verifyIdentity, origin = primary, legacyOrigin = mirror, appOrigin = iphone, requireSnapshot = false, billing, classroom = {}, verifyTelegram = telegramIdentity(null), chat = shyraqChat({}), telemetry = talkTelemetry(), retell = retellService({}), books = booksService({}),
  metrics = createMetrics(), log = createLogger("data"), keepAliveMs = 5000, metricsToken = "" }) {
  const db = openDatabase(file);
  const state = { draining: false };
  let inflight = 0;
  const requests = metrics.counter("bookser_data_requests_total", "Data API requests answered, by route and HTTP status.");
  const latency = metrics.histogram("bookser_data_request_seconds", "Data API request received to answer sent, by route.",
    [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30]);
  metrics.gauge("bookser_data_inflight", "Data API requests being answered.", () => [[{}, inflight]]);
  metrics.gauge("bookser_data_ready", "1 while this process takes traffic.", () => [[{}, state.draining ? 0 : 1]]);
  const stopProcessMetrics = processMetrics(metrics);
  const alive = db.prepare("SELECT 1 AS ok");
  const ready = db.prepare("SELECT value FROM migration WHERE key='snapshot'");
  if (requireSnapshot && !ready.get()) throw new Error("The migration snapshot is missing.");
  // A fresh proof that the parent controls the account: a recent sign-in, never an old session.
  const proveAccount = body => body.telegram ? verifyTelegram(body.telegram, 300) : verifyIdentity(body.token, true, true);
  const sessions = createSessions(db, origin.startsWith("https:"));
  const store = createStore(db);
  const subscriptions = createSubscriptions(db, billing);
  const classBilling = createClassBilling(db, classroom.billing);
  const classrooms = createClassrooms(db, {
    now: classroom.now,
    grantFor: uid => classBilling.grantFor(uid) ?? classroom.grantFor?.(uid),
  });

  const sandbox = createSandboxClassrooms(db, { file, now: classroom.now, source: classroom.sandbox });
  const server = createServer({ requestTimeout: 18000, headersTimeout: 8000, keepAliveTimeout: keepAliveMs }, async (req, res) => {
    const path = req.url;
    if (req.method === "GET" && path === "/healthz") return send(res, 200, { ok: true });
    // Readiness: the database answers and the process is not shutting down.
    if (req.method === "GET" && path === "/readyz") {
      let ok = !state.draining;
      try { ok &&= alive.get().ok === 1; } catch { ok = false; }
      return send(res, ok ? 200 : 503, { ok, draining: state.draining });
    }
    // Never proxied by nginx (only /api/bookser/ is); with a token it asks for it.
    if (req.method === "GET" && path === "/metrics") {
      if (metricsToken && req.headers.authorization !== "Bearer " + metricsToken) return send(res, 401, { code: "unauthenticated" });
      res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      return res.end(metrics.text());
    }
    if (state.draining) res.setHeader("Connection", "close");
    const started = performance.now();
    const label = path?.startsWith(base) && ROUTES.has(path.slice(base.length)) ? path.slice(base.length) : path === "/internal/speech-session" ? "internal/speech-session" : "other";
    inflight++;
    res.once("close", () => {
      inflight--;
      requests.inc({ route: label, status: res.statusCode });
      latency.observe((performance.now() - started) / 1000, { route: label });
    });
    if (req.method === "GET" && path === "/internal/speech-session") {
      const current = sessions.session(req.headers) ?? sessions.appSession(req.headers);
      return current ? send(res, 200, { uid: current.user.uid }) : send(res, 401, { code: "unauthenticated" });
    }
    if (!path?.startsWith(base)) return send(res, 404, { code: "not-found" });
    const route = path.slice(base.length);
    const issue = route === "transfer/issue";
    const requestOrigin = req.headers.origin;
    const fromApp = requestOrigin === appOrigin && !issue;
    if (fromApp) {
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Origin", appOrigin);
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST");
      res.setHeader("Access-Control-Max-Age", "600");
      if (req.method === "OPTIONS") return send(res, 204);
    }
    if (issue && requestOrigin === legacyOrigin) {
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Origin", legacyOrigin);
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "POST");
      if (req.method === "OPTIONS") return send(res, 204);
    }
    try {
      if (route === "revenuecat" && req.method === "POST" && !requestOrigin) {
        await subscriptions.receive(req.headers.authorization, await readBody(req, 131072));
        return send(res, 200, { ok: true });
      }
      let appToken;
      const deliver = fromApp ? value => { appToken = value; } : sessions.inCookie(res);
      const reply = value => fromApp && appToken !== undefined ? { ...value, token: appToken } : value;
      const current = fromApp ? sessions.appSession(req.headers) : sessions.session(req.headers);
      if (route === "session" && req.method === "GET" && (!requestOrigin || requestOrigin === origin || fromApp)) {
        return send(res, 200, reply(sessions.state(current, deliver)));
      }
      if (req.method !== "POST" || !(fromApp || requestOrigin === (issue ? legacyOrigin : origin))) {
        throw new RequestError(403, "permission-denied");
      }
      const sandboxRoute = route === "classroom/sandbox" || route === "classroom/sandbox/billing";
      if (sandboxRoute && !fromApp) throw new RequestError(403, "device-only");
      if (sandboxRoute && !current) throw unauthorized();
      if (["classroom", "classroom/billing", "store", "checkpoint", "subscription", "subscription/sync", "account/delete", "shyraq/chat", "retell/evaluate", "retell/questions", "retell/check", "retell/material", "books/proofread", "books/cover", "books/ocr"].includes(route) && !current) throw unauthorized();
      // iOS reads photos on device. No implicit server OCR, correction or image generation.
      if ((fromApp && route.startsWith("books/")) || (!fromApp && route === "classroom/billing")) throw new RequestError(403, "device-only");
      const body = await readBody(req, route === "classroom" || route === "classroom/billing" ? 2048 : route === "store" ? maxBody : route === "talk/telemetry" ? 2048 : route === "books/proofread" ? 131072 : route === "books/ocr" ? 1500000 : 32768);
      let result;
      switch (route) {
        case "auth/guest":
          result = current ? { user: current.user, families: current.families }
            : sessions.establish(null, { uid: "guest-" + randomUUID(), isAnonymous: true }, true, deliver);
          break;
        case "auth/exchange":
        case "auth/telegram": {
          // A parent account: Google or Apple through Firebase, or Telegram Login signed with the bot token.
          const accountLogin = body.google === true || body.account === true;
          const user = route === "auth/telegram" ? verifyTelegram(body.telegram, 86400)
            : await verifyIdentity(body.token, accountLogin, accountLogin);
          if (current?.families.some(f => f.uid === user.uid)) {
            result = body.activate === false ? { user: current.user, families: current.families } : sessions.select(current, user.uid);
          } else result = sessions.establish(current, user, body.activate !== false, deliver);
          break;
        }
        case "auth/select": result = sessions.select(current, body.uid); break;
        case "auth/confirm": {
          if (!current || current.user.isAnonymous) throw unauthorized();
          const proof = await proveAccount(body);
          if (proof.uid !== current.user.uid) throw unauthorized();
          result = { ok: true };
          break;
        }
        case "auth/logout": result = sessions.signOut(current, deliver); break;
        case "account/delete": {
          const { uid, isAnonymous } = current.user;
          // The request names its family, so a second tab cannot erase whichever one is open now.
          if (body.uid !== uid) throw new RequestError(409, "conflict");
          if (!isAnonymous && (await proveAccount(body)).uid !== uid) throw unauthorized();
          atomic(db, () => { classrooms.remove(uid); classBilling.remove(uid); sandbox?.remove(uid); store.erase(uid); subscriptions.remove(uid); sessions.forget(uid); });
          const rest = sessions.open(current.value);
          if (rest) result = { user: rest.user, families: rest.families };
          else result = sessions.signOut(null, deliver);
          break;
        }
        case "shyraq/chat": result = await chat(current.user.uid, body); break;
        // Retelling and questions after a book: the same session rule as the chat, its own daily allowance.
        case "retell/evaluate":
        case "retell/questions":
        case "retell/material":
        case "retell/check": result = await retell(current.user.uid, route.slice("retell/".length), body); break;
        // A parent's own tale: proofreading and a drawn cover, each with its own daily allowance.
        case "books/proofread":
        case "books/cover":
        case "books/ocr": result = await books(current.user.uid, route.slice("books/".length), body); break;
        // Anonymous: no uid is passed on, only whether a session was there.
        case "talk/telemetry": result = telemetry(body, !!current); break;
        case "classroom/sandbox":
        case "classroom/sandbox/billing":
          if (!sandbox) throw new RequestError(503, "billing-unavailable");
          result = await sandbox.handle(current.user, body, route === "classroom/sandbox/billing",
            () => sessions.appSession(req.headers)?.user.uid === current.user.uid);
          break;
        case "classroom": result = classrooms.handle(current.user, body); break;
        case "classroom/billing": result = await classBilling.handle(current.user, body); break;
        case "subscription": result = { record: subscriptions.read(current.user.uid) }; break;
        case "subscription/sync": result = { record: await subscriptions.refresh(current.user.uid) }; break;
        case "transfer/issue": {
          const token = /^Bearer (\S{1,8192})$/.exec(req.headers.authorization || "")?.[1];
          const user = await verifyIdentity(token, false);
          result = sessions.issue(body.challenge, user);
          break;
        }
        case "transfer/redeem": result = sessions.establish(current, sessions.redeem(body.ticket, body.verifier), true, deliver); break;
        case "checkpoint": saveCheckpoint(store, current.user.uid, body); result = { ok: true }; break;
        case "store": {
          const uid = current.user.uid;
          if (body.kind === "read") result = store.document(uid, body.path);
          else if (body.kind === "query") result = store.collection(uid, body.query);
          else if (body.kind === "commit") { store.commit(uid, body.reads, body.writes); result = { ok: true }; }
          else throw new RequestError(400, "invalid-argument");
          break;
        }
        default: throw new RequestError(404, "not-found");
      }
      if (!res.destroyed) send(res, 200, reply(result));
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof RequestError) return send(res, error.status, { code: error.code });
      log("data.error", { route: label, code: typeof error.code === "string" ? error.code : error.name ?? "Error" });
      return send(res, 503, { code: "unavailable" });
    }
  });
  const renewClasses = setInterval(() => {
    void sandbox?.refreshDue().catch(() => log("classroom.sandbox.refresh_failed", {}));
    void classBilling.refreshDue().catch(() => log("classroom.billing.refresh_failed", {}));
  }, 60000);
  renewClasses.unref();
  server.on("close", () => { clearInterval(renewClasses); stopProcessMetrics(); db.close(); });
  /** Requests being answered (graceful shutdown waits for them). */
  server.inflight = () => inflight;
  server.dataState = state;
  server.metrics = metrics;
  return server;
}

export function firebaseIdentity(auth) {
  return async (token, googleOnly, requireFresh = false) => {
    if (typeof token !== "string" || token.length > 8192) throw unauthorized();
    let identity;
    try { identity = await auth.verifyIdToken(token); }
    catch (err) {
      if (["auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired"].includes(err.code)) throw unauthorized();
      throw err;
    }
    const provider = identity.firebase?.sign_in_provider;
    // Google and Apple are parent accounts; anonymous and custom tokens are guests.
    const accounts = ["google.com", "apple.com"];
    const account = accounts.includes(provider) || accounts.some(name => !!identity.firebase?.identities?.[name]?.length);
    if (googleOnly && !accounts.includes(provider)) throw unauthorized();
    if (requireFresh && Date.now() / 1000 - identity.auth_time > 300) throw unauthorized();
    if (!account && provider !== "anonymous" && provider !== "custom") throw unauthorized();
    return { uid: identity.uid, isAnonymous: !account };
  };
}
