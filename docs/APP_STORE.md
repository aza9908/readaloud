# Bookser в App Store: порядок действий от приглашения до релиза

Приложение публикуется под аккаунтом Apple Developer сооснователя (Жанибек, Account Holder). Азамат получает роль Admin и делает всё остальное. Документ написан как чек-лист: идём сверху вниз, отмечаем сделанное. Технические детали приложения (Bundle ID `kz.bookser.app`, Capacitor, RevenueCat, Firebase) уже в коде, менять их не нужно.

Актуальные правила Apple:
- App Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
- App Store Connect Help: https://developer.apple.com/help/app-store-connect/
- Размеры скриншотов: https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications
- Внешние тестировщики TestFlight: https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers
- Соглашения, банк и налоги: https://developer.apple.com/help/app-store-connect/manage-agreements/sign-and-update-agreements
- Ответы App Privacy: https://developer.apple.com/app-store/app-privacy-details/

---

Текущий релиз: версия, сборка, архив без Mac и тексты «Что нового» в `docs/appstore/RELEASE-2.1.0.md`.

## 0. Что уже есть в репозитории

| Что | Где | Состояние |
| --- | --- | --- |
| iOS-оболочка Capacitor, Bundle ID `kz.bookser.app`, версия 1.0 (1) | `ios/App`, `capacitor.config.ts` | готово |
| `ITSAppUsesNonExemptEncryption = false` (экспортная декларация не нужна) | `ios/App/App/Info.plist` | готово |
| Тексты запроса микрофона и распознавания речи на русском, казахском и английском | `Info.plist`, `ru.lproj`, `kk.lproj`, `en.lproj/InfoPlist.strings` | готово |
| Entitlement Sign in with Apple, capability In-App Purchase | `ios/App/App/App.entitlements`, `project.pbxproj` | готово |
| Скрипт Xcode Cloud: Node 20, `npm ci`, сборка, `cap sync ios` | `ios/App/ci_scripts/ci_post_clone.sh` | готово |
| Подписка через RevenueCat, жёсткий пейвол в приложении, «Восстановить покупки» | `src/lib/purchases.ts`, `src/pages/PaywallPage.tsx` | готово, нужен ключ и товары |
| Карточка подписки в кабинете (тариф, цена, статус, пилот) | `src/components/SubscriptionCard.tsx` | готово |
| Родительский код перед кабинетом, пейволом и внешними ссылками | `src/components/ParentGate.tsx` | готово |
| Удаление аккаунта в приложении (5.1.1(v)) | `src/components/DeleteAccountCard.tsx`, сервер `account/delete` | готово |
| Вход через Apple и Google в приложении (нативные окна) | `src/lib/parentSignIn.ts`, плагин `@capacitor-firebase/authentication` | готово, нужен `GoogleService-Info.plist` и настройка в Firebase |
| Политика конфиденциальности, условия, поддержка (RU + EN) | `website/`, публикуются на `https://bookser-app-2026.web.app/privacy`, `/terms`, `/support` | готово, проверить контакт |

---

## 1. Что попросить у Account Holder (Жанибек)

Эти шаги делает только владелец аккаунта, код их не заменит.

1. **Тип аккаунта.** Проверить в https://developer.apple.com/account, Individual это или Organization. Для подписок годятся оба. Organization показывает в App Store название компании, Individual показывает имя человека. Если аккаунт Individual, а продавцом должна быть компания, это меняется только через поддержку Apple и занимает недели; решить до релиза, а не после.
2. **Приглашение Admin.** App Store Connect → Users and Access → «+» → почта Азамата, роль **Admin**, доступ ко всем приложениям, галочка **Access to Certificates, Identifiers & Profiles**. Без последней галочки Азамат не сможет зарегистрировать Bundle ID и подписать сборку.
3. **Соглашения.** App Store Connect → Business (раньше Agreements, Tax, and Banking):
   - принять актуальный **Apple Developer Program License Agreement** (при каждом обновлении его принимает только Account Holder; пока он не принят, загрузка сборок и TestFlight блокируются);
   - запросить и подписать **Paid Apps Agreement** (Paid Applications Schedule), иначе покупки в приложении не работают и StoreKit возвращает пустой список товаров даже в Sandbox;
   - заполнить **банковские реквизиты** (счёт компании или ИП в тенге либо долларах, SWIFT) и **налоговые формы** (для Казахстана: W-8BEN-E для компании или W-8BEN для физлица, плюс анкета по Австралии, Канаде и другим регионам, их можно пропустить).
   Статус должен стать Active в обоих соглашениях. Это самый долгий пункт (Apple проверяет банк до недели), начать первым.
4. **Двухфакторная аутентификация** включена на Apple ID владельца и на Apple ID Азамата. Иначе вход в App Store Connect невозможен.
5. **Доступ к Firebase и RevenueCat** (см. разделы 6 и 7): пригласить Азамата в проект Firebase `readai-4f87b` с ролью Owner или Editor и в проект RevenueCat с ролью Admin, если аккаунты заведены не на него.

---

## 2. Регистрация Bundle ID и возможностей

Делает Admin с доступом к сертификатам.

1. https://developer.apple.com/account/resources/identifiers → «+» → App IDs → App.
2. Description: `Bookser`. Bundle ID: **Explicit**, `kz.bookser.app` (ровно как в `capacitor.config.ts` и `project.pbxproj`).
3. Capabilities: включить **In-App Purchase** (обычно включена по умолчанию) и **Sign in with Apple** (вариант «Enable as a primary App ID»). Остальное не трогать.
4. Сохранить. Сертификаты и профили создавать вручную не нужно: в проекте стоит автоматическая подпись (`CODE_SIGN_STYLE = Automatic`), Xcode и Xcode Cloud создадут их сами, когда выбрана команда (Team).

Если Account Holder уже зарегистрировал другой Bundle ID, проще поменять его в двух местах (`capacitor.config.ts` → `appId`, `project.pbxproj` → `PRODUCT_BUNDLE_IDENTIFIER`), чем переделывать аккаунт. Bundle ID после первой загрузки сборки не меняется.

---

## 3. Создание приложения в App Store Connect

1. App Store Connect → Apps → «+» → New App.
2. Platforms: iOS. Name: `Bookser` (имя уникально в App Store; если занято, варианты `Bookser: чтение вслух`, `Bookser Reading`). Primary Language: Russian. Bundle ID: `kz.bookser.app`. SKU: `bookser-ios`. User Access: Full Access.
3. В разделе App Information: Category **Education**, Secondary **Kids** не ставить (см. раздел 10: категория Kids накладывает отдельные требования, нам достаточно возрастного рейтинга 4+). Content Rights: не содержит стороннего контента, требующего прав (тексты только из общественного достояния, см. `SKILL.md`).
4. Age Rating: ответить на анкету честно, все пункты «None». Итог **4+**. Отметить, что приложение не предназначено «только для детей» в смысле категории Kids, но подходит детям.

---

## 4. Сборка на Mac (Xcode)

Нужен Mac с Xcode 16.3 или новее (трейты Swift Package Manager, которые отключают Facebook SDK у плагина входа, требуют Swift 6.1) и Node 20+.

```bash
git clone https://github.com/aza9908/readaloud.git && cd readaloud
npm ci
npm run ios:check-release     # проверяет ключи и ссылки в .env.production, ничего не печатает
npm run ios                   # tsc, vite build, cap sync ios, затем открывает Xcode
```

`npm run ios` это `node scripts/build-ios.mjs` + `cap open ios`: сборка идёт с `VITE_BOOKSER_LOCAL_DATA=1`, `VITE_KAZAKH_ASR=1` и `VITE_APPLE_SIGN_IN=1` (в приложении есть вход через Google, поэтому кнопка Apple обязательна, правило 4.8). Полная команда из ТЗ `npm ci && npm run build && npx cap sync ios && npx cap open ios` тоже работает, но `npm run build` дополнительно скачивает речевые модели в `dist/assets/speech`, которые приложению не нужны (оно берёт их с сервера), и упаковывает релиз для сайта. Поэтому для iOS используем `npm run ios`.

В Xcode:

1. Target **App** → Signing & Capabilities → Team: команда Жанибека (появится после принятия приглашения и входа в Xcode → Settings → Accounts). Automatically manage signing: включено. Capabilities In-App Purchase и Sign in with Apple уже стоят; если Xcode предложит «Register Bundle ID» или «Enable capability», согласиться.
2. Положить `GoogleService-Info.plist` (раздел 7) в `ios/App/App/` и добавить в проект (перетащить в группу App, галочка «Copy items if needed», target App). Без него приложение запустится, но вход через Apple и Google вернёт ошибку, гостевой вход останется.
3. Запустить на реальном iPhone (Product → Run): проверить микрофон, чтение, родительский код, кабинет, карточку подписки.
4. Архив: выбрать destination **Any iOS Device (arm64)** → Product → **Archive**. В Organizer → **Distribute App** → **App Store Connect** → Upload. Оставить галочки «Upload your app's symbols» и «Manage Version and Build Number».
5. Через 5–20 минут сборка появится в App Store Connect → TestFlight. Если письмо «Missing Compliance» не пришло, значит `ITSAppUsesNonExemptEncryption = false` сработал.

Каждая следующая загрузка требует больший `CURRENT_PROJECT_VERSION` (build number): меняется в Xcode → Target App → General → Build, или галочкой «Manage Version and Build Number» при загрузке. `MARKETING_VERSION` (1.0) меняется только при новом релизе в App Store.

---

## 5. Сборка без Mac: Xcode Cloud

Xcode Cloud собирает в облаке Apple, Mac не нужен. Настраивается из App Store Connect (25 часов в месяц бесплатно в составе программы разработчика).

1. App Store Connect → Apps → Bookser → вкладка **Xcode Cloud** → Get Started.
2. Подключить GitHub: авторизовать Xcode Cloud в репозитории `aza9908/readaloud` (права на чтение; делает владелец репозитория).
3. Workflow: Product `App`, Scheme `App`, Start Condition: Branch Changes → ветка релиза (`release/bookser-kazakh-speech` или `main`), Actions: **Archive** iOS с Deployment Preparation **TestFlight and App Store**. Post-Actions: **TestFlight Internal Testing** → группа внутренних тестировщиков. Environment: Xcode последней стабильной версии, macOS последней.
4. Скрипт `ios/App/ci_scripts/ci_post_clone.sh` Xcode Cloud находит сам по пути `ci_scripts` рядом с проектом (`ios/App/App.xcodeproj`). Он ставит Node 20 (Homebrew, иначе архив с nodejs.org), делает `npm ci` и `npm run ios:sync` (tsc, vite build, `cap sync ios`), то есть то же, что `npm run ios` на Mac. Если секрета `IOS_GOOGLE_SERVICE_INFO_PLIST_B64` в окружении workflow нет, скрипт предупредит в логе, сборка продолжится. Документация Apple: https://developer.apple.com/documentation/xcode/writing-custom-build-scripts
5. Переменные окружения workflow нужны только для нестандартных значений (`BOOKSER_NODE_VERSION`, `VITE_PILOT_FREE_UNTIL`, `VITE_SUBSCRIPTION_PRICE_KZT`). Ключи Firebase и RevenueCat публичные и лежат в `.env.production`, секретов в сборке нет.
6. Первый запуск: Start Build вручную. Логи во вкладке Xcode Cloud; типичные причины падения: не принят License Agreement (ошибка подписи), нет Paid Apps Agreement (сборка проходит, но товаров нет), не хватает версии Xcode для Swift 6.1 (поставить Xcode 16.3+ в настройках workflow).

Подпись и профили Xcode Cloud создаёт сам (cloud signing), ничего загружать не нужно.

---

## 6. TestFlight для 10 пилотных семей

Пилот по сценарию из `docs/pilot-10-users.ru.md` проходит на TestFlight. В сборке для пилота задать `VITE_PILOT_FREE_UNTIL=ГГГГ-ММ-ДД` (например, конец пилота плюс две недели): пейвол не показывается, в кабинете у родителя написано «Пилот: бесплатно до …».

1. App Store Connect → Bookser → TestFlight. Сначала **Internal Testing** → группа `Команда` → добавить себя и Жанибека (до 100 человек из Users and Access, без проверки Apple). Проверить сборку самим.
2. **External Testing** → «+» → группа `Пилот`. Добавить сборку. Первая сборка версии уходит на **Beta App Review** (обычно до суток; Apple смотрит на то же, что и при релизе: работает ли вход, есть ли демо-аккаунт, не падает ли). В поле What to Test написать коротко по-английски, что это приложение для чтения вслух, нужен микрофон, тестовый вход: гость.
3. Testers → **Create Public Link** → Open to Anyone, Tester limit `30` (с запасом на вторые устройства). Ссылку отправить семьям вместе с инструкцией: поставить TestFlight из App Store, открыть ссылку, нажать Accept и Install. Лимит внешних тестировщиков 10 000, сборка живёт 90 дней.
4. По ссылке тестировщики анонимны; обратную связь собираем по таблице пилота, а не через TestFlight.
5. Каждая новая сборка той же версии попадает в группу автоматически, повторная проверка обычно не требуется.

---

## 7. Firebase: вход через Apple и Google в приложении

На сайте вход идёт через всплывающее окно Firebase. В приложении это невозможно: в WKWebView нет всплывающих окон, Google отказывает своей странице входа во встроенных браузерах, а `signInWithRedirect` не возвращается на адрес `capacitor://localhost`. Поэтому в приложении используется плагин `@capacitor-firebase/authentication` в режиме `skipNativeAuth`: системное окно Apple (или Google) отдаёт токен, а дальше тот же Firebase JS SDK создаёт пользователя через `signInWithCredential` и сервер Bookser получает такой же ID-токен, как с сайта (`src/lib/parentSignIn.ts`). Выбор зафиксирован в коде, альтернативы хуже: редирект не работает по архитектуре, а свой переход в Safari с возвратом по ссылке Apple трактует как вход вне приложения.

Что настроить (Firebase Console → проект `readai-4f87b`):

1. **iOS-приложение в Firebase.** Project settings → Your apps → Add app → iOS. Bundle ID `kz.bookser.app`, App Store ID можно добавить позже. Скачать **GoogleService-Info.plist**. В git его не коммитить (репозиторий публичный): GitHub Actions берёт его из секрета `IOS_GOOGLE_SERVICE_INFO_PLIST_B64`, на Mac `GOOGLE_SERVICE_INFO=путь sh scripts/ios-archive.sh`, Xcode Cloud из секретной переменной окружения с тем же именем. Фаза сборки «Firebase config (optional)» кладёт файл в приложение и сама добавляет URL scheme `REVERSED_CLIENT_ID` (пункт 3 ниже делать вручную не нужно). Подробно: `docs/appstore/RELEASE-2.1.0.md`.
2. **Sign in with Apple.** Authentication → Sign-in method → Apple → Enable. Для нативного входа из iOS-приложения больше ничего не нужно. Для входа через Apple **на сайте** (переменная репозитория `VITE_APPLE_WEB_SIGNIN=1`, прежнее имя `VITE_APPLE_SIGN_IN`) дополнительно, по шагам в `docs/AUTH_DOMAIN.md`:
   - developer.apple.com → Identifiers → «+» → **Services ID**, например `kz.bookser.web`, включить Sign in with Apple, Configure: Primary App ID `kz.bookser.app`, Domains `readai-4f87b.firebaseapp.com`, `bookser.airl.kz`, Return URLs `https://readai-4f87b.firebaseapp.com/__/auth/handler` и `https://bookser.airl.kz/__/auth/handler`;
   - Keys → «+» → ключ с Sign in with Apple, скачать `.p8` один раз, записать Key ID и Team ID;
   - в Firebase в настройках провайдера Apple вписать Services ID, Team ID, Key ID и содержимое `.p8` (OAuth code flow). Инструкция Firebase: https://firebase.google.com/docs/auth/web/apple
   - Authentication → Settings → Authorized domains: `bookser.airl.kz`, `readai-4f87b.web.app`.
3. **Google в приложении.** После добавления iOS-приложения Firebase создаёт iOS OAuth client. В `GoogleService-Info.plist` есть `REVERSED_CLIENT_ID`; его как URL Scheme добавляет фаза сборки `ios/App/build-phases/firebase-config.sh` в собранный `Info.plist` (в git значение не хранится). Без него окно Google не откроется. Инструкция плагина: https://github.com/capawesome-team/capacitor-firebase/blob/main/packages/authentication/README.md
4. Проверка на устройстве: стартовый экран приложения показывает «Войти через Apple» (первой, чёрной), «Войти через Google», «Открыть библиотеку» (гость). После входа через Apple сервер создаёт семью с тем же `uid`, что и на сайте, книги и отчёты общие.

Сервер Bookser (`server/`) проверяет ID-токены Firebase; провайдер (Apple или Google) ему безразличен, менять ничего не нужно.

---

## 8. RevenueCat и товары подписки

Пока оплата отключена, в разделе «Я родитель → Оплата» виден бесплатный доступ. Публичный ключ сам по себе не включает покупки. Для проверки в Sandbox и последующего запуска задайте `VITE_IOS_BILLING_ENABLED=1` в нужной сборке с ключом `VITE_REVENUECAT_IOS_API_KEY`. Сборка `npm run ios:test` включает флаг только для Test Store. После запуска подписку можно оформить на iPhone. Для отображения инструкции на сайте соберите его с тем же флагом. На сайте покупки недоступны. Цену на карточке показываем только при явно заданной `VITE_SUBSCRIPTION_PRICE_KZT`. Окончательная стоимость и условия подписки берутся из App Store.

1. **App Store Connect → Bookser → Monetization → Subscriptions.** Создать Subscription Group `Bookser Pro`. В ней товар `bookser_pro_monthly`: длительность 1 месяц, цена в Казахстане 2 990 ₸ (базовую страну выбрать Казахстан, остальные цены Apple посчитает сам). При желании `bookser_pro_yearly` (1 год). Для каждого товара: Localization RU/EN (название «Bookser Pro», описание «Чтение вслух с подсветкой слов, книги на трёх языках, отчёты для родителей»), Review Screenshot (скриншот пейвола, любой размер, нужен для проверки). Пробный период, если нужен, добавляется как Introductory Offer «Free» на 7 дней; код его не обещает, он берётся из ответа магазина.
2. **Статус товаров** должен быть «Ready to Submit». Подписки первой версии отправляются на проверку вместе с приложением: на странице версии в разделе In-App Purchases and Subscriptions выбрать их.
3. **RevenueCat** (https://app.revenuecat.com): проект Bookser → Apps → App Store app, Bundle ID `kz.bookser.app`, загрузить **In-App Purchase Key** (App Store Connect → Users and Access → Integrations → In-App Purchase → сгенерировать ключ, скачать `.p8`) и указать **App-Specific Shared Secret** (App Store Connect → Bookser → App Information → App-Specific Shared Secret). Публичный ключ приложения `appl_…` уже в `.env.production`; если проект RevenueCat новый, заменить его там.
4. RevenueCat → Products: импортировать `bookser_pro_monthly` (и годовой). Entitlements: `bookser_pro` (ровно так, как в `VITE_REVENUECAT_ENTITLEMENT` и на сервере), привязать товары. Offerings: `default` с пакетами `$rc_monthly` (и `$rc_annual`), сделать Current. **Paywalls**: создать пейвол для offering `default` и опубликовать, иначе нативный пейвол покажет заглушку RevenueCat (приложение этого не определит, см. SKILL.md).
5. В настройках проекта RevenueCat в API keys создайте секретный ключ API v1 для запросов к `/v1/subscribers`. В GitHub Actions сохраните его как `REVENUECAT_SECRET_API_KEY` без префикса Bearer. Для `REVENUECAT_WEBHOOK_AUTH` сгенерируйте отдельную случайную строку и сохраните её в Actions. В RevenueCat → Integrations → Webhooks укажите `https://bookser.airl.kz/api/bookser/revenuecat` и вставьте эту же строку в Authorization header. После публикации отправьте тестовое событие и проверьте ответ HTTP 200. Отдельно проверьте синхронизацию покупок в Sandbox.
6. **Sandbox.** App Store Connect → Users and Access → Sandbox → Test Accounts: создать тестовый Apple ID (почта вида `bookser.test1@…`, страна Казахстан). На iPhone: Settings → App Store → Sandbox Account → войти. Собрать приложение из Xcode (или TestFlight: там покупки тоже в sandbox, деньги не списываются), пройти: родительский код → пейвол → покупка → карточка в кабинете показывает «Подписка действует, продлится …» → Settings → Apple ID → Subscriptions (sandbox) → отмена → в кабинете «не продлится» → «Восстановить покупки» на другом устройстве.
7. Для быстрой проверки без App Store Connect есть `npm run ios:test` с ключом Test Store RevenueCat (`VITE_REVENUECAT_TEST_API_KEY` в `.env.local`); такую сборку в App Store отправлять нельзя.

Типичная причина пустого пейвола: не подписан Paid Apps Agreement, товар не в статусе Ready to Submit, Bundle ID в RevenueCat отличается, или прошло меньше часа после создания товара (App Store Connect кэширует).

---

## 9. Карточка приложения (metadata)

### Скриншоты

Загружаются в App Store Connect → версия 1.0 → App Previews and Screenshots. Форматы PNG или JPG без прозрачности, до 10 штук на размер.

| Устройство | Размер (портрет) | Обязательно |
| --- | --- | --- |
| iPhone 6.9" (16 Pro Max и новее) | **1320 × 2868** (принимаются также 1290 × 2796 и 1260 × 2736) | да, покрывает все iPhone; остальные размеры Apple масштабирует |
| iPad 13" | **2064 × 2752** (или 2048 × 2732) | да, приложение поддерживает iPad (`TARGETED_DEVICE_FAMILY = 1,2`) |

Подготовить 5–6 экранов: стартовый экран с огоньком Bookser у костра, библиотека, чтение с подсвеченным словом, пересказ, кабинет родителя с отчётом, карточка подписки. На каждом короткая подпись сверху (RU для русской локализации, EN и KK для своих). Снимать на симуляторе iPhone 16 Pro Max и iPad Pro 13" или на устройствах; не рисовать то, чего нет в приложении (правило 2.3). Все скриншоты должны соответствовать рейтингу 4+.

### Тексты (три локализации: Russian (основная), English, Kazakh)

Позиционирование (владелец, 2026-12-11): Bookser помогает детям и мотивирует их полюбить чтение через игру, это полезное время. Возраст 6–14 лет (группы книг 6–7, 8–9, 10–11, 12–14). Все тексты ниже укладываются в лимиты App Store Connect; длины проверены (`node scripts/app-store-copy.mjs`).

- **Name** (30): `Bookser`.
- **Subtitle** (30): RU «Полюбить чтение, играя» (22) · EN «Fall in love with reading» (25) · KK «Ойнай отырып оқуды сүю» (22).
- **Promotional Text** (170, меняется без релиза):
  - RU: «Bookser помогает детям 6–14 лет полюбить чтение. Ребёнок читает вслух, огонёк Bookser слушает, а монеты, герои и награды превращают чтение в полезную игру.»
  - EN: «Bookser helps children aged 6 to 14 love reading. Your child reads aloud, Bookser the flame listens, and coins, heroes and rewards turn reading into a game worth playing.»
  - KK: «Bookser 6–14 жастағы балаларға оқуды ұнатуға көмектеседі. Бала дауыстап оқиды, Bookser оты тыңдайды, ал монета, кейіпкер мен сыйлық оқуды пайдалы ойынға айналдырады.»
- **Description** (4000). Абзац о подписке обязателен по правилу 3.1.2: перед отправкой подставить точное название тарифа и цену из App Store Connect. Не упоминать Android, сайт как способ оплаты и цены в других валютах.

  RU:
  > Bookser помогает детям полюбить чтение. Ребёнок читает вслух, а Bookser, добрый огонёк у костра, слушает и подсвечивает каждое прочитанное слово. Чтение становится игрой: за каждую новую страницу ребёнок получает монеты, собирает героев и копит на награды, о которых вы договорились вместе. Это время, проведённое с пользой.
  >
  > Книги по возрасту. Сказки, басни и классика на русском, казахском и английском разделены на группы 6–7, 8–9, 10–11 и 12–14 лет. Для самых младших короткие сказки крупным шрифтом, а у старших есть повести и рассказы подлиннее. Трудные слова объяснены прямо в тексте.
  >
  > Понимать, а не только читать. Книгу можно послушать в исполнении Bookser или прочитать самому. После книги Bookser просит пересказать её своими словами и задаёт вопросы по смыслу.
  >
  > Для родителей. Отчёт показывает минуты чтения, книги, скорость и слова, на которых ребёнок запнулся. Родительский раздел, награды и покупки закрыты кодом. Можно добавить свою книгу: сфотографировать страницы, загрузить файл или вставить текст.
  >
  > Подписка Bookser Pro. Ежемесячная подписка открывает все книги и возможности приложения. Цена указана в App Store до оплаты. Подписка продлевается автоматически, если не отменить её в настройках Apple ID не позже чем за 24 часа до конца периода. Условия: https://bookser-app-2026.web.app/terms. Политика конфиденциальности: https://bookser-app-2026.web.app/privacy.

  EN:
  > Bookser helps children fall in love with reading. Your child reads aloud while Bookser, a friendly little flame by the campfire, listens and lights up every word that is read. Reading becomes a game: every new page brings coins, heroes to collect and rewards you agree on together. It is time well spent.
  >
  > Books for every age. Fairy tales, fables and classics in Russian, Kazakh and English are sorted into ages 6–7, 8–9, 10–11 and 12–14. For the youngest, short tales in large type; older readers get longer stories. Tricky words are explained right in the text.
  >
  > Understanding, not just reading. Your child can listen to Bookser read the book or read it alone. After a book Bookser asks your child to retell it and asks questions about its meaning.
  >
  > For parents. The report shows reading minutes, books, pace and the words your child stumbled on. The parent area, rewards and purchases are protected by a code. You can add your own book by photographing its pages, uploading a file or pasting text.
  >
  > Bookser Pro subscription. A monthly subscription unlocks all books and features. The price is shown in the App Store before you pay. The subscription renews automatically unless you cancel it in your Apple ID settings at least 24 hours before the end of the period. Terms: https://bookser-app-2026.web.app/terms. Privacy Policy: https://bookser-app-2026.web.app/privacy.

  KK:
  > Bookser балаға кітап оқуды ұнатуға көмектеседі. Бала дауыстап оқиды, ал мейірімді Bookser оты тыңдап, оқылған әр сөзді жарқыратады. Оқу ойынға айналады: әр жаңа бет үшін бала монета алады, кейіпкер жинайды және сіздермен келісілген сыйлыққа жинақтайды. Бұл пайдалы өткен уақыт.
  >
  > Жасына сай кітаптар. Орыс, қазақ және ағылшын тіліндегі ертегілер, мысалдар мен классика 6–7, 8–9, 10–11 және 12–14 жасқа бөлінген. Ең кішкентайларға ірі әріппен жазылған қысқа ертегілер, ал үлкендерге ұзағырақ әңгімелер бар. Қиын сөздердің мағынасы мәтіннің ішінде түсіндіріледі.
  >
  > Тек оқу емес, түсіну. Кітапты Bookser-ден тыңдауға немесе өзі оқуға болады. Кітаптан кейін Bookser баладан оны өз сөзімен айтып беруді сұрайды және мағынасы бойынша сұрақтар қояды.
  >
  > Ата-анаға. Есепте оқу минуттары, кітаптар, жылдамдық және бала мүдірген сөздер көрсетіледі. Ата-ана бөлімі, сыйлықтар мен сатып алу кодпен қорғалған. Өз кітабыңызды қосуға болады: беттерін суретке түсіріңіз, файл жүктеңіз немесе мәтінді қойыңыз.
  >
  > Bookser Pro жазылымы. Ай сайынғы жазылым барлық кітаптар мен мүмкіндіктерді ашады. Бағасы төлемес бұрын App Store-да көрсетіледі. Жазылым кезең аяқталғанға дейін кемінде 24 сағат бұрын Apple ID баптауларында тоқтатылмаса, автоматты түрде жаңарады. Шарттар: https://bookser-app-2026.web.app/terms. Құпиялылық саясаты: https://bookser-app-2026.web.app/privacy.
- **Keywords** (100 символов, через запятую, без пробелов после запятых, слова из названия не повторять): RU `чтение,вслух,дети,сказки,слоги,книги,казахский,школа,учимся читать,игра,награды`; EN `reading,read aloud,kids,stories,phonics,kazakh,russian,literacy,learn to read,game,rewards`; KK `оқу,дауыстап,балалар,ертегі,қазақша,кітап,мектеп,буын,ойын,сыйлық`.
- **Support URL**: `https://bookser-app-2026.web.app/support` (страница из `website/`). **Marketing URL**: `https://bookser.airl.kz`. **Privacy Policy URL** (в App Information): `https://bookser-app-2026.web.app/privacy`. Условия: в поле EULA можно оставить стандартное соглашение Apple, в описании дать ссылку `https://bookser-app-2026.web.app/terms`.
- Перед публикацией сайта проверить `website/config.json`: там `operator` и `supportEmail` (сейчас личная почта); на карточке и в политике должен быть адрес, который реально читают, например `support@airl.kz`. Опубликовать: `npm run website:deploy`.
- **Copyright**: `2026 AI Research Labs Ltd` или имя владельца аккаунта, как в соглашениях.
- **App Review Information**: контакт (имя, телефон с кодом страны, почта), демо-аккаунт и заметки из раздела 12.
- **Version Release**: Manually release this version (раздел 13).

---

## 10. Ответы App Privacy (Privacy Nutrition Labels)

Отвечаем по коду, а не по ощущениям. Анкета: App Store Connect → App Privacy → Get Started. Apple требует указывать всё, что собирают приложение и его SDK (Firebase, RevenueCat, плагины Capacitor).

**Do you collect data from this app?** Yes.

| Тип данных | Собираем? | Linked to user | Tracking | Назначение | Откуда в коде |
| --- | --- | --- | --- | --- | --- |
| Contact Info → Email Address | Да (при входе через Google или Apple; при Apple пользователь может скрыть почту, тогда приходит relay-адрес) | Да | Нет | App Functionality (вход, восстановление доступа) | Firebase Auth, `server/app.mjs` `auth/exchange` |
| Contact Info → Name | Да (имя из аккаунта Google/Apple; имя или псевдоним ребёнка вводит родитель) | Да | Нет | App Functionality | Firebase Auth, профили в `users/{uid}/profiles` |
| User Content → Audio Data | Да: голос ребёнка во время чтения и пересказа обрабатывается системным распознаванием iOS и, для казахского, речевым сервером Bookser; фрагменты обрабатываются в памяти и **не сохраняются** (`speech/index.js` ничего не пишет на диск; политика это утверждает). В анкете отмечаем как Collected, Not Linked to User, Not Tracking, App Functionality. | Нет | Нет | App Functionality | `useSpeechReader.ts`, `freedomStt.ts`, `speech/` |
| User Content → Other User Content | Да: загруженные книги и фото заданий | Да | Нет | App Functionality | `firestore.ts`, `localData.ts` |
| Usage Data → Product Interaction | Да: сессии чтения (слова, минуты, страницы), достижения, монеты | Да | Нет | App Functionality (отчёт родителю) | `sessions`, `profiles` |
| Purchases → Purchase History | Да (RevenueCat хранит статус подписки) | Да | Нет | App Functionality | `purchases.ts`, `server/subscriptions.mjs` |
| Identifiers → User ID | Да (uid семьи, он же app user id RevenueCat) | Да | Нет | App Functionality | `purchases.ts` |
| Diagnostics → Crash Data | Нет (Crashlytics не подключён) | | | | |
| Location, Contacts, Health, Financial Info, Browsing/Search History, Sensitive Info, Device ID для рекламы | Нет | | | | |

**Tracking** (связь данных с данными других компаний для рекламы): **No**. Рекламных SDK и аналитики нет (проверка: в `src/` нет `gtag`, `analytics`, `sentry`; трейт SPM исключает Facebook SDK). App Tracking Transparency не нужен.

Если позже подключится Crashlytics или аналитика, анкету обновить до отправки сборки.

---

## 11. Правила, которые касаются Bookser

### Дети: рейтинг 4+ и правило 1.3 / 5.1.4

Приложение не заявляется в категорию Kids, но аудитория детская, и проверяющие применяют те же ожидания:
- никакой сторонней рекламы и аналитики, персональные данные не уходят третьим сторонам (проверено выше);
- **родительский барьер** (`ParentGate`, 4-значный код, хранится хэшированным) стоит перед кабинетом, пейволом, удалением аккаунта и внешними ссылками (политика, условия, поддержка, управление подпиской). Это и есть «parental gate» из правила 1.3: покупка и выход из приложения недоступны ребёнку;
- имя ребёнка, возраст и ник вводит взрослый, дата рождения не спрашивается, контакт ребёнка не запрашивается (5.1.4);
- тексты книг только из общественного достояния, персонажи свои (см. `SKILL.md`, инвариант 5).

### 4.2 Минимальная функциональность («не упакованный сайт»)

Bookser не веб-вью сайта: страница лежит внутри приложения (`capacitor://localhost`, `webDir: dist`), а не грузится с сервера. Аргументы для заметок проверяющему и на случай апелляции:
- нативный доступ к микрофону и системное распознавание речи iOS в реальном времени (`NSMicrophoneUsageDescription`, `NSSpeechRecognitionUsageDescription`), подсветка слова в момент произнесения, без этого продукт не существует;
- работа без сервера: интерфейс, шрифты и иллюстрации лежат в самом приложении; генератор историй, вопросы по тексту и разбор пересказа имеют локальные варианты без облака (`storyGen.ts`, `ai.ts`); казахская речь при сбое распознаётся моделью на устройстве (`kazakhDictation.worker.js`, vosk). Полного офлайн-кэша библиотеки нет, этого не обещать;
- покупки через StoreKit (RevenueCat), Sign in with Apple, аудиосессия iOS переключается на запись при каждом использовании микрофона (`audioSession.test.mjs`);
- интерфейс спроектирован под устройство: safe area, нижние шторки, жесты, тёмная тема.

### 4.8 Сервисы входа

В приложении есть вход через Google, значит обязан быть равноценный вход, который ограничивает сбор данных именем и почтой, позволяет скрыть почту и не собирает данные для рекламы. Это Sign in with Apple. Кнопка Apple показывается первой и не меньше кнопки Google (`LandingPage.tsx`, `build-ios.mjs` включает `VITE_APPLE_SIGN_IN`). Гостевой вход остаётся: он не аккаунт, а локальная семья на сервере. Если убрать Google из iOS-сборки, требование 4.8 пропадёт, но семьи с сайта потеряют общие книги; оставляем оба.

### 3.1.1 Покупки только через Apple

Внутри приложения единственный способ оплатить это пейвол RevenueCat поверх StoreKit. В приложении нет ссылок на оплату на сайте, кнопок «оплатить картой» и упоминаний цены вне App Store: `SUBSCRIBE_URL` обнуляется при `isIOSApp` (`subscriptionOffer.ts`), карточка подписки в приложении открывает только пейвол или нативный экран управления. Монеты не продаются. Страницы политики и условий открываются за родительским кодом и не содержат кнопок оплаты. «Восстановить покупки» есть на пейволе (`PaywallPage.tsx`).

### 3.1.2 Подписки

На пейволе и в описании: название тарифа, срок, цена, что входит, автопродление, где отменить. Минимальный срок подписки 7 дней (у нас месяц). Пробный период обещаем только если его реально даёт Apple (`describeOffer`). Ссылки на политику и условия под пейволом.

### 5.1.1(v) Удаление аккаунта

Есть в кабинете и на экране подписки (`DeleteAccountCard`), за родительским кодом. Для аккаунтов Google/Apple требуется повторный вход тем же способом, затем сервер стирает семью одной транзакцией (`account/delete`: данные, сессии, запись о подписке), после чего удаляется пользователь Firebase. Подписку Apple это не отменяет, об этом сказано рядом с кнопкой, как требует Apple. Проверить перед отправкой: создать тестовую семью, подписаться в sandbox, удалить аккаунт, убедиться, что приложение вернулось на стартовый экран, а повторный вход даёт пустую библиотеку.

### 2.1 Полнота и 2.3 Точность

Сервер `bookser.airl.kz` и речевой сервер должны работать во время проверки; проверяющий читает по-английски, поэтому в демо-аккаунте должна быть английская книга. Скриншоты и описание отражают реальный интерфейс.

---

## 12. Заметки для проверяющего и демо-аккаунт

Создать заранее семью `review` через вход Apple или Google на отдельном Apple ID (или Google-аккаунт `bookser.review@…`), задать родительский код `1234`, добавить ребёнка «Alex, 8», открыть одну английскую и одну русскую книгу. Записать учётные данные в App Review Information → Sign-In Information. Пароль Apple ID для чужого входа передавать нельзя, поэтому удобнее демо через Google-аккаунт, созданный специально для проверки, или описать гостевой вход.

Шаблон Notes (на английском, заменить значения в скобках):

```
Bookser helps children aged 6–14 love reading: they read aloud in Russian, Kazakh or English.
The child reads a book aloud; the app listens through the microphone and highlights
each word as it is read. Parents see progress in a PIN-protected dashboard.

HOW TO TEST
1. Sign in: tap "Sign in with Google" and use the demo account below, or tap
   "Open the library" to start as a guest (no account needed).
   Demo Google account: <email> / <password>
2. Choose the reader "Alex" (or create one), open the book "<English title>",
   allow the microphone, and read the first sentence aloud. Words light up as you read.
3. Parent dashboard: tap the parent icon, enter the parental PIN 1234. It shows reading
   reports, rewards, the subscription card, account deletion and legal links.
   The PIN is the parental gate required before purchases and external links.
4. Subscription: Dashboard → Subscription → "Subscribe" opens the App Store sheet
   (RevenueCat over StoreKit). Products: bookser_pro_monthly (2 990 KZT / month).
   "Restore purchases" is on the paywall. There are no external payment links in the app.
5. Account deletion: Dashboard → Delete account → confirm → sign in again. The server
   erases all family data (Guideline 5.1.1(v)).

NOTES
- Sign in with Apple is offered as an equivalent to Google sign-in (Guideline 4.8).
- Audio is processed in memory for speech recognition and is not stored.
- No third-party ads or analytics. Age rating 4+.
- Backend: https://bookser.airl.kz (up 24/7 during review).
Contact: <name>, <phone with country code>, <email>
```

Если в проверяемой сборке стоит `VITE_PILOT_FREE_UNTIL`, добавить строку: «A free pilot period is active until <date>; the paywall appears after that date. Subscription can still be tested from Dashboard → Subscription».

---

## 13. Отправка и релиз

1. Версия 1.0 в App Store Connect: заполнить все поля из раздела 9, выбрать сборку из TestFlight, отметить подписки для проверки, ответить на App Privacy, заполнить Age Rating, Export Compliance (не спросит, ключ в Info.plist), Content Rights, Advertising Identifier: **No**.
2. Version Release: **Manually release this version**, чтобы релиз не вышел ночью без присмотра.
3. Add for Review → Submit. Обычно 24–48 часов. Статусы: Waiting for Review → In Review → Pending Developer Release (или Rejected с перепиской в Resolution Center; отвечать там же, не пересобирать без необходимости).
4. После одобрения: проверить, что сервер готов, пилот завершён или `VITE_PILOT_FREE_UNTIL` пересобран на нужную дату, затем **Release This Version**. В App Store приложение появляется в течение нескольких часов.
5. После релиза: App Store Connect → App Information → добавить App Store ID в Firebase (iOS app) и в RevenueCat; включить Phased Release для следующих версий; на сайте и в `website/content.mjs` поставить ссылку на App Store.

Каждое следующее обновление: поднять `CURRENT_PROJECT_VERSION` (и `MARKETING_VERSION` при смене версии), собрать, прогнать TestFlight, заполнить What's New на трёх языках, отправить.

---

## 14. Что из этого может сделать только человек с доступом

| Кто | Действие |
| --- | --- |
| Account Holder | принять License Agreement; запросить и подписать Paid Apps Agreement, банк, налоги; пригласить Admin с доступом к сертификатам; при необходимости сменить Individual → Organization |
| Admin (Азамат) | Bundle ID и capabilities; приложение в App Store Connect; товары подписки; TestFlight группы и публичная ссылка; метаданные, скриншоты, App Privacy, Age Rating; Xcode Cloud workflow; отправка на проверку и релиз |
| Владелец Firebase | iOS-приложение в проекте и `GoogleService-Info.plist`; провайдер Apple (и Services ID, ключ `.p8` для сайта); Authorized domains |
| Владелец RevenueCat | App Store app с In-App Purchase Key и Shared Secret; products, entitlement `bookser_pro`, offering `default`, опубликованный Paywall; webhook на `bookser.airl.kz`; секретный ключ на сервер |
| Владелец репозитория | подключить GitHub к Xcode Cloud; секрет `IOS_GOOGLE_SERVICE_INFO_PLIST_B64` (не коммитить `GoogleService-Info.plist`); задать `VITE_PILOT_FREE_UNTIL`, при необходимости `VITE_SUBSCRIPTION_PRICE_KZT`; обновить `website/config.json` и опубликовать сайт |
