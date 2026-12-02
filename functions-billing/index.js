/**
 * Bookser billing (Firebase Cloud Functions v2, codebase "billing").
 *
 * Держит серверную запись о подписке entitlements/{uid}. Клиент может её
 * читать, но не писать (firestore.rules), поэтому подписку нельзя «выдать себе»
 * из консоли браузера.
 *
 *   revenuecatWebhook — RevenueCat сообщает о покупке, продлении, отмене,
 *                       возврате. Порядок событий не гарантирован, поэтому
 *                       событию не верим: по любому из них заново спрашиваем
 *                       RevenueCat о текущем состоянии и записываем его.
 *   syncEntitlement   — то же по запросу клиента сразу после покупки, чтобы
 *                       не ждать вебхука.
 *   deleteAccount   — вторая половина удаления аккаунта: запись о подписке и
 *                     сам вход, которые клиент стереть не может.
 *
 * Отдельный codebase: если секреты RevenueCat ещё не заданы, ломается деплой
 * только этих функций, а не AI-функций в functions/.
 *
 * Секреты:
 *   firebase functions:secrets:set REVENUECAT_SECRET_API_KEY   # sk_… (API v1)
 *   firebase functions:secrets:set REVENUECAT_WEBHOOK_AUTH     # любая длинная случайная строка
 * Ту же строку REVENUECAT_WEBHOOK_AUTH впишите в RevenueCat → Integrations →
 * Webhooks → Authorization header value.
 */
import { onRequest, onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { timingSafeEqual } from "node:crypto";
import { entitlementFromSubscriber } from "./entitlement.js";

if (!getApps().length) initializeApp();

const SECRET_API_KEY = defineSecret("REVENUECAT_SECRET_API_KEY");
const WEBHOOK_AUTH = defineSecret("REVENUECAT_WEBHOOK_AUTH");

/** Должно совпадать с VITE_REVENUECAT_ENTITLEMENT на клиенте. */
const ENTITLEMENT_ID = process.env.REVENUECAT_ENTITLEMENT || "bookser_pro";
const REGION = "europe-west1";

/** Повторный запрос с клиента чаще этого отдаёт сохранённое, а не дёргает RevenueCat. */
const SYNC_MIN_INTERVAL_MS = 5_000;

/**
 * appUserId у нас — Firebase uid. Анонимные идентификаторы RevenueCat
 * ($RCAnonymousID:…) и всё, что не годится в id документа, пропускаем.
 */
function isFirebaseUid(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{6,128}$/.test(id);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

async function fetchSubscriber(uid) {
  const res = await fetch(
    `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(uid)}`,
    { headers: { Authorization: `Bearer ${SECRET_API_KEY.value()}` } },
  );
  if (!res.ok) throw new Error(`RevenueCat API ${res.status}`);
  const body = await res.json();
  return body.subscriber;
}

async function accountExists(uid) {
  try {
    await getAuth().getUser(uid);
    return true;
  } catch (e) {
    if (e.code === "auth/user-not-found") return false;
    throw e;
  }
}

async function syncOne(uid, source) {
  // Подписка живёт на Apple ID и продлевается и после удаления аккаунта.
  // Записи удалённого не воссоздаём.
  if (!(await accountExists(uid))) return null;
  const subscriber = await fetchSubscriber(uid);
  const state = entitlementFromSubscriber(subscriber, ENTITLEMENT_ID, Date.now());
  const record = { ...state, entitlement: ENTITLEMENT_ID, source, updatedAt: Date.now() };
  await getFirestore().doc(`entitlements/${uid}`).set(record);
  return record;
}

export const revenuecatWebhook = onRequest(
  { region: REGION, secrets: [SECRET_API_KEY, WEBHOOK_AUTH] },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("POST only");
      return;
    }
    if (!safeEqual(req.get("authorization") ?? "", WEBHOOK_AUTH.value())) {
      res.status(401).send("unauthorized");
      return;
    }
    const event = req.body?.event;
    if (!event || typeof event !== "object") {
      res.status(400).send("no event");
      return;
    }
    // Кнопка «Send test event» в панели RevenueCat — просто подтверждаем связь.
    if (event.type === "TEST") {
      res.status(200).send("ok");
      return;
    }

    // TRANSFER переносит подписку между аккаунтами — обновить нужно обе стороны.
    const ids = new Set(
      [
        event.app_user_id,
        event.original_app_user_id,
        ...(event.aliases ?? []),
        ...(event.transferred_from ?? []),
        ...(event.transferred_to ?? []),
      ].filter(isFirebaseUid),
    );

    try {
      for (const uid of ids) await syncOne(uid, "webhook");
      res.status(200).send("ok");
    } catch (e) {
      // Не 200 — RevenueCat повторит доставку позже.
      console.error("revenuecatWebhook", event.type, event.id, e);
      res.status(500).send("retry");
    }
  },
);

export const syncEntitlement = onCall(
  { region: REGION, secrets: [SECRET_API_KEY], cors: true },
  async (req) => {
    const uid = req.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first");

    const ref = getFirestore().doc(`entitlements/${uid}`);
    const snap = await ref.get();
    if (snap.exists && Date.now() - (snap.get("updatedAt") ?? 0) < SYNC_MIN_INTERVAL_MS) {
      return snap.data();
    }
    try {
      return await syncOne(uid, "sync");
    } catch (e) {
      console.error("syncEntitlement", uid, e);
      throw new HttpsError("unavailable", "RevenueCat is not reachable");
    }
  },
);

/**
 * Данные под users/{uid} к этому моменту уже стёр клиент (accountData.ts).
 * Сначала вход, потом запись о подписке: вебхук, пришедший между ними, уже не
 * найдёт пользователя и ничего не запишет.
 */
export const deleteAccount = onCall({ region: REGION, cors: true }, async (req) => {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first");
  try {
    if (await accountExists(uid)) await getAuth().deleteUser(uid);
    await getFirestore().doc(`entitlements/${uid}`).delete();
    return { ok: true };
  } catch (e) {
    console.error("deleteAccount", uid, e);
    throw new HttpsError("internal", "Account was not deleted");
  }
});
