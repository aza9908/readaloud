/**
 * auth.ts — подтверждение личности родителя для чувствительных действий.
 *
 * Запасной путь сброса родительского кода рядом с контрольным вопросом:
 * ребёнок не знает пароля от почты родителя, поэтому повторный вход в
 * аккаунт тоже доказывает право. Вопросы подобраны так, чтобы ребёнок 5-10
 * лет ответа не знал (город рождения, девичья фамилия матери, первая работа).
 */

import { GoogleAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, browserPopupRedirectResolver } from "firebase/auth";
import { directWebSignIn, googleAccessToken } from "./webIdentity";
import { firebaseProof, providerFor, telegramProof } from "./parentSignIn";
import { currentLocalUser } from "@/hooks/useLocalAuth";
import { auth, googleProvider } from "./firebase";
import { LOCAL_DATA, localRequest } from "./localData";

export function hasParentSignIn(): boolean {
  if (LOCAL_DATA) return currentLocalUser()?.isAnonymous === false;
  return auth.currentUser?.providerData.some(provider => provider.providerId === "google.com") ?? false;
}

export async function reauthenticateParent(): Promise<void> {
  if (LOCAL_DATA) {
    const localUser = currentLocalUser();
    if (!localUser || localUser.isAnonymous) throw new Error("Parent account verification is unavailable.");
    const provider = providerFor(localUser.uid);
    if (provider === "telegram") {
      const telegram = await telegramProof();
      if (!telegram) throw Object.assign(new Error("cancelled"), { code: "auth/popup-closed-by-user" });
      await localRequest("auth/confirm", { telegram });
      return;
    }
    const { token, done } = await firebaseProof(provider);
    try { await localRequest("auth/confirm", { token }); }
    finally { done(); }
    return;
  }
  const user = auth.currentUser;
  if (!user || !hasParentSignIn()) throw new Error("Parent account verification is unavailable.");
  if (directWebSignIn) {
    const token = await googleAccessToken();
    await reauthenticateWithCredential(user, GoogleAuthProvider.credential(null, token));
  } else await reauthenticateWithPopup(user, googleProvider, browserPopupRedirectResolver);
}
