import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createApp, firebaseIdentity } from "./app.mjs";
import { fetchSubscriber } from "./subscriptions.mjs";

const projectId = process.env.BOOKSER_FIREBASE_PROJECT || "readai-4f87b";
const auth = getAuth(initializeApp({ projectId }));
const revenueCatKey = process.env.REVENUECAT_SECRET_API_KEY;
createApp({
  file: process.env.BOOKSER_DATA_FILE,
  origin: process.env.BOOKSER_DATA_ORIGIN,
  verifyIdentity: firebaseIdentity(auth),
  billing: {
    subscriber: revenueCatKey && fetchSubscriber(revenueCatKey),
    webhookAuth: process.env.REVENUECAT_WEBHOOK_AUTH,
  },
  requireSnapshot: process.env.BOOKSER_REQUIRE_SNAPSHOT !== "0",
}).listen(Number(process.env.BOOKSER_DATA_PORT || 8798), "127.0.0.1", () => console.log("Bookser data ready"));
