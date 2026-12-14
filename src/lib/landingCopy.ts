/** Words of the public landing around Shyraq's intro: hero, features and questions, in three languages. */
import type { Language } from "./types";

export const LANDING: Record<Language, {
  tag: string; title: string; lead: string; cta: string; store: string; storeSoon: string; chips: [string, string, string];
  phone: string; featuresTitle: string; features: { art: string; title: string; text: string }[];
  sample: { title: string; page: string; text: string };
  faqTitle: string; faq: { q: string; a: string }[]; meet: string;
}> = {
  ru: {
    tag: "Для детей 6–14 лет",
    title: "Bookser помогает детям полюбить чтение",
    lead: "Ребёнок читает вслух, Bookser слушает и подсвечивает слова. За каждую новую страницу монеты, герои и награды, поэтому к книге хочется вернуться. Это игра, после которой остаётся польза.",
    cta: "Попробовать бесплатно", store: "App Store", storeSoon: "Скоро",
    chips: ["Читает вслух вместе с ребёнком", "Три языка", "Отчёт для родителей"],
    phone: "Открыть пример чтения с Bookser",
    sample: {
      title: "Курочка Ряба", page: "Страница 1 из 7",
      text: "Жили-были дед да баба. Была у них курочка Ряба.",
    },
    featuresTitle: "Что умеет Bookser",
    features: [
      { art: "book", title: "Читаем вслух вместе", text: "Bookser слушает и подсвечивает каждое прочитанное слово. Трудные слова можно разобрать по слогам." },
      { art: "globe", title: "Три языка", text: "Книги и подсказки Bookser на русском, казахском и английском." },
      { art: "coins", title: "Чтение как игра", text: "Монеты за каждую новую страницу, герои в коллекции и призы, о которых договорились с родителями. Ребёнку хочется читать дальше." },
      { art: "pace", title: "Отчёт для родителей", text: "Минуты, книги, скорость и слова, на которых ребёнок запнулся. Открывается по родительскому коду." },
    ],
    faqTitle: "Вопросы родителей",
    faq: [
      { q: "Для какого возраста Bookser?", a: "Для детей 6–14 лет. Книги разделены на группы 6–7, 8–9, 10–11 и 12–14 лет, и Bookser предлагает текст по силам. Для самых младших длинные слова показаны по слогам." },
      { q: "Нужен ли микрофон?", a: "Да: Bookser слушает, как ребёнок читает. Браузер попросит разрешение на микрофон." },
      { q: "Сколько это стоит?", a: "На сайте читать можно бесплатно. Приложение для iPhone и iPad появится в App Store, цену подписки вы увидите там до оплаты." },
      { q: "Что видят родители?", a: "Отчёт о чтении: время, книги, скорость и трудные слова. Он открывается по родительскому коду, чтобы ребёнок не менял награды сам." },
      { q: "Можно добавить свою книгу?", a: "Да. Родитель вставляет текст, загружает файл или находит сказку в Викитеке, а Bookser делит её на страницы по возрасту." },
    ],
    meet: "Познакомьтесь с Bookser",
  },
  kk: {
    tag: "6–14 жастағы балаларға",
    title: "Bookser балаға кітап оқуды ұнатуға көмектеседі",
    lead: "Бала дауыстап оқиды, Bookser тыңдап, сөздерді жарқыратады. Әр жаңа бет үшін монета, кейіпкер мен сыйлық бар, сондықтан кітапқа қайта оралғың келеді. Бұл ойын, бірақ одан пайда көп.",
    cta: "Тегін байқап көру", store: "App Store", storeSoon: "Жақында",
    chips: ["Баламен бірге дауыстап оқиды", "Үш тіл", "Ата-анаға есеп"],
    phone: "Bookser-мен бірге оқу үлгісін ашу",
    sample: {
      title: "Түйе мен бұғы", page: "8 беттің 1-беті",
      text: "Ертеде түйенің әдемі мүйізі болыпты.",
    },
    featuresTitle: "Bookser не істей алады",
    features: [
      { art: "book", title: "Бірге дауыстап оқимыз", text: "Bookser тыңдап, оқылған әр сөзді жарқыратады. Қиын сөздерді буынға бөліп үйренуге болады." },
      { art: "globe", title: "Үш тіл", text: "Кітаптар мен Bookser-дің кеңестері қазақ, орыс және ағылшын тілдерінде." },
      { art: "coins", title: "Ойын сияқты оқу", text: "Әр жаңа бет үшін монета, жинақтағы кейіпкерлер және ата-анамен келісілген сыйлықтар. Бала әрі қарай оқығысы келеді." },
      { art: "pace", title: "Ата-анаға есеп", text: "Минуттар, кітаптар, жылдамдық және бала мүдірген сөздер. Ата-ана кодымен ашылады." },
    ],
    faqTitle: "Ата-аналардың сұрақтары",
    faq: [
      { q: "Bookser қай жасқа арналған?", a: "6–14 жастағы балаларға. Кітаптар 6–7, 8–9, 10–11 және 12–14 жасқа бөлінген, Bookser шамасы келетін мәтінді ұсынады. Ең кішкентайларға ұзын сөздер буынға бөлініп көрсетіледі." },
      { q: "Микрофон керек пе?", a: "Иә: Bookser баланың қалай оқитынын тыңдайды. Браузер микрофонға рұқсат сұрайды." },
      { q: "Бағасы қанша?", a: "Сайтта тегін оқуға болады. iPhone мен iPad қосымшасы App Store-да шығады, жазылым бағасын төлемес бұрын сол жерден көресіз." },
      { q: "Ата-ана нені көреді?", a: "Оқу есебін: уақыт, кітаптар, жылдамдық және қиын сөздер. Бала марапаттарды өзі өзгертпеуі үшін ол ата-ана кодымен ашылады." },
      { q: "Өз кітабымды қосуға бола ма?", a: "Иә. Ата-ана мәтінді қояды, файл жүктейді немесе Уикидереккөзден ертегі табады, ал Bookser оны жасқа қарай беттерге бөледі." },
    ],
    meet: "Bookser-мен танысыңыз",
  },
  en: {
    tag: "For children aged 6–14",
    title: "Bookser helps children fall in love with reading",
    lead: "Your child reads aloud while Bookser listens and lights up each word. Coins, heroes and rewards for every new page keep them coming back to books. It feels like a game, and it is time well spent.",
    cta: "Try it free", store: "App Store", storeSoon: "Coming soon",
    chips: ["Reads aloud with your child", "Three languages", "Reports for parents"],
    phone: "Open the reading sample with Bookser",
    sample: {
      title: "Henny Penny", page: "Page 1 of 8",
      text: "An acorn fell on Henny Penny's head. Plop!",
    },
    featuresTitle: "What Bookser does",
    features: [
      { art: "book", title: "Reading aloud together", text: "Bookser listens and lights up every word that is read. Tricky words can be practised syllable by syllable." },
      { art: "globe", title: "Three languages", text: "Books and tips from Bookser are available in Russian, Kazakh and English." },
      { art: "coins", title: "Reading as a game", text: "Coins for every new page, heroes to collect and prizes agreed with parents. Your child wants to read on." },
      { art: "pace", title: "Reports for parents", text: "Minutes, books, pace and the words your child stumbled on. Opens with the parent code." },
    ],
    faqTitle: "Questions from parents",
    faq: [
      { q: "What age is Bookser for?", a: "Children aged 6 to 14. Books are sorted into ages 6–7, 8–9, 10–11 and 12–14, and Bookser offers a text your child can manage. For the youngest, long words are split into syllables." },
      { q: "Do we need a microphone?", a: "Yes: Bookser listens as your child reads. The browser will ask for microphone access." },
      { q: "How much does it cost?", a: "Reading on the website is free. The iPhone and iPad app is coming to the App Store, where you will see the subscription price before paying." },
      { q: "What do parents see?", a: "A reading report: time, books, pace and tricky words. It opens with the parent code, so a child cannot change rewards alone." },
      { q: "Can we add our own book?", a: "Yes. A parent pastes the text, uploads a file or finds a tale on Wikisource, and Bookser splits it into pages for the child's age." },
    ],
    meet: "Meet Bookser",
  },
};
