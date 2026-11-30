export const bookserOrigin = "https://bookser.airl.kz";
export const oldBookserHost = "readai-4f87b.web.app";
export const transferPath = "/guest-transfer";

export function readingReturnPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/profiles";
  try {
    const url = new URL(value, bookserOrigin);
    if (url.origin !== bookserOrigin || !/^\/(?:profiles|library|dashboard|read\/[\w-]+)?$/.test(url.pathname)) return "/profiles";
    return url.pathname + url.search + url.hash;
  } catch { return "/profiles"; }
}
export function transferLink(path: string) {
  return bookserOrigin + transferPath + "?next=" + encodeURIComponent(readingReturnPath(path));
}
export function bookserRedirect(
  location: Pick<Location, "hostname" | "pathname" | "search" | "hash">,
  loading: boolean, user: { isAnonymous: boolean; uid?: string } | null, stayHere = false, migrated = false,
): string | null {
  if (location.hostname !== oldBookserHost || loading || location.pathname === transferPath || location.pathname.startsWith("/__/")) return null;
  if (user?.isAnonymous) {
    if (!migrated && stayHere) return null;
    const bridge = transferLink(location.pathname + location.search + location.hash);
    return migrated && user.uid ? bridge + "#family=" + encodeURIComponent(user.uid) : bridge;
  }
  const destination = new URL(bookserOrigin);
  destination.pathname = location.pathname;
  destination.search = location.search;
  destination.hash = location.hash;
  return destination.href;
}
