import { BAND_HINT, BAND_LABEL, bandForAge } from "./readingLevel";
import type { Language } from "./types";

export const PROFILE_COPY = {
  ru: {
    signOut: "Выйти", transfer: "Перенести гостевую библиотеку", google: "Войти через Google",
    signInHint: "Подтвердите вход в открывшемся окне.",
    apple: "Войти через Apple", signIn: "Войти в аккаунт",
    guest: "Гостевая семья", account: "Семейный аккаунт", local: "Семья на этом устройстве", moved: "Перенесённая семья",
    title: "Кто читает сегодня?", intro: "Добавь свой первый профиль, чтобы открыть книжную полку.", readers: "Читатели",
    loading: "Загружаем читателей…", coins: "Монет", add: "Новый профиль", close: "Закрыть", name: "Имя ребёнка", placeholder: "Имя",
    avatar: "Аватар", age: "Возраст", childAge: "Возраст ребёнка", language: "Основной язык", saving: "Создаём…", save: "Создать профиль",
    saveError: "Не удалось сохранить профиль. Попробуй ещё раз.", loadError: "Не удалось открыть библиотеку.",
    install: "Добавить Bookser на экран", tap: "Нажмите", home: "внизу, затем «На экран Домой»", app: "Откроется во весь экран, как обычное приложение", installButton: "Добавить",
  },
  kk: {
    signOut: "Шығу", transfer: "Қонақ кітапханасын көшіру", google: "Google арқылы кіру",
    signInHint: "Ашылған терезеде жүйеге кіруді растаңыз.",
    apple: "Apple арқылы кіру", signIn: "Аккаунтқа кіру",
    guest: "Қонақ отбасы", account: "Отбасылық аккаунт", local: "Осы құрылғыдағы отбасы", moved: "Көшірілген отбасы",
    title: "Бүгін кім оқиды?", intro: "Кітап сөресін ашу үшін алғашқы профиліңді қос.", readers: "Оқырмандар",
    loading: "Оқырмандар жүктелуде…", coins: "Тиын", add: "Жаңа профиль", close: "Жабу", name: "Баланың аты", placeholder: "Аты",
    avatar: "Аватар", age: "Жасы", childAge: "Баланың жасы", language: "Негізгі тіл", saving: "Жасалуда…", save: "Профиль жасау",
    saveError: "Профиль сақталмады. Қайталап көр.", loadError: "Кітапхана ашылмады.",
    install: "Bookser-ді экранға қосу", tap: "Төмендегі", home: "белгісін, содан кейін «Басты экранға қосу» түймесін басыңыз", app: "Қолданба сияқты толық экранда ашылады", installButton: "Қосу",
  },
  en: {
    signOut: "Sign out", transfer: "Move guest library", google: "Sign in with Google",
    signInHint: "Confirm sign-in in the window that opens.",
    apple: "Sign in with Apple", signIn: "Sign in",
    guest: "Guest family", account: "Family account", local: "Family on this device", moved: "Imported family",
    title: "Who’s reading today?", intro: "Add your first profile to open the bookshelf.", readers: "Readers",
    loading: "Loading readers…", coins: "Coins", add: "New profile", close: "Close", name: "Child’s name", placeholder: "Name",
    avatar: "Avatar", age: "Age", childAge: "Child’s age", language: "Main language", saving: "Creating…", save: "Create profile",
    saveError: "Couldn’t save your profile. Please try again.", loadError: "Couldn’t open the library.",
    install: "Add Bookser to your Home Screen", tap: "Tap", home: "at the bottom, then “Add to Home Screen”", app: "Opens in full screen like an app", installButton: "Add",
  },
};

export function ageText(age: number, language: Language) {
  if (language === "kk") return `${age} жас`;
  if (language === "en") return `${age} years old`;
  return new Intl.NumberFormat("ru", { style: "unit", unit: "year", unitDisplay: "long" }).format(age);
}

export function ageBandNote(age: number, language: Language) {
  const band = bandForAge(age);
  const label = BAND_LABEL[band][language];
  const hint = BAND_HINT[band][language];
  if (language === "kk") return `${label} · ${hint}.`;
  if (language === "en") return `${label} · ${hint}.`;
  return `Книги для ${label}: ${hint}.`;
}
