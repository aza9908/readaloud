/**
 * Reader controls, menus and Shyraq's prompts follow the selected app language.
 * Pass the book language to the passage, word pronunciation, syllables and recogniser.
 */
import type { Language } from "./types";
import { coinUnitEn } from "./coins";

function ruPlural(n: number, one: string, few: string, many: string) {
  const m10 = Math.abs(n) % 10, m100 = Math.abs(n) % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}
const enPlural = (n: number, one: string, many: string) => n === 1 ? one : many;

export interface ReaderCopy {
  continue: string; read: string; device: string; preparing: string; mic: string;
  listen: string; prev: string; next: string; finish: string; unchecked: string;
  voiceDown: string; listening: string; listeningDevice: string;
  skip: string; pause: string; words: string; wordsTitle: string; sounds: string;
  soundsTitle: string; stop: string; stopTitle: string; cancel: string;
  pages: string; controls: string; menu: string; toText: string; go: string; wellDone: string;
  /** «Title» read: N words (the finish sheet). */
  finishLine: (title: string, words: number) => string;
  coins: (n: number) => string; pace: string; stars: string;
  streak: (days: number) => string;
  quizAll: string; quiz: string; practise: string; clean: string;
  share: string; review: string; result: string;
  back: string; close: string;
  /** Header. */
  reference: string; pageOf: (page: number, total: number) => string; source: string;
  typeSize: string; smaller: string; smallerTitle: string; fontSize: string; pixels: string; larger: string; largerTitle: string;
  percentRead: string; progressLabel: string; progressText: (percent: number, page: number, total: number) => string; wpm: string;
  /** Warm-up offer under the main button. */
  warmup: string; warmupWords: (n: number) => string;
  deviceSwitch: string; deviceDownload: (mb: number) => string; unsupported: string; manualStep: string;
  /** «Continue reading?» sheet. */
  resumeTitle: string; resumeBefore: string; resumeAfter: string; resumeWords: string; resumeTime: string;
  resumeContinue: string; restart: string;
  /** «Source» sheet. */
  license: string; sourceUrl: string; allSources: string; ok: string;
  licenseNames: Record<"public-domain" | "LicenseRef-Bookser-Original", string>;
  /** Saving the finished book. */
  saving: string; saveError: string; retrySave: string;
  rewardSaveError: string; bookmarkError: (button: string) => string;
  copied: string; copiedHint: string; someone: string;
  shareText: (name: string, title: string, wpm: number) => string;
  loading: string; theme: { light: string; dark: string };
  extrasError: string;
  /** A new card after a book. */
  card: { title: string; eyebrow: string; ok: string; rarity: Record<"common" | "rare" | "epic", string> };
}

export const READER_COPY: Record<Language, ReaderCopy> = {
  ru: {
    continue: "Продолжить чтение", read: "Читать вслух", device: "Читать на устройстве", preparing: "Готовим язык…", mic: "Включаем микрофон…",
    listen: "Послушать страницу", prev: "Предыдущая страница", next: "Следующая страница", finish: "Закончить книгу", unchecked: "Дальше без проверки",
    voiceDown: "Озвучка пока недоступна. Можно продолжить читать.", listening: "Слушаю", listeningDevice: "Слушаю на устройстве",
    skip: "Пропустить", pause: "Пауза", words: "Слова", wordsTitle: "Словарик трудных слов", sounds: "Звуки",
    soundsTitle: "Проверить произношение слова", stop: "Отложить", stopTitle: "Остановиться и продолжить позже", cancel: "Отмена",
    pages: "Страницы книги", controls: "Управление чтением", menu: "Меню", toText: "К тексту", go: "Дальше", wellDone: "Молодец",
    finishLine: (title, n) => `«${title}» прочитана: ${n} ${ruPlural(n, "слово", "слова", "слов")}`,
    coins: n => ruPlural(n, "монета", "монеты", "монет"), pace: "слов/мин", stars: "звёзд",
    streak: n => `${ruPlural(n, "день", "дня", "дней")} подряд`,
    quizAll: "Все ответы верные", quiz: "Вопросы", practise: "Потренируй эти слова", clean: "Ни одного трудного слова. Ты читаешь как настоящий чемпион!",
    share: "Поделиться", review: "Разбор чтения", result: "Результат чтения", back: "Назад", close: "Закрыть",
    reference: "Справочный текст", pageOf: (page, total) => `Страница ${page} из ${total}`, source: "Источник",
    typeSize: "Размер текста", smaller: "Меньше", smallerTitle: "Уменьшить текст", fontSize: "Размер шрифта", pixels: "пикселей",
    larger: "Больше", largerTitle: "Увеличить текст",
    percentRead: "прочитано", progressLabel: "Прочитано", progressText: (percent, page, total) => `${percent}%, страница ${page} из ${total}`, wpm: "сл/мин",
    warmup: "Разминка", warmupWords: n => `${n} ${ruPlural(n, "трудное слово", "трудных слова", "трудных слов")}`,
    deviceSwitch: "Курсор стоит? Читать на устройстве",
    deviceDownload: mb => `При первом запуске загрузится язык книги, около ${mb} МБ. Голос обрабатывается на устройстве.`,
    unsupported: "Это окно не даёт Bookser доступ к чтению с микрофоном. Открой книгу в Safari или Chrome с разрешённым микрофоном.",
    manualStep: "Следующее слово без проверки",
    resumeTitle: "Продолжить чтение?", resumeBefore: "Прочитано", resumeAfter: "книги", resumeWords: "слов прочитано", resumeTime: "время чтения",
    resumeContinue: "Продолжить", restart: "Начать сначала",
    license: "Лицензия", sourceUrl: "Источник", allSources: "Все источники библиотеки собраны на странице «Источники и лицензии» в кабинете родителя.", ok: "Понятно",
    licenseNames: { "public-domain": "Общественное достояние", "LicenseRef-Bookser-Original": "Текст команды Bookser" },
    saving: "Сохраняем книгу и ответы…", saveError: "Не удалось сохранить результат. Проверь соединение. Ответы можно отправить ещё раз.",
    retrySave: "Повторить сохранение", rewardSaveError: "Не удалось сохранить награду за страницу",
    bookmarkError: button => `Закладка не сохранилась. Проверь соединение и нажми «${button}» ещё раз.`,
    copied: "Скопировано", copiedHint: "Можно отправить в мессенджер", someone: "Читатель",
    shareText: (name, title, wpm) => `${name}: книга «${title}» прочитана в Bookser` + (wpm ? `, скорость ${wpm} ${ruPlural(wpm, "слово", "слова", "слов")} в минуту!` : "!"),
    extrasError: "Книга и ответы сохранены. Не удалось обновить дополнительные награды.",
    loading: "Открываем книгу…", theme: { light: "Включить светлую тему", dark: "Включить тёмную тему" },
    card: { title: "Новая карточка", eyebrow: "Новая карточка!", ok: "Здорово!", rarity: { common: "Обычная", rare: "Редкая", epic: "Эпическая" } },
  },
  kk: {
    continue: "Оқуды жалғастыру", read: "Дауыстап оқу", device: "Құрылғыда оқу", preparing: "Тіл дайындалуда…", mic: "Микрофон қосылуда…",
    listen: "Бетті тыңдау", prev: "Алдыңғы бет", next: "Келесі бет", finish: "Кітапты аяқтау", unchecked: "Тексерусіз әрі қарай",
    voiceDown: "Дыбыстау әзірге қолжетімсіз. Оқуды жалғастыра бер.", listening: "Тыңдап тұрмын", listeningDevice: "Құрылғыда тыңдап тұрмын",
    skip: "Өткізу", pause: "Үзіліс", words: "Сөздер", wordsTitle: "Қиын сөздер сөздігі", sounds: "Дыбыстар",
    soundsTitle: "Сөздің айтылуын тексеру", stop: "Кейінірек", stopTitle: "Тоқтап, кейін жалғастыру", cancel: "Болдырмау",
    pages: "Кітап беттері", controls: "Оқуды басқару", menu: "Мәзір", toText: "Мәтінге", go: "Әрі қарай", wellDone: "Жарайсың",
    finishLine: (title, n) => `«${title}» оқылды: ${n} сөз`,
    coins: () => "тиын", pace: "сөз/мин", stars: "жұлдыз",
    streak: () => "күн қатарынан",
    quizAll: "Барлық жауап дұрыс", quiz: "Сұрақтар", practise: "Осы сөздерді жаттықтыр", clean: "Бірде-бір қиын сөз жоқ. Сен нағыз чемпионсың!",
    share: "Бөлісу", review: "Оқуды талдау", result: "Оқу нәтижесі", back: "Артқа", close: "Жабу",
    reference: "Анықтамалық мәтін", pageOf: (page, total) => `${total} беттің ${page}-беті`, source: "Дереккөз",
    typeSize: "Мәтін өлшемі", smaller: "Кішірек", smallerTitle: "Мәтінді кішірейту", fontSize: "Қаріп өлшемі", pixels: "пиксель",
    larger: "Үлкенірек", largerTitle: "Мәтінді үлкейту",
    percentRead: "оқылды", progressLabel: "Оқылғаны", progressText: (percent, page, total) => `${percent}%, ${total} беттің ${page}-беті`, wpm: "сөз/мин",
    warmup: "Жаттығу", warmupWords: n => `${n} қиын сөз`,
    deviceSwitch: "Курсор тоқтап қалды ма? Құрылғыда оқу",
    deviceDownload: mb => `Алғаш іске қосқанда кітаптың тілі жүктеледі, шамамен ${mb} МБ. Дауыс құрылғының өзінде өңделеді.`,
    unsupported: "Бұл терезеде Bookser микрофонмен оқи алмайды. Кітапты микрофонға рұқсат берілген Safari немесе Chrome арқылы аш.",
    manualStep: "Келесі сөзге тексерусіз өту",
    resumeTitle: "Оқуды жалғастырамыз ба?", resumeBefore: "Кітаптың", resumeAfter: "оқылды", resumeWords: "оқылған сөз", resumeTime: "оқу уақыты",
    resumeContinue: "Жалғастыру", restart: "Басынан бастау",
    license: "Лицензия", sourceUrl: "Дереккөз", allSources: "Кітапхананың барлық дереккөздері ата-ана бөліміндегі «Дереккөздер мен лицензиялар» бетінде жиналған.", ok: "Түсінікті",
    licenseNames: { "public-domain": "Қоғамдық игілік", "LicenseRef-Bookser-Original": "Bookser командасының мәтіні" },
    saving: "Кітап пен жауаптарды сақтап жатырмыз…", saveError: "Нәтижені сақтау мүмкін болмады. Байланысты тексер. Жауаптарды қайта жіберуге болады.",
    retrySave: "Қайта сақтау", rewardSaveError: "Бет үшін тиындарды сақтау мүмкін болмады",
    bookmarkError: button => `Бетбелгі сақталмады. Байланысты тексеріп, «${button}» батырмасын қайта бас.`,
    copied: "Көшірілді", copiedHint: "Мессенджерге жіберуге болады", someone: "Оқырман",
    shareText: (name, title, wpm) => `${name}: «${title}» кітабы Bookser-де оқылды` + (wpm ? `, жылдамдығы минутына ${wpm} сөз!` : "!"),
    extrasError: "Кітап пен жауаптар сақталды. Қосымша марапаттарды жаңарту мүмкін болмады.",
    loading: "Кітап ашылып жатыр…", theme: { light: "Жарық тақырыпты қосу", dark: "Қараңғы тақырыпты қосу" },
    card: { title: "Жаңа карточка", eyebrow: "Жаңа карточка!", ok: "Керемет!", rarity: { common: "Қарапайым", rare: "Сирек", epic: "Ерекше" } },
  },
  en: {
    continue: "Continue reading", read: "Read aloud", device: "Read on this device", preparing: "Getting the language ready…", mic: "Turning on the microphone…",
    listen: "Listen to the page", prev: "Previous page", next: "Next page", finish: "Finish the book", unchecked: "Go on without checking",
    voiceDown: "The voice isn't available right now. You can keep reading.", listening: "Listening", listeningDevice: "Listening on this device",
    skip: "Skip", pause: "Pause", words: "Words", wordsTitle: "Tricky words glossary", sounds: "Sounds",
    soundsTitle: "Check how you say a word", stop: "Later", stopTitle: "Stop and continue later", cancel: "Cancel",
    pages: "Book pages", controls: "Reading controls", menu: "Menu", toText: "To text", go: "Next", wellDone: "Well done",
    finishLine: (title, n) => `“${title}” finished: ${n} ${enPlural(n, "word", "words")}`,
    coins: coinUnitEn, pace: "words/min", stars: "stars",
    streak: n => `${enPlural(n, "day", "days")} in a row`,
    quizAll: "All answers right", quiz: "Questions", practise: "Practise these words", clean: "Not one tricky word. You read like a real champion!",
    share: "Share", review: "Reading review", result: "Reading result", back: "Back", close: "Close",
    reference: "Reference text", pageOf: (page, total) => `Page ${page} of ${total}`, source: "Source",
    typeSize: "Text size", smaller: "Smaller", smallerTitle: "Make the text smaller", fontSize: "Font size", pixels: "pixels",
    larger: "Bigger", largerTitle: "Make the text bigger",
    percentRead: "read", progressLabel: "Read so far", progressText: (percent, page, total) => `${percent}%, page ${page} of ${total}`, wpm: "wpm",
    warmup: "Warm-up", warmupWords: n => `${n} tricky ${enPlural(n, "word", "words")}`,
    deviceSwitch: "Cursor stuck? Read on this device",
    deviceDownload: mb => `The first time, the book's language downloads, about ${mb} MB. Your voice stays on this device.`,
    unsupported: "This window doesn't let Bookser read with the microphone. Open the book in Safari or Chrome and allow the microphone.",
    manualStep: "Next word without checking",
    resumeTitle: "Continue reading?", resumeBefore: "You have read", resumeAfter: "of the book", resumeWords: "words read", resumeTime: "reading time",
    resumeContinue: "Continue", restart: "Start over",
    license: "Licence", sourceUrl: "Source", allSources: "All library sources are listed on the “Sources and licences” page in the parent area.", ok: "Got it",
    licenseNames: { "public-domain": "Public domain", "LicenseRef-Bookser-Original": "Text by the Bookser team" },
    saving: "Saving the book and your answers…", saveError: "The result wasn't saved. Check the connection. You can send the answers again.",
    retrySave: "Try saving again", rewardSaveError: "The coins for this page weren't saved",
    bookmarkError: button => `The bookmark wasn't saved. Check the connection and tap “${button}” again.`,
    copied: "Copied", copiedHint: "You can send it in a messenger", someone: "A reader",
    shareText: (name, title, wpm) => `${name} finished “${title}” in Bookser` + (wpm ? ` at ${wpm} words a minute!` : "!"),
    extrasError: "The book and your answers are saved. The extra awards didn't update.",
    loading: "Opening the book…", theme: { light: "Switch to the light theme", dark: "Switch to the dark theme" },
    card: { title: "New card", eyebrow: "New card!", ok: "Great!", rarity: { common: "Common", rare: "Rare", epic: "Epic" } },
  },
};

/** Before a book has opened (no book language yet): the app's own language. */
export const LOAD_COPY: Record<Language, { title: string; link: string; missing: string; network: string; retry: string; readers: string; transfer: string; loading: string }> = {
  ru: { title: "Не удалось открыть книгу", link: "В ссылке не указан читатель или книга.", missing: "Эта книга или профиль не найдены в открытой семье.",
    network: "Не удалось открыть книгу. Проверьте соединение и убедитесь, что выбран её читатель.", retry: "Попробовать снова",
    readers: "Выбрать читателя", transfer: "Перенести прежний гостевой профиль", loading: "Открываем книгу…" },
  kk: { title: "Кітапты ашу мүмкін болмады", link: "Сілтемеде оқырман немесе кітап көрсетілмеген.", missing: "Бұл кітап немесе профиль ашық отбасынан табылмады.",
    network: "Кітапты ашу мүмкін болмады. Байланысты тексеріп, кітаптың оқырманы таңдалғанына көз жеткізіңіз.", retry: "Қайталап көру",
    readers: "Оқырманды таңдау", transfer: "Бұрынғы қонақ профилін көшіру", loading: "Кітап ашылып жатыр…" },
  en: { title: "The book didn't open", link: "The link has no reader or book.", missing: "This book or profile isn't in the open family.",
    network: "The book didn't open. Check the connection and make sure its reader is chosen.", retry: "Try again",
    readers: "Choose a reader", transfer: "Move an earlier guest profile", loading: "Opening the book…" },
};

/** Shyraq's panel next to the page (ReadingGuide). */
export const GUIDE_PANEL_COPY: Record<Language, {
  ready: string; active: string; complete: string; retryWord: string; sounds: string; stop: string; pronounce: string; title: string;
  streak: string; listening: string; speaking: string; sleeping: string;
}> = {
  ru: { ready: "Начни с выделенного слова.", active: "Читай в своём темпе.", complete: "Ты дошёл до конца страницы.",
    retryWord: "Вернуться к слову", sounds: "Послушать слово", stop: "Остановить озвучку", pronounce: "Вот как звучит", title: "Bookser",
    streak: "серия", listening: "слушаю…", speaking: "говорю…", sleeping: "задремал… нажми «Читать вслух»" },
  kk: { ready: "Белгіленген сөзден баста.", active: "Өз қарқыныңмен оқы.", complete: "Беттің соңына жеттің.",
    retryWord: "Осы сөзге орал", sounds: "Сөзді тыңдау", stop: "Дыбысты тоқтату", pronounce: "Тыңдап көр", title: "Bookser",
    streak: "қатар", listening: "тыңдап тұрмын…", speaking: "айтып тұрмын…", sleeping: "қалғып кеттім… «Дауыстап оқу» бас" },
  en: { ready: "Start with the highlighted word.", active: "Read at your own pace.", complete: "You reached the end of the page.",
    retryWord: "Go back to", sounds: "Hear the word", stop: "Stop audio", pronounce: "Listen to", title: "Bookser",
    streak: "streak", listening: "listening…", speaking: "talking…", sleeping: "dozing… tap Read aloud" },
};

/** The coins panel (PageRewards). */
export const PAGE_REWARDS_COPY: Record<Language, {
  title: string; done: string; end: string; saving: string; count: string; earned: string; tip: string; streak: string; stars: string; best: string;
}> = {
  ru: { title: "Монеты за страницу", done: "Страница прочитана!", end: "Страница закончена", saving: "Собираем монеты…", count: "Слова на странице", earned: "В копилке", tip: "Монеты за верно прочитанные слова", streak: "Слов подряд без ошибки", stars: "Звёзды за страницу", best: "Лучшая серия" },
  kk: { title: "Беттегі тиындар", done: "Бетті оқып шықтың!", end: "Бет аяқталды", saving: "Тиындар жиналып жатыр…", count: "Беттегі сөздер", earned: "Қоржынға түсті", tip: "Дұрыс оқылған сөздер үшін тиын", streak: "Қатесіз қатарынан оқылған сөздер", stars: "Беттің жұлдыздары", best: "Ең ұзын қатар" },
  en: { title: "Page coins", done: "Page read!", end: "Page finished", saving: "Collecting coins…", count: "Words on this page", earned: "Added to your wallet", tip: "Earn coins for words you read correctly", streak: "Words in a row without a mistake", stars: "Page stars", best: "Best streak" },
};

/** The hint under the page (KaraokeText). */
export const WORD_HELP_COPY: Record<Language, { tap: string; hover: string }> = {
  ru: { tap: "Нажми на слово, чтобы услышать его и узнать смысл", hover: "Наведи мышь, чтобы услышать слово. Нажми, чтобы узнать смысл." },
  kk: { tap: "Сөзді басып, айтылуын тыңда және мағынасын біл", hover: "Сөзді тыңдау үшін үстіне меңзерді апар. Мағынасын білу үшін бас." },
  en: { tap: "Tap a word to hear it and see what it means", hover: "Hover to hear a word. Click to see what it means." },
};

/** The one-word pronunciation sheet («Sounds»). */
export const PRONUNCIATION_COPY: Record<Language, {
  title: string; heading: string; listen: string; matched: string; focus: (sound: string) => string; again: string; unclear: string;
  idle: string; continue: string; stop: string; checking: string; mic: string; say: string;
}> = {
  ru: { title: "Произношение", heading: "Произнеси одно слово", listen: "Послушать слово", matched: "Звуки похожи на образец.",
    focus: sound => `Попробуй ещё раз. Обрати внимание на звук /${sound}/.`, again: "Попробуй ещё раз произнести слово целиком.",
    unclear: "Запись не удалось уверенно оценить. Можно повторить.", idle: "Нажми на микрофон и произнеси слово. Запись длится до четырёх секунд.",
    continue: "Продолжить чтение", stop: "Закончить запись", checking: "Слушаем звуки…", mic: "Включаем микрофон…", say: "Произнести слово" },
  kk: { title: "Айтылуы", heading: "Бір сөзді айтып көр", listen: "Сөзді тыңдау", matched: "Дыбыстар үлгіге ұқсас.",
    focus: sound => `Тағы бір рет байқап көр. /${sound}/ дыбысына назар аудар.`, again: "Сөзді тұтасымен тағы бір рет айтып көр.",
    unclear: "Жазбаны сенімді бағалау мүмкін болмады. Қайталауға болады.", idle: "Микрофонды басып, сөзді айт. Жазба төрт секундқа дейін созылады.",
    continue: "Оқуды жалғастыру", stop: "Жазбаны аяқтау", checking: "Дыбыстарды тыңдап жатырмын…", mic: "Микрофон қосылуда…", say: "Сөзді айту" },
  en: { title: "Pronunciation", heading: "Say one word", listen: "Hear the word", matched: "The sounds match the example.",
    focus: sound => `Try once more. Listen for the /${sound}/ sound.`, again: "Try saying the whole word once more.",
    unclear: "The recording was hard to check. You can try again.", idle: "Tap the microphone and say the word. The recording lasts up to four seconds.",
    continue: "Continue reading", stop: "Stop recording", checking: "Listening to the sounds…", mic: "Turning on the microphone…", say: "Say the word" },
};

/** Why a recording of a word gave no result (useRecordedPhrase problems), in the reader's language. */
export const RECORDING_COPY: Record<Language, Record<"record" | "microphone" | "word" | "budget" | "busy" | "session" | "recognize", string>> = {
  ru: { record: "Не удалось записать фразу. Попробуй ещё раз.", microphone: "Разреши доступ к микрофону, чтобы записать фразу.",
    word: "Выбери слово с буквами.", budget: "Время для записи фраз в этом месяце закончилось.",
    busy: "Распознавание занято. Попробуй через несколько секунд.", session: "Обнови страницу, чтобы продолжить чтение.",
    recognize: "Не удалось распознать фразу. Можно попробовать ещё раз." },
  kk: { record: "Фразаны жазу мүмкін болмады. Тағы бір рет байқап көр.", microphone: "Фразаны жазу үшін микрофонға рұқсат бер.",
    word: "Әріптері бар сөзді таңда.", budget: "Осы айға берілген фраза жазу уақыты таусылды.",
    busy: "Тану қызметі бос емес. Бірнеше секундтан кейін байқап көр.", session: "Оқуды жалғастыру үшін бетті жаңарт.",
    recognize: "Фразаны тану мүмкін болмады. Қайталап көруге болады." },
  en: { record: "The phrase wasn't recorded. Try again.", microphone: "Allow the microphone so the phrase can be recorded.",
    word: "Choose a word with letters.", budget: "This month's time for recording phrases has run out.",
    busy: "Listening is busy. Try again in a few seconds.", session: "Reload the page to go on reading.",
    recognize: "The phrase wasn't recognised. You can try again." },
};

/** The guide settings sheet controls language across the app. */
export const GUIDE_SETTINGS_COPY: Record<Language, {
  short: string; settings: string; title: string; language: string; spoken: string; effects: string; warmup: string; fastHighlight: string; dark: string; close: string;
}> = {
  ru: { short: "Ещё", settings: "Настройки", title: "Настройки помощника", language: "Язык приложения", spoken: "Голосовые подсказки при чтении", effects: "Звуковые эффекты", warmup: "Разминка с трудными словами перед книгой", fastHighlight: "Быстрая подсветка (бета)", dark: "Тёмная тема", close: "Закрыть" },
  kk: { short: "Тағы", settings: "Баптаулар", title: "Көмекші баптаулары", language: "Қолданба тілі", spoken: "Оқу кезіндегі дауыстық кеңестер", effects: "Дыбыстық әсерлер", warmup: "Кітап алдында қиын сөздермен жаттығу", fastHighlight: "Жылдам белгілеу (бета)", dark: "Қараңғы тақырып", close: "Жабу" },
  en: { short: "More", settings: "Settings", title: "Reading buddy settings", language: "App language", spoken: "Voice hints while reading", effects: "Sound effects", warmup: "Tricky-word warm-up before a book", fastHighlight: "Fast highlighting (beta)", dark: "Dark theme", close: "Close" },
};

/**
 * The speech engine (useSpeechReader, owned by the reading-engine work) reports its hints and errors
 * in Russian. For Kazakh and English interfaces, known messages are
 * translated, anything else becomes a general line, so no Russian is left on a non-Russian reader.
 */
const ENGINE_MESSAGES: Record<string, Record<"kk" | "en", string>> = {
  "Разреши Bookser использовать микрофон в настройках браузера.": {
    kk: "Браузер баптауларында Bookser-ге микрофонды қолдануға рұқсат бер.", en: "Allow Bookser to use the microphone in the browser settings." },
  "Микрофон недоступен. Проверь подключение и заверши звонок, если он идёт.": {
    kk: "Микрофон қолжетімсіз. Қосылғанын тексер, қоңырау болып жатса, аяқта.", en: "The microphone isn't available. Check that it's connected and end any call." },
  "Служба распознавания браузера недоступна.": {
    kk: "Браузердің сөйлеуді тану қызметі қолжетімсіз.", en: "The browser's speech recognition isn't available." },
  "Служба распознавания остановилась.": { kk: "Сөйлеуді тану қызметі тоқтап қалды.", en: "Speech recognition stopped." },
  "Браузер не подтвердил услышанные слова.": { kk: "Браузер естіген сөздерін растамады.", en: "The browser didn't confirm the words it heard." },
  "Служба браузера перестала передавать слова.": { kk: "Браузер сөздерді жіберуді тоқтатты.", en: "The browser stopped sending words." },
  "Пока не слышно голоса. Проверь, что микрофон подключён и выбран, и говори чуть громче.": {
    kk: "Әзірге дауыс естілмейді. Микрофонның қосылып, таңдалғанын тексер де, сәл қаттырақ сөйле.",
    en: "I can't hear a voice yet. Check that the microphone is connected and chosen, and speak a little louder." },
  "Голос слышен. Попробуй ещё раз прочитать выделенное слово.": {
    kk: "Даусың естіліп тұр. Белгіленген сөзді тағы бір рет оқып көр.", en: "I can hear you. Try reading the highlighted word again." },
  "Пока не слышно слов. Проверь, какой микрофон выбран.": {
    kk: "Әзірге сөздер естілмейді. Қай микрофон таңдалғанын тексер.", en: "No words yet. Check which microphone is chosen." },
  "В этом браузере недоступен микрофон для чтения на устройстве.": {
    kk: "Бұл браузерде құрылғыда оқуға арналған микрофон жоқ.", en: "This browser has no microphone for reading on this device." },
  "Время распознавания на этот месяц закончилось.": {
    kk: "Осы айға берілген тану уақыты таусылды.", en: "This month's listening time has run out." },
  "Микрофон включён, но звук не поступает. Проверь выбранный вход.": {
    kk: "Микрофон қосулы, бірақ дыбыс келмей тұр. Таңдалған кірісті тексер.", en: "The microphone is on, but no sound is coming in. Check the chosen input." },
  "Микрофон готов. Нажми «Продолжить чтение», чтобы включить звук.": {
    kk: "Микрофон дайын. Дыбысты қосу үшін «Оқуды жалғастыру» батырмасын бас.", en: "The microphone is ready. Tap “Continue reading” to turn on the sound." },
  "Микрофон недоступен. Проверь подключение и продолжи чтение.": {
    kk: "Микрофон қолжетімсіз. Қосылғанын тексеріп, оқуды жалғастыр.", en: "The microphone isn't available. Check that it's connected and go on reading." },
  "Микрофон отключился. Подключи его и продолжи чтение.": {
    kk: "Микрофон ажырап қалды. Оны қосып, оқуды жалғастыр.", en: "The microphone was disconnected. Plug it in and go on reading." },
  "Микрофон открыт, но звук с него не поступает. Проверь выбранный вход и повтори попытку.": {
    kk: "Микрофон ашық, бірақ одан дыбыс келмей тұр. Таңдалған кірісті тексеріп, қайталап көр.", en: "The microphone is open, but no sound is coming from it. Check the chosen input and try again." },
  "Не удалось включить микрофон. Попробуй ещё раз.": {
    kk: "Микрофон қосылмады. Тағы бір рет байқап көр.", en: "The microphone didn't turn on. Try again." },
  "Не удалось включить микрофон. Проверь его в настройках браузера и попробуй ещё раз.": {
    kk: "Микрофон қосылмады. Оны браузер баптауларынан тексеріп, қайталап көр.", en: "The microphone didn't turn on. Check it in the browser settings and try again." },
  "Не удалось загрузить язык. Проверь соединение и запусти чтение на устройстве ещё раз.": {
    kk: "Тіл жүктелмеді. Байланысты тексеріп, құрылғыда оқуды қайта бастап көр.", en: "The language didn't download. Check the connection and start reading on this device again." },
  "Не удалось запустить чтение на устройстве.": {
    kk: "Құрылғыда оқуды бастау мүмкін болмады.", en: "Reading on this device didn't start." },
  "Не удалось открыть звук. Попробуй снова.": {
    kk: "Дыбыс ашылмады. Қайталап көр.", en: "The sound didn't open. Try again." },
  "Не удалось получить звук с микрофона. Попробуй ещё раз.": {
    kk: "Микрофоннан дыбыс алынбады. Тағы бір рет байқап көр.", en: "No sound came from the microphone. Try again." },
  "Обнови страницу, чтобы продолжить чтение.": {
    kk: "Оқуды жалғастыру үшін бетті жаңарт.", en: "Reload the page to go on reading." },
  "Разреши доступ к микрофону для Bookser в настройках браузера и запусти чтение снова.": {
    kk: "Браузер баптауларында Bookser-ге микрофонды қолдануға рұқсат беріп, оқуды қайта баста.", en: "Allow Bookser to use the microphone in the browser settings and start reading again." },
  "Разреши доступ к микрофону для Bookser в настройках браузера.": {
    kk: "Браузер баптауларында Bookser-ге микрофонды қолдануға рұқсат бер.", en: "Allow Bookser to use the microphone in the browser settings." },
  "Распознавание прервалось. Попробуй ещё раз.": {
    kk: "Тану үзіліп қалды. Тағы бір рет байқап көр.", en: "Listening stopped. Try again." },
  "Распознавание прервалось. Проверь связь и продолжи с выделенного слова.": {
    kk: "Тану үзіліп қалды. Байланысты тексеріп, белгіленген сөзден жалғастыр.", en: "Listening stopped. Check the connection and go on from the highlighted word." },
  "Связь замедлилась. Продолжи с выделенного слова.": {
    kk: "Байланыс баяулады. Белгіленген сөзден жалғастыр.", en: "The connection slowed down. Go on from the highlighted word." },
  "Связь пропала. Подожди, пока интернет вернётся.": {
    kk: "Байланыс үзілді. Интернет қайта қосылғанша күте тұр.", en: "You're offline. Wait for the connection to return." },
  "Связь медленная. Проверяю прочитанные слова.": {
    kk: "Байланыс баяу. Оқыған сөздеріңді тексеріп жатырмын.", en: "The connection is slow. I'm checking the words you read." },
  "Чтение на устройстве прервалось. Запусти его ещё раз.": {
    kk: "Құрылғыда оқу үзіліп қалды. Оны қайта баста.", en: "Reading on this device stopped. Start it again." },
  "Распознавание речи недоступно в этом браузере.": {
    kk: "Бұл браузерде сөйлеуді тану жоқ.", en: "Speech recognition isn't available in this browser." },
  "Служба браузера не запустилась.": { kk: "Браузер қызметі іске қосылмады.", en: "The browser service didn't start." },
  "Не удалось запустить службу распознавания браузера.": {
    kk: "Браузердің сөйлеуді тану қызметін іске қосу мүмкін болмады.", en: "The browser's speech recognition didn't start." },
  "Служба браузера не передала речь.": { kk: "Браузер қызметі сөйлеуді жібермеді.", en: "The browser service didn't pass on the speech." },
  "Служба браузера не передала слова.": { kk: "Браузер қызметі сөздерді жібермеді.", en: "The browser service didn't pass on the words." },
  "Не удалось распознать слова на странице.": { kk: "Беттегі сөздерді тану мүмкін болмады.", en: "The words on the page weren't recognised." },
  "Язык готов. Нажми кнопку микрофона ещё раз.": {
    kk: "Тіл дайын. Микрофон батырмасын тағы бір рет бас.", en: "The language is ready. Tap the microphone button again." },
};
const ENGINE_GENERAL: Record<"kk" | "en", string> = {
  kk: "Микрофонмен оқу тоқтады. Қайталау үшін «Дауыстап оқу» батырмасын бас.",
  en: "Reading with the microphone stopped. Tap “Read aloud” to try again.",
};

export function engineText(language: Language, text: string | null | undefined): string | null {
  if (!text) return null;
  if (language === "ru" || !/[А-Яа-яЁё]/u.test(text)) return text;
  const known = ENGINE_MESSAGES[text.trim()];
  if (known) return known[language];
  const retry = /^(?:Слово не удалось разобрать\.|Слышу «(.*)»\.) Повтори «(.*)»\.$/u.exec(text.trim());
  if (retry) {
    const [, heard, target] = retry;
    if (language === "en") return (heard ? `I heard “${heard}”. ` : "I couldn't make out that word. ") + `Say “${target}” again.`;
    return (heard ? `«${heard}» деп естідім. ` : "Сөзді анықтай алмадым. ") + `«${target}» сөзін қайтала.`;
  }
  return ENGINE_GENERAL[language];
}

/** A retry already has a guide button. A network interruption still needs a visible explanation. */
export function liveReadingNotice(language: Language, reader: {
  isListening: boolean; issue: object | null; connectionHint: string | null; listeningHint: string | null;
}): string | null {
  if (!reader.isListening) return null;
  return engineText(language, reader.connectionHint ?? (reader.issue ? null : reader.listeningHint));
}

/** Every table above, for the completeness test. */
export const READER_TABLES = {
  READER_COPY, LOAD_COPY, RECORDING_COPY, GUIDE_PANEL_COPY, PAGE_REWARDS_COPY, WORD_HELP_COPY, PRONUNCIATION_COPY, GUIDE_SETTINGS_COPY,
};
export const ENGINE_TRANSLATIONS = { messages: ENGINE_MESSAGES, general: ENGINE_GENERAL };
