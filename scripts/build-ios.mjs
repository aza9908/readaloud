// Сборка iOS-приложения: сайт Bookser с сервером в Казахстане → cap sync.
// --test-store подставляет ключ RevenueCat Test Store только для этой сборки.
import { readdirSync, rmSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { loadEnv } from "vite";

// VITE_APPLE_SIGN_IN: в приложении есть вход через Google, поэтому по правилу 4.8 App Store
// кнопка Apple обязательна. Провайдер Apple должен быть включён в Firebase Auth (docs/APP_STORE.md).
const env = { ...process.env, VITE_BOOKSER_LOCAL_DATA: "1", VITE_KAZAKH_ASR: "1", VITE_APPLE_SIGN_IN: "1", VITE_IOS_DEVICE_BOOKS: "1",
  // Vite loads legacy web URLs from .env.production. The iOS release uses the public Bookser Pro pages.
  VITE_PRIVACY_URL: "https://aza9908.github.io/readaloud/bookser/privacy.html",
  VITE_TERMS_URL: "https://aza9908.github.io/readaloud/bookser/terms.html",
  VITE_SUPPORT_URL: "https://aza9908.github.io/readaloud/bookser/support.html",
  VITE_SUPPORT_EMAIL: "serkulov@gmail.com",
  VITE_IOS_BILLING_ENABLED: "1", VITE_IOS_STOREKIT_MONTHLY: "1", VITE_PILOT_FREE_UNTIL: "" };
if (process.argv.includes("--test-store")) {
  const key = (loadEnv("production", process.cwd(), "VITE_").VITE_REVENUECAT_TEST_API_KEY ?? "").trim();
  if (!/^test_[A-Za-z0-9]+$/.test(key)) {
    console.error("Укажите публичный ключ Test Store в VITE_REVENUECAT_TEST_API_KEY (.env.local).");
    process.exit(1);
  }
  console.log("Сборка с RevenueCat Test Store. Только для проверки, в App Store её отправлять нельзя.");
  env.VITE_REVENUECAT_IOS_API_KEY = key;
  env.VITE_IOS_STOREKIT_MONTHLY = "0"; // The explicit Test Store build retains RevenueCat.
}

function run(...args) {
  const { status, error } = spawnSync("npx", args, { stdio: "inherit", env });
  if (error || status) {
    if (error) console.error(error.message);
    process.exit(status || 1);
  }
}

// Для iOS нужны только три компактные модели. Полный prebuild сайта готовит и диктовку.
run("tsc", "--noEmit");
run("vite", "build");
execFileSync(process.execPath, ["scripts/prepare-device-speech.mjs", "--ios"], { stdio: "inherit", env });
// iOS keeps the HEVC originals and a 1080p H.264 fallback. Only the web player asks for 720p.
for (const f of readdirSync("dist/shyrak")) {
  // Only the complete film is played. The four source cuts stay in the repository.
  if (f.endsWith("-720.mp4") || /^intro-[1-4]-.*\.mp4$/.test(f)) rmSync("dist/shyrak/" + f);
}
// Картинки библиотеки 1600/2400 px не кладём в приложение: оно берёт 1600 с сервера на широких экранах
// (src/lib/libraryHd.ts, useLibraryHd), в бандле только 960 px.
rmSync("dist/library-hd", { recursive: true, force: true });
run("cap", "sync", "ios");
// Catch an incomplete Capacitor copy before opening Xcode, even outside CI.
execFileSync("diff", ["-qr", "dist/assets/speech", "ios/App/App/public/assets/speech"], { stdio: "inherit" });
