/** Чистая логика дневного лимита AI-вызовов (без Firebase, чтобы её можно было тестировать). */

export function utcDay(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Чистая логика решения: сколько уже потрачено и можно ли ещё.
 * state — данные документа счётчика ({ day, count }) или undefined.
 */
export function nextCount(state, day, limit) {
  const used = state && state.day === day ? state.count || 0 : 0;
  if (used >= limit) return { ok: false, used };
  return { ok: true, used: used + 1 };
}

/** Возврат одной попытки: не уходит ниже нуля и не трогает прошлые дни. */
export function refundedCount(state, day) {
  if (!state || state.day !== day) return null;
  return Math.max(0, (state.count || 1) - 1);
}
