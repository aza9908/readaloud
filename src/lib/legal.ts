// Keep the app and App Store Connect on the same published Bookser policies.
export const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || "serkulov@gmail.com";
export const LEGAL_SITE = "https://aza9908.github.io/readaloud/bookser";
export const TERMS_URL = import.meta.env.VITE_TERMS_URL || `${LEGAL_SITE}/terms.html`;
export const PRIVACY_URL = import.meta.env.VITE_PRIVACY_URL || `${LEGAL_SITE}/privacy.html`;
export const SUPPORT_URL = import.meta.env.VITE_SUPPORT_URL || `${LEGAL_SITE}/support.html`;
