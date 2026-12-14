import { RequestError } from "./store.mjs";
import { mergeVerifiedWords, validVerifiedPages } from "./verified-words.mjs";

const required = ["currentPage", "currentWordIndex", "wordsRead", "durationMs", "wpm"];
const optional = ["oralTotal", "oralConfirmed", "skippedWords", "positionPct", "pageCount"];
const id = value => typeof value === "string" && /^[^/\\\u0000-\u001f\u007f]{1,256}$/u.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const inc = amount => ({ __bookserTransform: "increment", amount });

export function saveCheckpoint(store, uid, { uid: checkpointOwner, profileId, sessionId, data, capturedAt, offset }) {
  if (checkpointOwner !== uid) throw new RequestError(403, "permission-denied");
  if (!id(profileId) || !id(sessionId) || !count(capturedAt) || capturedAt > 8.64e15 ||
      !Number.isInteger(offset) || Math.abs(offset) > 840 || !data ||
      !required.every(key => count(data[key])) || optional.some(key => data[key] !== undefined && !count(data[key])) ||
      ((data.oralConfirmed ?? 0) > (data.oralTotal ?? 0)) ||
      (data.verifiedPages !== undefined && !validVerifiedPages(data.verifiedPages))) {
    throw new RequestError(400, "invalid-argument");
  }
  const profile = `users/${uid}/profiles/${profileId}`;
  const session = `${profile}/sessions/${sessionId}`;
  const previous = store.document(uid, session);
  if (!previous.data || previous.data.completed || (previous.data.checkpointAt ?? 0) > capturedAt) return;
  const old = previous.data;
  const dayAt = time => new Date(time - offset * 60000).toISOString().slice(0, 10);
  const day = dayAt(capturedAt);
  const credit = mergeVerifiedWords(old, data);
  const words = credit.wordsRead - (old.wordsRead || 0);
  const ms = Math.max(0, data.durationMs - (old.durationMs || 0));
  const skipped = Math.max(0, (data.skippedWords || 0) - (old.skippedWords || 0));
  const confirmed = Math.max(0, (data.oralConfirmed ?? 0) - (old.oralConfirmed || 0));
  const total = Math.max(0, (data.oralTotal ?? 0) - (old.oralTotal || 0));
  const progress = Object.fromEntries([...required, ...optional].filter(key => data[key] !== undefined).map(key => [key, data[key]]));
  if (typeof data.nextWord === "string") progress.nextWord = data.nextWord.slice(0, 80);
  if (typeof data.readingRevision === "string") progress.readingRevision = data.readingRevision.slice(0, 128);
  if (Array.isArray(data.struggledWords)) progress.struggledWords = data.struggledWords.filter(word => typeof word === "string").slice(0, 30);
  const writes = [{ kind: "update", path: session, data: {
    ...progress,
    ...(data.oralTotal !== undefined ? { oralTotal: (old.oralTotal || 0) + total, oralConfirmed: (old.oralConfirmed || 0) + confirmed } : {}),
    ...(confirmed || total ? { [`days.${day}.oralConfirmed`]: inc(confirmed), [`days.${day}.oralTotal`]: inc(total) } : {}),
    ...(old.days || old.legacyDay ? {} : { legacyDay: dayAt(old.updatedAt || capturedAt) }),
    ...(words || ms || skipped ? { [`days.${day}.words`]: inc(words), [`days.${day}.ms`]: inc(ms), [`days.${day}.skipped`]: inc(skipped) } : {}),
    ...credit, durationMs: (old.durationMs || 0) + ms, skippedWords: (old.skippedWords || 0) + skipped,
    checkpointAt: capturedAt, updatedAt: capturedAt,
  } }];
  if (words || ms) writes.push({ kind: "update", path: profile, data: { totalWords: inc(words), totalMs: inc(ms) } });
  store.commit(uid, [{ path: session, revision: previous.revision }], writes);
}
