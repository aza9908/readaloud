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
  },
};

export default config;
