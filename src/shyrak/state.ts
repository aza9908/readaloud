/** Small per-device choices of the campfire shell, kept in localStorage (never sent anywhere). */
const get = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const put = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

/** The intro story shows once per device; browser fixtures that turn onboarding off skip it too. */
export const introSeen = () => get("bookser.shyrak.intro") === "seen" || get("bookser.onboarding") === "off";
export const markIntroSeen = () => put("bookser.shyrak.intro", "seen");

/** Which bought flame Shyraq wears, per reader. Ownership itself is in the profile (unlockedAvatars). */
export const wornSkin = (profileId: string) => get("bookser.shyrak.skin." + profileId) ?? "classic";
export const saveWornSkin = (profileId: string, skin: string) => put("bookser.shyrak.skin." + profileId, skin);
