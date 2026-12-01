import { createHash } from "node:crypto";
import { documentOwner, openDatabase } from "./store.mjs";

const roots = ["users", "books", "leaderboard", "matches", "matchQueue"];
const project = "readai-4f87b";
const resource = `projects/${project}/databases/(default)/documents`;
const api = `https://firestore.googleapis.com/v1/${resource}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const encoded = path => path.split("/").map(encodeURIComponent).join("/");

function decodeFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

function decodeValue(value) {
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) {
    const number = Number(value.integerValue);
    return Number.isSafeInteger(number) ? number : value.integerValue;
  }
  if ("doubleValue" in value) return value.doubleValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("stringValue" in value) return value.stringValue;
  if ("referenceValue" in value) return value.referenceValue;
  if ("bytesValue" in value) return value.bytesValue;
  if ("geoPointValue" in value) return value.geoPointValue;
  if ("arrayValue" in value) return (value.arrayValue.values ?? []).map(decodeValue);
  if ("mapValue" in value) return decodeFields(value.mapValue.fields);
  throw new Error("Unsupported Firestore field type");
}

function rowHash(digest, path, body) {
  digest.update(JSON.stringify([path, body]) + "\n");
}

async function main(file, args) {
  if (!file) throw new Error("Provide the destination SQLite file.");
  let token = "";
  for await (const chunk of process.stdin) {
    token += chunk;
    if (token.length > 4096) throw new Error("Unexpected credential length.");
  }
  token = token.trim();
  if (!token) throw new Error("A temporary Firestore access token is required on stdin.");
  const readTime = args[0] ?? new Date(Date.now() - 5000).toISOString();
  async function read(path, data) {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(api + path, {
        ...(data && { method: "POST", body: JSON.stringify(data) }),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) return response.json();
      if (attempt === 3 || (response.status !== 429 && response.status < 500)) throw new Error(`Firestore snapshot HTTP ${response.status}`);
      await response.body?.cancel();
      await sleep(250 * 2 ** attempt);
    }
  }

  async function documents(path) {
    const rows = [];
    let pageToken = "";
    do {
      const query = new URLSearchParams({ showMissing: "true", readTime, pageSize: "100" });
      if (pageToken) query.set("pageToken", pageToken);
      const page = await read("/" + encoded(path) + "?" + query);
      rows.push(...(page.documents ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return rows;
  }

  async function subcollections(path) {
    const names = [];
    let pageToken;
    do {
      const page = await read("/" + encoded(path) + ":listCollectionIds", { readTime, pageSize: 100, pageToken });
      names.push(...(page.collectionIds ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return names;
  }

  const db = openDatabase(file);
  if (db.prepare("SELECT count(*) AS n FROM documents").get().n) throw new Error("The destination snapshot must be empty.");
  const insert = db.prepare("INSERT INTO documents VALUES (?,?,?,?,1)");
  const queue = roots.map(path => ({ collection: path }));
  const counts = Object.create(null);
  const rows = new Map();
  db.exec("BEGIN IMMEDIATE");
  try {
    while (queue.length) {
      const next = await Promise.all(queue.splice(0, 12).map(async task => {
        if (task.collection) return (await documents(task.collection)).map(doc => ({ doc, collection: task.collection }));
        return (await subcollections(task.path)).map(name => ({ collection: task.path + "/" + name }));
      }));
      for (const item of next.flat()) {
        if (!item.doc) { queue.push(item); continue; }
        const path = item.doc.name.slice(resource.length + 1);
        if (item.doc.createTime || item.doc.updateTime || item.doc.fields) {
          const value = decodeFields(item.doc.fields);
          const body = JSON.stringify(value);
          insert.run(path, item.collection, documentOwner(path, value), body);
          rows.set(path, body);
          const kind = item.collection.split("/").at(-1);
          counts[kind] = (counts[kind] ?? 0) + 1;
        }
        // Include subcollections attached to documents with no parent record.
        queue.push({ path });
      }
    }
    const expected = createHash("sha256"), actual = createHash("sha256");
    const sorted = [...rows.keys()].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    for (const path of sorted) rowHash(expected, path, rows.get(path));
    for (const row of db.prepare("SELECT path,body FROM documents ORDER BY path").iterate()) rowHash(actual, row.path, row.body);
    const hash = expected.digest("hex");
    if (hash !== actual.digest("hex") || !counts.profiles || !counts.sessions) throw new Error("Snapshot verification failed.");
    db.exec("UPDATE store_revision SET revision=1");
    db.prepare("INSERT INTO migration VALUES ('snapshot',?)").run(JSON.stringify({ readTime, counts, hash, total: rows.size }));
    db.exec("COMMIT");
    console.log(JSON.stringify({ readTime, counts, total: rows.size, sha256: hash }));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
}

main(process.argv[2], process.argv.slice(3)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
