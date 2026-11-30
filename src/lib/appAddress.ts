export const bookserOrigin = "https://bookser.airl.kz";
export const oldBookserHost = "readai-4f87b.web.app";

export function bookserRedirect(
  location: Pick<Location, "hostname" | "pathname" | "search" | "hash">,
  loading: boolean,
  user: { isAnonymous: boolean } | null,
): string | null {
  // Firebase restores the guest UID from this origin's storage on startup.
  if (location.hostname !== oldBookserHost || loading || user?.isAnonymous || location.pathname.startsWith("/__/")) return null;
  const destination = new URL(bookserOrigin);
  destination.pathname = location.pathname;
  destination.search = location.search;
  destination.hash = location.hash;
  return destination.href;
}
