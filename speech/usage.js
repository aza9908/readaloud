const { createHash } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

// Monthly speech budget per family. Live reading re-sends a sliding window several times a
// second, so it is charged per request (about real time), not per second of audio in the window:
// charging the whole window used up an hour of budget in ~10 minutes of reading and then cut
// recognition off mid-book.
const monthlySeconds = 30 * 3600;
// ElevenLabs characters per family per month and for everyone per day. Only cache misses count,
// so shared library pages are paid for once; past the limit Shyraq speaks with the free Piper voice.
// Guest families are free to create, so the per-family limit alone could be farmed to burn the key.
const monthlyVoiceChars = Number(process.env.BOOKSER_VOICE_MONTHLY_CHARS) || 60000;
const dailyVoiceChars = Number(process.env.BOOKSER_VOICE_DAILY_CHARS) || 600000;

function problem(status, code) {
  return Object.assign(new Error(code), { status, code });
}

// Families are stored hashed: the ledger never holds a uid.
const familyKey = uid => createHash("sha256").update(uid).digest("hex");

/**
 * The speech service's usage ledger in SQLite: recognised seconds per family and month, and
 * synthesised ElevenLabs characters per family and month plus a daily total for everyone.
 * `now` is injectable for tests.
 */
function usageLedger(file, limits = {}, now = () => new Date()) {
  const { monthlySeconds: maxSeconds = monthlySeconds, monthlyVoiceChars: maxFamilyChars = monthlyVoiceChars,
    dailyVoiceChars: maxDailyChars = dailyVoiceChars } = limits;
  const db = new DatabaseSync(file);
  // Each live window reserves its allowance before recognition. Commit
  // through the local WAL with full durability, avoiding journal creation
  // and deletion on the Node event loop for every word.
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
  CREATE TABLE IF NOT EXISTS speech_usage (
    month TEXT NOT NULL, family TEXT NOT NULL, seconds INTEGER NOT NULL,
    PRIMARY KEY (month, family)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS voice_usage (
    period TEXT NOT NULL, family TEXT NOT NULL, chars INTEGER NOT NULL,
    PRIMARY KEY (period, family)
  ) STRICT`);
  // Streamed hints and the ordinary decoder share the microphone and budget.
  // Only the ordinary /reading requests reserve seconds for that same audio.
  const usage = db.prepare("SELECT seconds FROM speech_usage WHERE month = ? AND family = ?");
  const mayRead = uid => (usage.get(now().toISOString().slice(0, 7), familyKey(uid))?.seconds ?? 0) < maxSeconds;
  const prune = db.prepare("DELETE FROM speech_usage WHERE month < ?");
  const reserve = db.prepare(`INSERT INTO speech_usage VALUES (?, ?, ?) ON CONFLICT (month, family)
    DO UPDATE SET seconds = speech_usage.seconds + excluded.seconds
    WHERE speech_usage.seconds + excluded.seconds <= ?`);
  const refund = db.prepare("UPDATE speech_usage SET seconds = seconds - ? WHERE month = ? AND family = ?");
  // Day rows ("2026-12-04") sort after their month ("2026-12"), so pruning by month clears both.
  const pruneVoice = db.prepare("DELETE FROM voice_usage WHERE period < ?");
  const reserveVoice = db.prepare(`INSERT INTO voice_usage VALUES (?, ?, ?) ON CONFLICT (period, family)
    DO UPDATE SET chars = voice_usage.chars + excluded.chars
    WHERE voice_usage.chars + excluded.chars <= ?`);
  const refundVoice = db.prepare("UPDATE voice_usage SET chars = chars - ? WHERE period = ? AND family = ?");
  let currentMonth;
  const rotate = month => {
    if (currentMonth === month) return;
    prune.run(month);
    pruneVoice.run(month);
    currentMonth = month;
  };

  /** Reserves recognised seconds; throws 429 when the family's month is used up. Returns a refund. */
  const charge = (uid, seconds) => {
    const month = now().toISOString().slice(0, 7);
    rotate(month);
    const family = familyKey(uid);
    if (!reserve.run(month, family, seconds, maxSeconds).changes) throw problem(429, "resource-exhausted");
    return () => refund.run(seconds, month, family);
  };

  /** True when the family and the day still have ElevenLabs characters for this line. */
  const voice = (uid, chars) => {
    if (!Number.isInteger(chars) || chars <= 0) return false;
    const stamp = now().toISOString();
    const month = stamp.slice(0, 7), day = stamp.slice(0, 10);
    rotate(month);
    const family = familyKey(uid);
    if (!reserveVoice.run(month, family, chars, maxFamilyChars).changes) return false;
    if (!reserveVoice.run(day, "*", chars, maxDailyChars).changes) {
      refundVoice.run(chars, month, family);
      return false;
    }
    return true;
  };

  return { charge, voice, mayRead, close: () => db.close() };
}

module.exports = { usageLedger, monthlySeconds, monthlyVoiceChars, dailyVoiceChars };
