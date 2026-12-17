// Сборка iOS-приложения: сайт Bookser с сервером в Казахстане → cap sync.
// --test-store подставляет ключ RevenueCat Test Store только для этой сборки.
import { readdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { loadEnv } from "vite";

// VITE_APPLE_SIGN_IN: в приложении есть вход через Google, поэтому по правилу 4.8 App Store
// кнопка Apple обязательна. Провайдер Apple должен быть включён в Firebase Auth (docs/APP_STORE.md).
const env = { ...process.env, VITE_BOOKSER_LOCAL_DATA: "1", VITE_KAZAKH_ASR: "1", VITE_APPLE_SIGN_IN: "1" };
if (process.argv.includes("--test-store")) {
  const key = (loadEnv("production", process.cwd(), "VITE_").VITE_REVENUECAT_TEST_API_KEY ?? "").trim();
  if (!/^test_[A-Za-z0-9]+$/.test(key)) {
    console.error("Укажите публичный ключ Test Store в VITE_REVENUECAT_TEST_API_KEY (.env.local).");
    process.exit(1);
  }
  console.log("Сборка с RevenueCat Test Store. Только для проверки, в App Store её отправлять нельзя.");
  env.VITE_REVENUECAT_IOS_API_KEY = key;
  env.VITE_IOS_BILLING_ENABLED = "1"; // Test Store only for this build.
}

function run(...args) {
  const { status, error } = spawnSync("npx", args, { stdio: "inherit", env });
  if (error || status) {
    if (error) console.error(error.message);
    process.exit(status || 1);
  }
}

// Не npm run build: prebuild скачивает модели речи, а приложение берёт их с сервера.
run("tsc", "--noEmit");
run("vite", "build");
rmSync("dist/assets/speech", { recursive: true, force: true });
// Сцены: приложение играет 3840 px HEVC (src/shyrak/assets.ts), 1080/720 H.264 нужны только сайту.
try { for (const f of readdirSync("dist/shyrak")) if (/-(1080|720)\.mp4$/.test(f)) rmSync("dist/shyrak/" + f); } catch { /* нет папки */ }
// Картинки библиотеки 2400 px только для сайта: в приложении 960 и 1600 (src/lib/libraryHd.ts), бандл меньше.
try { for (const f of readdirSync("dist/library-hd")) if (f.endsWith("-2400.webp")) rmSync("dist/library-hd/" + f); } catch { /* нет папки */ }
run("cap", "sync", "ios");
