import { loadEnv } from "vite";
import { existsSync, readFileSync } from "node:fs";

// Use Vite's precedence, including .env.production.local and shell overrides.
// Never print API keys or other environment values.
const env = loadEnv("production", process.cwd(), "VITE_");
const errors = [];
const key = (env.VITE_REVENUECAT_IOS_API_KEY ?? "").trim();
if (!/^appl_[A-Za-z0-9]+$/.test(key)) {
  errors.push("VITE_REVENUECAT_IOS_API_KEY: нужен публичный ключ App Store (appl_…) из RevenueCat.");
}

for (const name of ["VITE_PRIVACY_URL", "VITE_TERMS_URL"]) {
  const value = (env[name] ?? "").trim();
  if (name === "VITE_TERMS_URL" && !value) continue; // Standard Apple EULA.
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) throw new Error();
  } catch {
    errors.push(`${name}: нужна публичная ссылка HTTPS.`);
  }
}

for (const name of [
  "VITE_FIREBASE_API_KEY", "VITE_FIREBASE_AUTH_DOMAIN", "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_STORAGE_BUCKET", "VITE_FIREBASE_MESSAGING_SENDER_ID", "VITE_FIREBASE_APP_ID",
]) {
  if (!(env[name] ?? "").trim()) errors.push(`${name}: настройка Firebase не заполнена.`);
}

const project = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
if (!/com\.apple\.InAppPurchase\s*=\s*\{\s*enabled\s*=\s*1\s*;/.test(project)) {
  errors.push("Xcode: включите In-App Purchase в Signing & Capabilities.");
}

if (!existsSync("ios/App/App/GoogleService-Info.plist")) {
  errors.push("ios/App/App/GoogleService-Info.plist: положите файл из Firebase (iOS-приложение kz.bookser.app, в git не коммитить) или соберите с GOOGLE_SERVICE_INFO=путь sh scripts/ios-archive.sh, иначе вход через Apple и Google в приложении не работает. См. docs/appstore/RELEASE-2.1.0.md.");
}
if (!/com\.apple\.SignInWithApple\s*=\s*\{\s*enabled\s*=\s*1\s*;/.test(project)) {
  errors.push("Xcode: включите Sign in with Apple в Signing & Capabilities (правило 4.8).");
}

// Privacy strings for every permission the WebView can ask for (a missing one crashes the app
// at the prompt), and App Transport Security left at Apple's defaults: HTTPS only.
const plist = readFileSync("ios/App/App/Info.plist", "utf8");
for (const name of ["NSMicrophoneUsageDescription", "NSSpeechRecognitionUsageDescription", "NSCameraUsageDescription", "NSPhotoLibraryUsageDescription"]) {
  if (!new RegExp(`<key>${name}</key>\\s*<string>[^<]{10,}</string>`).test(plist)) errors.push(`Info.plist: нет текста ${name}.`);
}
if (!existsSync("ios/App/App/PrivacyInfo.xcprivacy") || !project.includes("PrivacyInfo.xcprivacy in Resources")) {
  errors.push("ios/App/App/PrivacyInfo.xcprivacy: манифест конфиденциальности должен быть в ресурсах приложения.");
}
if (!/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/.test(plist)) errors.push("Info.plist: ITSAppUsesNonExemptEncryption = false.");
if (/NSAllowsArbitraryLoads<\/key>\s*<true\/>|NSAllowsArbitraryLoadsInWebContent<\/key>\s*<true\/>/.test(plist)) {
  errors.push("Info.plist: App Transport Security отключён (NSAllowsArbitraryLoads).");
}

if (errors.length) {
  console.error("Сборка для App Store ещё не настроена:\n" + errors.map((e) => `  • ${e}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log("Локальные настройки релиза заполнены. Перед загрузкой проверьте команду Apple, продукты и offering в RevenueCat, покупку и восстановление на iPhone.");
}
