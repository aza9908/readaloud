import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { RequestError } from "./store.mjs";

const products = new Map([
  ["bookser_class_monthly", "class"],
  ["bookser_school_monthly", "school"],
]);
const bundle = "kz.bookser.app";
const appId = 6816933115;
const validId = value => typeof value === "string" && /^[0-9]{1,32}$/.test(value);

// The device supplies only a transaction ID. Always fetch its current status
// directly from Apple and verify the signed payload against Apple's roots.
function appleSource(env) {
  if (!env.BOOKSER_IAP_KEY_FILE || !env.BOOKSER_IAP_KEY_ID || !env.BOOKSER_IAP_ISSUER_ID ||
      !env.BOOKSER_IAP_ROOTS || !["Production", "Sandbox"].includes(env.BOOKSER_IAP_ENVIRONMENT)) return null;
  const { AppStoreServerAPIClient, SignedDataVerifier, Environment } =
    createRequire(import.meta.url)("@apple/app-store-server-library");
  const sandbox = env.BOOKSER_IAP_ENVIRONMENT === "Sandbox";
  const environment = sandbox ? Environment.SANDBOX : Environment.PRODUCTION;
  const roots = env.BOOKSER_IAP_ROOTS.split(",").map(path => readFileSync(path.trim()));
  const client = new AppStoreServerAPIClient(readFileSync(env.BOOKSER_IAP_KEY_FILE, "utf8"),
    env.BOOKSER_IAP_KEY_ID, env.BOOKSER_IAP_ISSUER_ID, bundle, environment);
  const verifier = new SignedDataVerifier(roots, true, environment, bundle, sandbox ? undefined : appId);
  return async id => {
    const result = await client.getAllSubscriptionStatuses(id);
    if (result.bundleId !== bundle || result.environment !== environment ||
        (!sandbox && result.appAppleId !== appId)) throw new Error("Unexpected Apple application");
    const rows = [];
    for (const group of result.data ?? []) for (const item of group.lastTransactions ?? []) {
      if (!item.signedTransactionInfo) continue;
      const tx = await verifier.verifyAndDecodeTransaction(item.signedTransactionInfo);
      if (tx.bundleId !== bundle || tx.environment !== environment || item.originalTransactionId !== tx.originalTransactionId) {
        throw new Error("Unexpected subscription");
      }
      let until = tx.expiresDate;
      if (item.status === 4 && item.signedRenewalInfo) {
        const renewal = await verifier.verifyAndDecodeRenewalInfo(item.signedRenewalInfo);
        if (renewal.originalTransactionId === tx.originalTransactionId) until = renewal.gracePeriodExpiresDate;
      }
      rows.push({ ...tx, expiresDate: until, status: item.status });
    }
    return rows;
  };
}

export function createClassBilling(db, { lookup, now = Date.now } = {}) {
  if (lookup === undefined) {
    try { lookup = appleSource(process.env); }
    catch { lookup = null; } // Never offer a purchase with an incomplete server configuration.
  }
  db.exec(`CREATE TABLE IF NOT EXISTS class_licenses (
    uid TEXT PRIMARY KEY, account TEXT UNIQUE NOT NULL, original TEXT UNIQUE,
    plan TEXT, expires INTEGER, checked INTEGER NOT NULL DEFAULT 0, attempted INTEGER NOT NULL DEFAULT 0
  ) STRICT`);
  const find = db.prepare("SELECT * FROM class_licenses WHERE uid=?");
  const init = db.prepare("INSERT OR IGNORE INTO class_licenses(uid,account) VALUES(?,?)");
  const erase = db.prepare("DELETE FROM class_licenses WHERE uid=?");
  const acquire = db.prepare("UPDATE class_licenses SET attempted=? WHERE uid=? AND account=? AND attempted<=?");
  const apply = db.prepare("UPDATE class_licenses SET original=?, plan=?, expires=?, checked=? WHERE uid=? AND account=? AND attempted=?");
  const due = db.prepare("SELECT * FROM class_licenses WHERE original IS NOT NULL AND expires>? AND attempted<=? ORDER BY attempted LIMIT 4");
  function grantFor(uid) {
    const row = find.get(uid);
    if (!lookup || !row?.plan || row.expires <= now() || now() - row.checked > 24 * 3600000) return null;
    return { plan: row.plan, expiresAt: row.expires, maxClasses: row.plan === "school" ? 10 : 1 };
  }
  async function sync(row, id) {
    const time = now();
    if (!acquire.run(time, row.uid, row.account, time - 5000).changes) throw new RequestError(429, "busy");
    const rows = await lookup(id);
    const bound = rows.filter(tx =>
      tx.appAccountToken?.toLowerCase() === row.account && products.has(tx.productId) &&
      validId(tx.originalTransactionId) && tx.type === "Auto-Renewable Subscription" &&
      tx.inAppOwnershipType === "PURCHASED");
    if (!bound.length) throw new RequestError(403, "wrong-account");
    const active = bound.filter(tx => (tx.status === 1 || tx.status === 4) &&
      !tx.revocationDate && !tx.isUpgraded && Number.isSafeInteger(tx.expiresDate) && tx.expiresDate > time)
      .sort((a,b) => Number(products.get(b.productId) === "school") - Number(products.get(a.productId) === "school")
        || b.expiresDate - a.expiresDate)[0];
    const tx = active ?? bound.find(t => t.originalTransactionId === row.original) ?? bound[0];
    // No resurrection after account deletion and no stale network answer
    // overwriting a newer renewal or revocation check.
    if (!apply.run(tx.originalTransactionId, active ? products.get(active.productId) : null,
      active ? active.expiresDate : time, time, row.uid, row.account, time).changes) throw new RequestError(409, "conflict");
    return { grant: grantFor(row.uid) };
  }
  return {
    grantFor,
    remove(uid) { erase.run(uid); },
    async handle(user, body) {
      if (!user?.uid || user.isAnonymous !== false) throw new RequestError(403, "teacher-required");
      if (!lookup) throw new RequestError(503, "billing-unavailable");
      if (body?.action === "prepare") {
        init.run(user.uid, randomUUID());
        return { account: find.get(user.uid).account, grant: grantFor(user.uid) };
      }
      const row = find.get(user.uid);
      if (body?.action !== "sync" || !row || !validId(body.transactionId)) throw new RequestError(400, "bad-request");
      return sync(row, body.transactionId);
    },
    async refreshDue() {
      if (!lookup) return;
      // Also check recent expirations for renewals after a payment retry.
      const batch = due.all(now() - 30 * 86400000, now() - 3600000);
      await Promise.allSettled(batch.map(row => sync(row, row.original)));
    },
  };
}
