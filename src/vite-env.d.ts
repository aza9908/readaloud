/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_IOS_DEVICE_BOOKS?: string;
  readonly VITE_IOS_BILLING_ENABLED?: string;
  readonly VITE_IOS_STOREKIT_MONTHLY?: string;
  /** Публичный ключ RevenueCat для App Store (appl_…). Пусто — подписки нет. */
  readonly VITE_REVENUECAT_IOS_API_KEY?: string;
  /** Идентификатор права доступа в RevenueCat, по умолчанию "bookser_pro". */
  readonly VITE_REVENUECAT_ENTITLEMENT?: string;
  readonly VITE_TERMS_URL?: string;
  readonly VITE_PRIVACY_URL?: string;
  readonly VITE_SUPPORT_URL?: string;
  readonly VITE_SUPPORT_EMAIL?: string;
  /** Бесплатный пилот до этого дня, "ГГГГ-ММ-ДД". Пусто — пилота нет. */
  readonly VITE_PILOT_FREE_UNTIL?: string;
  /** Цена в тенге в месяц для карточки подписки, пока магазин не ответил. */
  readonly VITE_SUBSCRIPTION_PRICE_KZT?: string;
  /** Страница «как оформить подписку», только для сайта. */
  readonly VITE_SUBSCRIBE_URL?: string;
  /** "1" once Apple is enabled in Firebase Auth → Sign-in method. */
  readonly VITE_APPLE_SIGN_IN?: string;
  readonly VITE_APPLE_WEB_SIGNIN?: string;
  /** Numeric id of the Telegram login bot (the part of its token before ":"). */
  readonly VITE_TELEGRAM_BOT_ID?: string;
  /** Child-facing shell: "shyrak" (default, the campfire shell) or "classic" (rollback). */
  readonly VITE_SHELL?: string;
  readonly VITE_GOOGLE_WEB_CLIENT_ID?: string;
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
