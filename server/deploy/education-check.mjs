// Offline service preflight. Run by systemd as the same DynamicUser that
// will access the credential. Never echo settings, filenames or exceptions.
import { createPrivateKey, X509Certificate } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { appleSource } from "./classroomBilling.mjs";
try {
  const env = process.env;
  const sdk = createRequire(import.meta.url);
  if (!sdk.resolve("@apple/app-store-server-library").startsWith(realpathSync(env.NODE_PATH) + "/@apple/") ||
      sdk("@apple/app-store-server-library/package.json").version !== "4.0.0" ||
      env.BOOKSER_IAP_KEY_FILE !== join(env.CREDENTIALS_DIRECTORY, "bookser-iap.p8") ||
      !/^[A-Z0-9]{10}$/.test(env.BOOKSER_IAP_KEY_ID || "") ||
      !/^[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$/.test(env.BOOKSER_IAP_ISSUER_ID || "") ||
      env.BOOKSER_IAP_ENVIRONMENT !== "Production" || env.BOOKSER_IAP_SANDBOX !== "1") throw Error();
  const key = createPrivateKey(readFileSync(env.BOOKSER_IAP_KEY_FILE));
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw Error();
  const roots = env.BOOKSER_IAP_ROOTS.split(",").map(path => new X509Certificate(readFileSync(path.trim())));
  if (!roots.length || roots.some(cert => !cert.ca || !/Apple Root CA/.test(cert.subject) ||
      cert.subject !== cert.issuer || Date.parse(cert.validTo) <= Date.now() || Date.parse(cert.validFrom) > Date.now())) throw Error();
  if (!appleSource(env)?.lookup || !appleSource(env, true)?.verifyApp) throw Error();
} catch {
  console.error("Bookser education configuration unavailable. Check the provisioned server settings.");
  process.exit(1);
}
