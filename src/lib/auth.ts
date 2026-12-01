/**
 * auth.ts — подтверждение личности родителя для чувствительных действий.
 *
 * Используется при сбросе родительского кода: ребёнок не знает пароля от
 * почты родителя, поэтому повторный вход в аккаунт — надёжное доказательство
 * права. «Секретный вопрос» здесь не годится: ребёнок из той же семьи знает
 * и кличку собаки, и девичью фамилию мамы.
 */

import {
  reauthenticateWithPopup,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { currentLocalUser } from "@/hooks/useLocalAuth";
import { auth, googleProvider, googleSignInAuth } from "./firebase";
import { LOCAL_DATA, localRequest } from "./localData";

export function hasParentSignIn(): boolean {
  if (LOCAL_DATA) return currentLocalUser()?.isAnonymous === false;
  return auth.currentUser?.providerData.some(provider => provider.providerId === "google.com") ?? false;
}

export async function reauthenticateParent(): Promise<void> {
  if (LOCAL_DATA) {
    const localUser = currentLocalUser();
    if (!localUser || localUser.isAnonymous) throw new Error("Parent account verification is unavailable.");
    const providerAuth = googleSignInAuth();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const { user } = await signInWithPopup(providerAuth, provider, browserPopupRedirectResolver);
    try { await localRequest("auth/confirm", { token: await user.getIdToken() }); }
    finally { void signOut(providerAuth).catch(() => {}); }
    return;
  }
  const user = auth.currentUser;
  if (!user || !hasParentSignIn()) throw new Error("Parent account verification is unavailable.");
  await reauthenticateWithPopup(user, googleProvider, browserPopupRedirectResolver);
}
