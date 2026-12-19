import { directWebSignIn } from "@/lib/webIdentity";
import { isNativeApp } from "@/lib/platform";
import { prepareTelegram, providerOrder, TELEGRAM_BOT_ID, type AccountProvider } from "@/lib/parentSignIn";
import { PROFILE_COPY } from "@/lib/profileCopy";
import type { Language } from "@/lib/types";

export function AppleMark() {
  return <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M16.37 12.6c-.02-2.2 1.8-3.27 1.88-3.32-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.86-.76-1.47.02-2.83.86-3.59 2.17-1.53 2.66-.39 6.6 1.1 8.75.73 1.06 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.41 1.2-2.47-.03-.01-2.3-.88-2.3-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.64-1.05 1.67-.92 2.66.97.08 1.96-.49 2.56-1.21z"/>
  </svg>;
}
export function AppleAppHint({ language }: { language: Language }) {
  if (!directWebSignIn) return null;
  return <p className="apple-app-hint"><AppleMark /><span>{{
    ru: "Вход через Apple доступен в приложении Bookser на iPhone.",
    kk: "iPhone-дағы Bookser қолданбасына Apple арқылы кіре аласыз.",
    en: "Sign in with Apple is available in the Bookser app on iPhone.",
  }[language]}</span></p>;
}

function TelegramMark() {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#2AABEE"/>
    <path fill="#fff" d="M5.4 11.8l10.9-4.2c.5-.2 1 .1.8.9l-1.9 8.8c-.1.6-.5.8-1 .5l-2.8-2.1-1.4 1.3c-.2.2-.3.3-.6.3l.2-2.9 5.3-4.8c.2-.2-.1-.3-.4-.1l-6.5 4.1-2.8-.9c-.6-.2-.6-.6.2-.9z"/>
  </svg>;
}

export function TelegramButton({ language, busy, login }: {
  language: Language;
  busy: boolean;
  login: (provider: "telegram") => Promise<void>;
}) {
  if (isNativeApp || !TELEGRAM_BOT_ID) return null;
  return <button type="button" className="sign-in-provider sign-in-telegram"
    onFocus={prepareTelegram} onPointerEnter={prepareTelegram} onPointerDown={prepareTelegram}
    disabled={busy} onClick={() => void login("telegram")}>
    <TelegramMark />{{
      ru: "Войти через Telegram",
      kk: "Telegram арқылы кіру",
      en: "Sign in with Telegram",
    }[language]}
  </button>;
}

export function GuestSignIn({ language, busy, login, apple, entry = false }: {
  language: Language;
  busy: boolean;
  login: (provider: AccountProvider) => Promise<void>;
  apple: boolean;
  entry?: boolean;
}) {
  return <div className="sign-in-stack guest-sign-in" role="group" aria-label={PROFILE_COPY[language].signIn} aria-busy={busy}>
    <ProviderButtons apple={apple} language={language} busy={busy} login={login} />
    <TelegramButton language={language} busy={busy} login={login} />
    {!entry && !apple && <AppleAppHint language={language} />}
  </div>;
}

function GoogleMark() {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81z"/>
    <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24z"/>
    <path fill="#FBBC05" d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.01-3.1z"/>
    <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77z"/>
  </svg>;
}

/** Same buttons and Apple-first order when a parent signs in from a guest library. */
export function ProviderButtons({ language, busy, login, apple, primary = false }: {
  language: Language;
  busy: boolean;
  login: (provider: "google" | "apple") => Promise<void>;
  primary?: boolean;
  apple: boolean;
}) {
  return <>{providerOrder(apple).map((provider, index) =>
    <button type="button" key={provider} className={`sign-in-provider sign-in-${provider}`}
      data-primary={primary && index === 0 || undefined} disabled={busy} onClick={() => void login(provider)}>
      {provider === "apple" ? <AppleMark /> : <GoogleMark />}{PROFILE_COPY[language][provider]}
    </button>)}</>;
}
