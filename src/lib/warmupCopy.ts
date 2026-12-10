/**
 * The warm-up sheet's copy (TrickyWordsSheet). Kept apart from the component so the line inventory
 * (scripts/shyraq-lines.mjs) can read the lines Shyraq says aloud here: `silent`, `heard`.
 */
import { kkPossessive } from "./shyraqLines";

export const WARMUP_COPY = {
  ru: { title: "Разминка: трудные слова", glossary: "Словарик трудных слов", intro: "Послушай слово, потом скажи его сам.",
    listen: "Послушать", slow: "Медленно", say: "Скажи сам", stop: "Готово", checking: "Слушаю…", yes: "Отлично! Слово твоё.",
    read: "Я прочитал", start: "Читать книгу", close: "Закрыть", practised: "уже было трудным", prev: "Назад", next: "Дальше",
    done: (n: number, total: number) => `Готово ${n} из ${total}`, finish: "Разминка пройдена! Теперь эти слова тебе знакомы.",
    silent: "Я ничего не услышал. Нажми на микрофон и скажи слово погромче.", heard: (said: string) => `Я услышал «${said}». Попробуй ещё раз.` },
  kk: { title: "Жаттығу: қиын сөздер", glossary: "Қиын сөздер сөздігі", intro: "Сөзді тыңда, сосын өзің айт.",
    listen: "Тыңдау", slow: "Баяу", say: "Өзің айт", stop: "Дайын", checking: "Тыңдап тұрмын…", yes: "Керемет! Сөз сенікі.",
    read: "Оқыдым", start: "Кітапты оқу", close: "Жабу", practised: "бұрын қиын болған", prev: "Артқа", next: "Әрі қарай",
    done: (n: number, total: number) => `${total} сөздің ${kkPossessive(n)} дайын`, finish: "Жаттығу аяқталды! Енді бұл сөздер саған таныс.",
    silent: "Мен ештеңе естімедім. Микрофонды басып, сөзді қаттырақ айт.", heard: (said: string) => `Мен «${said}» деп естідім. Тағы бір рет байқап көр.` },
  en: { title: "Warm-up: tricky words", glossary: "Tricky words glossary", intro: "Listen to the word, then say it yourself.",
    listen: "Listen", slow: "Slowly", say: "Say it", stop: "Done", checking: "Listening…", yes: "Great! That word is yours.",
    read: "I read it", start: "Read the book", close: "Close", practised: "was tricky before", prev: "Back", next: "Next",
    done: (n: number, total: number) => `${n} of ${total} done`, finish: "Warm-up done! Now these words are your friends.",
    silent: "I didn't hear anything. Tap the microphone and say the word a little louder.", heard: (said: string) => `I heard "${said}". Try once more.` },
};
