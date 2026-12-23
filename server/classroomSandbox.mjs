import { existsSync, lstatSync } from "node:fs";
import { appleSource, createClassBilling } from "./classroomBilling.mjs";
import { createClassrooms } from "./classroom.mjs";
import { atomic, RequestError } from "./store.mjs";

// Keep the same validated family session and check profile ownership against
// the live directory. Every school record, code, score, account UUID and
// purchase belongs exclusively to this second database.
export function createSandboxClassrooms(db, { file, now, source } = {}) {
  const memory = file === ":memory:";
  const database = memory ? ":memory:" : file + ".education-sandbox.sqlite";
  const exists = !memory && existsSync(database);
  if (source === undefined) {
    try { source = appleSource(process.env, true); }
    catch { source = null; }
  }
  // If billing is disabled after a test, still honour account/profile deletion.
  if (!source && !exists) return null;
  if (exists && !lstatSync(database).isFile()) throw new Error("Invalid classroom test database");
  db.prepare("ATTACH DATABASE ? AS education_sandbox").run(database);
  atomic(db, () => {
    const id = db.prepare("PRAGMA education_sandbox.application_id").get().application_id;
    if (id !== 0x424b5342) {
      if (id || db.prepare("SELECT 1 FROM education_sandbox.sqlite_schema LIMIT 1").get()) {
        throw new Error("Unrecognised classroom test database");
      }
      db.exec("PRAGMA education_sandbox.application_id = 0x424b5342");
    }
    db.exec(`CREATE TABLE IF NOT EXISTS education_sandbox.sandbox_profile_refs(path TEXT PRIMARY KEY) STRICT;
      CREATE TEMP TRIGGER IF NOT EXISTS forget_sandbox_profile AFTER DELETE ON main.documents
      WHEN OLD.path GLOB 'users/*/profiles/*' BEGIN
        DELETE FROM sandbox_profile_refs WHERE path=OLD.path;
      END;`);
  });
  const billing = createClassBilling(db, { sandbox: true, lookup: source?.lookup ?? null, now });
  const classrooms = createClassrooms(db, { sandbox: true, grantFor: billing.grantFor, now });
  return {
    refreshDue: billing.refreshDue,
    remove(uid) { classrooms.remove(uid); billing.remove(uid); },
    async handle(user, envelope, purchase, stillActive) {
      if (!source?.verifyApp || !source.lookup) throw new RequestError(503, "billing-unavailable");
      const { proof, request } = envelope;
      if (typeof proof !== "string" || !proof || proof.length > 28672 || Object.keys(envelope).length !== 2 ||
          !request || typeof request !== "object" || Array.isArray(request) ||
          Buffer.byteLength(JSON.stringify(request)) > 2048) throw new RequestError(400, "bad-request");
      // The proof is used only for this request. Never log or persist it.
      let app;
      try { app = await source.verifyApp(proof); } catch { /* Reject below. */ }
      if (app?.receiptType !== "Sandbox" || app.bundleId !== "kz.bookser.app") {
        throw new RequestError(403, "unverified-app");
      }
      // Certificate verification may have awaited an online status check.
      if (!stillActive()) throw new RequestError(401, "unauthenticated");
      return purchase ? billing.handle(user, request) : classrooms.handle(user, request);
    },
  };
}
