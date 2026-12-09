/** The reading badges, without data access, so pure modules and tests can list them. */
export interface BadgeDef {
  id: string;
  icon: string;
  title: string;
  description: string;
}

export const BADGES: BadgeDef[] = [
  { id: "word_wizard",     icon: "⭐", title: "Маленький читатель", description: "Прочитал 15 слов" },
  { id: "century_reader",  icon: "🏆", title: "Сто слов!",          description: "Прочитал 100 слов" },
  { id: "bookworm",        icon: "bookworm", title: "Книжный червь",      description: "Прочитал 300 слов" },
  { id: "first_story",     icon: "📖", title: "Первая сказка!",     description: "Завершил первую книгу" },
  { id: "story_collector", icon: "🎒", title: "Коллектор сказок",   description: "Завершил 3 книги" },
  { id: "book_lover",      icon: "👑", title: "Книгоман",           description: "Завершил 5 книг" },
  { id: "reading_star",    icon: "⏰", title: "Звезда чтения",      description: "Читал 3 минуты подряд" },
  { id: "real_reader",     icon: "💎", title: "Настоящий читатель", description: "Читал 10 минут суммарно" },
];

