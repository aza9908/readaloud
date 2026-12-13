import type { Language } from "./types";
import { wordsForm } from "./phoneticCopy";

/** Report labels follow the parent's interface language. Names, words and book titles stay intact. */
const ru = {
  weekly: "Отчёт за неделю",
  noWeek: (name: string) => `На этой неделе занятий пока не было. Как только ${name} почитает, здесь появятся время чтения, скорость и трудные слова.`,
  minute: "мин", second: "сек", book: (n: number) => wordsForm(n, "книга", "книги", "книг"),
  finished: "Дочитано", speed: "Скорость", change: "Изменение скорости за неделю",
  active: "День с чтением", inactive: "День без чтения",
  practiceWords: "Слова для повторения",
  practiceHint: "Эти слова потребовали нескольких попыток. Их можно прочитать вместе перед следующим занятием.",
  all: "Всё время", period: "Период отчёта", title: "Чтение за период", detail: "Подробный отчёт о чтении",
  skipped: "Пропущено слов", days: "Дней с занятиями", pace: "Средняя скорость",
  pronunciation: "Проверка произношения", matches: "Совпадений с образцом", noAttempts: "За этот период пока нет оценённых попыток.",
  retries: "Попыток для повторения", unscored: "Записей без уверенной оценки",
  comprehension: "Понимание прочитанного", correct: "Верных ответов",
  noAnswers: "За этот период нет сохранённых ответов на вопросы по книгам.",
  legacy: "Прежние занятия без дневной разбивки учтены по дате сохранения. Данные о звуках и пропусках доступны для новых занятий.",
  ratio: (n: number, total: number) => `${n} из ${total}`,
  bookmark: "Закладка", page: (n: number) => `Страница ${n}`, location: "Место в тексте", next: "Следующее слово", position: "Позиция",
  speech: "Произношение", noSpeech: "В этом занятии звуки не проверялись.", sounds: "Практика звуков",
  result: (n: number, practice: number, unclear: number) => `Совпало ${n}, для повторения ${practice}, без оценки ${unclear}`,
  quiz: "Вопросы по книге", retell: "Пересказ", missed: "Пропущенные детали", complete: "Главное рассказано",
  device: "Чтение на этом устройстве", syllables: "Длинные слова по слогам",
  example: "Слова из трёх слогов и длиннее или от семи букв делятся дефисами, как в слове «при-бе-жа-ла».",
  on: "Включено", off: "Выключено", custom: "Ваш выбор", young: "По умолчанию для 6–7 лет", older: "По умолчанию с 8 лет",
};

const kk: typeof ru = {
  weekly: "Апталық есеп",
  noWeek: name => `Осы аптада сабақ болған жоқ. ${name} оқи бастағанда, мұнда оқу уақыты, жылдамдығы мен қиын сөздер көрсетіледі.`,
  minute: "мин", second: "сек", book: () => "кітап",
  finished: "Аяқталды", speed: "Жылдамдық", change: "Бір аптадағы оқу жылдамдығының өзгерісі",
  active: "Кітап оқыған күн", inactive: "Кітап оқымаған күн",
  practiceWords: "Қайталауға арналған сөздер",
  practiceHint: "Бұл сөздерді оқу үшін бірнеше рет қайталау қажет болды. Келесі сабаққа дейін бірге оқып көріңіздер.",
  all: "Барлық уақыт", period: "Есеп кезеңі", title: "Оқу нәтижелері", detail: "Оқу туралы толық есеп",
  skipped: "Өткізіп алған сөз", days: "Кітап оқыған күн", pace: "Орташа жылдамдық",
  pronunciation: "Айтылымды тексеру", matches: "Үлгіге сай айтылғаны", noAttempts: "Бұл кезеңде бағаланған жазба жоқ.",
  retries: "Қайталау қажет", unscored: "Нақты бағаланбаған жазбалар",
  comprehension: "Оқығанын түсіну", correct: "Дұрыс жауаптар",
  noAnswers: "Осы кезеңде кітап бойынша сұрақтарға берілген жауаптар сақталмаған.",
  legacy: "Күнге бөлінбеген бұрынғы сабақтар сақталған күні бойынша есептелді. Дыбыстар мен өткізіп алған сөздер туралы деректер жаңа сабақтарда көрсетіледі.",
  ratio: (n, total) => `${n} / ${total}`,
  bookmark: "Бетбелгі", page: n => `${n}-бет`, location: "Мәтіндегі орны", next: "Келесі сөз", position: "Сөз нөмірі",
  speech: "Айтылым", noSpeech: "Бұл сабақта дыбыстар тексерілмеді.", sounds: "Дыбыстарды жаттықтыру",
  result: (n, practice, unclear) => `Үлгіге сай айтылғаны ${n}, қайталауды қажет ететіні ${practice}, бағаланбағаны ${unclear}`,
  quiz: "Кітап бойынша сұрақтар", retell: "Мазмұндау", missed: "Айтылмай қалған тұстар", complete: "Негізгі ой айтылды",
  device: "Осы құрылғыда оқу", syllables: "Ұзын сөздерді буынға бөлу",
  example: "Үш не одан көп буыннан немесе кемінде жеті әріптен тұратын сөздер «кө-бе-лек» сияқты буынға бөлінеді.",
  on: "Қосулы", off: "Өшірулі", custom: "Сіздің таңдауыңыз", young: "6–7 жаста әдепкі баптау", older: "8 жастан бастап әдепкі баптау",
};

const en: typeof ru = {
  weekly: "Weekly report",
  noWeek: name => `No reading sessions this week yet. Once ${name} reads, you’ll see reading time, speed and tricky words here.`,
  minute: "min", second: "sec", book: n => n === 1 ? "book" : "books",
  finished: "Finished", speed: "Speed", change: "Weekly change in reading speed",
  active: "Reading day", inactive: "No reading",
  practiceWords: "Words to practise",
  practiceHint: "These words took a few tries. Read them together before the next session.",
  all: "All time", period: "Report period", title: "Reading over time", detail: "Detailed reading report",
  skipped: "Words skipped", days: "Reading days", pace: "Average speed",
  pronunciation: "Pronunciation check", matches: "Matched the recording", noAttempts: "No attempts were scored in this period.",
  retries: "Attempts to practise again", unscored: "Recordings without a clear score",
  comprehension: "Reading comprehension", correct: "Correct answers",
  noAnswers: "No answers to book questions were saved in this period.",
  legacy: "Older sessions without daily records are counted on the day they were saved. Sound checks and skipped words are available for newer sessions.",
  ratio: (n, total) => `${n} of ${total}`,
  bookmark: "Bookmark", page: n => `Page ${n}`, location: "Place in the text", next: "Next word", position: "Word number",
  speech: "Pronunciation", noSpeech: "No sounds were checked during this session.", sounds: "Sound practice",
  result: (n, practice, unclear) => `${n} matched, ${practice} to practise, ${unclear} unscored`,
  quiz: "Book questions", retell: "Retelling", missed: "Missed details", complete: "Main points covered",
  device: "Reading on this device", syllables: "Show syllables in long words",
  example: "Words with three or more syllables or at least seven letters are split with hyphens, as in “but-ter-fly”.",
  on: "On", off: "Off", custom: "Your choice", young: "Default for ages 6–7", older: "Default for ages 8 and up",
};

export const REPORT_COPY: Record<Language, typeof ru> = { ru, kk, en };

export function reportDuration(language: Language, ms: number) {
  const { minute, second } = REPORT_COPY[language];
  const total = Math.round(ms / 1000);
  if (!total) return ms ? `< 1 ${second}` : `0 ${minute}`;
  const minutes = Math.floor(total / 60), seconds = total % 60;
  return [minutes && `${minutes} ${minute}`, seconds && `${seconds} ${second}`].filter(Boolean).join(" ");
}
