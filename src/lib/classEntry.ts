export const CLASS_ENTRY = {
  ru: { student: "Я ученик · войти по коду", room: "Мой класс", teacher: "Кабинет учителя", library: "Библиотека класса",
    pick: "Выбери свой профиль для входа в класс. Почта не нужна. Учитель подтвердит заявку.",
    closed: "Не удалось подтвердить доступ к классу. Вернись к учителю или проверь связь." },
  kk: { student: "Оқушымын · кодпен кіру", room: "Менің сыныбым", teacher: "Мұғалім кабинеті", library: "Сынып кітапханасы",
    pick: "Сыныпқа кіру үшін профиліңді таңда. Пошта қажет емес. Өтінішті мұғалім растайды.",
    closed: "Сыныпқа кіру расталмады. Мұғалімнен сұра немесе интернетті тексер." },
  en: { student: "I’m a student · join by code", room: "My class", teacher: "Teacher dashboard", library: "Class library",
    pick: "Pick your reader profile. No email needed. Your teacher will approve your request.",
    closed: "Couldn’t confirm class access. Check your connection or ask your teacher." },
};

export function classPath(path: string, query: URLSearchParams) {
  return path === "/classroom" || path === "/class-library" ||
    (query.get("class") === "1" && /^\/read\/bookser-library-[a-z0-9-]+(?:\/self)?$/.test(path));
}
