# Bookser · материалы для App Store Connect

Версия 2.1.0, сборка 20. Название Bookser. Предлагаемая категория Education, дополнительная Books. Предполагается бесплатное приложение, без доступных покупок. Перед отправкой нужно подтвердить настройки карточки и проверить тексты на подписанной версии.

По [таблице локализаций Apple](https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations/) для Казахстана основной язык магазина — English (U.K.). Если отдельная локализация Қазақша в кабинете недоступна, используйте казахский текст на странице поддержки. В самом приложении сохранены все три языка.

## Русский

**Подзаголовок**

Читаем вслух всей семьёй

**Промотекст**

Выберите сказку, читайте по очереди и обсудите, почему герои так поступили. Bookser поможет найти нужную строчку и вернуться к трудным словам.

**Описание**

В Bookser можно читать сказки на русском, казахском и английском. У каждого читателя своя полка, закладки и история занятий.

Начните с короткой разминки. Во время чтения вслух подсветка помогает следить за текстом. Коснитесь слова, чтобы послушать, как оно звучит.

После чтения обсудите историю с Bookser. Ответьте на вопросы и перескажите события своими словами. Подсказки помогут вернуться к нужному отрывку.

Родители могут следить за прогрессом и управлять профилями. Для голосовых функций и синхронизации нужен интернет.

**Ключевые слова**

сказки,чтение,книги,пересказ,слова,языки

**Что нового**

Обновили подсветку при чтении, проверку пересказа и родительские настройки. Добавили распознавание страниц на устройстве для поддерживаемых языков.

## English (U.K.)

**Subtitle**

Read aloud together

**Promotional text**

Pick a story, take turns reading and talk about the characters. Bookser follows the words and helps you revisit the tricky parts.

**Description**

Read stories in Kazakh, Russian and English. Each reader has a bookshelf, bookmarks and a record of their progress.

Warm up with a few words. As you read aloud, the highlight helps you keep your place. Tap a word to hear it.

After reading, talk through the story with Bookser. Answer questions and retell what happened in your own words. Hints will point you back to the story.

Parents can follow progress and manage profiles. Voice features and syncing need an internet connection.

**Keywords**

reading,books,stories,fluency,retelling,vocabulary,kazakh,russian,english

**What’s New**

Smoother word highlighting, updated retelling practice and new parent controls. Scan pages on your device in supported languages.

## Қазақша

**Қысқаша атауы**

Бірге дауыстап оқиық

**Жарнамалық мәтін**

Ертегі таңдап, кезекпен оқыңыздар. Кейіпкерлердің неге олай істегенін бірге талқылаңыздар. Bookser қиын сөздерді қайталауға көмектеседі.

**Сипаттама**

Bookser қолданбасында ертегілерді қазақ, орыс және ағылшын тілдерінде оқуға болады. Әр оқырманның өз кітап сөресі бар. Қай бетке тоқтағаныңыз сақталады.

Алдымен бірнеше сөзді айтып жаттығыңыз. Дауыстап оқығанда, Bookser оқылған сөздерді белгілейді. Сөздің қалай айтылатынын тыңдау үшін оны басыңыз.

Ертегіні оқып болған соң, Bookser-мен бірге талқылаңыз. Сұрақтарға жауап беріп, оқиғаны өз сөзіңізбен айтып көріңіз. Қиналсаңыз, Bookser мәтіннің қай тұсын қайта оқуға болатынын көрсетеді.

Ата-аналар оқу барысын бақылап, профильдерді басқара алады. Дауыстық мүмкіндіктерді пайдалану және деректерді синхрондау үшін интернет қажет.

**Кілт сөздер**

ертегі,оқу,кітап,тіл,сөз,мазмұндау

**Жаңалықтар**

Оқылған сөздерді белгілеу, мазмұндаманы тексеру және ата-ана баптаулары жаңартылды. Құрылғы қолдайтын тілдерде кітап беттеріндегі мәтінді тануға болады.

## App Review notes · draft to verify on a signed device

On first launch you can skip the introduction. Select English if needed. Choose “Read as a guest” to try the reading flow without social sign-in. An adult reviews the session notice and sets or confirms a parent PIN. You can also decline and replay the introduction. Use a fictional nickname for a test profile.

Choose Books, open a story and start reading aloud. Allow microphone access for spoken reading. Read a sentence, pause, resume and finish the page. Try the questions and retelling. In the parent dashboard, use the PIN to view progress or select Delete account. Signed-in parents may need to authenticate again.

Voice features require a network connection. Bookser processes speech on its server. Text may be sent to ElevenLabs for narration. Retellings and answers are evaluated locally. Optional AI materials use fixed publisher content only. Photo text recognition uses Apple Vision where supported. Purchases are disabled in this build.

## Перед отправкой

1. Подтвердить доступность гостевого режима на устройстве. Если при проверке нужен вход для отдельных функций, предоставить Apple действующий тестовый доступ в защищённом поле App Store Connect. В пакете нет учётных данных.
2. Проверить ссылки [поддержки](https://bookser-app-2026.web.app/support) и [конфиденциальности](https://bookser-app-2026.web.app/privacy). Тексты на сайте в ходе этой работы не опубликованы. Сверить их с реальными обработчиками, хранением, удалением и данными SDK.
3. Подтвердить возрастную анкету, категорию и условия работы с детской аудиторией. Проверить родительский барьер на внешних переходах и доступ к соревнованиям. Сверить передачу текста голосовому провайдеру с разделами 1.3 и 5.1 [правил Apple](https://developer.apple.com/app-store/review/guidelines/). Полученное согласие само по себе не подтверждает соответствие Kids Category.
4. Составить [App Privacy](https://developer.apple.com/app-store/app-privacy-details/) по итоговому отчёту Xcode и работающему серверу. Проверить почту, имя, идентификатор, материалы пользователя, активность, голос, фотографии и данные сторонних SDK. Убедиться, что в сборке нет отслеживания для рекламы. Проверить права на контент, музыку и голоса, экспортную декларацию и данные правообладателя.
5. Снять экраны подписанного приложения на iPhone и iPad с вымышленными профилями. Последовательность для карточки — полка, чтение с подсветкой, вопрос по сюжету, прогресс. Сверить [допустимые размеры](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/). Ранее присланные снимки с именами и старым интерфейсом в пакет не включены. Для первой публикации поле What’s New можно пропустить.
