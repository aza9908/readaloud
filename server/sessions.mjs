import { createHash, randomBytes } from "node:crypto";
import { atomic, RequestError } from "./store.mjs";

const cookieName = "__Host-bookser";
const sessionAge = 365 * 86400;
const ticketAge = 10 * 60 * 1000;
const keyPattern = /^[a-f0-9]{64}$/;
const key = () => randomBytes(32).toString("hex");
const digest = value => createHash("sha256").update(value).digest("hex");
const forbidden = () => new RequestError(403, "permission-denied");

export function createSessions(db, secure = true) {
  db.exec(`CREATE TABLE IF NOT EXISTS browser_sessions (
      key_hash TEXT PRIMARY KEY, active_uid TEXT NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS browser_families (
      key_hash TEXT NOT NULL REFERENCES browser_sessions(key_hash) ON DELETE CASCADE,
      uid TEXT NOT NULL, anonymous INTEGER NOT NULL, PRIMARY KEY(key_hash, uid)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS family_handoffs (
      key_hash TEXT PRIMARY KEY, challenge TEXT NOT NULL, uid TEXT NOT NULL, anonymous INTEGER NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS browser_expiration ON browser_sessions(expires);
    CREATE INDEX IF NOT EXISTS handoff_expiration ON family_handoffs(expires);`);

  const name = secure ? cookieName : "bookser-test";
  const cookie = (value, maxAge) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  const load = db.prepare("SELECT active_uid,expires FROM browser_sessions WHERE key_hash=? AND expires>?");
  const grants = db.prepare("SELECT uid,anonymous FROM browser_families WHERE key_hash=? ORDER BY rowid");
  const insert = db.prepare("INSERT INTO browser_sessions VALUES (?,?,?)");
  const grant = db.prepare("INSERT INTO browser_families VALUES (?,?,?)");
  const update = db.prepare("UPDATE browser_sessions SET active_uid=?,expires=? WHERE key_hash=?");
  const remove = db.prepare("DELETE FROM browser_sessions WHERE key_hash=?");
  const expired = db.prepare("DELETE FROM browser_sessions WHERE expires<=?");
  const discardHandoffs = db.prepare("DELETE FROM family_handoffs WHERE expires<=?");
  const saveHandoff = db.prepare("INSERT INTO family_handoffs VALUES (?,?,?,?,?)");
  const findHandoff = db.prepare("SELECT challenge,uid,anonymous FROM family_handoffs WHERE key_hash=? AND expires>?");
  const removeHandoff = db.prepare("DELETE FROM family_handoffs WHERE key_hash=?");

  function session(headers) {
    const value = String(headers.cookie || "").split(";").map(part => part.trim()).find(part => part.startsWith(name + "="))?.slice(name.length + 1);
    if (!keyPattern.test(value ?? "")) return null;
    const hash = digest(value);
    const browser = load.get(hash, Date.now());
    if (!browser) return null;
    const families = grants.all(hash).map(f => ({ uid: f.uid, isAnonymous: Boolean(f.anonymous) }));
    const user = families.find(f => f.uid === browser.active_uid);
    return user ? { hash, value, expires: browser.expires, user, families } : null;
  }

  function state(headers, res) {
    const active = session(headers);
    if (!active) return { user: null, families: [] };
    if (active.expires - Date.now() < (sessionAge - 86400) * 1000) {
      update.run(active.user.uid, Date.now() + sessionAge * 1000, active.hash);
      res.setHeader("Set-Cookie", cookie(active.value, sessionAge));
    }
    return { user: active.user, families: active.families };
  }

  function establish(old, user, makeActive, res) {
    const value = key();
    const hash = digest(value);
    const active = !old || makeActive ? user : old.user;
    const families = [...(old?.families ?? []).filter(f => f.uid !== user.uid), user];
    if (families.length > 30) throw new RequestError(429, "too-many-families");
    atomic(db, () => {
      expired.run(Date.now());
      insert.run(hash, active.uid, Date.now() + sessionAge * 1000);
      for (const f of families) grant.run(hash, f.uid, Number(f.isAnonymous));
      if (old) remove.run(old.hash);
    });
    res.setHeader("Set-Cookie", cookie(value, sessionAge));
    return { user: active, families };
  }

  function select(current, uid) {
    const user = current?.families.find(f => f.uid === uid);
    if (!user) throw forbidden();
    update.run(user.uid, current.expires, current.hash);
    return { user, families: current.families };
  }

  function signOut(current, res) {
    if (current) remove.run(current.hash);
    res.setHeader("Set-Cookie", cookie("", 0));
    return { user: null, families: [] };
  }

  function issue(challenge, user) {
    if (typeof challenge !== "string" || !keyPattern.test(challenge)) throw new RequestError(400, "invalid-argument");
    const ticket = key();
    const now = Date.now();
    discardHandoffs.run(now);
    saveHandoff.run(digest(ticket), challenge, user.uid, Number(user.isAnonymous), now + ticketAge);
    return { ticket };
  }

  function redeem(ticket, verifier) {
    if (!keyPattern.test(typeof ticket === "string" ? ticket : "") || !keyPattern.test(typeof verifier === "string" ? verifier : "")) throw forbidden();
    return atomic(db, () => {
      const hash = digest(ticket);
      const row = findHandoff.get(hash, Date.now());
      if (!row || row.challenge !== digest(verifier)) throw forbidden();
      removeHandoff.run(hash);
      return { uid: row.uid, isAnonymous: Boolean(row.anonymous) };
    });
  }

  return { session, state, establish, select, signOut, issue, redeem };
}
