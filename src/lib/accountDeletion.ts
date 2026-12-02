/**
 * accountDeletion.ts — удаление семьи: данные, сессии и запись о подписке стирает
 * сервер одной транзакцией (server/app.mjs, account/delete).
 *
 * Подписку это НЕ отменяет: её держит Apple ID, и отменить её может только сам
 * родитель в настройках Apple. Об этом говорит DeleteAccountCard до удаления.
 */
import { deleteUser } from "firebase/auth";
import { firebaseProof, providerFor, telegramProof } from "./parentSignIn";
import { SUBSCRIPTION_CACHE_KEY } from "./billing";
import { LOCAL_DATA } from "./localData";
import { finishAccountDeletion, type LocalUser } from "@/hooks/useLocalAuth";

/** Без сервера Bookser (старая сборка на Firestore) удалять нечем. */
export const accountDeletionAvailable = LOCAL_DATA;

export async function deleteAccount({ uid, isAnonymous }: LocalUser): Promise<void> {
  if (isAnonymous) await finishAccountDeletion(uid);
  else {
    // Родитель подтверждает вход ещё раз тем же способом, каким вошёл: ребёнок с этим не справится.
    const provider = providerFor(uid);
    if (provider === "telegram") {
      const telegram = await telegramProof();
      if (!telegram) throw Object.assign(new Error("cancelled"), { code: "auth/popup-closed-by-user" });
      await finishAccountDeletion(uid, { telegram });
    } else {
      const { user, token, done } = await firebaseProof(provider);
      try {
        await finishAccountDeletion(uid, { token });
        // Данных уже нет. Не удалилась запись входа — при новом входе библиотека будет пустой.
        await deleteUser(user).catch(() => {});
      } finally { done(); }
    }
  }
  try { localStorage.removeItem(SUBSCRIPTION_CACHE_KEY); } catch { /* Запись привязана к удалённой семье. */ }
}
