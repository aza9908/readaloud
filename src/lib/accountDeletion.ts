/**
 * accountDeletion.ts — удаление семьи: данные, сессии и запись о подписке стирает
 * сервер одной транзакцией (server/app.mjs, account/delete).
 *
 * Подписку это НЕ отменяет: её держит Apple ID, и отменить её может только сам
 * родитель в настройках Apple. Об этом говорит DeleteAccountCard до удаления.
 */
import { deleteUser, GoogleAuthProvider, browserPopupRedirectResolver, signInWithPopup, signOut } from "firebase/auth";
import { googleSignInAuth } from "./firebase";
import { SUBSCRIPTION_CACHE_KEY } from "./billing";
import { LOCAL_DATA } from "./localData";
import { finishAccountDeletion, type LocalUser } from "@/hooks/useLocalAuth";

/** Без сервера Bookser (старая сборка на Firestore) удалять нечем. */
export const accountDeletionAvailable = LOCAL_DATA;

export async function deleteAccount({ uid, isAnonymous }: LocalUser): Promise<void> {
  if (isAnonymous) await finishAccountDeletion(uid);
  else {
    // Родитель с Google подтверждает вход ещё раз: ребёнок с этим не справится.
    const providerAuth = googleSignInAuth();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const { user } = await signInWithPopup(providerAuth, provider, browserPopupRedirectResolver);
    try {
      await finishAccountDeletion(uid, await user.getIdToken());
      // Данных уже нет. Не удалилась запись входа — при новом входе библиотека будет пустой.
      await deleteUser(user).catch(() => {});
    } finally { void signOut(providerAuth).catch(() => {}); }
  }
  try { localStorage.removeItem(SUBSCRIPTION_CACHE_KEY); } catch { /* Запись привязана к удалённой семье. */ }
}
