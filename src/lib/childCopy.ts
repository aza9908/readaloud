/**
 * Words on the child's home, progress and heroes screens in Russian, Kazakh and English.
 * Russian lines addressed to the child avoid past-tense «ты» verbs: the reader's gender is unknown.
 */
import type { Language } from "./types";
import { coinUnitEn } from "./coins";
import type { BadgeProgress } from "./childHome";

export const BADGE_COPY: Record<string, Record<Language, { title: string; goal: string }>> = {
  word_wizard: { ru: { title: "Маленький читатель", goal: "Прочитать 15 слов" }, kk: { title: "Кішкентай оқырман", goal: "15 сөз оқу" }, en: { title: "Little reader", goal: "Read 15 words" } },
  century_reader: { ru: { title: "Сто слов!", goal: "Прочитать 100 слов" }, kk: { title: "Жүз сөз!", goal: "100 сөз оқу" }, en: { title: "A hundred words!", goal: "Read 100 words" } },
  bookworm: { ru: { title: "Книжный червь", goal: "Прочитать 300 слов" }, kk: { title: "Кітап құрты", goal: "300 сөз оқу" }, en: { title: "Bookworm", goal: "Read 300 words" } },
  first_story: { ru: { title: "Первая сказка!", goal: "Дочитать первую книгу" }, kk: { title: "Алғашқы ертегі!", goal: "Алғашқы кітапты оқып шығу" }, en: { title: "First story!", goal: "Finish your first book" } },
  story_collector: { ru: { title: "Коллекционер сказок", goal: "Дочитать 3 книги" }, kk: { title: "Ертегі жинаушы", goal: "3 кітапты оқып шығу" }, en: { title: "Story collector", goal: "Finish 3 books" } },
  book_lover: { ru: { title: "Книгоман", goal: "Дочитать 5 книг" }, kk: { title: "Кітапқұмар", goal: "5 кітапты оқып шығу" }, en: { title: "Book lover", goal: "Finish 5 books" } },
  reading_star: { ru: { title: "Звезда чтения", goal: "Читать 3 минуты подряд" }, kk: { title: "Оқу жұлдызы", goal: "3 минут қатарынан оқу" }, en: { title: "Reading star", goal: "Read for 3 minutes in a row" } },
  real_reader: { ru: { title: "Настоящий читатель", goal: "Читать 10 минут всего" }, kk: { title: "Нағыз оқырман", goal: "Барлығы 10 минут оқу" }, en: { title: "Real reader", goal: "Read for 10 minutes in all" } },
};
export const BADGE_ICON: Record<string, string> = {
  word_wizard: "star", century_reader: "cup", bookworm: "bookworm", first_story: "book",
  story_collector: "satchel", book_lover: "crown", reading_star: "alarm", real_reader: "gem",
};

const ruPlural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many;
};
export function unitCount(language: Language, unit: BadgeProgress["unit"], n: number): string {
  if (language === "kk") return `${n} ${unit === "words" ? "сөз" : unit === "books" ? "кітап" : "мин"}`;
  if (language === "en") return `${n} ${unit === "words" ? (n === 1 ? "word" : "words") : unit === "books" ? (n === 1 ? "book" : "books") : "min"}`;
  return `${n} ${unit === "words" ? ruPlural(n, "слово", "слова", "слов") : unit === "books" ? ruPlural(n, "книга", "книги", "книг") : "мин"}`;
}
export const dayCount = (language: Language, n: number) => language === "ru"
  ? `${n} ${ruPlural(n, "день", "дня", "дней")}` : language === "kk" ? `${n} күн` : `${n} ${n === 1 ? "day" : "days"}`;

export const WEEKDAYS: Record<Language, string[]> = {
  ru: ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"],
  kk: ["Жс", "Дс", "Сс", "Ср", "Бс", "Жм", "Сн"],
  en: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
};

export const HOME = {
  ru: {
    hello: (name: string) => `Привет, ${name}!`,
    goalLeft: (min: number) => `Почитаем сегодня ещё ${min} мин?`, goalDone: "Цель на сегодня выполнена. Ты молодец!",
    firstDay: "Открой первую книгу, я буду рядом.",
    today: "Сегодня", goal: (done: number, goal: number) => `${done} из ${goal} мин`, goalLabel: "Цель дня",
    streak: "Огонёк серии", streakNone: "Почитай сегодня, и огонёк загорится", streakDays: (d: string) => `${d} подряд`,
    continue: "Продолжить", start: "Начать", continueKicker: "Читаем сейчас", startKicker: "Следующая книга", mission: "Миссия 1",
    read: (p: number) => `прочитано ${p}%`,
    path: "Мой путь", pathHint: "Каждая книга на тропинке — шаг вперёд.",
    done: "прочитана", current: "читаем", next: "следующая",
    emptyTitle: "Тропинка пока пустая", emptyText: "Загляни в «Книги» и выбери сказку.", toBooks: "К книгам",
    nextBadge: "Ближе всего награда", toProgress: "Все награды",
    coins: "Монет",
  },
  kk: {
    hello: (name: string) => `Сәлем, ${name}!`,
    goalLeft: (min: number) => `Бүгін тағы ${min} минут оқимыз ба?`, goalDone: "Бүгінгі мақсат орындалды. Жарайсың!",
    firstDay: "Алғашқы кітапты аш, мен қасыңдамын.",
    today: "Бүгін", goal: (done: number, goal: number) => `${goal} минуттың ${done}`, goalLabel: "Күн мақсаты",
    streak: "Сериялы от", streakNone: "Бүгін оқысаң, от жанады", streakDays: (d: string) => `қатарынан ${d}`,
    continue: "Жалғастыру", start: "Бастау", continueKicker: "Қазір оқып жатырмыз", startKicker: "Келесі кітап", mission: "1-миссия",
    read: (p: number) => `${p}% оқылды`,
    path: "Менің жолым", pathHint: "Соқпақтағы әр кітап алға бір қадам.",
    done: "оқылды", current: "оқып жатырмыз", next: "келесі",
    emptyTitle: "Соқпақ әзірге бос", emptyText: "«Кітаптар» бөліміне кіріп, ертегі таңда.", toBooks: "Кітаптарға",
    nextBadge: "Ең жақын марапат", toProgress: "Барлық марапаттар",
    coins: "Тиын",
  },
  en: {
    hello: (name: string) => `Hi, ${name}!`,
    goalLeft: (min: number) => `Shall we read ${min} more min today?`, goalDone: "Today's goal is done. Well read!",
    firstDay: "Open your first book, I'll be right here.",
    today: "Today", goal: (done: number, goal: number) => `${done} of ${goal} min`, goalLabel: "Daily goal",
    streak: "Streak flame", streakNone: "Read today and the flame lights up", streakDays: (d: string) => `${d} in a row`,
    continue: "Continue", start: "Start", continueKicker: "Reading now", startKicker: "Next book", mission: "Mission 1",
    read: (p: number) => `${p}% read`,
    path: "My path", pathHint: "Every book on the trail is a step forward.",
    done: "finished", current: "reading", next: "next",
    emptyTitle: "The trail is empty for now", emptyText: "Look in Books and pick a story.", toBooks: "To the books",
    nextBadge: "Closest badge", toProgress: "All badges",
    coins: "Coins",
  },
};

export const PROGRESS = {
  ru: {
    title: "Мои успехи", lead: "Каждая страница приближает новую награду.",
    words: "Слов прочитано", books: "Книг дочитано", minutes: "Минут чтения", coins: "Монет",
    week: "Моя неделя", weekRead: (n: number) => n === 0 ? "На этой неделе ещё не читали. Начнём?" : `Читали ${n} ${ruPlural(n, "день", "дня", "дней")} из 7. Так держать!`,
    badges: "Награды", earned: "Получена", of: (a: string, b: string) => `${a} из ${b}`,
    read: "прочитано", missed: "не читали", today: "сегодня",
  },
  kk: {
    title: "Менің жетістіктерім", lead: "Әр бет жаңа марапатқа жақындатады.",
    words: "Оқылған сөз", books: "Оқылған кітап", minutes: "Оқу минуты", coins: "Тиын",
    week: "Менің аптам", weekRead: (n: number) => n === 0 ? "Бұл аптада әлі оқымадық. Бастаймыз ба?" : `7 күннің ${n} күні оқыдық. Жарайсың!`,
    badges: "Марапаттар", earned: "Алынды", of: (a: string, b: string) => `${b} ішінен ${a}`,
    read: "оқылды", missed: "оқылмады", today: "бүгін",
  },
  en: {
    title: "My progress", lead: "Every page brings a new badge closer.",
    words: "Words read", books: "Books finished", minutes: "Minutes read", coins: "Coins",
    week: "My week", weekRead: (n: number) => n === 0 ? "No reading this week yet. Shall we start?" : `Read on ${n} of 7 days. Keep it up!`,
    badges: "Badges", earned: "Earned", of: (a: string, b: string) => `${a} of ${b}`,
    read: "read", missed: "no reading", today: "today",
  },
};

export const HEROES = {
  ru: { title: "Мои герои", lead: "Монеты за чтение открывают новых друзей.", more: "Ещё награды",
    wishes: "Хотелки", wishesText: "Настоящие призы от родителей", cards: "Карточки", cardsText: "Коллекция из книг",
    rating: "Рейтинг", ratingText: "Кто собрал больше монет" },
  kk: { title: "Менің кейіпкерлерім", lead: "Оқуға берілген тиындар жаңа достарды ашады.", more: "Басқа марапаттар",
    wishes: "Тілектер", wishesText: "Ата-анадан нағыз сыйлықтар", cards: "Карталар", cardsText: "Кітаптардан жинақ",
    rating: "Рейтинг", ratingText: "Кім көп тиын жинады?" },
  en: { title: "My heroes", lead: "Coins from reading unlock new friends.", more: "More rewards",
    wishes: "Wish list", wishesText: "Real prizes from your parents", cards: "Cards", cardsText: "A collection from your books",
    rating: "Leaderboard", ratingText: "Readers with the most coins" },
};

export const REWARD = {
  ru: { book: "Книга прочитана!", bookText: "Bookser гордится тобой. Монеты уже в кошельке.", badge: "Новая награда!",
    coins: "Монеты за чтение!", coinsText: "Потрать их на героя или копи на большую награду.", hero: "Новый герой открыт!", heroText: "Он уже с тобой." },
  kk: { book: "Кітап оқылды!", bookText: "Bookser сені мақтан тұтады. Тиындар әмиянда.", badge: "Жаңа марапат!",
    coins: "Оқуға берілген тиындар!", coinsText: "Оларды кейіпкерге жұмса немесе үлкен сыйлыққа жина.", hero: "Жаңа кейіпкер ашылды!", heroText: "Ол енді сенімен бірге." },
  en: { book: "Book finished!", bookText: "Bookser is proud of you. The coins are in your wallet.", badge: "New badge!",
    coins: "Coins for reading!", coinsText: "Spend them on a hero or save up for a big reward.", hero: "New hero unlocked!", heroText: "They're with you now." },
};

/** The language picker on the shelf also changes the navigation. */
export const CHILD_NAV = {
  ru: {
    sections: "Разделы", home: "К костру", readers: "Читатели", loading: "Загрузка", unavailable: "Не удалось открыть профиль.", back: "К читателям",
    choose: "Что будем читать?", library: "Библиотека читателя", shelf: "Книжная полка", books: "К полке", activities: "Занятия", rewards: "Занятия и награды",
    progress: "Награды", languages: "Книги по языкам", empty: "Пока нет наград. Начни читать!", finished: "Прочитано", close: "Закрыть", ranking: "Рейтинг", wishlist: "Хотелки", heroes: "Герои", cards: "Карточки", report: "Отчёт для родителя",
    language: "Язык книг", topics: "Темы книг", pick: "Подобрать книгу", add: "Добавить свою книгу", manage: "Свои книги · Управление",
  },
  kk: {
    sections: "Бөлімдер", home: "Отқа оралу", readers: "Оқырмандар", loading: "Жүктелуде", unavailable: "Профиль ашылмады.", back: "Оқырмандарға",
    choose: "Не оқимыз?", library: "Оқырман кітапханасы", shelf: "Кітап сөресі", books: "Сөреге", activities: "Сабақтар", rewards: "Сабақтар мен марапаттар",
    progress: "Жүлделер", languages: "Кітаптар тіл бойынша", empty: "Әлі марапатың жоқ. Оқи баста!", finished: "Оқылған кітаптар", close: "Жабу", ranking: "Рейтинг", wishlist: "Тілектер", heroes: "Кейіпкерлер", cards: "Карталар", report: "Ата-анаға есеп",
    language: "Кітап тілі", topics: "Кітап тақырыптары", pick: "Кітап таңдау", add: "Өз кітабымды қосу", manage: "Өз кітаптарымды басқару",
  },
  en: {
    sections: "Sections", home: "Back to the fire", readers: "Readers", loading: "Loading", unavailable: "We couldn’t open your profile.", back: "Back to readers",
    choose: "What shall we read?", library: "Reader’s library", shelf: "Bookshelf", books: "To shelf", activities: "Activities", rewards: "Activities and rewards",
    progress: "Rewards", languages: "Books by language", empty: "Start reading to earn your first reward!", finished: "Finished books", close: "Close", ranking: "Leaderboard", wishlist: "Wish list", heroes: "Heroes", cards: "Cards", report: "Parent report",
    language: "Book language", topics: "Book topics", pick: "Find a book", add: "Add my own book", manage: "Manage my books",
  },
};

/** Use the language of the interface for history and rewards, including past sessions. */
export function durationText(language: Language, ms: number) {
  const seconds = Number.isFinite(ms) ? Math.max(0, Math.round(ms / 1000)) : 0;
  const minutes = Math.floor(seconds / 60);
  const units = { ru: ["мин", "сек"], kk: ["мин", "сек"], en: ["min", "sec"] }[language];
  return (minutes ? `${minutes} ${units[0]} ` : "") + `${seconds % 60} ${units[1]}`;
}

export const LIBRARY_COPY = {
  ru: {
    languages: { ru: "Русский", kk: "Казахский", en: "Английский" },
    loaded: "Библиотека загружена!", addedCount: (n: number) => `На полке теперь ещё ${n} ${ruPlural(n, "сказка", "сказки", "сказок")}`,
    failed: "Не удалось загрузить", connection: "Проверь соединение и попробуй снова", retry: "Повторить",
    loadError: "Не удалось загрузить книги.", noTopic: "На эту тему пока нет книг на выбранном языке",
    tryTopic: "Выбери другую тему или подбери книгу с помощью Bookser.", back: "К моей полке",
    empty: "Здесь пока пусто", starter: (n: number) => `Загрузи ${n} сказок на русском, казахском и английском`,
    installing: "Загружаю…", download: (n: number) => `Загрузить ${n} сказок`, ownHint: "Или добавь свою книгу кнопкой ниже.",
    more: (n: number) => `Ещё ${n} сказок от Bookser на трёх языках`, added: "Книга добавлена в библиотеку",
    own: "Свои книги", remove: "Удалить", confirm: (title: string) => `Удалить «${title}»?`,
    removed: "Книга удалена", warning: "Для родителей. Удалённую книгу вернуть нельзя.",
    chooseAge: "Сначала книга по возрасту", tale: "сказка",
    books: "Книг прочитано", time: "Время чтения", pace: "Слов в минуту",
  },
  kk: {
    languages: { ru: "Орыс тілі", kk: "Қазақ тілі", en: "Ағылшын тілі" },
    loaded: "Кітапхана жүктелді!", addedCount: (n: number) => `${n} ертегі қосылды`,
    failed: "Жүктеу мүмкін болмады", connection: "Интернетті тексеріп, қайталап көр", retry: "Қайталау",
    loadError: "Кітаптар жүктелмеді.", noTopic: "Таңдалған тілде бұл тақырыпқа арналған кітап әзірге жоқ",
    tryTopic: "Басқа тақырып таңда немесе Bookser-мен бірге кітап ізде.", back: "Сөреме оралу",
    empty: "Сөре әзірге бос", starter: (n: number) => `Қазақ, орыс және ағылшын тілдеріндегі ${n} ертегіні жүктеп ал`,
    installing: "Жүктеп жатырмын…", download: (n: number) => `${n} ертегіні жүктеу`, ownHint: "Немесе төмендегі түймемен өз кітабыңды қос.",
    more: (n: number) => `Bookser ұсынған үш тілдегі тағы ${n} ертегі`, added: "Кітап кітапханаға қосылды",
    own: "Өз кітаптарым", remove: "Жою", confirm: (title: string) => `«${title}» кітабын жою керек пе?`,
    removed: "Кітап жойылды", warning: "Ата-аналарға. Жойылған кітапты қалпына келтіру мүмкін емес.",
    chooseAge: "Алдымен жасыңа сай кітап оқы", tale: "ертегі",
    books: "Оқылған кітап", time: "Оқу уақыты", pace: "Минутына сөз",
  },
  en: {
    languages: { ru: "Russian", kk: "Kazakh", en: "English" },
    loaded: "Library ready!", addedCount: (n: number) => `Added ${n} ${n === 1 ? "story" : "stories"}`,
    failed: "Couldn’t download the stories", connection: "Check your connection and try again", retry: "Try again",
    loadError: "Couldn’t load the books.", noTopic: "No books on this topic in your language yet",
    tryTopic: "Try a different topic or ask Bookser to help you pick a book.", back: "Back to my shelf",
    empty: "Your shelf is empty", starter: (n: number) => `Get ${n} stories in English, Kazakh and Russian`,
    installing: "Downloading…", download: (n: number) => `Get ${n} stories`, ownHint: "Or use the button below to add your own book.",
    more: (n: number) => `${n} more Bookser stories in three languages`, added: "Book added to your library",
    own: "My own books", remove: "Delete", confirm: (title: string) => `Delete “${title}”?`,
    removed: "Book deleted", warning: "For parents. Deleted books can’t be recovered.",
    chooseAge: "Try a book for your age first", tale: "fairy tale",
    books: "Books finished", time: "Reading time", pace: "Words per minute",
  },
};

/** Set identifiers are stable data keys used by game logic. Translate only the label. */
export const COLLECTION = {
  ru: {
    title: "Коллекция", count: (n: string) => `Собрано ${n}`, sets: (n: number) => `Наборов собрано — ${n}`,
    names: { Космос: "Космос", Природа: "Природа", Казахстан: "Казахстан", Наука: "Наука" },
    complete: "Набор собран", locked: "Ещё не найдена",
    hint: (bonus: number) => `Дочитывай книги, чтобы находить карточки. За полный набор ты получишь ещё ${bonus} монет.`,
  },
  kk: {
    title: "Жинағым", count: (n: string) => `Жиналғаны — ${n}`, sets: (n: number) => `Толық жинақ саны — ${n}`,
    names: { Космос: "Ғарыш", Природа: "Табиғат", Казахстан: "Қазақстан", Наука: "Ғылым" },
    complete: "Жинақ толық", locked: "Әлі табылған жоқ",
    hint: (bonus: number) => `Карталарды табу үшін кітаптарды соңына дейін оқы. Толық жинақ үшін тағы ${bonus} тиын аласың.`,
  },
  en: {
    title: "Collection", count: (n: string) => `${n} cards collected`, sets: (n: number) => `${n} complete ${n === 1 ? "set" : "sets"}`,
    names: { Космос: "Space", Природа: "Nature", Казахстан: "Kazakhstan", Наука: "Science" },
    complete: "Set complete", locked: "Not found yet",
    hint: (bonus: number) => `Finish books to find cards. Complete a set to earn ${bonus} extra ${coinUnitEn(bonus)}.`,
  },
};

export const WISHES = {
  ru: {
    title: "Мои хотелки", lead: "Копи монеты и выбирай награду", sent: "Запрос отправлен родителям",
    notEnough: "Пока не хватает монет", read: "Почитай ещё немного", pending: "Ждёт", ask: "Хочу!",
    empty: "Здесь появятся награды, которые добавят твои родители.",
    share: "Покажи им приложение и вместе выберите любимые призы!",
    hint: "Когда монет хватит, нажми «Хочу!». Монеты спишутся, когда родители подтвердят выдачу награды.",
  },
  kk: {
    title: "Менің тілектерім", lead: "Тиын жинап, сыйлық таңда", sent: "Өтініш ата-анаңа жіберілді",
    notEnough: "Әзірге тиын жетпейді", read: "Тағы біраз оқы", pending: "Күтуде", ask: "Аламын!",
    empty: "Мұнда ата-анаң қосқан сыйлықтар пайда болады.",
    share: "Қосымшаны оларға көрсетіп, сүйікті сыйлықтарыңды бірге таңдаңдар!",
    hint: "Тиының жеткенде «Аламын!» түймесін бас. Ата-анаң сыйлықты бергенін растағанда ғана тиындар шотыңнан алынады.",
  },
  en: {
    title: "My wish list", lead: "Save up coins and choose a reward", sent: "Your parents got your request",
    notEnough: "Not enough coins yet", read: "Read a little more", pending: "Waiting", ask: "I want it!",
    empty: "Rewards your parents add will appear here.",
    share: "Show them the app and pick your favorite prizes together!",
    hint: "Once you have enough coins, tap “I want it!” You spend your coins only when your parents confirm you got your reward.",
  },
};

export const RANKING = {
  ru: {
    lead: "Лучшие читатели по монетам", empty: "Пока никого нет. Займи первое место!", me: "ты",
    hint: "Читай больше, чтобы попасть в список лучших!", champion: "Чемпион", greet: "Ты на первом месте!",
  },
  kk: {
    lead: "Ең көп тиын жинаған оқырмандар", empty: "Әзірге ешкім жоқ. Бірінші бол!", me: "сен",
    hint: "Үздіктер қатарына ену үшін көбірек оқы!", champion: "Жеңімпаз", greet: "Сен бірінші орындасың!",
  },
  en: {
    lead: "Readers with the most coins", empty: "No readers here yet. Be the first!", me: "you",
    hint: "Keep reading to join the top readers!", champion: "Champion", greet: "You’re in first place!",
  },
};
