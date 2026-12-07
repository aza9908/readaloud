import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createApp, firebaseIdentity } from "./app.mjs";
import { telegramIdentity } from "./telegram.mjs";
import { shyraqChat } from "./shyraqChat.mjs";
import { retellService } from "./retell.mjs";
import { booksService } from "./books.mjs";
import { fetchSubscriber } from "./subscriptions.mjs";

const projectId = process.env.BOOKSER_FIREBASE_PROJECT || "readai-4f87b";
const auth = getAuth(initializeApp({ projectId }));
const revenueCatKey = process.env.REVENUECAT_SECRET_API_KEY;
createApp({
  file: process.env.BOOKSER_DATA_FILE,
  origin: process.env.BOOKSER_DATA_ORIGIN,
  verifyIdentity: firebaseIdentity(auth),
  // Telegram Login needs the bot token in /etc/bookser-data.env; without it the route answers 503.
  verifyTelegram: telegramIdentity(process.env.TELEGRAM_BOT_TOKEN),
  // Gemini Flash for free conversation with Shyraq; without GEMINI_API_KEY the app uses built-in replies.
  chat: shyraqChat({ apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || undefined }),
  // Retelling and questions checked by meaning; without the key the offline grader answers.
  retell: retellService({ apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || undefined }),
  // Own tales: proofreading and drawn covers; without the key the app saves without them.
  books: booksService({ apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || undefined,
    imageModel: process.env.GEMINI_IMAGE_MODEL || undefined }),
  billing: {
    subscriber: revenueCatKey && fetchSubscriber(revenueCatKey),
    webhookAuth: process.env.REVENUECAT_WEBHOOK_AUTH,
  },
  requireSnapshot: process.env.BOOKSER_REQUIRE_SNAPSHOT !== "0",
}).listen(Number(process.env.BOOKSER_DATA_PORT || 8798), "127.0.0.1", () => console.log("Bookser data ready"));
