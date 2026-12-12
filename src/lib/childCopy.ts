/**
 * Words on the child's home, progress and heroes screens in Russian, Kazakh and English.
 * Russian lines addressed to the child avoid past-tense «ты» verbs: the reader's gender is unknown.
 */
import type { Language } from "./types";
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
    coins: "Монета",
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
    words: "Оқылған сөз", books: "Оқылған кітап", minutes: "Оқу минуты", coins: "Монета",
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
    rating: "Рейтинг", ratingText: "Кто больше читает в семье" },
  kk: { title: "Менің кейіпкерлерім", lead: "Оқуға берілген монеталар жаңа достарды ашады.", more: "Басқа марапаттар",
    wishes: "Тілектер", wishesText: "Ата-анадан нағыз сыйлықтар", cards: "Карточкалар", cardsText: "Кітаптардан жинақ",
    rating: "Рейтинг", ratingText: "Отбасында кім көп оқиды" },
  en: { title: "My heroes", lead: "Coins from reading unlock new friends.", more: "More rewards",
    wishes: "Wishes", wishesText: "Real prizes from your parents", cards: "Cards", cardsText: "A collection from your books",
    rating: "Rating", ratingText: "Who reads most in the family" },
};

export const REWARD = {
  ru: { book: "Книга прочитана!", bookText: "Шырақ гордится тобой. Монеты уже в кошельке.", badge: "Новая награда!",
    coins: "Монеты за чтение!", coinsText: "Потрать их на героя или копи на большую награду.", hero: "Новый герой открыт!", heroText: "Он уже с тобой." },
  kk: { book: "Кітап оқылды!", bookText: "Шырақ сені мақтан тұтады. Монеталар әмиянда.", badge: "Жаңа марапат!",
    coins: "Оқуға берілген монеталар!", coinsText: "Оларды кейіпкерге жұмса немесе үлкен сыйлыққа жина.", hero: "Жаңа кейіпкер ашылды!", heroText: "Ол енді сенімен бірге." },
  en: { book: "Book finished!", bookText: "Shyraq is proud of you. The coins are in your wallet.", badge: "New badge!",
    coins: "Coins for reading!", coinsText: "Spend them on a hero or save up for a big reward.", hero: "New hero unlocked!", heroText: "They're with you now." },
};

/** Navigation follows the interface language even while the child browses books in another language. */
export const CHILD_NAV = {
  ru: {
    sections: "Разделы", readers: "Читатели", loading: "Загрузка", unavailable: "Не удалось открыть профиль.", back: "К читателям",
    choose: "Что будем читать?", library: "Библиотека читателя", shelf: "Книжная полка", books: "К полке", activities: "Занятия", rewards: "Занятия и награды",
    progress: "Награды", languages: "Книги по языкам", empty: "Пока нет наград. Начни читать!", finished: "Прочитано", close: "Закрыть", ranking: "Рейтинг", wishlist: "Хотелки", heroes: "Герои", cards: "Карточки", report: "Отчёт для родителя",
    language: "Язык книг", topics: "Темы книг", pick: "Подобрать книгу", add: "Добавить свою книгу", manage: "Свои книги · Управление",
  },
  kk: {
    sections: "Бөлімдер", readers: "Оқырмандар", loading: "Жүктелуде", unavailable: "Профиль ашылмады.", back: "Оқырмандарға",
    choose: "Не оқимыз?", library: "Оқырман кітапханасы", shelf: "Кітап сөресі", books: "Сөреге", activities: "Сабақтар", rewards: "Сабақтар мен марапаттар",
    progress: "Жүлделер", languages: "Кітаптар тіл бойынша", empty: "Әлі марапатың жоқ. Оқи баста!", finished: "Оқылған кітаптар", close: "Жабу", ranking: "Рейтинг", wishlist: "Тілектер", heroes: "Кейіпкерлер", cards: "Карталар", report: "Ата-анаға есеп",
    language: "Кітап тілі", topics: "Кітап тақырыптары", pick: "Кітап таңдау", add: "Өз кітабымды қосу", manage: "Өз кітаптарымды басқару",
  },
  en: {
    sections: "Sections", readers: "Readers", loading: "Loading", unavailable: "We couldn’t open your profile.", back: "Back to readers",
    choose: "What shall we read?", library: "Reader’s library", shelf: "Bookshelf", books: "To shelf", activities: "Activities", rewards: "Activities and rewards",
    progress: "Rewards", languages: "Books by language", empty: "Start reading to earn your first reward!", finished: "Finished books", close: "Close", ranking: "Leaderboard", wishlist: "Wish list", heroes: "Heroes", cards: "Cards", report: "Parent report",
    language: "Book language", topics: "Book topics", pick: "Find a book", add: "Add my own book", manage: "Manage my books",
  },
};
