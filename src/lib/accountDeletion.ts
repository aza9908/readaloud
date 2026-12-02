/**
 * accountDeletion.ts — удаление аккаунта из приложения: данные, запись входа
 * и сохранённое на устройстве.
 *
 * Подписку это НЕ отменяет: её держит Apple ID, и отменить её может только сам
 * родитель в настройках Apple. Об этом говорит DeleteAccountCard до удаления.
 */
import { deleteUser, signOut, type User } from "firebase/auth";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, auth, db } from "./firebase";
import { reauthenticateParent } from "./auth";
import { eraseAccountData } from "./accountData";
import { SUBSCRIPTION_CACHE_KEY } from "./billing";

/** Firebase удаляет пользователя только вскоре после входа (около 5 минут). */
const RECENT_LOGIN_MS = 4 * 60_000;

function signedInRecently(user: User): boolean {
  const at = Date.parse(user.metadata.lastSignInTime ?? "");
  return Number.isFinite(at) && Date.now() - at < RECENT_LOGIN_MS;
}

/** Удаляет запись входа и entitlements/{uid}. false — функция не развёрнута. */
async function deleteOnServer(): Promise<boolean> {
  try {
    await httpsCallable(getFunctions(app, "europe-west1"), "deleteAccount", { timeout: 10_000 })({});
    return true;
  } catch {
    return false;
  }
}

async function removeLogin(user: User): Promise<void> {
  if (await deleteOnServer()) {
    await signOut(auth);
    return;
  }
  try {
    await deleteUser(user);
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code !== "auth/requires-recent-login" || !user.isAnonymous) throw e;
    // Гость не может подтвердить вход заново. Данных под этим uid уже нет, и
    // вернуться в него нельзя — выходим, остаётся только пустой идентификатор.
    await signOut(auth);
  }
}

export async function deleteAccount(user: User): Promise<void> {
  // До стирания, а не после: родитель передумал входить — ничего не потеряно.
  if (!user.isAnonymous && !signedInRecently(user)) await reauthenticateParent();

  await eraseAccountData(db, user.uid);
  try {
    localStorage.removeItem(SUBSCRIPTION_CACHE_KEY);
  } catch {
    /* хранилище недоступно — запись всё равно привязана к удалённому uid */
  }
  await removeLogin(user);
}
