/**
 * accountDeletion.ts — удаление семьи: данные, сессии и запись о подписке стирает
 * сервер одной транзакцией (server/app.mjs, account/delete).
 *
 * Подписку это НЕ отменяет: её держит Apple ID, и отменить её может только сам
 * родитель в настройках Apple. Об этом говорит DeleteAccountCard до удаления.
 */
import { firebaseDeletionProof, providerFor, telegramProof } from "./parentSignIn";
import { SUBSCRIPTION_CACHE_KEY } from "./billing";
import { LOCAL_DATA, localRequest } from "./localData";
import { finishAccountDeletion, type LocalUser } from "@/hooks/useLocalAuth";

/** Без сервера Bookser (старая сборка на Firestore) удалять нечем. */
export const accountDeletionAvailable = LOCAL_DATA;

export class IncompleteAccountDeletion extends Error {}

async function eraseFamily(uid: string, proof?: { token?: string; telegram?: unknown }) {
  await finishAccountDeletion(uid, proof);
  try { localStorage.removeItem(SUBSCRIPTION_CACHE_KEY); } catch { /* Запись привязана к удалённой семье. */ }
}

export async function deleteAccount({ uid, isAnonymous }: LocalUser): Promise<void> {
  if (isAnonymous) await eraseFamily(uid);
  else {
    // Родитель подтверждает вход ещё раз тем же способом, каким вошёл: ребёнок с этим не справится.
    const provider = providerFor(uid);
    if (provider === "telegram") {
      const telegram = await telegramProof();
      if (!telegram) throw Object.assign(new Error("cancelled"), { code: "auth/popup-closed-by-user" });
      await eraseFamily(uid, { telegram });
    } else {
      const { token, revokeApple, removeIdentity, done } = await firebaseDeletionProof(uid, provider);
      let erased = false;
      try {
        try {
          if (revokeApple) {
            // Another tab may have selected a different family while the sheet was open.
            await localRequest("auth/confirm", { token });
            await revokeApple();
          }
          // Keep the Firebase UID usable until the server commits the erasure.
          await eraseFamily(uid, { token });
          erased = true;
          await removeIdentity();
        } finally { await done(); }
      } catch (error) {
        if (erased) throw new IncompleteAccountDeletion();
        throw error;
      }
    }
  }
}
