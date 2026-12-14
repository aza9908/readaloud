/**
 * Copy of the typed "Ask Shyraq" sheet (ShyraqDialog). Kept apart from the component so the line
 * inventory (scripts/shyraq-lines.mjs) can read the lines Shyraq says aloud: hello, unknown, noWord,
 * noArt.
 */
export const shyraqCopy = {
  ru: {
    open: "Спросить Bookser", close: "Закрыть", hello: "Помочь со словом или прочитать тебе всю страницу?",
    word: "Как звучит слово?", page: "Прочитай страницу", story: "Что на картинке?",
    placeholder: "Спроси о слове, странице или картинке", question: "Напиши свой вопрос", send: "Спросить",
    mic: "Спросить голосом", stopMic: "Готово", listening: "Говори, я слушаю…", wait: "Разбираю вопрос…",
    unknown: "Я помогу с выделенным словом, прочитаю страницу или расскажу о картинке. Что выбираешь?",
    noWord: "На этой странице больше нет выделенных слов.", noArt: "Давай представим сцену по тому, что прочитали.",
    wordReply: "Послушай, как звучит", audioError: "Давай ещё раз или выбери вопрос ниже.",
  },
  kk: {
    open: "Bookser-ден сұра", close: "Жабу", hello: "Сөзді айтып берейін бе, әлде бүкіл бетті оқып берейін бе?",
    word: "Сөз қалай айтылады?", page: "Бетті оқып бер", story: "Суретте не бар?",
    placeholder: "Сөз, бет немесе сурет туралы сұра", question: "Сұрағыңды жаз", send: "Сұрау",
    mic: "Дауыстап сұрау", stopMic: "Дайын", listening: "Айта бер, тыңдап тұрмын…", wait: "Сұрағыңды тыңдап жатырмын…",
    unknown: "Белгіленген сөзді айта аламын, бетті оқып беремін немесе сурет туралы айтып беремін. Қайсысын таңдайсың?",
    noWord: "Бұл бетте белгіленген сөз қалмады.", noArt: "Оқығанымызды көз алдымызға елестетейік.",
    wordReply: "Қалай айтылатынын тыңдап көр", audioError: "Қайта сұрап көр немесе төменнен сұрақ таңда.",
  },
  en: {
    open: "Ask Bookser", close: "Close", hello: "Would you like to hear a word or the whole page?",
    word: "How do I say this word?", page: "Read the page", story: "What’s in the picture?",
    placeholder: "Ask about the word, page, or picture", question: "Type your question", send: "Ask",
    mic: "Ask by voice", stopMic: "Done", listening: "Go on, I'm listening…", wait: "Listening to your question…",
    unknown: "I can say the highlighted word, read the page, or tell you about the picture. Which one?",
    noWord: "There are no more highlighted words on this page.", noArt: "Let’s picture the scene from the words we’ve read.",
    wordReply: "Listen to the word", audioError: "Try again or choose a question below.",
  },
};
