/** Firestore data model.
 *
 *  users/{uid}                              — parent account
 *  users/{uid}/profiles/{profileId}         — child profile + aggregate stats
 *  users/{uid}/profiles/{pid}/sessions/{id} — reading sessions
 *  users/{uid}/profiles/{pid}/achievements/{badgeId}
 *  books/{bookId}                           — system (ownerId=null) & custom books;
 *                                             pages embedded as string[] (1 read/book)
 */

export type Process = import("../../server/readingPlan.mjs").Process;
export type SkillScores = Record<Process, { correct: number; total: number; corrected: number }>;
export type QuizScore = { correct: number; total: number; skills?: SkillScores; corrected?: number };
export type Language = "en" | "ru" | "kk";

export const LANGUAGES: { value: Language; label: string; flag: string }[] = [
  { value: "ru", label: "Русский", flag: "🇷🇺" },
  { value: "kk", label: "Қазақша", flag: "🇰🇿" },
  { value: "en", label: "English", flag: "🇬🇧" },
];

export const SPEECH_LANG_TAGS: Record<Language, string> = {
  en: "en-US",
  ru: "ru-RU",
  kk: "kk-KZ",
};

/**
 * Where a built-in book comes from and how it may be used (CC BY requires this to be shown).
 * Stored per book in seed/books.full.json and listed on the «Источники и лицензии» page.
 */
export interface BookSource {
  title: string;
  originalTitle?: string | null;
  url: string | null;
  textUrl?: string | null;
  author: string;
  adaptation?: string | null;
  translator?: string | null;
  illustrator?: string | null;
  /** SPDX id, "public-domain" or "LicenseRef-Bookser-Original" for the team's own retellings. */
  license: string;
  licenseUrl: string | null;
  attribution: string;
  retrieved: string | null;
  adapted: boolean;
}

export interface Book {
  id: string;
  title: string;
  language: Language;
  /** Paragraphs inside a page separated by \n\n */
  pages: string[];
  sourcePages?: string[];
  sourceTitle?: string;
  readingRevision?: string;
  readingCategory?: "reference";
  origin?: "generated" | "wikisource";
  /** Originals supplied for specific pages. Older discovery editions stored unverified search results here. */
  pageImages?: (string | null)[];
  totalWords: number;
  estimatedMinutes: number;
  difficulty: "easy" | "medium" | "hard" | "custom";
  /**
   * Возрастная категория, вычисленная из текста при добавлении книги.
   * Поля ageMin/ageMax ниже остались от ранней версии и ненадёжны
   * (почти везде захардкожено 6) — для фильтров используйте band.
   */
  band?: "6-7" | "8-9" | "10-11" | "12-14";
  ageMin: number;
  ageMax: number;
  coverEmoji: string;
  coverUrl: string | null;
  ownerId: string | null;
  isCustom: boolean;
  createdAt: number;
  /** Built-in books only: source and licence, see BookSource. */
  source?: BookSource;
  /**
   * Runtime only, never stored: other copies of the same tale that getBooks folded into this one
   * (libraryDedupe.ts). The shelf shows one copy; `startedCopies` swaps in the copy a child began.
   */
  copies?: Book[];
}

export interface ChildProfile {
  id: string;
  name: string;
  age: number;
  avatar: string; // emoji
  defaultLanguage: Language;
  lastPractice?: QuizScore & { language: "ru" | "kk"; finished: number };
  createdAt: number;
  // ── Aggregates (incrementally updated on session save/complete) ──
  totalWords: number;
  totalMs: number;
  booksCompleted: number;
  /** Reward coins from confirmed words, finished books and new levels. */
  coins?: number;
  /** Highest XP level already settled for this profile, independent of spending. */
  levelRewardedThrough?: number;
  /** Ids of avatar characters bought in the shop. */
  unlockedAvatars?: string[];
  /** Дни подряд с чтением (streak). */
  streak?: number;
  /** ISO-дата (YYYY-MM-DD) последнего дня чтения — для подсчёта streak. */
  lastReadDay?: string;
  /** Трудные слова с частотой, накапливаются между сессиями (для отчёта). */
  hardWords?: Record<string, number>;
  /** Всего монет потрачено на награды (для истории). */
  coinsSpent?: number;
  /** Сколько раз дочитана каждая книга: bookId → число. Ограничивает повторы. */
  bookCompletions?: Record<string, number>;
  /**
   * Максимальная страница, за которую уже начислены монеты, по каждой книге:
   * bookId → номер страницы. Позволяет платить за чтение СРАЗУ, но не платить
   * дважды за одну и ту же страницу. Без этого длинная книга либо не приносила
   * монет до конца, либо её можно было накручивать перечитыванием.
   */
  pagesAwarded?: Record<string, number>;
  paidReadingWords?: Record<string, Record<string, number[]>>;
  /** Оплаченные задачи по математике: taskId → когда. Блокирует повтор. */
  solvedTasks?: Record<string, number>;
  /** Собранные карточки. */
  cards?: string[];
  /** За какие работы карточка уже выдана — блокирует повторную выдачу. */
  cardWorks?: Record<string, number>;
  /** Оплаченные матчи: matchId → когда. Блокирует повторное начисление. */
  paidMatches?: Record<string, number>;
  /** Монет начислено за сегодня — для дневного потолка. */
  coinsToday?: number;
  /** Локальная дата (YYYY-MM-DD), к которой относится coinsToday. */
  coinsTodayDay?: string;
  /**
   * Уровень последней дочитанной книги относительно возраста ребёнка.
   * Нужен для правила «нельзя брать простое подряд»: после книги ниже
   * уровня следующая должна быть по возрасту.
   */
  lastBookFit?: "below" | "match" | "above";
  byLanguage: Record<Language, { books: number; ms: number }>;
}

export interface ReadingSession {
  id: string;
  bookId: string;
  bookTitle: string;
  language: Language;
  startedAt: number;
  updatedAt: number;
  currentPage: number;
  currentWordIndex: number;
  wordsRead: number;
  verifiedPages?: Record<string, number[]>;
  durationMs: number;
  wpm: number;
  days?: Record<string, { words?: number; ms?: number; skipped?: number; oralConfirmed?: number; oralTotal?: number; matched?: number; practice?: number; unclear?: number }>;
  legacyDay?: string;
  nextWord?: string;
  readingRevision?: string;
  pageCount?: number;
  positionPct?: number;
  skippedWords?: number;
  oralConfirmed?: number;
  oralTotal?: number;
  struggledWords?: string[];
  quiz?: QuizScore;
  quizDay?: string;
  /** The last graded retelling of the book (0–100) and the story points it left out. */
  retell?: { score: number; missed: string[] };
  pronunciation?: { matched: number; practice: number; unclear: number; practiceWords?: string[] };
  completed: boolean;
}

export interface Achievement {
  id: string; // badge id
  earnedAt: number;
}

export const EMPTY_BY_LANGUAGE: ChildProfile["byLanguage"] = {
  en: { books: 0, ms: 0 },
  ru: { books: 0, ms: 0 },
  kk: { books: 0, ms: 0 },
};

/**
 * Родительская награда: настоящая «хотелка», которую родитель добавил и
 * оценил в монетах (мороженое, поход в кино, час игры). Ребёнок копит монеты
 * и запрашивает награду; родитель подтверждает выдачу.
 *
 * Это отличается от героев в магазине: героя ребёнок открывает сам и сразу,
 * а физическую награду выдаёт родитель — поэтому есть статус запроса.
 */
export interface ParentReward {
  id: string;
  /** Название: «Мороженое», «30 мин PlayStation». */
  title: string;
  /** Эмодзи-иконка (если нет фото). */
  emoji: string;
  /** Фото награды (сжатый data URL). Если задано — показываем вместо эмодзи. */
  photo?: string;
  /** Цена в монетах, которую назначил родитель. */
  price: number;
  /** Кто создал (для мультиребёнковых семей — награда общая на аккаунт). */
  createdAt: number;
  /** Можно временно скрыть награду, не удаляя. */
  active: boolean;
}

export type RewardRequestStatus = "requested" | "approved" | "declined";

/** Запрос ребёнка на выдачу награды. Монеты списываются при подтверждении. */
export interface RewardRequest {
  id: string;
  rewardId: string;
  rewardTitle: string;
  rewardEmoji: string;
  rewardPhoto?: string;
  price: number;
  profileId: string;
  profileName: string;
  status: RewardRequestStatus;
  requestedAt: number;
  resolvedAt?: number;
}
