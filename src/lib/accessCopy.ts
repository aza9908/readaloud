import type { Language } from "./types";

// Store a problem code while an operation is pending. Resolve its wording at render
// time, including after a language change or a redirect back from a provider.
export const AUTH_ERRORS = {
  restored: {
    ru: "Не удалось открыть сохранённую сессию Bookser. Обновите страницу и попробуйте ещё раз.",
    kk: "Bookser сеансын қалпына келтіру мүмкін болмады. Бетті жаңартып, қайталап көріңіз.",
    en: "We couldn’t reopen your Bookser session. Refresh the page and try again.",
  },
  domain: {
    ru: "На этом сайте вход недоступен. Откройте bookser.airl.kz.",
    kk: "Бұл сайтта жүйеге кіру мүмкін емес. bookser.airl.kz сайтын ашыңыз.",
    en: "Sign-in is unavailable on this site. Open bookser.airl.kz.",
  },
  disabled: {
    ru: "Этот способ входа пока недоступен. Выберите другой.",
    kk: "Бұл тәсілмен кіру әзірге мүмкін емес. Басқа тәсілді таңдаңыз.",
    en: "This sign-in method is unavailable. Choose another one.",
  },
  popup: {
    ru: "Разрешите всплывающие окна для Bookser в Safari или Chrome и нажмите кнопку входа ещё раз.",
    kk: "Safari немесе Chrome браузерінде Bookser үшін қалқымалы терезелерге рұқсат беріп, кіру түймесін қайта басыңыз.",
    en: "Allow pop-ups for Bookser in Safari or Chrome and tap the sign-in button again.",
  },
  network: {
    ru: "Нет связи с сервером. Проверьте интернет и попробуйте снова.",
    kk: "Сервермен байланыс жоқ. Интернетті тексеріп, қайталап көріңіз.",
    en: "We couldn’t reach the server. Check your internet connection and try again.",
  },
  login: {
    ru: "Не удалось войти. Попробуйте ещё раз или выберите другой способ входа.",
    kk: "Кіру мүмкін болмады. Қайталап көріңіз немесе басқа тәсілді таңдаңыз.",
    en: "We couldn’t sign you in. Try again or choose another sign-in method.",
  },
  google: {
    ru: "Не удалось войти через Google. Повторите попытку в Safari или Chrome.",
    kk: "Google арқылы кіру мүмкін болмады. Safari немесе Chrome браузерінде қайталап көріңіз.",
    en: "We couldn’t sign you in with Google. Try again in Safari or Chrome.",
  },
  apple: {
    ru: "Не удалось войти через Apple. Повторите попытку в Safari.",
    kk: "Apple арқылы кіру мүмкін болмады. Safari браузерінде қайталап көріңіз.",
    en: "We couldn’t sign you in with Apple. Try again in Safari.",
  },
  appleDisabled: {
    ru: "Вход через Apple на сайте ещё не включён. Войдите через Google или откройте приложение Bookser на iPhone.",
    kk: "Сайтта Apple арқылы кіру әлі қосылмаған. Google арқылы кіріңіз немесе iPhone-дағы Bookser қолданбасын ашыңыз.",
    en: "Sign in with Apple isn’t switched on for the website yet. Sign in with Google or open the Bookser app on iPhone.",
  },
  telegram: {
    ru: "Не удалось войти через Telegram. Подтвердите вход в Telegram и попробуйте ещё раз.",
    kk: "Telegram арқылы кіру мүмкін болмады. Telegram қолданбасында кіруді растап, қайталап көріңіз.",
    en: "We couldn’t sign you in with Telegram. Confirm the sign-in in Telegram and try again.",
  },
  nativeGoogle: {
    ru: "Не удалось войти через Google. Попробуйте ещё раз или выберите другой способ входа.",
    kk: "Google арқылы кіру мүмкін болмады. Қайталап көріңіз немесе басқа тәсілді таңдаңыз.",
    en: "We couldn’t sign you in with Google. Try again or choose another sign-in method.",
  },
  nativeApple: {
    ru: "Не удалось войти через Apple. Проверьте, что на iPhone выполнен вход в Apple ID, и попробуйте ещё раз.",
    kk: "Apple арқылы кіру мүмкін болмады. iPhone телефонында Apple ID арқылы кіргеніңізді тексеріп, қайталап көріңіз.",
    en: "We couldn’t sign you in with Apple. Check that you’re signed in to your Apple ID on this iPhone and try again.",
  },
  telegramWeb: {
    ru: "Вход через Telegram доступен на сайте bookser.airl.kz.",
    kk: "Telegram арқылы bookser.airl.kz сайтында кіруге болады.",
    en: "You can sign in with Telegram on bookser.airl.kz.",
  },
  guestDisabled: {
    ru: "Гостевой вход пока недоступен. Выберите другой способ входа.",
    kk: "Қонақ ретінде кіру әзірге мүмкін емес. Басқа тәсілді таңдаңыз.",
    en: "Guest access is unavailable. Choose another sign-in method.",
  },
  guest: {
    ru: "Не удалось открыть гостевую библиотеку. Попробуйте ещё раз.",
    kk: "Қонақ кітапханасын ашу мүмкін болмады. Қайталап көріңіз.",
    en: "We couldn’t open the guest library. Try again.",
  },
  logout: {
    ru: "Не удалось завершить сессию. Попробуйте ещё раз.",
    kk: "Жүйеден шығу мүмкін болмады. Қайталап көріңіз.",
    en: "We couldn’t sign you out. Try again.",
  },
} satisfies Record<string, Record<Language, string>>;
export type AuthProblem = keyof typeof AUTH_ERRORS;

/** A provider error from Google or Apple sign-in in words a parent understands, never the raw Firebase code. */
export function providerProblem(code: string, provider: "google" | "apple"): AuthProblem | null {
  switch (code) {
    case "auth/cancelled-popup-request":
    case "auth/popup-closed-by-user":
    case "auth/user-cancelled":
    case "auth/redirect-cancelled-by-user": return null;
    case "auth/popup-blocked":
    case "auth/operation-not-supported-in-this-environment": return "popup";
    case "auth/network-request-failed": return "network";
    case "auth/unauthorized-domain": return "domain";
    // Apple not switched on in Firebase (or no Services ID / key yet): say so instead of a generic failure.
    case "auth/operation-not-allowed":
    case "auth/invalid-oauth-client-id":
    case "auth/invalid-oauth-provider":
    case "auth/configuration-not-found": return provider === "apple" ? "appleDisabled" : "disabled";
    default: return provider;
  }
}

export function authProblem(code: string, guest = false): AuthProblem | null {
  switch (code) {
    case "auth/cancelled-popup-request":
    case "auth/popup-closed-by-user": return null;
    case "auth/popup-blocked":
    case "auth/operation-not-supported-in-this-environment": return "popup";
    case "auth/network-request-failed": return "network";
    case "auth/unauthorized-domain": return "domain";
    case "auth/operation-not-allowed": return guest ? "guestDisabled" : "disabled";
    default: return guest ? "guest" : "login";
  }
}

// Only pass a known language through the transfer fragment. Never update global
// preferences from a URL or use an arbitrary parameter as a translation key.
export function transferLanguage(requested: string | null, selected: Language): Language {
  return requested === "kk" || requested === "ru" || requested === "en" ? requested : selected;
}

export const TRANSFER_COPY = {
  ru: {
    title: "Перенос гостевой библиотеки", restore: "Восстановление гостевой библиотеки",
    retry: "Повторить перенос", open: "Открыть Bookser", opening: "Открываем ваши книги и закладки…",
    unavailable: "Чтобы восстановить гостевую библиотеку, откройте перенос в том же браузере, где дети читали раньше.",
    failed: "Не удалось завершить перенос. Откройте Bookser в том же браузере, где дети читали раньше, и попробуйте ещё раз.",
    start: "Начните перенос на bookser.airl.kz.", denied: "Не удалось подтвердить перенос. Ваша библиотека сохранена. Попробуйте ещё раз.",
    move: "Книги, профили детей, закладки и родительские отчёты откроются по адресу bookser.airl.kz.",
    noSession: "В этом браузере нет прежней гостевой сессии. Откройте перенос на устройстве и в браузере, где ребёнок читал раньше.",
    confirm: "Перенести и продолжить", stay: "Продолжить здесь", back: "Вернуться в Bookser",
  },
  kk: {
    title: "Қонақ кітапханасын көшіру", restore: "Қонақ кітапханасын қалпына келтіру",
    retry: "Қайта көшіру", open: "Bookser қолданбасын ашу", opening: "Кітаптарыңыз бен бетбелгілеріңізді ашып жатырмыз…",
    unavailable: "Қонақ кітапханасын қалпына келтіру үшін көшіруді балалар бұрын кітап оқыған браузерде ашыңыз.",
    failed: "Көшіру аяқталмады. Bookser сайтын балалар бұрын кітап оқыған браузерде ашып, қайталап көріңіз.",
    start: "Көшіруді bookser.airl.kz сайтынан бастаңыз.", denied: "Көшіруді растау мүмкін болмады. Кітапханаңыз сақтаулы. Қайталап көріңіз.",
    move: "Кітаптар, балалардың профильдері, бетбелгілер мен ата-аналарға арналған есептер bookser.airl.kz сайтында ашылады.",
    noSession: "Бұл браузерде бұрынғы қонақ сеансы жоқ. Көшіруді бала бұрын кітап оқыған құрылғы мен браузерде ашыңыз.",
    confirm: "Көшіріп, жалғастыру", stay: "Осында жалғастыру", back: "Bookser қолданбасына оралу",
  },
  en: {
    title: "Move your guest library", restore: "Restore your guest library",
    retry: "Try the transfer again", open: "Open Bookser", opening: "Opening your books and bookmarks…",
    unavailable: "To restore your guest library, start the transfer in the same browser your children used to read.",
    failed: "The transfer didn’t finish. Open Bookser in the same browser your children used to read and try again.",
    start: "Start the transfer on bookser.airl.kz.", denied: "We couldn’t confirm the transfer. Your library is safe. Try again.",
    move: "Your books, children’s profiles, bookmarks and parent reports will open on bookser.airl.kz.",
    noSession: "This browser has no previous guest session. Start the transfer on the device and in the browser your child used to read.",
    confirm: "Move and continue", stay: "Continue here", back: "Back to Bookser",
  },
} satisfies Record<Language, Record<string, string>>;

export const CREDITS_COPY = {
  ru: {
    intro: "В библиотеке Bookser только тексты и рисунки, которые можно свободно использовать и перерабатывать. Это произведения в общественном достоянии, книги под открытыми лицензиями Creative Commons Attribution (CC BY) и пересказы, написанные командой Bookser.",
    notes: "Для каждой книги указаны авторы, переводчики, художники, лицензия и адрес источника. Пометка «адаптировано» значит, что в тексте исправлены опечатки и пунктуация, прямая речь оформлена без отдельных тире, страницы разбиты по возрасту. Если в книге изменён финал, фраза или картинка, это сказано в её подписи. Пересказы народных сказок написаны командой Bookser по мотивам народных сюжетов и не повторяют опубликованных обработок.",
    adapted: "адаптировано", text: "Текст", retrieved: "Получено",
  },
  kk: {
    intro: "Bookser кітапханасында еркін қолдануға және өңдеуге болатын мәтіндер мен суреттер ғана бар. Бұлар — қоғамдық игілікке айналған шығармалар, Creative Commons Attribution (CC BY) ашық лицензиясы бойынша таралатын кітаптар және Bookser командасы қайта баяндаған ертегілер.",
    notes: "Әр кітаптың авторлары, аудармашылары, суретшілері, лицензиясы және дереккөз мекенжайы көрсетілген. «Бейімделген» деген белгі мәтіндегі әріп және тыныс белгісі қателерінің түзетілгенін, төл сөздің бөлек сызықшасыз берілгенін, мәтіннің оқырман жасына қарай беттерге бөлінгенін білдіреді. Шығарманың соңы, сөйлемі немесе суреті өзгерсе, бұл туралы кітап сипаттамасында жазылған. Bookser командасы халық ертегілерін дәстүрлі сюжеттерге сүйеніп қайта баяндады. Бұрын жарияланған нұсқаларды қайталамады.",
    adapted: "бейімделген", text: "Мәтін", retrieved: "Алынған күні",
  },
  en: {
    intro: "The Bookser library contains only texts and illustrations that can be freely used and adapted. These include works in the public domain, books published under Creative Commons Attribution (CC BY) licences and retellings by the Bookser team.",
    notes: "Each entry lists the authors, translators, illustrators, licence and source address. “Adapted” means we corrected typos and punctuation, removed standalone dashes around dialogue and divided the text into pages to suit the reader’s age. Each entry notes any changes to the ending, wording or illustrations. The Bookser team retold traditional tales from their folk plots without reproducing published adaptations.",
    adapted: "adapted", text: "Text", retrieved: "Retrieved",
  },
} satisfies Record<Language, Record<string, string>>;
