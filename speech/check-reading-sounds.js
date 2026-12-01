const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { readAudio, decodeAudio, SAMPLE_RATE } = require("./audio");
const { checkSounds } = require("./phones");

const id = value => typeof value === "string" && /^[\w-]{1,128}$/.test(value);
function checkPermission(profile) {
  if (!profile.exists || profile.get("pronunciationOptIn") !== true) throw new HttpsError("permission-denied", "Parent permission is required.");
}
exports.checkReadingSounds = onCall({
  region: "europe-west1", memory: "2GiB", cpu: 2, concurrency: 1, minInstances: 0, maxInstances: 2, timeoutSeconds: 60,
}, async ({ auth, data }) => {
  if (!auth) throw new HttpsError("unauthenticated", "Sign in to read.");
  if (!id(data?.profileId) || !id(data.sessionId) || !/^[0-9a-f]{32}$/.test(data.attemptId || "") ||
      !Number.isSafeInteger(data.page) || data.page < 0 || !Number.isSafeInteger(data.wordIndex) || data.wordIndex < 0) {
    throw new HttpsError("invalid-argument", "Choose the current word in the book.");
  }
  const db = getFirestore();
  const profile = db.doc("users/" + auth.uid + "/profiles/" + data.profileId);
  const session = profile.collection("sessions").doc(data.sessionId);
  const [reader, saved] = await db.getAll(profile, session);
  checkPermission(reader);
  if (!saved.exists || saved.get("completed") || !id(saved.get("bookId"))) throw new HttpsError("failed-precondition", "Open the reading session again.");
  const book = await db.collection("books").doc(saved.get("bookId")).get();
  if (!book.exists || (book.get("ownerId") != null && book.get("ownerId") !== auth.uid)) throw new HttpsError("permission-denied","Open a family book.");
  const language = book.get("language");
  const { reviewedEdition } = await import("./edition-text.mjs");
  const original = book.get("pages");
  const pages = reviewedEdition(original, book.get("readingEdition"))?.pages ?? original;
  const raw = pages?.[data.page]?.trim().split(/\s+/u)[data.wordIndex];
  const word = raw?.replace(/^[^\p{L}]+|[^\p{L}]+$/gu,"");
  if (!["en","ru","kk"].includes(language) || !word || !/^[\p{L}\p{M}'’-]{1,64}$/u.test(word)) {
    throw new HttpsError("failed-precondition", "Choose a word with letters.");
  }
  if (data.expectedWord !== undefined && data.expectedWord !== word) throw new HttpsError("failed-precondition", "Reopen the updated page.");
  const month = new Date().toISOString().slice(0,7);
  const budget = db.doc("bookserSpeechUsage/" + auth.uid + "/months/" + month);
  const attempt = budget.collection("soundChecks").doc(data.attemptId);
  const samples = await decodeAudio(readAudio(data));
  if (samples.length > SAMPLE_RATE * 5.5) throw new HttpsError("invalid-argument","Read one short word.");
  const seconds = Math.max(1,Math.ceil(samples.length / SAMPLE_RATE));
  const previous = await db.runTransaction(async tx => {
    const [existing, usage, child] = await tx.getAll(attempt, budget, profile);
    checkPermission(child);
    if (existing.exists) {
      if (existing.get("session") !== session.path || existing.get("page") !== data.page || existing.get("index") !== data.wordIndex || existing.get("word") !== word || !existing.get("result")) throw new HttpsError("aborted","Try again shortly.");
      return existing.get("result");
    }
    if ((usage.get("usedSec") || 0) + seconds > 3600) throw new HttpsError("resource-exhausted","The family's monthly speech time is used up.");
    tx.set(budget,{usedSec:FieldValue.increment(seconds)},{merge:true});
    tx.create(attempt,{session:session.path, page:data.page, index:data.wordIndex, word, expiresAt:Timestamp.fromMillis(Date.now()+86400000)});
    return null;
  });
  if (previous) return previous;
  try {
    const result = await checkSounds(samples,word,language);
    await db.runTransaction(async tx => {
      const [child, current] = await tx.getAll(profile,session);
      checkPermission(child);
      if (!current.exists || current.get("completed")) throw new HttpsError("failed-precondition","The session has ended.");
      const metrics = { matched:0, practice:0, unclear:0, ...current.get("pronunciation") };
      metrics[result.status]++;
      if (result.status === "practice") metrics.practiceWords = [...new Set([...(metrics.practiceWords || []),word])].slice(-20);
      const day = typeof data.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.day) && Math.abs(Date.parse(data.day+"T12:00:00Z")-Date.now()) <= 36*3600000 ? data.day : new Date().toISOString().slice(0,10);
      tx.update(session,{pronunciation:metrics, ["days."+day+"."+result.status]:FieldValue.increment(1)});
      tx.update(attempt,{result});
    });
    return result;
  } catch (error) {
    await db.runTransaction(async tx => {
      const record = await tx.get(attempt);
      if (record.exists && !record.get("result")) { tx.delete(attempt); tx.update(budget,{usedSec:FieldValue.increment(-seconds)}); }
    });
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("unavailable","Sound practice is temporarily unavailable.");
  }
});
