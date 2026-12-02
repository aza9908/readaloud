import { loadEnv } from "vite";
import { spawnSync } from "node:child_process";

const env = loadEnv("production", process.cwd(), "VITE_");
const key = (env.VITE_REVENUECAT_TEST_API_KEY ?? "").trim();
if (!/^test_[A-Za-z0-9]+$/.test(key)) {
  console.error("Укажите публичный ключ Test Store в VITE_REVENUECAT_TEST_API_KEY (.env.local).");
  process.exit(1);
}

console.log("Сборка Bookser с RevenueCat Test Store. Она предназначена только для локального тестирования.");
const result = spawnSync("npm", ["run", "ios:sync"], {
  stdio: "inherit",
  env: { ...process.env, VITE_REVENUECAT_IOS_API_KEY: key },
});
if (result.error) console.error("Не удалось запустить сборку:", result.error.message);
process.exitCode = result.status ?? 1;
