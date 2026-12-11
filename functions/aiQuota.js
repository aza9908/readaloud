/**
 * aiQuota.js — дневной лимит на платные вызовы Claude.
 *
 * Функции generateQuiz, evaluateRetell, recommendBook, adaptStory и
 * generateStory пускают любого вошедшего, а войти можно анонимно. Без лимита
 * один скрипт мог бы вызывать их без конца и сжечь бюджет. Поэтому здесь два
 * потолка, оба на сервере:
 *   - на одного пользователя (uid) в сутки;
 *   - общий на весь проект в сутки, на случай множества анонимных входов.
 * Когда лимит исчерпан, функция отвечает ошибкой resource-exhausted, а клиент
 * (src/lib/ai.ts) переходит на офлайн-эвристики, как и при любой ошибке.
 *
 * Счётчики лежат в коллекции aiUsage, к которой у клиентов нет доступа по
 * правилам Firestore (запись только через Admin SDK).
 */

import { HttpsError } from "firebase-functions/v2/https";
import { getFirestore } from "firebase-admin/firestore";
import { nextCount, refundedCount, utcDay } from "./aiQuotaLogic.js";

export { utcDay };

/** Вызовов в сутки на одного пользователя (на все AI-функции вместе). */
export const PER_USER_DAILY = 40;
/** Вызовов в сутки на весь проект. */
export const GLOBAL_DAILY = 3000;

/**
 * Списывает один вызов. Бросает HttpsError("resource-exhausted"), если лимит
 * исчерпан. Транзакция — иначе параллельные вызовы обойдут лимит.
 */
export async function consumeAiCall(uid, db = getFirestore(), day = utcDay()) {
  const userRef = db.doc(`aiUsage/${uid}`);
  const globalRef = db.doc("aiUsage/_global");
  const result = await db.runTransaction(async (tx) => {
    const [u, g] = await Promise.all([tx.get(userRef), tx.get(globalRef)]);
    const user = nextCount(u.exists ? u.data() : undefined, day, PER_USER_DAILY);
    if (!user.ok) return { ok: false, scope: "user" };
    const all = nextCount(g.exists ? g.data() : undefined, day, GLOBAL_DAILY);
    if (!all.ok) return { ok: false, scope: "global" };
    tx.set(userRef, { day, count: user.used });
    tx.set(globalRef, { day, count: all.used });
    return { ok: true };
  });
  if (!result.ok) {
    throw new HttpsError("resource-exhausted", `Daily AI limit reached (${result.scope})`);
  }
}

/** Возвращает вызов в лимит, если модель так и не ответила. */
export async function refundAiCall(uid, db = getFirestore(), day = utcDay()) {
  try {
    await db.runTransaction(async (tx) => {
      const refs = [db.doc(`aiUsage/${uid}`), db.doc("aiUsage/_global")];
      const snaps = await Promise.all(refs.map((r) => tx.get(r)));
      snaps.forEach((s, i) => {
        const count = refundedCount(s.exists ? s.data() : undefined, day);
        if (count !== null) tx.update(refs[i], { count });
      });
    });
  } catch {
    /* возврат не критичен */
  }
}
