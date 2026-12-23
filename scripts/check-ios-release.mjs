import { loadEnv } from "vite";
import { existsSync, readFileSync } from "node:fs";

// Use Vite's precedence, including .env.production.local and shell overrides.
// Never print API keys or other environment values.
const env = loadEnv("production", process.cwd(), "VITE_");
const errors = [];
const key = (env.VITE_REVENUECAT_IOS_API_KEY ?? "").trim();
const billing = env.VITE_IOS_BILLING_ENABLED === "1";
if (billing && !/^appl_[A-Za-z0-9]+$/.test(key)) {
  errors.push("VITE_REVENUECAT_IOS_API_KEY: нужен публичный ключ App Store (appl_…) из RevenueCat.");
}

for (const name of ["VITE_PRIVACY_URL", "VITE_TERMS_URL"]) {
  const value = (env[name] || (name === "VITE_PRIVACY_URL" ? "https://aza9908.github.io/readaloud/bookser/privacy.html" : "")).trim();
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

// build-ios sets these flags in its own process after this preflight.
const buildScript = readFileSync("scripts/build-ios.mjs", "utf8");
for (const flag of ["VITE_IOS_DEVICE_BOOKS", "VITE_BOOKSER_LOCAL_DATA", "VITE_APPLE_SIGN_IN", "VITE_KAZAKH_ASR"]) {
  if (!buildScript.includes(flag + ': "1"')) errors.push(flag + ": сборка iOS должна включать эту настройку.");
}
const project = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
if (billing && !/com\.apple\.InAppPurchase\s*=\s*\{\s*enabled\s*=\s*1\s*;/.test(project)) {
  errors.push("Xcode: включите In-App Purchase в Signing & Capabilities.");
}

if (!existsSync("ios/App/App/PrivacyInfo.xcprivacy") || !project.includes("PrivacyInfo.xcprivacy in Resources")) {
  errors.push("Добавьте PrivacyInfo.xcprivacy в ресурсы приложения.");
}
if (!readFileSync("ios/App/App/SceneDelegate.swift", "utf8").includes("registerPluginInstance(BookserPageReaderPlugin())")) {
  errors.push("Нет регистрации BookserPageReader для локального чтения фотографий.");
}
if (!existsSync("ios/App/App/GoogleService-Info.plist")) {
  errors.push("ios/App/App/GoogleService-Info.plist: скачайте из Firebase (iOS-приложение kz.bookser.app), иначе вход через Apple и Google в приложении не работает. См. docs/APP_STORE.md, раздел 7.");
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
if (/NSAllowsArbitraryLoads<\/key>\s*<true\/>|NSAllowsArbitraryLoadsInWebContent<\/key>\s*<true\/>/.test(plist)) {
  errors.push("Info.plist: App Transport Security отключён (NSAllowsArbitraryLoads).");
}

if (errors.length) {
  console.error("Сборка для App Store ещё не настроена:\n" + errors.map((e) => `  • ${e}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log(billing ? "Локальные настройки релиза заполнены. Перед загрузкой проверьте команду Apple, продукты и offering в RevenueCat, покупку и восстановление на iPhone."
    : "Статические настройки бесплатной версии заполнены. Подпись и проверка на iPhone выполняются отдельно.");
}
