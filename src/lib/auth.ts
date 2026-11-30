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
} from "firebase/auth";
import { auth, googleProvider } from "./firebase";

export function hasParentSignIn(): boolean {
  return auth.currentUser?.providerData.some(provider => provider.providerId === "google.com") ?? false;
}

export async function reauthenticateParent(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !hasParentSignIn()) throw new Error("Parent account verification is unavailable.");
  await reauthenticateWithPopup(user, googleProvider, browserPopupRedirectResolver);
}
