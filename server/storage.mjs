/**
 * Storage for the data server, and the planned move from SQLite to Postgres (docs/SCALING.md,
 * "Data: SQLite → Postgres"). Production runs on SQLite and nothing here changes that.
 *
 * What the rest of the server needs from storage is small and already isolated:
 *
 *   documents      store.mjs     read / list / list books / upsert / delete / erase by owner,
 *                                one monotonically increasing revision, optimistic commits
 *                                (BEGIN IMMEDIATE … COMMIT, a 409 when a read revision moved)
 *   sessions       sessions.mjs  browser_sessions, browser_families, family_handoffs
 *   subscriptions  subscriptions.mjs
 *   allowances     counters.mjs  per-day counters shared by processes
 *   migration      app.mjs       the snapshot marker
 *
 * Today those modules call node:sqlite synchronously. The migration path:
 *  1. Repository interface: the same functions, returning promises (store.document → await …).
 *     SQLite keeps answering synchronously inside them, so behaviour and tests do not change.
 *  2. A Postgres implementation of that interface (postgres/schema.sql: the same tables, JSONB
 *     bodies, a sequence for the revision, SELECT … FOR UPDATE for commits), connection pool per
 *     process sized by postgresPool() below, PgBouncer in transaction mode in front when the
 *     number of processes grows.
 *  3. Copy: stop writes for a minute (maintenance flag), export SQLite → COPY into Postgres,
 *     compare row counts and revision; or dual-write for a day and compare.
 *  4. Switch BOOKSER_STORAGE=postgres per environment; keep the SQLite file for a rollback window.
 *
 * Until step 2 exists, asking for Postgres fails at start, so a typo cannot silently start an
 * empty database.
 */
export const STORAGE_DRIVERS = ["sqlite"];
export const PLANNED_DRIVERS = ["postgres"];

export function storageSettings(env = process.env) {
  const driver = (env.BOOKSER_STORAGE || "sqlite").trim().toLowerCase();
  if (STORAGE_DRIVERS.includes(driver)) return { driver, file: env.BOOKSER_DATA_FILE };
  if (PLANNED_DRIVERS.includes(driver)) {
    throw new Error(`BOOKSER_STORAGE=${driver} is planned but not enabled yet (docs/SCALING.md); unset it to use SQLite.`);
  }
  throw new Error(`Unknown BOOKSER_STORAGE: ${driver}`);
}

/**
 * Connections each data server process may open to Postgres, so that every node and process
 * together stay under the server's max_connections with room for admin and migrations.
 * With PgBouncer (transaction pooling) the processes talk to the bouncer and `max_connections`
 * is the bouncer's default_pool_size instead.
 */
export function postgresPool({ nodes = 1, processesPerNode = 1, maxConnections = 100, reserved = 10, perProcessMax = 20, minPerProcess = 2 } = {}) {
  const processes = Math.max(1, nodes) * Math.max(1, processesPerNode);
  const usable = Math.max(0, maxConnections - reserved);
  const max = Math.min(perProcessMax, Math.floor(usable / processes));
  if (max < minPerProcess) {
    return { ok: false, processes, max: 0, total: 0, advice: `only ${usable} connections for ${processes} processes: put PgBouncer in front` };
  }
  return { ok: true, processes, max, total: max * processes, idleTimeoutMs: 30000, connectionTimeoutMs: 2000, statementTimeoutMs: 5000 };
}
