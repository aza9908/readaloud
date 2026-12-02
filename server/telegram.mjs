import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { RequestError } from "./store.mjs";

const unauthorized = () => new RequestError(401, "unauthenticated");
const fields = new Set(["id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"]);

/**
 * Telegram Login: the widget returns the user's fields signed with the bot token.
 * https://core.telegram.org/widgets/login#checking-authorization
 * The secret is SHA-256 of the token, the signature HMAC-SHA-256 over the sorted "key=value" lines.
 * A Telegram family gets the uid "telegram-<id>"; it is a full parent account, not a guest.
 */
export function telegramIdentity(botToken, now = () => Date.now()) {
  const secret = botToken ? createHash("sha256").update(botToken).digest() : null;
  return (data, maxAgeSeconds) => {
    if (!secret) throw new RequestError(503, "telegram-unavailable");
    if (!data || typeof data !== "object" || Array.isArray(data)) throw unauthorized();
    const entries = Object.entries(data).filter(([key]) => fields.has(key));
    if (entries.length !== Object.keys(data).length) throw unauthorized();
    const { hash, id, auth_date: authDate } = data;
    if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) throw unauthorized();
    if (!/^\d{1,20}$/.test(String(id)) || !/^\d{1,12}$/.test(String(authDate))) throw unauthorized();
    const check = entries.filter(([key]) => key !== "hash")
      .map(([key, value]) => `${key}=${value}`).sort().join("\n");
    if (check.length > 2048) throw unauthorized();
    const expected = createHmac("sha256", secret).update(check).digest();
    if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) throw unauthorized();
    const age = now() / 1000 - Number(authDate);
    if (age > maxAgeSeconds || age < -60) throw unauthorized();
    return { uid: "telegram-" + id, isAnonymous: false };
  };
}
