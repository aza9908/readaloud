# Вход на сайте только через bookser.airl.kz (Google и Apple)

Что было: при «Войти через Google» Google писал «to continue to readai-4f87b.firebaseapp.com», а браузер
проходил через страницу firebaseapp.com с загрузкой. Причина: `authDomain` веб-конфига Firebase =
`readai-4f87b.firebaseapp.com`.

Что сделано в коде (безопасно до любых кликов в консолях):
- nginx на VPS проксирует `/__/auth/` и `/__/firebase/init.json` на `https://readai-4f87b.firebaseapp.com`
  (`deploy/bookser-firebase-auth.conf`, ставит `scripts/vps-apply.sh` при обычном деплое, проверка `nginx -t`
  с откатом). Без кэша, без наших cookie, с проверкой сертификата Firebase.
- `authDomain` берётся из переменной репозитория `VITE_FIREBASE_AUTH_DOMAIN` (пусто = как раньше,
  `readai-4f87b.firebaseapp.com` из `.env.production`).
- Когда `authDomain` = домен сайта, вход идёт в той же вкладке (redirect), без всплывающего окна: так он
  работает и в Safari / iOS с разделением сторонних хранилищ. Пока идёт вход и на обратном пути показывается
  наш экран «Входим…» с Bookser.
- «Войти через Apple» на сайте показывается при `VITE_APPLE_WEB_SIGNIN=1`; в iOS-приложении всегда.
  На устройствах Apple кнопка Apple первая, на остальных первая Google; размеры одинаковые. Если провайдер
  Apple ещё не включён, родитель видит понятную фразу, а не ошибку Firebase.
- В iOS-приложении вход идёт через нативные окна Google и Apple (плагин `@capacitor-firebase/authentication`,
  `skipNativeAuth`), страница firebaseapp.com там не открывается вообще.

## Порядок переключения

1. **Firebase console** → Authentication → Settings → Authorized domains: `bookser.airl.kz` (добавить, если нет).
2. **Google Cloud console** (проект readai-4f87b) → APIs & Services → Credentials → OAuth 2.0 Client IDs →
   «Web client (auto created by Google Service)»:
   - Authorized JavaScript origins: `https://bookser.airl.kz`
   - Authorized redirect URIs: `https://bookser.airl.kz/__/auth/handler`
   - Save (старые записи firebaseapp.com не удалять, они нужны для отката).
3. **Google Cloud console** → APIs & Services → OAuth consent screen (Branding): App name `Bookser`, логотип
   Bookser (квадрат 120×120 PNG), User support email, Application home page `https://bookser.airl.kz`,
   Authorized domains: `airl.kz` (и `firebaseapp.com` оставить). Если Google попросит верификацию бренда, отправить.
4. Задеплоить этот релиз как обычно (`deploy/vps`). Проверить: `https://bookser.airl.kz/__/firebase/init.json`
   отдаёт JSON с `"projectId": "readai-4f87b"`, `https://bookser.airl.kz/__/auth/handler` открывает страницу Firebase
   (не наш сайт). Шаг «Check the Firebase Auth helper» в Actions показывает то же.
5. **GitHub** → Settings → Secrets and variables → Actions → Variables → New repository variable:
   `VITE_FIREBASE_AUTH_DOMAIN` = `bookser.airl.kz`. Задеплоить ещё раз.
6. Проверить в Safari на iPhone и в Chrome: «Войти через Google» → окно Google пишет «Bookser» /
   «to continue to bookser.airl.kz», адресная строка только bookser.airl.kz и accounts.google.com, после
   выбора аккаунта открывается семья.

**Откат:** удалить переменную `VITE_FIREBASE_AUTH_DOMAIN` (или поставить `readai-4f87b.firebaseapp.com`) и
задеплоить. nginx-прокси можно не трогать: без переменной он не используется.

## Вход через Apple на сайте

1. **developer.apple.com** → Certificates, Identifiers & Profiles → Identifiers → «+» → **Services IDs**:
   Description `Bookser Web`, Identifier `kz.bookser.web` → включить **Sign in with Apple** → Configure:
   Primary App ID `kz.bookser.app`; Domains and Subdomains: `bookser.airl.kz`, `readai-4f87b.firebaseapp.com`;
   Return URLs: `https://bookser.airl.kz/__/auth/handler`, `https://readai-4f87b.firebaseapp.com/__/auth/handler`.
2. **Keys** → «+» → Key Name `Bookser Sign in with Apple`, включить Sign in with Apple (Configure → App ID
   `kz.bookser.app`) → скачать `.p8` (один раз), записать **Key ID**; **Team ID** справа вверху аккаунта.
3. **Firebase console** → Authentication → Sign-in method → Apple → Enable: Services ID `kz.bookser.web`,
   OAuth code flow: Apple team ID, Key ID, Private key (содержимое `.p8`) → Save.
4. **GitHub** → Variables: `VITE_APPLE_WEB_SIGNIN` = `1`, задеплоить. Откат: удалить переменную.
