/**
 * Чистая функция без зависимостей: из ответа RevenueCat REST API
 * (GET /v1/subscribers/{app_user_id} → body.subscriber) делает запись
 * entitlements/{uid}. Вынесена отдельно, чтобы её проверял npm test
 * (test/billing.test.mjs) без firebase-functions.
 */

/**
 * @param {any} subscriber  body.subscriber из ответа RevenueCat
 * @param {string} entitlementId  идентификатор права доступа, например "premium"
 * @param {number} nowMs
 */
export function entitlementFromSubscriber(subscriber, entitlementId, nowMs) {
  const ent = subscriber?.entitlements?.[entitlementId];
  if (!ent) {
    return {
      active: false, expiresAt: null, productId: null, store: null,
      isSandbox: false, willRenew: false, billingIssue: false,
    };
  }

  const expires = ent.expires_date ? Date.parse(ent.expires_date) : null;
  const grace = ent.grace_period_expires_date ? Date.parse(ent.grace_period_expires_date) : null;
  // Льготный период: карта не прошла, магазин ещё пытается списать —
  // доступ по правилам магазина сохраняется до его конца.
  const expiresAt = expires === null ? null : Math.max(expires, grace ?? 0);
  const active = expiresAt === null || expiresAt > nowMs;

  const sub = subscriber.subscriptions?.[ent.product_identifier] ?? null;
  const billingIssue = Boolean(sub?.billing_issues_detected_at);

  return {
    active,
    expiresAt,
    productId: ent.product_identifier ?? null,
    store: sub?.store ?? null,
    isSandbox: sub?.is_sandbox === true,
    // Продлится, если это подписка, она действует и её не отменили.
    willRenew: Boolean(sub) && active && !sub.unsubscribe_detected_at,
    billingIssue,
  };
}
