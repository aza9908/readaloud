# Вход родителей на bookser.airl.kz

- На рабочем сайте выбор аккаунта открывает Google Identity Services или Sign in with Apple JS.
  Основная вкладка остаётся на странице Bookser. В ней нет полноэкранного индикатора входа.
  Google запрашивает только `openid email profile`. Для Apple проверяется одноразовый `state`,
  а соответствие исходного `nonce` и его SHA-256 в подписанном ответе проверяет Firebase.
- Firebase проверяет учётные данные в фоне через `signInWithCredential`.
  На сервер Bookser передаётся только полученный от Firebase токен. Тот же порядок применяется
  при подтверждении личности родителя. Если браузер заблокировал окно, разрешите всплывающие окна
  для сайта и повторите вход. Отмена сохраняет текущую гостевую библиотеку.
- Публичный идентификатор веб-клиента Google задан в `VITE_GOOGLE_WEB_CLIENT_ID` в
  `.env.production`. Это клиент OAuth веб-приложения проекта Firebase. Секреты в него не записываются.
  Список разрешённых скриптов указан в `deploy/bookser-security-headers.conf`.
- Для старых переходов и интеграции Apple сохранены адреса `/__/auth/` и `/__/firebase/init.json`.
  Правила nginx лежат в `deploy/bookser-firebase-auth.conf`. Они устанавливаются при публикации
  через `scripts/vps-apply.sh`, который проверяет конфигурацию и откатывает её при ошибке.
- На сайте кнопка Apple появляется при получении веб-идентификатора Services ID и корректного адреса возврата.
  Проверка через `accounts:createAuthUri` не передаёт данные семьи. До готовности веб-входа показана
  подсказка про вход через Apple в приложении на iPhone.
- В приложении iOS кнопка Apple видна всегда. Используются нативные окна Google и Apple
  через `@capacitor-firebase/authentication` с параметром `skipNativeAuth`.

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
5. Если переменная `VITE_FIREBASE_AUTH_DOMAIN` задана в GitHub, проверьте, что она равна `bookser.airl.kz`.
6. Проверить в Safari на iPhone и в Chrome: «Войти через Google» → окно Google пишет «Bookser» /
   «to continue to bookser.airl.kz», адресная строка только bookser.airl.kz и accounts.google.com, после
   выбора аккаунта открывается семья.

При проверке входа и повторного подтверждения на сайте браузер не должен переходить на `/__/auth/handler` или открывать страницу Firebase.

## Вход через Apple на сайте

1. **developer.apple.com** → Certificates, Identifiers & Profiles → Identifiers → «+» → **Services IDs**:
   Description `Bookser Web`, Identifier `kz.bookser.web` → включить **Sign in with Apple** → Configure:
   Primary App ID `kz.bookser.app`; Domains and Subdomains: `bookser.airl.kz`, `readai-4f87b.firebaseapp.com`;
   Return URLs: `https://bookser.airl.kz/__/auth/handler`, `https://readai-4f87b.firebaseapp.com/__/auth/handler`.
2. **Keys** → «+» → Key Name `Bookser Sign in with Apple`, включить Sign in with Apple (Configure → App ID
   `kz.bookser.app`) → скачать `.p8` (один раз), записать **Key ID**; **Team ID** справа вверху аккаунта.
3. **Firebase console** → Authentication → Sign-in method → Apple → Enable: Services ID `kz.bookser.web`,
   OAuth code flow: Apple team ID, Key ID, Private key (содержимое `.p8`) → Save.
4. Открыть новую вкладку и проверить полный вход через Apple, включая возврат и доступ к библиотеке.
   Автоматическая проверка не подтверждает действительность ключа и регистрацию адреса возврата у Apple.
   При необходимости можно задать `VITE_APPLE_WEB_SIGNIN` в Variables репозитория и заново выпустить сайт.
   Значение `0` скрывает кнопку. При остальных значениях сайт проверяет доступность Services ID автоматически.
