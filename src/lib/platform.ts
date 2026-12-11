/**
 * platform.ts — где запущено приложение: в браузере или внутри iOS-обёртки
 * (Capacitor). От этого зависят вход (Google блокирует свою страницу входа во
 * встроенных WebView) и оплата (в iOS — только покупки Apple через RevenueCat).
 */
import { Capacitor } from "@capacitor/core";
import { bookserOrigin } from "./appAddress";

/** Запущено как приложение из App Store, а не в браузере. */
export const isNativeApp = Capacitor.isNativePlatform();

export const isIOSApp = isNativeApp && Capacitor.getPlatform() === "ios";

/** Страница приложения лежит в самом приложении, а данные и модели речи — на сервере. */
export const serverOrigin = isNativeApp ? bookserOrigin : "";
export const assetOrigin = isNativeApp ? bookserOrigin : globalThis.location?.origin ?? "";
