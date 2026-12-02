import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { telegramIdentity } from "../telegram.mjs";

const token = "123456:TEST-token";
const now = 1_800_000_000_000;
function sign(fields) {
  const check = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHash("sha256").update(token).digest();
  return { ...fields, hash: createHmac("sha256", secret).update(check).digest("hex") };
}

test("a Telegram login signed with the bot token becomes a parent account", () => {
  const verify = telegramIdentity(token, () => now);
  const data = sign({ id: 42, first_name: "Азамат", username: "aza", auth_date: now / 1000 - 30 });
  assert.deepEqual(verify(data, 300), { uid: "telegram-42", isAnonymous: false });
});

test("forged, altered, stale or unconfigured Telegram logins are refused", () => {
  const verify = telegramIdentity(token, () => now);
  const data = sign({ id: 42, first_name: "A", auth_date: now / 1000 - 30 });
  assert.throws(() => verify({ ...data, id: 43 }, 300), { status: 401 });
  assert.throws(() => verify({ ...data, extra: "x" }, 300), { status: 401 });
  assert.throws(() => verify({ ...data, hash: "0".repeat(64) }, 300), { status: 401 });
  assert.throws(() => verify(sign({ id: 42, auth_date: now / 1000 - 400 }), 300), { status: 401 });
  assert.throws(() => verify(null, 300), { status: 401 });
  assert.throws(() => telegramIdentity(null)(data, 300), { status: 503 });
  const other = telegramIdentity("999:other", () => now);
  assert.throws(() => other(data, 300), { status: 401 });
});
