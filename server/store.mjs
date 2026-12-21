import { DatabaseSync } from "node:sqlite";
import { taleProblem } from "./taleSafety.mjs";

const roots = new Set(["users", "books", "leaderboard", "matches", "matchQueue"]);
const unsafeKeys = new Set(["__proto__", "constructor", "prototype"]);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const segment = value => typeof value === "string" && /^[^/\\\u0000-\u001f\u007f]{1,256}$/u.test(value) && !unsafeKeys.has(value);

export class RequestError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
const bad = () => new RequestError(400, "invalid-argument");
const denied = () => new RequestError(403, "permission-denied");

export function openDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS documents (
      path TEXT PRIMARY KEY, collection TEXT NOT NULL, owner TEXT, body TEXT NOT NULL, revision INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS documents_collection ON documents(collection, owner, path);
    CREATE TABLE IF NOT EXISTS store_revision (revision INTEGER NOT NULL) STRICT;
    INSERT INTO store_revision SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM store_revision);
    CREATE TABLE IF NOT EXISTS migration (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;`);
  return db;
}

export function atomic(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try { const value = work(); db.exec("COMMIT"); return value; }
  catch (error) { db.exec("ROLLBACK"); throw error; }
}

function pathParts(path, collection) {
  const parts = typeof path === "string" && path.length <= 1536 ? path.split("/") : [];
  if (!roots.has(parts[0]) || parts.length % 2 !== Number(collection) || parts.length > 12 || !parts.every(segment)) throw bad();
  if (parts[0] !== "users" && parts.length !== (collection ? 1 : 2)) throw bad();
  if (parts[0] === "users" && collection && parts.length === 1) throw denied();
  return parts;
}

function authorize(parts, uid) {
  if (parts[0] === "users" && parts[1] !== uid) throw denied();
}

function fieldParts(field) {
  const parts = typeof field === "string" && field.length <= 1024 ? field.split(".") : [];
  if (!parts.length || !parts.every(segment)) throw bad();
  return parts;
}

function fieldValue(value, path) {
  return path.reduce((at, key) => object(at) && Object.hasOwn(at, key) ? at[key] : undefined, value);
}

function clean(value, depth = 0) {
  if (depth > 32) throw bad();
  if (value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(item => clean(item, depth + 1));
  if (!object(value)) throw bad();
  const result = Object.create(null);
  for (const [key, item] of Object.entries(value)) {
    if (unsafeKeys.has(key) || key.length > 1024) throw bad();
    result[key] = clean(item, depth + 1);
  }
  return result;
}

function mergeValue(previous, value, merge, now) {
  if (!object(value)) return value;
  if (Object.hasOwn(value, "__bookserTransform")) {
    if (value.__bookserTransform === "timestamp") return now;
    if (value.__bookserTransform === "increment" && Number.isFinite(value.amount)) {
      const next = (typeof previous === "number" ? previous : 0) + value.amount;
      if (!Number.isFinite(next)) throw bad();
      return next;
    }
    throw bad();
  }
  const old = object(previous) ? previous : {};
  const result = Object.assign(Object.create(null), merge ? old : {});
  for (const [key, item] of Object.entries(value)) result[key] = mergeValue(old[key], item, merge, now);
  return result;
}

function patchFields(previous, patch, now) {
  const result = clean(previous);
  for (const [field, value] of Object.entries(patch)) {
    const keys = fieldParts(field);
    let target = result;
    for (const key of keys.slice(0, -1)) {
      if (!object(target[key])) target[key] = Object.create(null);
      target = target[key];
    }
    const last = keys.at(-1);
    target[last] = mergeValue(target[last], value, false, now);
  }
  return result;
}

/**
 * Parent access fields on the family document. The client stores only hashes
 * (SHA-256 salted with the uid), so anything else written here is a bug or a
 * tampered request, and the document is better off refusing it.
 */
export const recoveryQuestions = ["birth-city", "mother-maiden", "first-job"];
const hashLike = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
export function checkParentAccess(value) {
  if (value.parentPinHash !== undefined && value.parentPinHash !== null && !hashLike(value.parentPinHash)) throw bad();
  const recovery = value.parentRecovery;
  if (recovery === undefined || recovery === null) return;
  if (!object(recovery) || !recoveryQuestions.includes(recovery.question) || !hashLike(recovery.answerHash)) throw bad();
}

/**
 * A family's own book: never with swearing or adult content (taleSafety.mjs), and a cover is a
 * web address or a picture stored inline (the drawn cover, WebP or JPEG), never another data type.
 */
const inlinePicture = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/;
export function checkOwnBook(value) {
  if (taleProblem(value.title + "\n" + value.pages.join("\n"))) throw new RequestError(422, "unsafe-content");
  const cover = value.coverUrl;
  if (cover === undefined || cover === null) return;
  if (typeof cover !== "string" || cover.length > 600000) throw bad();
  if (cover.startsWith("data:") ? !inlinePicture.test(cover) : !/^https:\/\/\S+$/.test(cover) && !/^\/[\w./-]+$/.test(cover)) throw bad();
}

export function documentOwner(path, value) {
  if (path.startsWith("users/")) return path.split("/")[1];
  if (path.startsWith("books/")) return value.ownerId === null ? null : String(value.ownerId ?? "");
  return null;
}

export function createStore(db) {
  const read = db.prepare("SELECT path, owner, body, revision FROM documents WHERE path=?");
  const list = db.prepare("SELECT path, owner, body, revision FROM documents WHERE collection=? ORDER BY path");
  const listBooks = db.prepare("SELECT path, body, revision FROM documents WHERE collection='books' AND (owner=? OR owner IS NULL) ORDER BY path");
  const save = db.prepare(`INSERT INTO documents VALUES (?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET
    owner=excluded.owner, body=excluded.body, revision=excluded.revision`);
  const remove = db.prepare("DELETE FROM documents WHERE path=?");
  const eraseOwned = db.prepare("DELETE FROM documents WHERE owner=?");
  const revision = db.prepare("UPDATE store_revision SET revision=revision+1 RETURNING revision");
  const view = row => ({ path: row.path, data: JSON.parse(row.body), revision: row.revision });

  // Never expose a family display name, user-supplied picture or other fields
  // to a different family. Transform before filtering, including legacy rows.
  const profileIds = db.prepare("SELECT path FROM documents WHERE collection=? AND owner=?");
  // Only legacy ranks lack a bound family. Resolve against exact profile paths
  // and the same rank revision, never against names or client-supplied owners.
  const legacyFamilies = db.prepare(`SELECT p.owner FROM documents AS p
    JOIN documents AS r ON r.path=? AND r.revision=? AND r.owner IS NULL
    WHERE p.collection GLOB 'users/*/profiles' AND p.path='users/'||p.owner||'/profiles/'||? LIMIT 2`);
  function rankOwner(row, id) {
    if (row.owner !== null) return row.owner;
    const families = legacyFamilies.all(row.path, row.revision, id);
    return families.length === 1 ? families[0].owner : null;
  }
  // Freeze the old association BEFORE adding or removing a matching profile.
  // An empty owner is not a valid uid. Keep disputed or orphaned rows masked
  // even if only a single (possibly unrelated) family remains afterwards.
  const bindRank = db.prepare("UPDATE documents SET owner=? WHERE path=? AND owner IS NULL");
  function pinLegacyRank(id) {
    const row = read.get("leaderboard/" + id);
    if (row?.owner === null) bindRank.run(rankOwner(row, id) ?? "", row.path);
  }
  const visibleRank = (row, own) => {
    const {name, avatar, coins} = row.data;
    if (own) return {...row, data:{name, avatar, coins}};
    // An opaque public label, independent of the reader's name or age.
    let value = 17;
    for (const char of row.path) value = (value*31 + char.charCodeAt(0)) % 90000;
    return {...row, data:{name:"Bookser · "+(10000+value), avatar:["🦁","🐬","🦊","🐼","🦄","🐸"][value%6],
      coins:Number.isSafeInteger(coins) ? coins : 0}};
  };

  function document(uid, path) {
    const parts = pathParts(path, false);
    authorize(parts, uid);
    const row = read.get(path);
    if (row && parts[0] === "books" && row.owner !== null && row.owner !== uid) throw denied();
    if (row && parts[0] === "leaderboard") {
      const profile = read.get(`users/${uid}/profiles/${parts[1]}`);
      return visibleRank(view(row), profile?.owner === uid && rankOwner(row, parts[1]) === uid);
    }
    return row ? view(row) : { path, data: null, revision: 0 };
  }

  function collection(uid, query) {
    const { path, filters = [], sort = null, limit = 0 } = query;
    const parts = pathParts(path, true);
    authorize(parts, uid);
    if (!Array.isArray(filters) || filters.length > 8 || !Number.isInteger(limit) || limit < 0 || limit > 5000) throw bad();
    const conditions = filters.map(filter => ({ keys: fieldParts(filter.field), value: filter.value }));
    let rows = parts[0] === "books" ? listBooks.all(uid) : list.all(path);
    if (parts[0] === "leaderboard") {
      const own = new Set(profileIds.all("users/"+uid+"/profiles",uid).map(p=>p.path.split("/").at(-1)));
      rows = rows.map(row => {
        const id = row.path.slice("leaderboard/".length);
        return visibleRank(view(row), own.has(id) && rankOwner(row, id) === uid);
      });
    } else rows = rows.map(view);
    rows = rows.filter(row => conditions.every(c => fieldValue(row.data, c.keys) === c.value));
    if (sort) {
      const keys = fieldParts(sort.field);
      if (sort.direction !== "asc" && sort.direction !== "desc") throw bad();
      rows = rows.filter(row => fieldValue(row.data, keys) !== undefined).sort((x, y) => {
        const a = fieldValue(x.data, keys), b = fieldValue(y.data, keys);
        return (a === b ? 0 : a === null || a < b ? -1 : 1) * (sort.direction === "asc" ? 1 : -1);
      });
    }
    return limit ? rows.slice(0, limit) : rows;
  }

  function commit(uid, reads, writes) {
    if (!Array.isArray(reads) || reads.length > 200 || !Array.isArray(writes) || writes.length > 250) throw bad();
    return atomic(db, () => {
      for (const expected of reads) {
        if (document(uid, expected.path).revision !== expected.revision) throw new RequestError(409, "conflict");
      }
      if (!writes.length) return;
      const next = revision.get().revision;
      const now = Date.now();
      for (const write of writes) {
        const { kind, path, data, merge } = write;
        const parts = pathParts(path, false);
        authorize(parts, uid);
        const row = read.get(path);
        // A family's own book: delete it, or rename it (an update of the title alone); nothing else changes.
        const rename = kind === "update" && object(data) && Object.keys(data).length === 1 && typeof data.title === "string";
        if (parts[0] === "books" && row && (row.owner !== uid || (kind !== "delete" && !rename))) throw denied();
        if (parts[0] === "leaderboard" && (read.get(`users/${uid}/profiles/${parts[1]}`)?.owner !== uid ||
          (row && rankOwner(row, parts[1]) !== uid))) throw denied();
        if (parts[0] === "users" && parts.length === 4 && parts[2] === "profiles" &&
          (row ? kind === "delete" : kind === "set")) pinLegacyRank(parts[3]);
        if (kind === "delete") { remove.run(path); continue; }
        if (!object(data) || (kind !== "set" && kind !== "update")) throw bad();
        if (!row && kind === "update") throw new RequestError(404, "not-found");
        const previous = row ? JSON.parse(row.body) : {};
        const patch = clean(data);
        const value = kind === "set" ? mergeValue(previous, patch, merge === true, now) : patchFields(previous, patch, now);
        if (parts[0] === "books" && (value.ownerId !== uid || value.isCustom !== true ||
          typeof value.title !== "string" || value.title.length < 1 || value.title.length > 120 ||
          !["ru", "kk", "en"].includes(value.language) || !Array.isArray(value.pages) ||
          !value.pages.length || value.pages.length > 120 || !value.pages.every(page => typeof page === "string"))) throw denied();
        if (parts[0] === "books") checkOwnBook(value);
        if (parts[0] === "users" && parts.length === 2) checkParentAccess(value);
        const body = JSON.stringify(value);
        if (Buffer.byteLength(body) > 1024 * 1024) throw new RequestError(413, "document-too-large");
        save.run(path, parts.slice(0, -1).join("/"), parts[0] === "leaderboard" ? uid : documentOwner(path, value), body, next);
      }
    });
  }
  // Runs inside the transaction that deletes the account.
  function erase(uid) {
    const prefix = `users/${uid}/profiles`;
    const readers = new Set(list.all(prefix).map(row => row.path.slice(prefix.length + 1)));
    for (const id of readers) pinLegacyRank(id); // eraseOwned below removes only this family's ranks.
    // A match is shared with other children. Keep it and take out this child's name and picture.
    for (const row of readers.size ? list.all("matches") : []) {
      const match = JSON.parse(row.body);
      if (!Array.isArray(match.players) || !match.players.some(player => readers.has(player?.profileId))) continue;
      match.players = match.players.map(player => readers.has(player?.profileId) ? { ...player, name: "Игрок", avatar: "" } : player);
      save.run(row.path, "matches", null, JSON.stringify(match), revision.get().revision);
    }
    eraseOwned.run(uid);
  }

  return { document, collection, commit, erase };
}
