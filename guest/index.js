const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");

const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
initializeApp(project && !process.env.FIREBASE_AUTH_EMULATOR_HOST
  ? { serviceAccountId: "bookser-guest-sign@" + project + ".iam.gserviceaccount.com" } : undefined);
const oldOrigin = "https://readai-4f87b.web.app";
const newOrigin = "https://bookser.airl.kz";
const hash = value => createHash("sha256").update(value).digest("hex");
const expired = () => new HttpsError("failed-precondition", "Open the old Bookser guest profile and start the transfer again.");
const lifetime = 5 * 60 * 1000;

async function checkGuest(uid) {
  const record = await getAuth().getUser(uid);
  if (record.disabled || record.email || record.phoneNumber || record.providerData.length) {
    throw new HttpsError("permission-denied", "Use the family's original sign-in provider.");
  }
}

exports.transferBookserGuest = onCall({
  region: "europe-west1", cors: [oldOrigin, newOrigin], maxInstances: 3, timeoutSeconds: 30,
}, async ({ auth, data, rawRequest }) => {
  const transfers = getFirestore().collection("bookserGuestTransfers");
  const origin = rawRequest.get("origin");
  if (data?.action === "issue" && origin === oldOrigin) {
    if (!auth || auth.token.firebase?.sign_in_provider !== "anonymous") throw new HttpsError("unauthenticated", "The original guest session is required.");
    if (typeof data.challenge !== "string" || !/^[a-f0-9]{64}$/.test(data.challenge)) throw expired();
    await checkGuest(auth.uid);
    const id = hash("bookser-guest:" + auth.uid);
    const secret = randomBytes(32).toString("hex");
    await transfers.doc(id).set({ uid: auth.uid, digest: hash(secret), challenge: data.challenge, expiresAt: Timestamp.fromMillis(Date.now() + lifetime) });
    return { ticket: id + "." + secret };
  }
  if (data?.action !== "redeem" || origin !== newOrigin) throw new HttpsError("permission-denied", "Open the Bookser transfer page.");
  if (typeof data.ticket !== "string" || !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(data.ticket) ||
      typeof data.verifier !== "string" || !/^[a-f0-9]{64}$/.test(data.verifier)) throw expired();
  const [id, secret] = data.ticket.split(".");
  const ref = transfers.doc(id);
  const uid = await getFirestore().runTransaction(async tx => {
    const item = (await tx.get(ref)).data();
    const equals = (a, b) => typeof a === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
    if (!item || item.expiresAt.toMillis() <= Date.now() || !equals(item.digest, hash(secret)) || !equals(item.challenge, hash(data.verifier))) throw expired();
    tx.delete(ref);
    return item.uid;
  });
  await checkGuest(uid);
  return { uid, token: await getAuth().createCustomToken(uid) };
});
