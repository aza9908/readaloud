/**
 * subscriptionOffer.ts — что карточка подписки показывает ДО ответа магазина
 * и вне iOS-приложения. Значения приходят из настроек сборки (.env.example):
 *
 *   VITE_PILOT_FREE_UNTIL      — "2027-01-31": до этого дня пилотные семьи читают
 *                                бесплатно, в кабинете «Пилот: бесплатно до …».
 *   VITE_SUBSCRIPTION_PRICE_KZT — цена в тенге в месяц, как в App Store Connect.
 *                                Показывается, пока RevenueCat не ответил; на кассе
 *                                всегда цена Apple.
 *   VITE_SUBSCRIBE_URL         — страница «как оформить подписку» для сайта.
 *                                В iOS-приложение она не попадает: правило 3.1.1
 *                                запрещает вести из приложения к оплате мимо Apple.
 *
 * Сама логика текста — describeSubscriptionCard в billing.ts (с тестами).
 */
import { parsePilotUntil } from "./billing";
import { isIOSApp } from "./platform";

export const PILOT_UNTIL = parsePilotUntil(import.meta.env.VITE_PILOT_FREE_UNTIL);

const price = Number.parseInt((import.meta.env.VITE_SUBSCRIPTION_PRICE_KZT ?? "").trim(), 10);
export const SUBSCRIPTION_PRICE_KZT = Number.isFinite(price) && price > 0 ? price : 2990;

/** Только для сайта. В приложении всегда пусто. */
export const SUBSCRIBE_URL = isIOSApp ? "" : (import.meta.env.VITE_SUBSCRIBE_URL ?? "").trim();
