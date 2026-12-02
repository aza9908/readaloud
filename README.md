# 📖 ReadAloud — Firebase Edition

Геймифицированное приложение для детей 6–10 лет, обучающее чтению вслух.
«Чтение-караоке»: слова подсвечиваются в реальном времени по мере того, как
ребёнок читает, распознавание речи — через браузерный Web Speech API.

Полная миграция с Replit (Express + PostgreSQL + Replit Auth) на
**Firebase-native** стек — без сервера вообще.

## Стек

| Слой | Было (Replit) | Стало (Firebase) |
|------|---------------|------------------|
| Frontend | React 18 + Vite | React 18 + Vite (без изменений) |
| Auth | Replit Auth (OIDC) | **Firebase Auth (Google)** |
| Backend | Express.js + API routes | **Нет — клиент → Firestore напрямую** |
| БД | PostgreSQL + Drizzle | **Cloud Firestore + Security Rules** |
| Изоляция данных | isAuthenticated middleware | **firestore.rules** (`request.auth.uid`) |
| Хостинг | Replit Deployments | **Firebase Hosting** |
| Речь | Web Speech API | Web Speech API (без изменений) |

Плюс — переписанный движок чтения (`useSpeechReader`): подсветка слов идёт
напрямую в DOM без React-рендеров, поэтому лагов при чтении больше нет
(0 ре-рендеров на слово; синхронизация состояния — 1 раз в секунду).

## Модель данных Firestore

```
users/{uid}                                  — аккаунт родителя
users/{uid}/profiles/{pid}                   — профиль ребёнка + агрегаты статистики
users/{uid}/profiles/{pid}/sessions/{sid}    — сессии чтения
users/{uid}/profiles/{pid}/achievements/{id} — полученные значки
books/{bookId}                               — книги; страницы встроены как pages: string[]
                                               ownerId=null → системные (видны всем)
                                               ownerId=uid  → свои книги (видны только семье)
```

## Быстрый старт

### 1. Firebase-проект

1. [console.firebase.google.com](https://console.firebase.google.com) → Add project
2. **Authentication** → Sign-in method → включить **Google**
3. **Firestore Database** → Create database (production mode, регион `europe-west1` или ближайший)
4. Project settings → Your apps → **Web app** → скопировать config

### 2. Локальная настройка

```bash
git clone <this-repo> && cd readaloud
npm install
cp .env.example .env        # вставить значения из шага 1.4
```

В `.firebaserc` заменить `REPLACE_WITH_YOUR_FIREBASE_PROJECT_ID` на ID проекта.

### 3. Правила и индексы

```bash
npm i -g firebase-tools
firebase login
firebase deploy --only firestore   # rules + indexes
```

### 4. Книги

**Вариант А — перенести книги из Replit** (рекомендуется):

```bash
# DATABASE_URL — из Replit → Tools → Secrets
DATABASE_URL="postgresql://..." npm run export:postgres
# → seed/books.exported.json
```

**Вариант Б — начать с примеров** (3 книги: 🇷🇺 Репка, 🇰🇿 Батыл қоян, 🇬🇧 The Little Cloud) — уже в `seed/books.sample.json`.

Затем залить в Firestore (нужен service account: Project settings →
Service accounts → Generate new private key → сохранить как
`serviceAccountKey.json` в корне; он в .gitignore):

```bash
npm run seed                              # примеры
npm run seed seed/books.exported.json     # ваши книги из Replit
```

Скрипт идемпотентен (id = `system-{lang}-{slug}`) — можно запускать повторно.

### 5. Запуск и деплой

```bash
npm run dev        # http://localhost:5173
npm run deploy     # build + firebase deploy → https://<project>.web.app
```

## Функциональность (соответствие PRD)

- ✅ Google-вход, несколько детских профилей, изоляция семей (AUTH-01…04)
- ✅ Библиотека RU/KK/EN, прогресс по книгам, «Мой прогресс» (LIB-01…05)
- ✅ Караоке-чтение, учительский блок, автостраницы, пропуск, пауза,
  «Стоп, продолжу позже», диалог продолжения, автосейв 15 с, прогресс+WPM
  (READ-01…11)
- ✅ Алгоритм распознавания MATCH-01…07 (нормализация, точное совпадение,
  префикс ≥75 %, Левенштейн ≤1, дефисы, каскад 70 мс)
- ✅ Фейерверк, toast-награды, 8 значков (GAME-01…10)
- ✅ Родительский дашборд: агрегаты, WPM, разбивка по языкам,
  история с фильтром, активность за неделю (DASH-01…07)
- ✅ Тёмная/светлая тема, регулировка шрифта
- ✅ **Новое: свои книги** — родитель вставляет текст или .txt, автоматическая
  разбивка на страницы (~45 слов), emoji-обложка, удаление (LIB-06…09)

## Пуш в GitHub

```bash
git init
git add .
git commit -m "ReadAloud v2.0 — Firebase migration + performance fix + custom books"
git branch -M main
git remote add origin git@github.com:aza9908/readaloud.git
git push -u origin main
```

`.env`, `serviceAccountKey.json` и `seed/books.exported.json` уже в
`.gitignore` — секреты и контент в репозиторий не попадут.

## Замечания

- **Браузеры**: Chrome / Edge (Web Speech API). Safari/Firefox получают
  предупреждение с рекомендацией Chrome (PRD §9).
- **Стоимость**: Firestore Spark (free) хватает с запасом — книга читается
  1 документом, автосейв — 1 запись / 15 с.
- **Казахский язык**: распознавание `kk-KZ` зависит от движка Google в
  Chrome; fuzzy-алгоритм (префикс + Левенштейн) компенсирует неточности.
  Если качество окажется недостаточным — план Б: серверный STT (Yandex
  SpeechKit / Google STT) через Cloud Run, но начинать стоит без него.

## CI/CD — деплой через GitHub

Каждый push в `main` автоматически: `npm ci` → typecheck + build → деплой
Hosting + Firestore rules/indexes (`.github/workflows/deploy.yml`).
Книги заливаются вручную из вкладки **Actions → Seed books into Firestore →
Run workflow** (выбор файла: sample или exported).

Необходимые **GitHub Secrets** (Settings → Secrets and variables → Actions):

| Secret | Откуда |
|--------|--------|
| `VITE_FIREBASE_API_KEY` … `VITE_FIREBASE_APP_ID` (все 6) | Firebase Console → Project settings → Your apps → Web |
| `FIREBASE_SERVICE_ACCOUNT` | Project settings → Service accounts → Generate new private key → вставить **весь JSON** |

После добавления секретов: Actions → Deploy to Firebase → Run workflow →
сайт живёт на `https://<project-id>.web.app`.

## iOS-приложение и подписка (RevenueCat)

То же React-приложение упаковано в iOS-оболочку (Capacitor, папка `ios/`).
Оплата — только покупки Apple через RevenueCat. Пейвол жёсткий: без подписки
дальше экрана подписки не пройти. В браузере пейвола нет.

```bash
npm run ios        # сборка сайта → cap sync → открыть проект в Xcode
npm run ios:release # проверка ключа App Store и privacy URL → сборка → Xcode
npm run ios:test    # тестовая сборка с ключом Test Store из .env.local
```

`npm run ios:check-release` проверяет локальные настройки без сборки и не
выводит ключи. Для разработки `npm run ios` по-прежнему допускает пустой ключ
RevenueCat. Проверка релиза не подтверждает настройку продуктов в RevenueCat
или подписание Apple: их нужно проверить отдельно перед загрузкой.

В Xcode: *Signing & Capabilities → Team* (команда владельца аккаунта Apple),
затем *Product → Archive → Distribute App → App Store Connect*.
2 октября 2026 собран Release-архив `1.0 (1)` для iOS arm64:
`build-artifacts/Bookser-1.0-1-unsigned.xcarchive` (также сохранён ZIP).
Он без подписи: Xcode показывает для команды `Zhanibek Serkulov` роль Admin,
но доступ к Certificates, Identifiers & Profiles недоступен, и команда
отсутствует в выборе Signing Team. Проверка через Organizer завершилась
`No Team Found in Archive`. Для загрузки требуется подпись команды владельца;
архив не является готовой к загрузке IPA. IAP-ключ RevenueCat эту подпись не заменяет.
Bundle ID — `kz.bookser.app` (`capacitor.config.ts`); если в App Store Connect
зарегистрирован другой, поменяйте его там и в Xcode.

Для Bookser уже зарегистрирован App Store ID `6816933115`, группа
`Bookser Pro` (`22433447`) и продукты `yearly` (1 год, `6818443317`) и
`weekly` (1 неделя, `6818447679`). У `yearly` сохранены $39.99 для США,
9 990 ₸ для Казахстана и 3 бесплатных дня для новых подписчиков.
У `weekly` базовая цена США — $7.99; остальные цены рассчитаны Apple.
Продукты привязаны к приложению App Store в RevenueCat; их ещё нужно отправить
на проверку вместе с первой версией приложения.
У `weekly` ещё не сохранены доступность по странам и русская локализация.
Для отправки обоих тарифов также нужны снимки экрана для проверки и
локализация отображаемого названия группы подписок.

В проекте RevenueCat `88e961ba` подключено приложение `Bookser (App Store)`
(`appdbb1909aa4`, Bundle ID `kz.bookser.app`). Ключ In-App Purchase проверен
RevenueCat: `Valid credentials`. Уведомления Apple для рабочего сервера и
Sandbox направлены в RevenueCat. Приватный `.p8` хранится отдельно от репозитория.
Публичный SDK-ключ App Store добавлен в `.env.production`.
Entitlement `bookser_pro` включает Apple-продукты `yearly` (`prod247a386c44`)
и `weekly` (`prod8fccb8d29c`). Текущее offering `default` связывает их с
пакетами `$rc_annual` и `$rc_weekly`. В этом же offering остаются продукты
Test Store в `$rc_monthly`, `$rc_annual`, `$rc_lifetime`; они не заменяют
продукты Apple. App Store Connect API key для автоматического импорта
не подключён; продукты добавлены вручную по их идентификаторам.
Русский пейвол `Bookser Pro` (`wfd619429c13e44f88`) сохранён как черновик
и привязан к `default`: год (`$rc_annual`, выбран по умолчанию) и неделя
(`$rc_weekly`), цены берутся из продукта. В кнопках политики и условий сохранены
`https://bookser-app-2026.web.app/privacy` и `https://bookser-app-2026.web.app/terms`.
В Customer Center включена история
покупок; встроенные русские переводы доступны для восстановления, смены
тарифа и управления подпиской.

### Настройка (один раз, по порядку)

1. **App Store Connect, владелец аккаунта:** принять *Paid Applications
   Agreement*, заполнить налоги и банк. Пока соглашение не активно, подписки
   не загружаются даже в TestFlight.
2. **App Store Connect:** создать приложение, группу подписок и продукты
   (например, месяц и год). Пробный период — вводное предложение *Free trial*
   у продукта; приложение само покажет его тем, кому Apple его даст, и скроет
   у остальных.
3. **RevenueCat:** проект → приложение App Store (Bundle ID + *In-App Purchase
   Key* из App Store Connect) → продукты → entitlement `bookser_pro` → offering
   (сделать текущим) с пакетами → пейвол в разделе *Paywalls*.
4. Публичный ключ App Store из RevenueCat (`appl_…`) →
   `VITE_REVENUECAT_IOS_API_KEY` в `.env.production` (для Bookser уже заполнено).
5. `VITE_PRIVACY_URL` и `VITE_TERMS_URL` в `.env.production` уже заполнены
   опубликованными страницами Bookser.

### Сайт Bookser: политика, условия и поддержка

Отдельный Firebase-проект `bookser-app-2026` создан для публичного сайта.
Рабочие адреса (HTTPS, без входа):

- Сайт: https://bookser-app-2026.web.app
- Политика: https://bookser-app-2026.web.app/privacy
- Условия: https://bookser-app-2026.web.app/terms
- Поддержка: https://bookser-app-2026.web.app/support

Все страницы на русском и английском. Контакт: `serkulov@gmail.com`.
Содержимое находится в `website/content.mjs`, реквизиты — в `website/config.json`.
В App Store Connect сохранены URL политики, поддержки и маркетингового сайта.
Приложение использует URL из `.env.production`; ссылки также доступны в
родительском дашборде. Стандартная лицензия Apple EULA продолжает действовать.

Обновление сайта: `npm run website:deploy`. Используется отдельный
`firebase.website.json`, разворачивается только Hosting проекта сайта.
Развёртывание сайта не меняет Firebase-проект данных приложения `readai-4f87b`.
Проверены HTTP 200 для всех страниц, HTTP 404 для отсутствующей страницы,
публичный контакт, ссылки и заголовки безопасности. `npm run ios:check-release`
и `npm run ios:sync` проходят с рабочими URL.

Сайт сам по себе не завершает подготовку к App Store. Ещё требуется
проверка согласия родителя на обработку детских данных/передачу AI-поставщикам,
анкета App Privacy, оставшиеся материалы магазина, подписки и проверка покупки
и восстановления на устройстве.

Для Test Store положите публичный ключ `test_…` в
`VITE_REVENUECAT_TEST_API_KEY` файла `.env.local`, затем выполните
`npm run ios:test`. Эта команда временно подставляет тестовый ключ только для
своей сборки. В `.env.production` остаётся отдельный ключ Apple `appl_…`.
Перед архивированием всегда выполните `npm run ios:release`: тестовую сборку
нельзя отправлять в App Store. Текущий entitlement — `bookser_pro` на клиенте
и в `functions-billing`; продукты и цены берутся из текущего offering.

Путь родителя: экран подписки → родительский код → нативный пейвол RevenueCat →
системное окно оплаты Apple. «Восстановить покупки» — на экране подписки,
«Управлять подпиской» — в родительском дашборде.

### Удаление аккаунта

За родительским кодом в дашборде и на экране подписки (без подписки в дашборд
не попасть, а аккаунт уже есть). Данные стирает клиент (`src/lib/accountData.ts`),
поэтому удаление работает и без развёрнутых функций. Функция `deleteAccount` из
`functions-billing` удаляет вход и `entitlements/{uid}`; без неё вход удаляет сам
клиент, а у гостя со старой сессией остаётся пустой uid без данных. Подписку
удаление не отменяет — её держит Apple ID, и экран об этом предупреждает. Матчи,
созданные до появления `playerIds`, найти по профилю нельзя: имя в них остаётся.

`npm run test:emulator` проверяет удаление на эмуляторах с настоящими правилами.

### Что осталось до продажи подписки

Кодом это не закрыть — нужен доступ владельца:

1. **RevenueCat:** опубликовать пейвол `Bookser Pro`. 2 декабря 2026 в сборке с
   ключом Test Store вместо него открывалась заглушка «No Paywall configured».
   Пока не опубликован, задайте offering метаданные `{"paywall": "custom"}` —
   откроется наш экран тарифов.
2. **App Store Connect, `weekly`:** доступность по странам и русская локализация.
3. **App Store Connect, обе подписки:** снимок экрана для проверки и локализация
   названия группы; отправить вместе с первой версией.
4. **Xcode:** подпись командой владельца для `kz.bookser.app` (Apple ID
   `6816933115` — ID пакета совпадает с App Store Connect).
5. **iPhone, Apple Sandbox:** покупка `yearly` и `weekly`, затем восстановление
   после переустановки. В Test Store покупка и удаление аккаунта проверены
   2 декабря 2026, а успешное восстановление там проверить нельзя: покупка Test
   Store привязана к покупателю RevenueCat, а не к Apple ID.

### A/B-тесты и запасной экран

- Какое предложение увидит пользователь, решает RevenueCat: «месяц против
  года» — это два offering и эксперимент между ними (*Experiments*). Выпуск
  приложения не нужен.
- Метаданные offering: `{"paywall": "custom"}` — вместо нативного пейвола
  показать наш экран тарифов; `{"default_package": "$rc_annual"}` — какой
  тариф на нём выбран заранее.
- Если нативный пейвол не открылся, приложение само показывает наш экран.

### Серверная запись о подписке (необязательно)

`functions-billing/` (отдельный codebase) по вебхуку RevenueCat пишет
`entitlements/{uid}`; правила Firestore запрещают приложению писать туда.
Нужен тариф Blaze и секреты:

```bash
firebase functions:secrets:set REVENUECAT_SECRET_API_KEY   # sk_… (API v1)
firebase functions:secrets:set REVENUECAT_WEBHOOK_AUTH     # длинная случайная строка
```

RevenueCat → *Integrations → Webhooks*: URL функции `revenuecatWebhook` (его
выводит `firebase deploy`), *Authorization header* — та же строка. Пейвол
работает и без этого: он спрашивает RevenueCat напрямую.

### Ограничения первой версии iOS

- Вход только гостевой: Google блокирует свою страницу входа во встроенном
  WebView. Подписка живёт на Apple ID и возвращается кнопкой «Восстановить
  покупки», а прогресс ребёнка привязан к устройству. Следующий шаг — вход
  через Apple.
- «Забыли код?» в приложении скрыт: сброс кода подтверждается входом Google.
- Казахское распознавание на iPhone идёт через движок Apple, а не Chrome —
  проверить на реальном устройстве.

## AI-функции

Три функции работают через Cloud Functions (`functions/index.js`), а если они
не задеплоены — автоматически переключаются на офлайн-эвристику, поэтому
приложение работает всегда.

| Функция | Где в UI | Офлайн-запасной вариант |
|---------|----------|--------------------------|
| **Вопросы по книге** | после завершения книги | вопросы строятся из предложений самой книги |
| **Пересказ** | каждые 3 страницы | оценка по совпадению ключевых слов |
| **Подбор книги** | кнопка «Подобрать книгу» в библиотеке | скоринг по возрасту, длине, новизне, вкусу |

### Включить настоящий AI

Требуется тарифный план **Blaze** (Cloud Functions недоступны на Spark):

```bash
firebase functions:secrets:set ANTHROPIC_API_KEY   # вставить ключ
firebase deploy --only functions --project readai-4f87b
```

CI деплоит функции автоматически (шаг помечен `continue-on-error`, поэтому
без Blaze сайт всё равно выкатывается).

## Вход через Google — чек-лист

Если кнопка не работает, проверьте в Firebase Console → Authentication:

1. **Sign-in method → Google** — включён, указан support email
2. **Sign-in method → Anonymous** — включён (для гостевого входа)
3. **Settings → Authorized domains** — есть `readai-4f87b.web.app`

Приложение теперь показывает точную причину ошибки прямо на экране входа
(например «Домен … не разрешён»), а также корректно обрабатывает
redirect-вход через `getRedirectResult` (раньше это был реальный баг: после
возврата с редиректа ничего не происходило).

## Поиск и создание книг

Если в библиотеке нет подходящей книги, помощник предлагает два пути.

**1. Найти в интернете.** Поиск идёт по [Викитеке](https://ru.wikisource.org)
(и её казахской/английской версиям) — это тексты в общественном достоянии,
поэтому их можно законно добавлять в библиотеку. Произвольные сайты
намеренно НЕ парсятся: это затянуло бы в приложение книги под копирайтом.

Найденный текст очищается от вики-разметки и сносок, затем адаптируется:
- с Cloud Functions — Claude пересказывает текст под возраст ребёнка;
- офлайн — текст обрезается по абзацам до объёма, посильного для возраста
  (≈185 слов в 6 лет, ≈365 в 10), и разбивается на страницы.

**2. Придумать сказку.** Оригинальная история по выбранным темам:
- с Cloud Functions — Claude пишет её целиком;
- офлайн — генератор собирает сказку из сценарных шаблонов с учётом темы,
  возраста и (в русском) грамматического рода героя.

Обе книги сохраняются в библиотеку ребёнка (`ownerId = uid`), с пометкой
происхождения и ссылкой на источник.

### Темы

14 тем в каждом языке (животные, волшебство, приключения, смешное, дружба,
герои, природа, космос, море, школа, спорт, еда, загадки, семья) плюс поле
«своя тема» — ребёнок может ввести что угодно, и это учитывается и при
подборе, и при поиске, и при генерации.

## Загрузка файлов и картинки

**Форматы:** PDF, EPUB, TXT/MD. Всё разбирается прямо в браузере
(`src/lib/fileImport.ts`), ничего не отправляется на сервер. PDF читается
через pdf.js с восстановлением строк по координатам и склейкой переносов;
библиотека грузится лениво, только когда пользователь выбрал PDF.
Скан без текстового слоя распознать нельзя — приложение честно об этом
сообщает и предлагает вставить текст вручную.

**Иллюстрации.** Книги, найденные в Викитеке, приходят вместе со своими
иллюстрациями (`generator=images`); сгенерированные сказки иллюстрируются
свободными изображениями с Wikimedia Commons по теме. Картинки
распределяются по страницам равномерно (`distributeImages`) и показываются
во время чтения над текстом. Битые ссылки просто не отображаются.

## Разнообразие сгенерированных сказок

Генератор собирает историю из 6 сюжетных схем × пулов героев, друзей, мест,
проблем, помощников и «сокровищ» для каждой из 14 тем. Пространство
комбинаций — около 3,3 млн, поэтому повторы практически невозможны.
В русском языке соблюдается род героя (глаголы и прилагательные согласуются).
