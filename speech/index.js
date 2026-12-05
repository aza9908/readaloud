const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { readAudio, decodeAudio, SAMPLE_RATE } = require("./audio");
const { recognize } = require("./model");

initializeApp();
const limitSec = 60 * 60;

function requireOptIn(profile, language) {
  if (!profile.exists || !(profile.get("pronunciationOptIn") === true || (language === "kk" && profile.get("kazakhSpeechOptIn") === true))) {
    throw new HttpsError("permission-denied", "A parent can enable Kazakh speech for this reader.");
  }
}

exports.transcribeKazakh = onCall({
  region: "europe-west1",
  memory: "4GiB",
  cpu: 2,
  concurrency: 1,
  minInstances: 0,
  maxInstances: 2,
  timeoutSeconds: 60,
}, async ({ auth, data }) => {
  if (!auth) throw new HttpsError("unauthenticated", "Sign in to read.");
  if (!["kk", "ru", "en"].includes(data?.language) || typeof data.profileId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(data.profileId)) {
    throw new HttpsError("invalid-argument", "Choose a Kazakh reader and language.");
  }
  const db = getFirestore();
  const profile = db.collection("users").doc(auth.uid).collection("profiles").doc(data.profileId);
  requireOptIn(await profile.get(), data.language);
  const samples = await decodeAudio(readAudio(data));
  if (samples.length < SAMPLE_RATE / 4 || !samples.some(sample => sample !== 0)) {
    return { ok: true, transcript: "" };
  }
  // Charge decoded audio time. One family cannot multiply its allowance by adding profiles.
  const seconds = Math.ceil(samples.length / SAMPLE_RATE);
  const month = new Date().toISOString().slice(0, 7);
  const usage = db.collection("bookserSpeechUsage").doc(auth.uid).collection("months").doc(month);
  await db.runTransaction(async (tx) => {
    const [currentProfile, counter] = await tx.getAll(profile, usage);
    requireOptIn(currentProfile, data.language);
    const used = counter.get("usedSec") ?? 0;
    if (used + seconds > limitSec) throw new HttpsError("resource-exhausted", "Monthly speech time is used up.");
    tx.set(usage, { usedSec: used + seconds }, { merge: true });
  });

  let transcript;
  try {
    transcript = await recognize(samples);
  } catch {
    await usage.update({ usedSec: FieldValue.increment(-seconds) });
    throw new HttpsError("unavailable", "Speech recognition is temporarily unavailable.");
  }
  requireOptIn(await profile.get(), data.language);
  return { ok: true, transcript };
});

exports.checkReadingSounds = require("./check-reading-sounds").checkReadingSounds;
