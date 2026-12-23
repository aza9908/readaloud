// One parental approval per iOS family session. No persisted permission,
// and no reusing an approval across sessions, including in-flight work.
let active: symbol | undefined;
export const beginReview = () => active = Symbol();
export function endReview(session: symbol) {
  if (active === session) active = undefined;
}
export const reviewSession = () => active;
export function reviewPermits(nativeIOS: boolean, route: string, session: symbol | undefined, body?: unknown) {
  // Every student operation includes the family profile. Teachers use
  // separate PIN-gated commands without a profile, verified by the server.
  if (nativeIOS && route === "classroom" && body && typeof body === "object" && "profileId" in body) {
    return !!session && active === session;
  }
  if (!nativeIOS || !/^(?:shyraq\/chat|books\/|retell\/)/.test(route)) return true;
  return route === "retell/material" && !!session && active === session;
}

export const stopReviewLabel = { ru: "Завершить сеанс чтения", kk: "Оқу сеансын аяқтау", en: "End reading session" };
