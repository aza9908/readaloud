import type { CapacitorConfig } from "@capacitor/cli";

/**
 * iOS-обёртка над тем же веб-приложением (Capacitor): React-код один, в App
 * Store уходит нативная оболочка с WKWebView. Сборка: `npm run ios`.
 *
 * appId — Bundle ID в App Store Connect. Если владелец аккаунта Apple
 * зарегистрировал другой, поменяйте здесь и в Xcode (Signing & Capabilities).
 */
const config: CapacitorConfig = {
  appId: "kz.bookser.app",
  appName: "Bookser",
  webDir: "dist",
  ios: {
    // Отступы под вырез и полоску «домой» уже считает CSS (env(safe-area-inset-*)).
    contentInset: "never",
    // Тёмный фон костра под WebView, пока страница грузится (без белой вспышки после заставки).
    backgroundColor: "#0d0a08",
  },
  plugins: {
    // Вход родителя в приложении: системные окна Apple и Google. Плагин отдаёт только
    // токен провайдера (skipNativeAuth), пользователя Firebase создаёт JS SDK, как на сайте.
    // Нужен GoogleService-Info.plist в ios/App/App (см. docs/APP_STORE.md).
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: ["apple.com", "google.com"],
    },
  },
  experimental: {
    ios: {
      spm: {
        // Трейты пакетов: без Facebook SDK (детское приложение, лишний трекер не нужен).
        // Требует Capacitor CLI 8.3+ и Xcode 16.3+.
        swiftToolsVersion: "6.1",
        packageTraits: { "@capacitor-firebase/authentication": ["Google"] },
      },
    },
  },
};

export default config;
