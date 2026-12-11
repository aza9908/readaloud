import { DatabaseSync } from "node:sqlite";

/**
 * Daily allowances (Shyraq's chat, retelling, own-tale proofreading and covers) shared by every
 * process of the data server. A single process keeps them in a Map; with several processes
 * (BOOKSER_DATA_WORKERS > 1) each would hold its own Map and a family would get N times its
 * allowance, so they live in the same SQLite file instead.
 *
 * The object behaves like the Map the services already use (get, set, delete, keys, size), so the
 * services do not change. Each get or set is one statement; two processes may both read a count
 * before either writes, so under a race a family can get one extra call per extra process, never more.
 * Keys end in the day ("uid/2026-12-11", "* /2026-12-11"); the services prune old days themselves.
 */
export function sharedCounters(file, name = "daily_allowance") {
  if (!/^[a-z_]{1,40}$/.test(name)) throw new Error("Invalid counter table");
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS ${name} (key TEXT PRIMARY KEY, count INTEGER NOT NULL) STRICT;`);
  const read = db.prepare(`SELECT count FROM ${name} WHERE key=?`);
  const write = db.prepare(`INSERT INTO ${name} VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET count=excluded.count`);
  const remove = db.prepare(`DELETE FROM ${name} WHERE key=?`);
  const count = db.prepare(`SELECT COUNT(*) AS n FROM ${name}`);
  const all = db.prepare(`SELECT key FROM ${name}`);
  return {
    get: key => read.get(key)?.count,
    set(key, value) { write.run(key, Math.trunc(value)); return this; },
    has: key => read.get(key) !== undefined,
    delete: key => remove.run(key).changes > 0,
    keys: () => all.all().map(row => row.key)[Symbol.iterator](),
    get size() { return count.get().n; },
    close: () => db.close(),
  };
}
