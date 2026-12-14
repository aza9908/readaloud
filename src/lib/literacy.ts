import type { Language, QuizScore, SkillScores, Process } from "./types";

/** The two grade-four activities belong to the selected reader, never to the whole family. */
export function canUseGradeFour(age: unknown) {
  return typeof age === "number" && Number.isSafeInteger(age) && age >= 10;
}

export const processes: Process[] = ["fact", "infer", "interpret", "evaluate"];
export const skillsCopy = {
  ru: { fact: "Поиск фактов", infer: "Выводы", interpret: "Главная мысль и смысл", evaluate: "Оценка текста",
    retry: "Перечитай отрывок и попробуй ещё раз", extra: "Второй текст", first: "С первой попытки", fixed: "Исправлено с подсказкой",
    grade: "4-й класс", words: "слов", practice: "Подготовка к МОДО", duration: "20 мин", reading: "Тексты для чтения", teacher: "Скопировать для учителя", copied: "Отчёт скопирован",
    oral: "Точность чтения", explanation: "Доля слов, подтверждённых распознаванием при чтении вслух. Ручные переходы не учитываются.",
    before: "За предыдущий период", books: "Тексты для 4-го класса", accuracy: "Точность", picture: "Какой рисунок подходит к этому отрывку?",
    reason: "Почему события повернулись именно так? Вспомни, что произошло перед этим.", predict: "Как думаешь, что будет дальше? Найди подсказку в последних строчках.",
    younger: "Что случилось сначала, а что потом?", think: "Подумай перед следующей страницей", review: "Разбор", leave: "Закончить без оценки" },
  kk: { fact: "Деректі табу", infer: "Қорытынды жасау", interpret: "Негізгі ойды түсіну", evaluate: "Мәтінді бағалау",
    retry: "Үзіндіні қайта оқып, тағы бір рет жауап бер", extra: "Екінші мәтін", first: "Бірінші талпыныста", fixed: "Көмекпен түзетілді",
    grade: "4-сынып", words: "сөз", practice: "ББЖМ-ге дайындық", duration: "20 мин", reading: "Оқуға арналған мәтіндер", teacher: "Мұғалімге арналған есепті көшіру", copied: "Есеп көшірілді",
    oral: "Оқу дәлдігі", explanation: "Дауыстап оқығанда жүйе таныған сөздердің үлесі. Қолмен парақтау есепке алынбайды.",
    before: "Алдыңғы кезеңде", books: "4-сыныпқа арналған мәтіндер", accuracy: "Дәлдік", picture: "Осы үзіндіге қай сурет сай келеді?",
    reason: "Оқиға неліктен осылай өрбіді? Бұған дейін не болғанын есіңе түсір.", predict: "Әрі қарай не болады деп ойлайсың? Соңғы жолдардан белгі ізде.",
    younger: "Алдымен не болды? Содан кейін ше?", think: "Келесі бетке өтпес бұрын ойлан", review: "Талдау", leave: "Бағасыз аяқтау" },
  en: { fact: "Finding facts", infer: "Drawing conclusions", interpret: "Understanding ideas", evaluate: "Evaluating the text",
    retry: "Read this passage and try once more", extra: "Second text", first: "On the first try", fixed: "Corrected with a hint",
    grade: "Grade 4", words: "words", practice: "MODO practice", duration: "20 min", reading: "Reading passages", teacher: "Copy for a teacher", copied: "Report copied",
    oral: "Reading accuracy", explanation: "Share of words recognised during reading aloud. Turning pages by hand does not count.",
    before: "Previous period", books: "Grade 4 reading", accuracy: "Accuracy", picture: "Which picture matches this passage?",
    reason: "Why did things turn out this way? Think about what happened just before.", predict: "What do you think happens next? Look for clues in the last few lines.",
    younger: "What happened first? What came next?", think: "Think before you turn the page", review: "Review", leave: "Finish without a score" },
} satisfies Record<Language, Record<string, string>>;

export function blankSkills(): SkillScores {
  return Object.fromEntries(processes.map(key => [key, { correct: 0, total: 0, corrected: 0 }])) as SkillScores;
}
export function scoreSkills(questions: { process: Process }[], answers: { correct: boolean; retry?: boolean }[]): QuizScore {
  const skills = blankSkills();
  let correct = 0, corrected = 0;
  questions.forEach(({ process }, index) => {
    const result = answers[index];
    const group = skills[process];
    group.total++;
    if (result?.correct) {
      if (result.retry) { group.corrected++; corrected++; }
      else { group.correct++; correct++; }
    }
  });
  return { skills, correct, total: questions.length, corrected };
}

export function retellCheckpoints(pages: number): Set<number> {
  if (pages < 2) return new Set();
  return new Set(pages < 9 ? [Math.ceil(pages / 2) - 1] : [Math.round(pages / 3) - 1, Math.round(pages * 2 / 3) - 1]);
}

export function gradeFourLength(pages: string[]) {
  const n = pages.join(" ").match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  return n >= 500 && n <= 800 ? n : 0;
}
