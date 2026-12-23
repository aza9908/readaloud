import { createHash, timingSafeEqual } from "node:crypto";
import { atomic, RequestError } from "./store.mjs";
import { entitlementFromSubscriber } from "./entitlement.mjs";

const minimumSync = 5000;
const digest = value => createHash("sha256").update(String(value)).digest();
// Family IDs only. RevenueCat also reports its own anonymous IDs ($RCAnonymousID:…).
const familyId = value => typeof value === "string" && /^[A-Za-z0-9_-]{6,128}$/.test(value);

export function fetchSubscriber(secretKey) {
  return async uid => {
    const response = await fetch("https://api.revenuecat.com/v1/subscribers/" + encodeURIComponent(uid), {
      headers: { Authorization: "Bearer " + secretKey }, redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("RevenueCat responded with " + response.status);
    return (await response.json()).subscriber;
  };
}

/**
 * The server's copy of each family's subscription. The app can read its own copy and never write it.
 * Events can arrive late or out of order, so each one only triggers a fresh read from RevenueCat.
 */
export function createSubscriptions(db, { subscriber, webhookAuth, entitlement = "bookser_pro" } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS subscriptions (
    uid TEXT PRIMARY KEY, body TEXT NOT NULL, updated INTEGER NOT NULL
  ) STRICT;`);
  const find = db.prepare("SELECT body, updated FROM subscriptions WHERE uid=?");
  const save = db.prepare(`INSERT INTO subscriptions VALUES (?,?,?) ON CONFLICT(uid) DO UPDATE SET
    body=excluded.body, updated=excluded.updated`);
  const remove = db.prepare("DELETE FROM subscriptions WHERE uid=?");
  // Separate positional arguments also work on Node 22.16 (numbered ?1 bindings do not).
  const known = db.prepare(`SELECT 1 FROM documents WHERE owner=?
    UNION ALL SELECT 1 FROM browser_families WHERE uid=? LIMIT 1`);

  function read(uid) {
    const row = find.get(uid);
    return row ? JSON.parse(row.body) : null;
  }

  async function sync(uid) {
    if (!subscriber) throw new RequestError(503, "unavailable");
    const current = await subscriber(uid);
    const record = entitlementFromSubscriber(current, entitlement, Date.now());
    // An Apple subscription outlives a deleted account. Check after the request so a deletion that
    // finished meanwhile stays final.
    return atomic(db, () => {
      if (!known.get(uid, uid)) return null;
      save.run(uid, JSON.stringify(record), Date.now());
      return record;
    });
  }

  async function refresh(uid) {
    const row = find.get(uid);
    return row && Date.now() - row.updated < minimumSync ? JSON.parse(row.body) : sync(uid);
  }

  async function receive(authorization, body) {
    if (!webhookAuth || !subscriber) throw new RequestError(503, "unavailable");
    if (!timingSafeEqual(digest(authorization ?? ""), digest(webhookAuth))) throw new RequestError(401, "unauthenticated");
    const event = body.event;
    if (!event || typeof event !== "object") throw new RequestError(400, "invalid-argument");
    if (event.type === "TEST") return;
    // A transfer moves a subscription between families. Both need a new copy.
    const list = value => Array.isArray(value) ? value : [];
    const ids = new Set([event.app_user_id, event.original_app_user_id, ...list(event.aliases),
      ...list(event.transferred_from), ...list(event.transferred_to)].filter(familyId));
    for (const uid of ids) if (known.get(uid, uid)) await sync(uid);
  }

  return { read, refresh, receive, remove: uid => remove.run(uid) };
}
