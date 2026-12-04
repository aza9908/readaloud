/**
 * Страницы условий и конфиденциальности. Собираются из website/ и публикуются на
 * bookser-app-2026.web.app (npm run website:deploy); те же адреса указываются в
 * App Store Connect. Без своей страницы условий годится стандартное соглашение Apple.
 */
export const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || "support@airl.kz";
export const LEGAL_SITE = "https://bookser-app-2026.web.app";
export const TERMS_URL = import.meta.env.VITE_TERMS_URL || `${LEGAL_SITE}/terms`;
export const PRIVACY_URL = import.meta.env.VITE_PRIVACY_URL || `${LEGAL_SITE}/privacy`;
export const SUPPORT_URL = import.meta.env.VITE_SUPPORT_URL || `${LEGAL_SITE}/support`;
