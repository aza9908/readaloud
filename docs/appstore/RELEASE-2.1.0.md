# Bookser 2.1.0 (build 2): релиз в App Store

Сборка без Mac и без ключей подписи: GitHub Actions → **iOS release archive** (`.github/workflows/ios-release.yml`). Подписывает и загружает владелец аккаунта Apple Developer (Жанибек). Общий порядок (аккаунт, Bundle ID, Firebase, подписки) в `docs/APP_STORE.md`.

| | |
| --- | --- |
| Bundle ID | `kz.bookser.app` |
| Название на экране | Bookser |
| Версия / сборка | 2.1.0 / 2 (новая сборка той же версии: запуск workflow с `build_number`) |
| Минимальная iOS | 15.0, iPhone и iPad, портрет и альбом |
| Xcode / SDK | Xcode 26.3, iOS SDK 26.2 |
| Сервер | `https://bookser.airl.kz` (тестовых адресов в сборке нет) |
| Размер | ~139 МБ приложение, из них ~121 МБ веб-часть (картинки, видео костра) |

## Артефакты сборки

Страница запуска workflow → внизу **Artifacts** (хранятся 30 дней):

- `Bookser.xcarchive` → внутри `Bookser.xcarchive.zip`. Архив без подписи команды: на нём ad-hoc подпись с entitlement Sign in with Apple, Organizer переподписывает его сертификатом команды.
- `Bookser-ios-project` → `Bookser-ios-project.zip`: весь проект Xcode, веб-часть уже внутри (`ios/App/App/public`), плагины Capacitor в `node_modules`. Запасной путь, если Organizer не примет архив.
- `Bookser-ios-build-report`: Bundle ID, версия, сборка, размер, тексты разрешений, результаты проверок.

## Firebase config (вход через Apple и Google)

`GoogleService-Info.plist` (Firebase, iOS-приложение `kz.bookser.app`) в git не хранится: репозиторий публичный, файл в `.gitignore`. Без него сборка проходит, но кнопки «Войти через Apple/Google» возвращают ошибку; отчёт сборки и сводка запуска об этом предупреждают («Firebase config: absent»). Отправлять такую сборку нельзя.

Подключить одним из двух способов:

- **(a) Секрет GitHub (рекомендуется, делает владелец репозитория).** На Mac: `base64 -i GoogleService-Info.plist | pbcopy`. GitHub → репозиторий → Settings → Secrets and variables → Actions → **New repository secret**: имя `IOS_GOOGLE_SERVICE_INFO_PLIST_B64`, значение из буфера. Затем Actions → iOS release archive → Run workflow (ветка `ios-release/2.1.0`) или новый push в неё. В отчёте сборки должно стать «Firebase config: present» и «Google URL scheme: present».
- **(b) Вручную в Xcode (Жанибек, путь через `Bookser-ios-project.zip`).** Положить файл в `ios/App/App/` (или перетащить в группу App, галочка target App) и сделать Archive. URL scheme `REVERSED_CLIENT_ID` вручную добавлять не нужно: фаза сборки «Firebase config (optional)» (`ios/App/build-phases/firebase-config.sh`) кладёт файл в приложение и сама добавляет схему в собранный Info.plist. На Mac одной командой: `TEAM_ID=<Team ID> SKIP_WEB=1 GOOGLE_SERVICE_INFO=/путь/GoogleService-Info.plist sh scripts/ios-archive.sh`.

Файл окажется внутри архива и приложения (так в любом приложении с Firebase). Артефакты публичного репозитория может скачать любой вошедший в GitHub пользователь: после загрузки в App Store Connect артефакты запуска с файлом лучше удалить (страница запуска → Artifacts → корзина).

Также в Firebase: Authentication → Sign-in method → включены Apple и Google (`docs/APP_STORE.md`, раздел 7).

## Шаги для Жанибека

1. Открыть страницу запуска в GitHub, скачать `Bookser.xcarchive`, распаковать (получится `Bookser.xcarchive`).
2. Двойной щелчок по `Bookser.xcarchive`: откроется Xcode → Organizer → Archives.
3. Выбрать архив → **Distribute App** → **App Store Connect** → **Upload**. Signing: Automatically manage signing, команда Жанибека.
4. Если Organizer откажется (ошибка подписи или профиля): распаковать `Bookser-ios-project.zip`, открыть `ios/App/App.xcodeproj`, Target App → Signing & Capabilities → Team, destination **Any iOS Device (arm64)** → Product → **Archive** → дальше шаг 3. То же одной командой: `TEAM_ID=<Team ID> SKIP_WEB=1 sh scripts/ios-archive.sh`.
5. Через 10–30 минут сборка 2.1.0 (2) появится в App Store Connect → TestFlight. Проверить на своём iPhone.
6. App Store Connect → версия 2.1.0: выбрать сборку, вставить тексты ниже, загрузить скриншоты из `docs/appstore/screenshots/2.1.0/ru/`.
7. App Privacy, Age Rating и App Review Information заполнить по разделам ниже.
8. **Add for Review** → **Submit for Review**. Version Release: вручную.

## Что нового (What's New, до 4000 символов)

Если это первая публикация в App Store, поля «Что нового» нет: тот же текст можно поставить в Promotional Text.

RU:
> Новый облик: Bookser, огонёк у костра, встречает ребёнка в ночном лесу.
> Свои книги: сфотографируйте страницы, и Bookser сделает из них книгу для чтения вслух.
> Слушай или читай сам: Bookser может прочитать книгу вслух, а потом задать вопросы по ней.
> Подсветка слова при чтении движется плавнее и не отстаёт.

KK:
> Жаңа келбет: түнгі орманда от басындағы Bookser балаға сәлем береді.
> Өз кітаптарыңыз: беттерін суретке түсіріңіз, Bookser оларды дауыстап оқуға арналған кітапқа айналдырады.
> Тыңда немесе өзің оқы: Bookser кітапты дауыстап оқып береді, содан кейін ол бойынша сұрақтар қояды.
> Оқу кезінде сөзді белгілеу бірқалыпты жүреді және артта қалмайды.

EN:
> A new look: Bookser the little flame welcomes your child by the campfire in a night forest.
> Your own books: photograph the pages and Bookser turns them into a book to read aloud.
> Listen or read alone: Bookser can read a book aloud, then ask questions about it.
> The highlight follows the reader more smoothly and keeps up.

## Тексты карточки

Название, подзаголовок, ключевые слова, Promotional Text и описание в `docs/APP_STORE.md`, раздел 9 (обновлены: имя персонажа теперь Bookser, а не Шырақ; добавлены фото страниц и режим «слушать»). Длины проверяет `node scripts/app-store-copy.mjs`.

Важно для этой сборки: оплата выключена (`VITE_IOS_BILLING_ENABLED` не задан), пейвола и покупок в приложении нет. **Последний абзац описания про подписку Bookser Pro в этой версии не вставлять** (правило 2.3: описание должно совпадать с приложением), подписки к версии не прикреплять.

## App Privacy (ответы по коду)

Tracking: **No** (нет рекламы, аналитики и IDFA; App Tracking Transparency не нужен). Те же данные в `ios/App/App/PrivacyInfo.xcprivacy`.

| Тип | Ответ | Linked | Назначение | Почему |
| --- | --- | --- | --- | --- |
| Contact Info → Email Address | Да | Да | App Functionality | только при входе через Apple или Google (Firebase Auth); гостевой вход без почты |
| Contact Info → Name | Да | Да | App Functionality | имя из аккаунта Apple/Google, имя ребёнка в профиле вводит взрослый |
| Identifiers → User ID | Да | Да | App Functionality | uid семьи |
| User Content → Other User Content | Да | Да | App Functionality | свои книги (текст), награды, ответы на вопросы и пересказы |
| Usage Data → Product Interaction | Да | Да | App Functionality | минуты, страницы, слова, монеты для отчёта родителю |
| User Content → Audio Data | Да | **Нет** | App Functionality | голос обрабатывается речевым сервером Bookser на лету и **не сохраняется**; записи голоса детей нигде не хранятся |
| User Content → Photos or Videos | Да | **Нет** | App Functionality | фото страниц своей книги уходят на сервер Bookser, текст распознаётся через Google Gemini API, фото **не сохраняются** (хранится только итоговый текст книги) |
| Purchases, Location, Contacts, Health, Financial, Browsing, Search, Diagnostics, Device ID | Нет | | | покупки в этой сборке выключены, Crashlytics и аналитики нет |

Аудио и фото по определению Apple можно было бы не отмечать (обработка в реальном времени без хранения), но фото и тексты пересказов проходят через стороннюю модель (Google Gemini), поэтому отмечаем их честно как Not Linked.

## Возраст и категория Kids

- Category: **Education**. В категорию **Kids не ставить**. Причина: фото страниц, тексты пересказов и разговор с Bookser обрабатывает сторонний сервис (Google Gemini API), а правило 1.3 / 5.1.4 для Kids запрещает передавать данные детей третьим сторонам без исключений. Вне Kids это допустимо при раскрытии в политике.
- Age Rating: в анкете честно отметить, что в приложении есть разговор с ИИ-персонажем (Bookser отвечает голосом и текстом, ответы фильтруются: `server/profanity.mjs`, `server/taleSafety.mjs`). Нет рекламы, нет чатов между людьми, нет открытого браузера.
- Проверено в коде: сторонней рекламы и аналитики нет; внешние ссылки (политика, условия, поддержка) только в кабинете родителя за кодом (`ParentGate`); на странице источников адреса показаны текстом, не ссылками; покупки выключены; сохранение своей книги с «взрослой» страницей требует кода родителя.

## Notes for App Review

```
Bookser helps children aged 6-14 love reading aloud in Russian, Kazakh or English.

NO ACCOUNT NEEDED: on the first screen tap "Open the library" (guest family).
Create a reader (any name, age 8) and you are on the home screen with Bookser the flame.

1. Read aloud: tap the microphone button, allow the microphone and read the first line
   of the book aloud. Each word lights up as it is read.
   Without a microphone (e.g. Simulator): in the reader use "Skip" to move on; or add a book
   (step 2) and open it from "My books": choose "Listen to Bookser" (Bookser reads aloud and
   highlights words, no microphone) or "Read alone" (no microphone, questions at the end).
2. Add a book: Market -> Tales -> "Add my own book" -> take photos of printed pages
   (or paste text, or upload a file).
   Photos are only used to recognise the text and are not stored.
3. Parent area: Market -> "For parents". On first entry you create a 4-digit parental code;
   it is the parental gate for settings, rewards, legal links and account deletion.
4. Account deletion: Parent area -> Delete account.

Audio is processed on the fly for speech recognition and is not stored. No ads, no analytics,
no purchases in this version. Backend: https://bookser.airl.kz (available 24/7).
Contact: <name>, <phone with country code>, <email>
```

В Sign-In Information можно дать отдельный Google-аккаунт для проверки (только для сборки с Firebase config); гостевой вход работает всегда.

## Что проверить перед отправкой (найденные пробелы)

1. **Firebase config.** Пока секрет `IOS_GOOGLE_SERVICE_INFO_PLIST_B64` не добавлен, архив из Actions без `GoogleService-Info.plist`: кнопки Apple/Google вернут ошибку, проверяющий отклонит по 2.1. Добавить секрет (раздел «Firebase config» выше) и пересобрать.
2. Описание без абзаца о подписке (оплата выключена), см. выше.
3. Скриншоты сняты в браузере с реального приложения на тестовых данных (Playwright, `scripts/appstore-screens.mjs`); перед загрузкой посмотреть на iPhone, что экраны совпадают со сборкой.
