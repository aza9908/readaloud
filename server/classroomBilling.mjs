import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { atomic, RequestError } from "./store.mjs";

const products = new Map([
  ["bookser_class_monthly", "class"],
  ["bookser_school_monthly", "school"],
]);
const bundle = "kz.bookser.app";
const appId = 6816933115;
const validId = value => typeof value === "string" && /^[0-9]{1,32}$/.test(value);

// The device supplies only a transaction ID. Always fetch its current status
// directly from Apple and verify the signed payload against Apple's roots.
export function appleSource(env, sandbox = false) {
  if (!env.BOOKSER_IAP_KEY_FILE || !env.BOOKSER_IAP_KEY_ID || !env.BOOKSER_IAP_ISSUER_ID ||
      !env.BOOKSER_IAP_ROOTS || env.BOOKSER_IAP_ENVIRONMENT !== "Production" ||
      (sandbox && env.BOOKSER_IAP_SANDBOX !== "1")) return null;
  const { AppStoreServerAPIClient, SignedDataVerifier, Environment } =
    createRequire(import.meta.url)("@apple/app-store-server-library");
  const environment = sandbox ? Environment.SANDBOX : Environment.PRODUCTION;
  const roots = env.BOOKSER_IAP_ROOTS.split(",").map(path => readFileSync(path.trim()));
  const client = new AppStoreServerAPIClient(readFileSync(env.BOOKSER_IAP_KEY_FILE, "utf8"),
    env.BOOKSER_IAP_KEY_ID, env.BOOKSER_IAP_ISSUER_ID, bundle, environment);
  const verifier = new SignedDataVerifier(roots, true, environment, bundle, sandbox ? undefined : appId);
  const lookup = async id => {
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
      if (item.status === 4) {
        if (!item.signedRenewalInfo) throw new Error("Missing signed grace period");
        const renewal = await verifier.verifyAndDecodeRenewalInfo(item.signedRenewalInfo);
        if (renewal.originalTransactionId !== tx.originalTransactionId || renewal.environment !== environment ||
            !Number.isSafeInteger(renewal.gracePeriodExpiresDate)) throw new Error("Unexpected grace period");
        until = renewal.gracePeriodExpiresDate;
      }
      rows.push({ ...tx, expiresDate: until, status: item.status });
    }
    return rows;
  };
  return { lookup, verifyApp: proof => verifier.verifyAndDecodeAppTransaction(proof) };
}

export function createClassBilling(db, { lookup, now = Date.now, sandbox = false } = {}) {
  const environment = sandbox ? "Sandbox" : "Production";
  const schema = sandbox ? "education_sandbox" : "main";
  const licenses = schema + ".class_licenses";
  if (lookup === undefined) {
    try { lookup = appleSource(process.env, sandbox)?.lookup; }
    catch { lookup = null; } // Never offer a purchase with an incomplete server configuration.
  }
  db.exec(`CREATE TABLE IF NOT EXISTS ${licenses} (
    uid TEXT PRIMARY KEY, account TEXT UNIQUE NOT NULL, original TEXT UNIQUE,
    plan TEXT, expires INTEGER, checked INTEGER NOT NULL DEFAULT 0, attempted INTEGER NOT NULL DEFAULT 0,
    verified_environment TEXT
  ) STRICT`);
  // Old cached rows without a verified environment are never authorizations.
  // An explicit restore or the next Apple check can bind them again.
  atomic(db, () => {
    if (!db.prepare(`PRAGMA ${schema}.table_info(class_licenses)`).all().some(c => c.name === "verified_environment")) {
      db.exec(`ALTER TABLE ${licenses} ADD COLUMN verified_environment TEXT`);
    }
  });
  const find = db.prepare(`SELECT * FROM ${licenses} WHERE uid=?`);
  const init = db.prepare(`INSERT OR IGNORE INTO ${licenses}(uid,account) VALUES(?,?)`);
  const erase = db.prepare(`DELETE FROM ${licenses} WHERE uid=?`);
  const acquire = db.prepare(`UPDATE ${licenses} SET attempted=? WHERE uid=? AND account=? AND attempted<=?`);
  const apply = db.prepare(`UPDATE ${licenses} SET original=?, plan=?, expires=?, checked=?, verified_environment=? WHERE uid=? AND account=? AND attempted=?`);
  // Refresh at the renewal boundary even if the last hourly check ran
  // shortly before it. Retain the five-second per-account lock for races.
  const due = db.prepare(`SELECT * FROM ${licenses}
    WHERE original IS NOT NULL AND expires>? AND attempted<=?
      AND (attempted<=? OR (plan IS NOT NULL AND expires<=? AND attempted<expires))
    ORDER BY attempted LIMIT 4`);
  function grantFor(uid) {
    const row = find.get(uid);
    if (!lookup || !row?.plan || row.verified_environment !== environment || row.expires <= now() || now() - row.checked > 24 * 3600000) return null;
    return { plan: row.plan, expiresAt: row.expires, maxClasses: row.plan === "school" ? 10 : 1 };
  }
  async function sync(row, id) {
    const time = now();
    if (!acquire.run(time, row.uid, row.account, time - 5000).changes) throw new RequestError(429, "busy");
    const rows = await lookup(id);
    const bound = rows.filter(tx =>
      tx.environment === environment && tx.appAccountToken?.toLowerCase() === row.account && products.has(tx.productId) &&
      validId(tx.originalTransactionId) && tx.type === "Auto-Renewable Subscription" &&
      tx.inAppOwnershipType === "PURCHASED");
    if (!bound.length) throw new RequestError(403, "wrong-account");
    const active = bound.filter(tx => (tx.status === 1 || tx.status === 4) &&
      tx.revocationDate == null && !tx.isUpgraded && Number.isSafeInteger(tx.expiresDate) && tx.expiresDate > time)
      .sort((a,b) => Number(products.get(b.productId) === "school") - Number(products.get(a.productId) === "school")
        || b.expiresDate - a.expiresDate)[0];
    const tx = active ?? bound.find(t => t.originalTransactionId === row.original) ?? bound[0];
    // Repeated checks of an expired/refunded subscription must not reset
    // the 30-day payment-retry window on every poll.
    const inactiveSince = Math.min(time,
      row.original === tx.originalTransactionId && row.plan == null ? row.expires : time,
      Number.isSafeInteger(tx.expiresDate) ? tx.expiresDate : time,
      Number.isSafeInteger(tx.revocationDate) ? tx.revocationDate : time);
    // No resurrection after account deletion and no stale network answer
    // overwriting a newer renewal or revocation check.
    if (!apply.run(tx.originalTransactionId, active ? products.get(active.productId) : null,
      active ? active.expiresDate : inactiveSince, time, environment, row.uid, row.account, time).changes) throw new RequestError(409, "conflict");
    return { grant: grantFor(row.uid) };
  }
  return {
    grantFor,
    remove(uid) { erase.run(uid); },
    async handle(user, body) {
      if (!user?.uid || user.isAnonymous !== false) throw new RequestError(403, "teacher-required");
      if (!lookup) throw new RequestError(503, "billing-unavailable");
      if (body?.proof !== undefined || body?.environment !== undefined) throw new RequestError(400, "bad-request");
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
      const time = now();
      const batch = due.all(time - 30 * 86400000, time - 5000, time - 3600000, time);
      await Promise.allSettled(batch.map(row => sync(row, row.original)));
    },
  };
}
