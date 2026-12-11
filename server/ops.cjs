// Operations helpers shared by the speech server and the data server: Prometheus metrics, token
// bucket rate limits, privacy-safe structured logs and graceful shutdown. Plain CommonJS with no
// dependencies, so the data server (ESM) can import it too and the VPS deploy (speech/*.js) ships it.
//
// Privacy: children's voices are never stored or logged. The logger below writes only the fields
// named in LOG_FIELDS, numbers and short codes; audio, transcripts, page words, tokens and uids
// cannot reach the journal through it.
const { createHash } = require("node:crypto");

const DEFAULT_BUCKETS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8, 13];

const escapeLabel = value => String(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n");
const labelText = labels => {
  const keys = Object.keys(labels);
  return keys.length ? "{" + keys.map(key => `${key}="${escapeLabel(labels[key])}"`).join(",") + "}" : "";
};
const labelKey = labels => JSON.stringify(Object.keys(labels).sort().map(key => [key, String(labels[key])]));

/**
 * A small Prometheus registry: counters, gauges (set or computed at scrape time) and histograms.
 * `snapshot()` / `mergeSnapshots()` let a cluster primary sum its workers into one scrape.
 */
function createMetrics(prefix = "") {
  const families = new Map();
  const family = (name, type, help, extra = {}) => {
    const full = prefix + name;
    if (!families.has(full)) families.set(full, { name: full, type, help, series: new Map(), ...extra });
    return families.get(full);
  };
  const series = (fam, labels) => {
    const key = labelKey(labels);
    if (!fam.series.has(key)) {
      fam.series.set(key, fam.type === "histogram"
        ? { labels: { ...labels }, buckets: fam.buckets.map(() => 0), sum: 0, count: 0 }
        : { labels: { ...labels }, value: 0 });
    }
    return fam.series.get(key);
  };

  function counter(name, help) {
    const fam = family(name, "counter", help);
    return { inc: (labels = {}, by = 1) => { series(fam, labels).value += by; } };
  }
  /** A gauge; with `collect` it is read at scrape time. `type` "counter" for a total read from elsewhere. */
  function gauge(name, help, collect, type = "gauge") {
    const fam = family(name, type, help, { collect });
    return { set: (value, labels = {}) => { series(fam, labels).value = value; } };
  }
  function histogram(name, help, buckets = DEFAULT_BUCKETS) {
    const fam = family(name, "histogram", help, { buckets: [...buckets].sort((a, b) => a - b) });
    return {
      observe(value, labels = {}) {
        if (!Number.isFinite(value)) return;
        const entry = series(fam, labels);
        for (let i = 0; i < fam.buckets.length; i++) if (value <= fam.buckets[i]) entry.buckets[i]++;
        entry.sum += value;
        entry.count++;
      },
    };
  }

  /** A plain-JSON copy of every series (gauges with collectors are read now). */
  function snapshot() {
    const out = [];
    for (const fam of families.values()) {
      if (fam.collect) for (const [labels, value] of fam.collect()) series(fam, labels).value = value;
      out.push({ name: fam.name, type: fam.type, help: fam.help, buckets: fam.buckets,
        series: [...fam.series.values()].map(entry => JSON.parse(JSON.stringify(entry))) });
    }
    return out;
  }

  return { counter, gauge, histogram, snapshot, text: () => renderSnapshot(snapshot()) };
}

/** Sums several registries' snapshots (one per worker) series by series. */
function mergeSnapshots(snapshots) {
  const merged = new Map();
  for (const snap of snapshots) {
    for (const fam of snap) {
      if (!merged.has(fam.name)) merged.set(fam.name, { ...fam, series: new Map() });
      const target = merged.get(fam.name);
      for (const entry of fam.series) {
        const key = labelKey(entry.labels);
        const have = target.series.get(key);
        if (!have) { target.series.set(key, JSON.parse(JSON.stringify(entry))); continue; }
        if (fam.type === "histogram") {
          have.buckets = have.buckets.map((count, i) => count + (entry.buckets[i] ?? 0));
          have.sum += entry.sum;
          have.count += entry.count;
        } else have.value += entry.value;
      }
    }
  }
  return [...merged.values()].map(fam => ({ ...fam, series: [...fam.series.values()] }));
}

function renderSnapshot(snapshot) {
  const lines = [];
  for (const fam of snapshot) {
    lines.push(`# HELP ${fam.name} ${fam.help}`, `# TYPE ${fam.name} ${fam.type}`);
    for (const entry of fam.series) {
      if (fam.type !== "histogram") { lines.push(`${fam.name}${labelText(entry.labels)} ${entry.value}`); continue; }
      fam.buckets.forEach((bound, i) => lines.push(`${fam.name}_bucket${labelText({ ...entry.labels, le: bound })} ${entry.buckets[i]}`));
      lines.push(`${fam.name}_bucket${labelText({ ...entry.labels, le: "+Inf" })} ${entry.count}`);
      lines.push(`${fam.name}_sum${labelText(entry.labels)} ${+entry.sum.toFixed(6)}`);
      lines.push(`${fam.name}_count${labelText(entry.labels)} ${entry.count}`);
    }
  }
  return lines.join("\n") + "\n";
}

/** Process CPU, memory and event loop gauges, the same names Prometheus' Node client uses. */
function processMetrics(metrics) {
  let lag = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    lag = Math.max(0, now - last - 500) / 1000;
    last = now;
  }, 500);
  timer.unref();
  metrics.gauge("process_cpu_seconds_total", "User and system CPU time of this process.", () => {
    const { user, system } = process.cpuUsage();
    return [[{}, (user + system) / 1e6]];
  }, "counter");
  metrics.gauge("process_resident_memory_bytes", "Resident memory of this process.", () => [[{}, process.memoryUsage().rss]]);
  metrics.gauge("nodejs_eventloop_lag_seconds", "Event loop delay over the last half second.", () => [[{}, lag]]);
  return () => clearInterval(timer);
}

/**
 * Token buckets per key (an address or a family): `rate` tokens a second, at most `burst`.
 * A rate of 0 turns the limiter off. Returns the seconds to wait when the bucket is empty.
 */
function rateLimiter({ rate = 0, burst = rate, maxKeys = 50000, now = () => Date.now() } = {}) {
  const buckets = new Map();
  return {
    enabled: rate > 0,
    take(key, cost = 1) {
      if (!(rate > 0) || !key) return 0;
      const at = now();
      let bucket = buckets.get(key);
      if (!bucket) {
        if (buckets.size >= maxKeys) {
          // Full buckets are the same as no bucket: drop those first, then the oldest.
          for (const [name, entry] of buckets) if (entry.tokens + (at - entry.at) / 1000 * rate >= burst) buckets.delete(name);
          if (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value);
        }
        bucket = { tokens: burst, at };
        buckets.set(key, bucket);
      }
      bucket.tokens = Math.min(burst, bucket.tokens + (at - bucket.at) / 1000 * rate);
      bucket.at = at;
      if (bucket.tokens >= cost) { bucket.tokens -= cost; return 0; }
      return (cost - bucket.tokens) / rate;
    },
    get size() { return buckets.size; },
  };
}

/**
 * The client's address: the socket peer, or X-Real-IP (else the last X-Forwarded-For hop, the one
 * nginx added) when the peer is a trusted proxy: nginx on loopback, the addresses in
 * BOOKSER_TRUSTED_PROXIES, or any peer with "*" (a container network where only nginx reaches us).
 */
function clientAddress(req, trusted = ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
  const peer = req.socket?.remoteAddress ?? "";
  if (!trusted.includes("*") && !trusted.includes(peer)) return peer;
  const real = String(req.headers["x-real-ip"] ?? "").trim();
  if (real) return real;
  const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",").map(part => part.trim()).filter(Boolean);
  return forwarded.at(-1) ?? peer;
}

/** Fields a log line may carry. Anything else is dropped before the line is written. */
const LOG_FIELDS = new Set(["event", "service", "route", "status", "code", "reason", "ms", "p50", "p95", "p99", "requests",
  "rejected", "errors", "queue", "queueMax", "running", "slots", "workers", "worker", "pid", "signal", "inflight",
  "drainMs", "audioS", "cpuS", "rssMb", "hits", "misses", "piper", "sessions", "port", "host", "mode", "role", "seconds"]);

/**
 * One JSON line per event. Values must be numbers, booleans or short codes ([A-Za-z0-9_.:-], at
 * most 64 characters); a value of another shape is dropped, so a transcript, a page word, a token
 * or base64 audio cannot be logged even by mistake.
 */
function createLogger(service, write = line => process.stdout.write(line + "\n"), now = () => new Date()) {
  return (event, fields = {}) => {
    const line = { at: now().toISOString(), service, event };
    for (const [key, value] of Object.entries(fields)) {
      if (!LOG_FIELDS.has(key) || key === "event" || key === "service") continue;
      if (typeof value === "number" && Number.isFinite(value)) line[key] = Math.round(value * 1000) / 1000;
      else if (typeof value === "boolean") line[key] = value;
      else if (typeof value === "string" && /^[A-Za-z0-9_.:/-]{1,64}$/.test(value)) line[key] = value;
    }
    write(JSON.stringify(line));
  };
}

/** Quantiles of the answer times seen since the last summary (a bounded reservoir). */
function latencyWindow(size = 4096) {
  let values = [];
  let seen = 0;
  return {
    add(value) {
      seen++;
      if (values.length < size) values.push(value);
      else { const at = Math.floor(Math.random() * seen); if (at < size) values[at] = value; }
    },
    take() {
      const sorted = values.sort((a, b) => a - b);
      const q = p => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0;
      const result = { count: seen, p50: q(0.5), p95: q(0.95), p99: q(0.99) };
      values = [];
      seen = 0;
      return result;
    },
  };
}

/**
 * Graceful shutdown on SIGTERM/SIGINT: mark the node as draining (readiness fails, so the load
 * balancer stops sending), stop accepting connections, close idle keep-alive sockets, wait for the
 * requests in flight (`busy()` returns their number) up to `timeoutMs`, then run `done`.
 */
function gracefulShutdown(server, { timeoutMs = 10000, busy = () => 0, onDrain = () => {}, done = () => process.exit(0), log = () => {}, signals = ["SIGTERM", "SIGINT"] } = {}) {
  let draining = false;
  const begin = (signal) => {
    if (draining) return;
    draining = true;
    const started = Date.now();
    onDrain();
    log("shutdown.begin", { signal, inflight: busy() });
    server.close();
    server.closeIdleConnections?.();
    const check = setInterval(() => {
      server.closeIdleConnections?.();
      if (busy() > 0 && Date.now() - started < timeoutMs) return;
      clearInterval(check);
      log("shutdown.done", { drainMs: Date.now() - started, inflight: busy() });
      done();
    }, 100);
  };
  for (const signal of signals) process.once(signal, () => begin(signal));
  return { begin, get draining() { return draining; } };
}

/**
 * Remembers who a session key or ID token belongs to for `ttlMs`, keyed by a hash of the token
 * (the token itself is not kept). Saves a round trip to the data server on every reading look.
 */
function identityCache({ ttlMs = 20000, maxEntries = 20000, now = () => Date.now() } = {}) {
  const entries = new Map();
  const keyOf = (token, cookie) => createHash("sha256").update(String(token ?? "") + "\u0000" + String(cookie ?? "")).digest("base64url");
  return {
    async resolve(token, cookie, verify) {
      if (!(ttlMs > 0)) return verify(token, cookie);
      const key = keyOf(token, cookie);
      const hit = entries.get(key);
      if (hit && hit.until > now()) return hit.uid;
      const uid = await verify(token, cookie);
      if (entries.size >= maxEntries) entries.delete(entries.keys().next().value);
      entries.set(key, { uid, until: now() + ttlMs });
      return uid;
    },
    get size() { return entries.size; },
  };
}

module.exports = { createMetrics, mergeSnapshots, renderSnapshot, processMetrics, rateLimiter, clientAddress, createLogger,
  latencyWindow, gracefulShutdown, identityCache, LOG_FIELDS, DEFAULT_BUCKETS };
