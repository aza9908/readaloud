/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Публичный ключ RevenueCat для App Store (appl_…). Пусто — подписки нет. */
  readonly VITE_REVENUECAT_IOS_API_KEY?: string;
  /** Идентификатор права доступа в RevenueCat, по умолчанию "bookser_pro". */
  readonly VITE_REVENUECAT_ENTITLEMENT?: string;
  readonly VITE_TERMS_URL?: string;
  readonly VITE_PRIVACY_URL?: string;
  readonly VITE_FIREBASE_API_KEY: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN: string;
  readonly VITE_FIREBASE_PROJECT_ID: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID: string;
  readonly VITE_FIREBASE_APP_ID: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __BUILD_ID__: string;
