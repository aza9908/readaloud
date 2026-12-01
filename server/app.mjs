import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { createStore, openDatabase, RequestError } from "./store.mjs";
import { createSessions } from "./sessions.mjs";
import { saveCheckpoint } from "./checkpoint.mjs";

const primary = "https://bookser.airl.kz";
const mirror = "https://readai-4f87b.web.app";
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

export function createApp({ file, verifyIdentity, origin = primary, legacyOrigin = mirror, requireSnapshot = false }) {
  const db = openDatabase(file);
  const ready = db.prepare("SELECT value FROM migration WHERE key='snapshot'");
  if (requireSnapshot && !ready.get()) throw new Error("The migration snapshot is missing.");
  const sessions = createSessions(db, origin.startsWith("https:"));
  const store = createStore(db);

  const server = createServer({ requestTimeout: 18000, headersTimeout: 8000 }, async (req, res) => {
    const path = req.url;
    if (req.method === "GET" && path === "/healthz") return send(res, 200, { ok: true });
    if (req.method === "GET" && path === "/internal/speech-session") {
      const current = sessions.session(req.headers);
      return current ? send(res, 200, { uid: current.user.uid }) : send(res, 401, { code: "unauthenticated" });
    }
    if (!path?.startsWith(base)) return send(res, 404, { code: "not-found" });
    const route = path.slice(base.length);
    const issue = route === "transfer/issue";
    const requestOrigin = req.headers.origin;
    if (issue && requestOrigin === legacyOrigin) {
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Origin", legacyOrigin);
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "POST");
      if (req.method === "OPTIONS") return send(res, 204);
    }
    try {
      if (route === "session" && req.method === "GET" && (!requestOrigin || requestOrigin === origin)) {
        return send(res, 200, sessions.state(req.headers, res));
      }
      if (req.method !== "POST" || requestOrigin !== (issue ? legacyOrigin : origin)) {
        throw new RequestError(403, "permission-denied");
      }
      const current = sessions.session(req.headers);
      if ((route === "store" || route === "checkpoint") && !current) throw unauthorized();
      const body = await readBody(req, route === "store" ? maxBody : 32768);
      let result;
      switch (route) {
        case "auth/guest":
          result = current ? { user: current.user, families: current.families }
            : sessions.establish(null, { uid: "guest-" + randomUUID(), isAnonymous: true }, true, res);
          break;
        case "auth/exchange": {
          const googleLogin = body.google === true;
          const user = await verifyIdentity(body.token, googleLogin, googleLogin);
          if (current?.families.some(f => f.uid === user.uid)) {
            result = body.activate === false ? { user: current.user, families: current.families } : sessions.select(current, user.uid);
          } else result = sessions.establish(current, user, body.activate !== false, res);
          break;
        }
        case "auth/select": result = sessions.select(current, body.uid); break;
        case "auth/confirm": {
          if (!current || current.user.isAnonymous) throw unauthorized();
          const proof = await verifyIdentity(body.token, true, true);
          if (proof.uid !== current.user.uid) throw unauthorized();
          result = { ok: true };
          break;
        }
        case "auth/logout": result = sessions.signOut(current, res); break;
        case "transfer/issue": {
          const token = /^Bearer (\S{1,8192})$/.exec(req.headers.authorization || "")?.[1];
          const user = await verifyIdentity(token, false);
          result = sessions.issue(body.challenge, user);
          break;
        }
        case "transfer/redeem": result = sessions.establish(current, sessions.redeem(body.ticket, body.verifier), true, res); break;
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
      if (!res.destroyed) send(res, 200, result);
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof RequestError) return send(res, error.status, { code: error.code });
      console.error("Bookser data request failed:", error.code ?? error.name ?? "Error");
      return send(res, 503, { code: "unavailable" });
    }
  });
  server.on("close", () => db.close());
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
    const google = provider === "google.com" || !!identity.firebase?.identities?.["google.com"]?.length;
    if (googleOnly && provider !== "google.com") throw unauthorized();
    if (requireFresh && Date.now() / 1000 - identity.auth_time > 300) throw unauthorized();
    if (!google && provider !== "anonymous" && provider !== "custom") throw unauthorized();
    return { uid: identity.uid, isAnonymous: !google };
  };
}
