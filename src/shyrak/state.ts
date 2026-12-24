import { oldBookserHost } from "../lib/appAddress";

/** Small per-device choices of the campfire shell, kept in localStorage (never sent anywhere). */
const get = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const put = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

// Older builds recorded "seen" for the silent, manually paged story. Give
// those families one chance to see the complete narrated film on startup.
const filmKey = "bookser.shyrak.intro";
const filmVersion = "narrated-1";
export function markIntroSeen() {
  put(filmKey, filmVersion);
  try { sessionStorage.setItem(filmKey, filmVersion); } catch { /* storage disabled */ }
}

/** Only a fresh launch at the app's front door. Do not cover an auth return,
 * a shared book, a migration from the old site or an explicit navigation. */
export function isFrontDoor({ protocol, hostname, pathname, search, hash }: Pick<Location, "protocol" | "hostname" | "pathname" | "search" | "hash">) {
  const localIndex = protocol === "capacitor:" && hostname === "localhost" && pathname === "/index.html";
  if ((pathname !== "/" && !localIndex) || hash || hostname === oldBookserHost) return false;
  for (const key of new URLSearchParams(search).keys()) {
    if (!["lang", "__bookser", "gclid", "fbclid"].includes(key) && !key.startsWith("utm_")) return false;
  }
  if (get("bookser.onboarding") === "off") return false;
  try { return !sessionStorage.getItem("bookser.google-redirect"); } catch { return true; }
}

export function startWithIntro(location: Parameters<typeof isFrontDoor>[0]) {
  if (!isFrontDoor(location) || get(filmKey) === filmVersion) return false;
  try {
    return sessionStorage.getItem(filmKey) !== filmVersion;
  } catch { return true; }
}

/** Which bought flame Shyraq wears, per reader. Ownership itself is in the profile (unlockedAvatars). */
export const wornSkin = (profileId: string) => get("bookser.shyrak.skin." + profileId) ?? "classic";
export const saveWornSkin = (profileId: string, skin: string) => put("bookser.shyrak.skin." + profileId, skin);

/** «Кто сейчас входит?» once per app session (sessionStorage); fixtures with onboarding off skip it. */
export const entryPassed = () => {
  try { return sessionStorage.getItem("bookser.shyrak.entry") === "1" || get("bookser.onboarding") === "off"; } catch { return true; }
};
export const passEntry = () => { try { sessionStorage.setItem("bookser.shyrak.entry", "1"); } catch { /* private mode */ } };
