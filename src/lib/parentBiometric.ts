/**
 * parentBiometric.ts — Face ID / Touch ID вместо набора кода.
 *
 * Только удобство на этом устройстве. Источник правды остаётся прежним:
 * четырёхзначный код, хеш которого лежит в документе семьи. Ключ платформы
 * (WebAuthn, authenticatorAttachment: "platform", userVerification: "required")
 * подтверждает, что телефон разблокировал его владелец, и больше ничего.
 * Любая ошибка (нет датчика, отказ, capacitor://localhost без годного rpId)
 * молча возвращает к коду.
 *
 * Модуль без импортов: чистые функции покрыты test/parentGate.test.mjs.
 */

const storageKey = (uid: string) => "bookser.parentFaceId." + uid;

/** rpId для WebAuthn: только http(s) и настоящее имя хоста, не IP и не capacitor://. */
export function rpIdFor(place: { protocol: string; hostname: string }): string | null {
  if (place.protocol !== "https:" && place.protocol !== "http:") return null;
  const host = place.hostname;
  if (!host || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) return null;
  if (place.protocol === "http:" && host !== "localhost") return null;
  return host;
}

/** Флаги UP и UV в authenticatorData: человек рядом и подтвердил себя лицом или пальцем. */
export function userVerified(authenticatorData: Uint8Array): boolean {
  return authenticatorData.length > 32 && (authenticatorData[32] & 0x05) === 0x05;
}

export function toBase64Url(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const text = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4));
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0));
}

function storedId(uid: string): string | null {
  try { return localStorage.getItem(storageKey(uid)); } catch { return null; }
}

/** Включён ли вход по лицу для этой семьи на этом устройстве. */
export function hasBiometric(uid: string): boolean {
  return !!storedId(uid);
}

export function forgetBiometric(uid: string): void {
  try { localStorage.removeItem(storageKey(uid)); } catch { /* Нечего забывать. */ }
}

/** Есть ли на устройстве Face ID / Touch ID / Windows Hello, которыми можно открыть код. */
export async function biometricAvailable(): Promise<boolean> {
  try {
    if (!rpIdFor(location) || typeof PublicKeyCredential === "undefined") return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

const challenge = () => crypto.getRandomValues(new Uint8Array(32));

/** Создаёт ключ платформы. true, если ключ создан и запомнен. */
export async function enrollBiometric(uid: string, displayName: string): Promise<boolean> {
  try {
    const rpId = rpIdFor(location);
    if (!rpId) return false;
    const credential = await navigator.credentials.create({
      publicKey: {
        challenge: challenge(),
        rp: { name: "Bookser", id: rpId },
        user: { id: new TextEncoder().encode(uid).slice(0, 64), name: "bookser-parent", displayName },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
        attestation: "none",
        timeout: 60_000,
      },
    }) as PublicKeyCredential | null;
    if (!credential) return false;
    localStorage.setItem(storageKey(uid), toBase64Url(new Uint8Array(credential.rawId)));
    return true;
  } catch {
    return false;
  }
}

/** Спрашивает лицо или палец. true только при подтверждённом пользователе. */
export async function verifyBiometric(uid: string): Promise<boolean> {
  try {
    const id = storedId(uid);
    const rpId = rpIdFor(location);
    if (!id || !rpId) return false;
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: challenge(),
        rpId,
        allowCredentials: [{ type: "public-key", id: fromBase64Url(id), transports: ["internal"] }],
        userVerification: "required",
        timeout: 60_000,
      },
    }) as PublicKeyCredential | null;
    const response = assertion?.response as AuthenticatorAssertionResponse | undefined;
    return !!response && userVerified(new Uint8Array(response.authenticatorData));
  } catch {
    return false;
  }
}
