/**
 * appSession.ts — ключ сессии в iOS-приложении. В браузере сессию держит
 * HttpOnly-cookie, но страница приложения открыта с capacitor://localhost, и
 * cookie сервера для неё чужая: WebKit её не отправит.
 *
 * Храним в Preferences (UserDefaults), а не в localStorage: его система может
 * очистить, и гость потерял бы библиотеку вместе с ключом.
 */
import { isNativeApp } from "./platform";

const KEY = "bookser.session";
let loaded: Promise<string | null> | undefined;

// Плагин отдаём внутри объекта. Сам плагин Capacitor выглядит как промис (Proxy
// отвечает и на `then`), поэтому вернуть его из async-функции — повиснуть навсегда.
const plugin = async () => ({ preferences: (await import("@capacitor/preferences")).Preferences });

export function sessionKey(): Promise<string | null> {
  if (!isNativeApp) return Promise.resolve(null);
  loaded ??= plugin().then(async ({ preferences }) => (await preferences.get({ key: KEY })).value)
    .catch(error => { loaded = undefined; throw error; });
  return loaded;
}

/** Пустая строка — сервер закрыл сессию. */
export async function saveSessionKey(value: string): Promise<void> {
  if (!isNativeApp) return;
  loaded = Promise.resolve(value || null);
  const { preferences } = await plugin();
  if (value) await preferences.set({ key: KEY, value });
  else await preferences.remove({ key: KEY });
}
