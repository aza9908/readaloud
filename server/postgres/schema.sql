-- Planned Postgres schema for the Bookser data server (docs/SCALING.md, "Data: SQLite -> Postgres").
-- Not used in production: the server runs on SQLite (store.mjs, sessions.mjs, subscriptions.mjs).
-- Same tables and keys as SQLite, so an export is a straight COPY.

CREATE TABLE IF NOT EXISTS documents (
  path       TEXT PRIMARY KEY,
  collection TEXT NOT NULL,
  owner      TEXT,
  body       JSONB NOT NULL,
  revision   BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_collection ON documents (collection, owner, path);
-- The single store revision (store_revision in SQLite): one sequence, taken once per commit.
CREATE SEQUENCE IF NOT EXISTS store_revision;

CREATE TABLE IF NOT EXISTS migration (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS browser_sessions (
  key_hash   TEXT PRIMARY KEY,
  active_uid TEXT NOT NULL,
  expires    BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS browser_expiration ON browser_sessions (expires);
CREATE TABLE IF NOT EXISTS browser_families (
  key_hash  TEXT NOT NULL REFERENCES browser_sessions (key_hash) ON DELETE CASCADE,
  uid       TEXT NOT NULL,
  anonymous BOOLEAN NOT NULL,
  ord       BIGSERIAL,
  PRIMARY KEY (key_hash, uid)
);
CREATE INDEX IF NOT EXISTS browser_families_uid ON browser_families (uid);
CREATE TABLE IF NOT EXISTS family_handoffs (
  key_hash  TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  uid       TEXT NOT NULL,
  anonymous BOOLEAN NOT NULL,
  expires   BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS handoff_expiration ON family_handoffs (expires);

-- Daily allowances shared by every process (counters.mjs); one table per service as in SQLite.
CREATE TABLE IF NOT EXISTS chat_allowance (key TEXT PRIMARY KEY, count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS retell_allowance (key TEXT PRIMARY KEY, count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS books_allowance (key TEXT PRIMARY KEY, count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS subscriptions (
  uid     TEXT PRIMARY KEY,
  body    JSONB NOT NULL,
  updated BIGINT NOT NULL
);
