// This build is for supervised internal testing. No persisted permission,
// and no reusing an approval across sessions, including in-flight work.
let active: symbol | undefined;
export const beginReview = () => active = Symbol();
export function endReview(session: symbol) {
  if (active === session) active = undefined;
}
export const reviewSession = () => active;
export function reviewPermits(nativeIOS: boolean, route: string, session: symbol | undefined) {
  if (!nativeIOS || !/^(?:shyraq\/chat|books\/|retell\/)/.test(route)) return true;
  return !!session && active === session;
}

export const stopReviewLabel = { ru: "Завершить тестирование", kk: "Сынақты аяқтау", en: "End test session" };
