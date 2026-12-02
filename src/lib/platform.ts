/**
 * platform.ts — где запущено приложение: в браузере или внутри iOS-обёртки
 * (Capacitor). От этого зависят вход (Google в обёртке не работает — Google
 * блокирует свою страницу входа во встроенных WebView) и оплата (в iOS — только
 * покупки Apple через RevenueCat).
 */
import { Capacitor } from "@capacitor/core";

/** Запущено как приложение из App Store, а не в браузере. */
export const isNativeApp = Capacitor.isNativePlatform();

export const isIOSApp = isNativeApp && Capacitor.getPlatform() === "ios";
