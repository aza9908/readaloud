/** «Добавить и слушать» (QuickAdd): the app's main way in. A page photo, a pasted text or a file becomes a book Bookser reads aloud. */
import type { Language } from "./types";

const ru = {
  plus: "Добавить", title: "Что прочитать вслух?", lead: "Добавь свою книгу, и Bookser её прочитает.",
  photo: "Снять страницу", text: "Вставить текст", file: "Выбрать файл", gallery: "Выбрать фото из галереи",
  photoHint: "Камера или фото", textHint: "Из сообщения или сайта", fileHint: "PDF, EPUB, FB2, DOCX, TXT",
  more: "Подробная настройка книги", listen: "Слушать", morePages: "Ещё страница", check: "Проверить текст",
  reading: (i: number, n: number) => `Читаем страницу ${i} из ${n}…`, ready: (n: number) => `Готово слов: ${n}. Можно слушать.`,
  opening: "Открываем книгу…", fileReading: "Открываем файл…",
  textLabel: "Текст для чтения", textPlaceholder: "Вставь сюда сказку, рассказ или текст из учебника", paste: "Вставить из буфера",
  pasteFailed: "Не получилось взять текст из буфера. Нажми на поле и вставь текст сам.",
  tooShort: "Нужно хотя бы три слова.", cut: (n: number) => `Текст длинный, взяли начало: ${n} слов.`,
  rights: "Добавляй только тексты для чтения дома. Книгу видит только твоя семья.",
  newBook: "Моя книга", mine: "Мои книги", resume: "Продолжить",
};
type Copy = { [K in keyof typeof ru]: (typeof ru)[K] extends (...args: infer A) => string ? (...args: A) => string : string };
const kk: Copy = {
  plus: "Қосу", title: "Нені дауыстап оқиық?", lead: "Өз кітабыңды қос, Bookser оны оқып береді.",
  photo: "Бетті түсіру", text: "Мәтін қою", file: "Файл таңдау", gallery: "Галереядан сурет таңдау",
  photoHint: "Камера немесе сурет", textHint: "Хабарламадан немесе сайттан", fileHint: "PDF, EPUB, FB2, DOCX, TXT",
  more: "Кітапты толық баптау", listen: "Тыңдау", morePages: "Тағы бет", check: "Мәтінді тексеру",
  reading: (i, n) => `${n} беттің ${i}-беті оқылып жатыр…`, ready: n => `${n} сөз дайын. Тыңдауға болады.`,
  opening: "Кітапты ашып жатырмыз…", fileReading: "Файлды ашып жатырмыз…",
  textLabel: "Оқылатын мәтін", textPlaceholder: "Ертегіні, әңгімені немесе оқулықтағы мәтінді осында қой", paste: "Буферден қою",
  pasteFailed: "Буферден мәтін алынбады. Өрісті басып, мәтінді өзің қой.",
  tooShort: "Кемінде үш сөз керек.", cut: n => `Мәтін ұзақ, басын алдық: ${n} сөз.`,
  rights: "Тек үйде оқитын мәтіндерді қос. Кітапты тек сенің отбасың көреді.",
  newBook: "Менің кітабым", mine: "Менің кітаптарым", resume: "Жалғастыру",
};
const en: Copy = {
  plus: "Add", title: "What shall we read aloud?", lead: "Add your own book and Bookser will read it.",
  photo: "Snap a page", text: "Paste text", file: "Choose a file", gallery: "Choose photos from the gallery",
  photoHint: "Camera or photo", textHint: "From a message or a site", fileHint: "PDF, EPUB, FB2, DOCX, TXT",
  more: "Detailed book setup", listen: "Listen", morePages: "Another page", check: "Check the text",
  reading: (i, n) => `Reading page ${i} of ${n}…`, ready: n => `${n} words ready. You can listen.`,
  opening: "Opening the book…", fileReading: "Opening the file…",
  textLabel: "Text to read", textPlaceholder: "Paste a tale, a story or a text from a schoolbook", paste: "Paste from clipboard",
  pasteFailed: "Could not take text from the clipboard. Tap the field and paste it yourself.",
  tooShort: "At least three words are needed.", cut: n => `The text is long, so we took the beginning: ${n} words.`,
  rights: "Add only texts for reading at home. Only your family sees the book.",
  newBook: "My book", mine: "My books", resume: "Continue",
};
export const quickAddCopy: Record<Language, Copy> = { ru, kk, en };
