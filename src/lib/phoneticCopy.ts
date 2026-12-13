/** The interface follows the parent's language, while all sample words keep their original spelling. */
import type { Language } from "./types";
import type { PatternTag } from "./phonetics";

export interface PatternCopy {
  /** Card heading. */
  name: string;
  /** Completes «Чаще всего трудности в словах …». */
  inWords: string;
  /** One sentence: what to practise. */
  tip: string;
}

export const PATTERN_COPY: Record<PatternTag, PatternCopy> = {
  "ru-cluster3": {
    name: "Три и больше согласных подряд",
    inWords: "с тремя и более согласными подряд",
    tip: "Прочитайте трудное место отдельно, прибавляя по одной букве (в, вс, вст, вста), а потом всё слово целиком.",
  },
  "ru-cluster2": {
    name: "Две согласные подряд",
    inWords: "с двумя согласными подряд",
    tip: "Открывайте слово по слогам и просите читать согласные сразу вместе с гласной: «кры», а не «к», «р», «ы».",
  },
  "ru-hissing": {
    name: "Буквы ж, ш, щ, ч, ц",
    inWords: "с буквами ж, ш, щ, ч, ц",
    tip: "Читайте рядом слоги с похожими буквами (ша и ща, чу и цу, жи и ши), а потом слова с ними.",
  },
  "ru-sign": {
    name: "Мягкий и твёрдый знак",
    inWords: "с мягким или твёрдым знаком",
    tip: "Сравните вслух пары слов, где знак меняет чтение: мел и мель, угол и уголь, сел и съел.",
  },
  "ru-iotated": {
    name: "Я, ю, е, ё после гласной или знака",
    inWords: "с буквами я, ю, е, ё после гласной или знака",
    tip: "Покажите, что здесь буква читается как два звука с «й» в начале, и прочитайте по слогам: мо-я, по-ют, дру-зья.",
  },
  "ru-yo": {
    name: "Буква ё",
    inWords: "с буквой ё",
    tip: "Обращайте внимание на точки над ё и сравнивайте пары: мел и мёл, все и всё, небо и нёбо.",
  },
  "ru-j": {
    name: "Буква й",
    inWords: "с буквой й",
    tip: "Сравните пары, где и тянется, а й звучит коротко: мои и мой, твои и твой, сараи и сарай.",
  },
  "ru-rl": {
    name: "Звуки р и л",
    inWords: "со звуками р и л",
    tip: "Читайте вслух пары слов, которые различаются только этим звуком: рак и лак, рожки и ложки, игра и игла.",
  },
  "ru-long": {
    name: "Длинные слова",
    inWords: "из четырёх и более слогов",
    tip: "Прочитайте длинное слово по слогам, отхлопывая каждый, а затем ещё раз слитно.",
  },

  "kk-ә": {
    name: "Буква ә",
    inWords: "с буквой ә",
    tip: "Сравните вслух пары с а и ә: ал и әл, ар и әр, сан и сән.",
  },
  "kk-ө": {
    name: "Буква ө",
    inWords: "с буквой ө",
    tip: "Сравните вслух пары с о и ө: от и өт, ор и өр, тор и төр.",
  },
  "kk-ұ": {
    name: "Буква ұ",
    inWords: "с буквой ұ",
    tip: "Сравните вслух пары с ұ и ү: ұн и үн, тұр и түр, ұш и үш.",
  },
  "kk-ү": {
    name: "Буква ү",
    inWords: "с буквой ү",
    tip: "Сравните вслух пары с ү и ұ: үн и ұн, түр и тұр, үш и ұш.",
  },
  "kk-і": {
    name: "Буква і",
    inWords: "с буквой і",
    tip: "Сравните вслух пары с ы и і: тыс и тіс, сыз и сіз, ыс и іс.",
  },
  "kk-қ": {
    name: "Буква қ",
    inWords: "с буквой қ",
    tip: "Читайте пары, где қ звучит твёрдо, а к мягко: қол и көл, қыр и кір, қас и кес.",
  },
  "kk-ғ": {
    name: "Буква ғ",
    inWords: "с буквой ғ",
    tip: "Читайте слоги парами, чтобы услышать твёрдое ғ и мягкое г (ға и ге, ғы и гі), а потом слова: аға, тағы, егін, бүгін.",
  },
  "kk-ң": {
    name: "Буква ң",
    inWords: "с буквой ң",
    tip: "Сравните пары с н и ң (он и оң, мен и мең, тан и таң) и покажите, что на ң кончик языка остаётся внизу.",
  },
  "kk-һ": {
    name: "Буква һ",
    inWords: "с буквой һ",
    tip: "Прочитайте вместе слова с һ, которая звучит как лёгкий выдох: қаһарман, айдаһар, гауһар.",
  },
  "kk-mixed": {
    name: "Твёрдые и мягкие гласные в одном слове",
    inWords: "с твёрдыми и мягкими гласными вместе",
    tip: "Разделите слово на слоги и прочитайте каждый отдельно, отмечая, где слог звучит твёрдо, а где мягко: кі-тап, мұ-ға-лім.",
  },
  "kk-long": {
    name: "Длинные слова с окончаниями",
    inWords: "из четырёх и более слогов",
    tip: "Найдите в слове корень, прочитайте его, а потом добавляйте окончания по одному: бала, балалар, балаларға.",
  },

  "en-digraph": {
    name: "Две буквы, один звук: th, sh, ch, ph, wh, ck, ng",
    inWords: "с парами букв, которые читаются одним звуком (th, sh, ch, ph, wh, ck, ng)",
    tip: "Обведите в слове пару букв, которая читается одним звуком, и читайте её не разделяя: ship, thin, duck.",
  },
  "en-team": {
    name: "Пары гласных: ea, ee, oa, ai, ou, ow, oo",
    inWords: "с парами гласных (ea, ee, oa, ai, ou, ow, oo)",
    tip: "Подчеркните пару гласных и напомните, что вместе они дают один звук: rain, boat, moon, read.",
  },
  "en-silent-e": {
    name: "Немая e в конце слова",
    inWords: "с немой e на конце",
    tip: "Сравните пары, где немая e в конце меняет гласную: cap и cape, hop и hope, kit и kite.",
  },
  "en-r": {
    name: "Гласная перед r: ar, er, ir, or, ur",
    inWords: "с гласной перед r (ar, er, ir, or, ur)",
    tip: "Читайте гласную вместе с r как один звук и тренируйте слова группами: car, star, park, затем bird, girl, first.",
  },
  "en-silent": {
    name: "Буквы, которые не читаются: kn, wr, mb, gh",
    inWords: "с буквами, которые не читаются (kn, wr, mb, gh)",
    tip: "Зачеркните карандашом букву, которая не читается, и прочитайте слово ещё раз: knee, write, lamb, night.",
  },
  "en-cluster": {
    name: "Согласные подряд в начале или в конце слова",
    inWords: "с согласными подряд в начале или в конце",
    tip: "Читайте согласные слитно, без гласного между ними: сначала st, потом stop; сначала nd, потом hand.",
  },
};

/** «в 7 из 18» needs the right form of «слово». */
export function wordsForm(count: number, one: string, few: string, many: string): string {
  const tens = count % 100, ones = count % 10;
  if (ones === 1 && tens !== 11) return one;
  if (ones >= 2 && ones <= 4 && (tens < 10 || tens >= 20)) return few;
  return many;
}

function pattern(name: string, tip: string): PatternCopy {
  return { name, inWords: name[0].toLowerCase() + name.slice(1), tip };
}

const kk: typeof PATTERN_COPY = {
  "ru-cluster3": pattern("Қатар келген үш не одан көп дауыссыз", "Қиын тұсты бір әріптен қосып оқыңыздар (в, вс, вст, вста), содан кейін сөзді тұтас оқыңыздар."),
  "ru-cluster2": pattern("Қатар келген екі дауыссыз", "Сөзді буынға бөліп, дауыссыздарды кейінгі дауыстымен бірге «кры» деп оқыңыздар."),
  "ru-hissing": pattern("Ж, ш, щ, ч, ц әріптері", "Ұқсас буындарды жұптап оқып (ша мен ща, чу мен цу, жи мен ши), содан кейін сол буындар бар сөздерді оқыңыздар."),
  "ru-sign": pattern("Жіңішкелік және айыру белгілері", "Белгі қосылғанда сөздің айтылуы қалай өзгеретінін тыңдаңыздар (мел мен мель, угол мен уголь, сел мен съел)."),
  "ru-iotated": pattern("Дауыстыдан, ь немесе ъ белгісінен кейінгі я, ю, е, ё", "Бұл жерде алдымен «й» дыбысы естілетінін көрсетіп, сөздерді буынға бөліп оқыңыздар (мо-я, по-ют, дру-зья)."),
  "ru-yo": pattern("Ё әрпі", "Ё әрпінің үстіндегі екі нүктеге назар аударып, мел мен мёл, все мен всё, небо мен нёбо сөздерін салыстырыңыздар."),
  "ru-j": pattern("Й әрпі", "Мои мен мой, твои мен твой, сараи мен сарай сөздерін салыстырып, и дыбысы созылып, й қысқа айтылатынын тыңдаңыздар."),
  "ru-rl": pattern("Р және л дыбыстары", "Бір дыбысы ғана өзгеше жұптарды дауыстап оқыңыздар (рак пен лак, рожки мен ложки, игра мен игла)."),
  "ru-long": pattern("Төрт не одан көп буынды сөздер", "Әр буынды шапалақпен белгілеп, сөзді буындап, содан кейін тұтас оқыңыздар."),
  "kk-ә": pattern("Ә әрпі", "А мен ә дыбыстарын салыстыру үшін ал мен әл, ар мен әр, сан мен сән сөздерін дауыстап оқыңыздар."),
  "kk-ө": pattern("Ө әрпі", "О мен ө дыбыстарын салыстыру үшін от пен өт, ор мен өр, тор мен төр сөздерін дауыстап оқыңыздар."),
  "kk-ұ": pattern("Ұ әрпі", "Ұ мен ү дыбыстарын салыстыру үшін ұн мен үн, тұр мен түр, ұш пен үш сөздерін дауыстап оқыңыздар."),
  "kk-ү": pattern("Ү әрпі", "Ү мен ұ дыбыстарын салыстыру үшін үн мен ұн, түр мен тұр, үш пен ұш сөздерін дауыстап оқыңыздар."),
  "kk-і": pattern("І әрпі", "Ы мен і дыбыстарын салыстыру үшін тыс пен тіс, сыз бен сіз, ыс пен іс сөздерін дауыстап оқыңыздар."),
  "kk-қ": pattern("Қ әрпі", "Қ мен к дыбыстарының айырмасын есту үшін қол мен көл, қыр мен кір, қас пен кес сөздерін жұптап оқыңыздар."),
  "kk-ғ": pattern("Ғ әрпі", "Алдымен ға мен ге, ғы мен гі буындарын жұптап, содан соң аға, тағы, егін, бүгін сөздерін оқыңыздар."),
  "kk-ң": pattern("Ң әрпі", "Он мен оң, мен мен мең, тан мен таң сөздерін салыстырып, ң дыбысын айтқанда тіл ұшы төменде қалатынын көрсетіңіз."),
  "kk-һ": pattern("Һ әрпі", "Қаһарман, айдаһар, гауһар сөздерін бірге оқып, һ дыбысын демді ақырын шығарып айтыңыздар."),
  "kk-mixed": pattern("Бір сөздегі жуан және жіңішке дауыстылар", "Сөзді буындап оқып, қай буынның жуан, қайсысының жіңішке екенін байқаңыздар (кі-тап, мұ-ға-лім)."),
  "kk-long": pattern("Қосымшасы бар ұзын сөздер", "Алдымен түбірді оқып, қосымшаларды біртіндеп жалғаңыздар (бала, балалар, балаларға)."),
  "en-digraph": pattern("Бір дыбыс беретін әріп жұптары (th, sh, ch, ph, wh, ck, ng)", "Бір дыбыс беретін әріптерді дөңгелектеп, бірге оқыңыздар (ship, thin, duck)."),
  "en-team": pattern("Дауысты әріп жұптары (ea, ee, oa, ai, ou, ow, oo)", "Жұп дауыстының астын сызып, бір дыбыс ретінде оқыңыздар (rain, boat, moon, read)."),
  "en-silent-e": pattern("Сөз соңындағы оқылмайтын e әрпі", "Сөз соңындағы e әрпі дауыстының айтылуын қалай өзгертетінін салыстырыңыздар (cap пен cape, hop пен hope, kit пен kite)."),
  "en-r": pattern("R алдындағы дауысты (ar, er, ir, or, ur)", "Дауыстыны r әрпімен бірге айтып, алдымен car, star, park, содан кейін bird, girl, first сөздерін оқыңыздар."),
  "en-silent": pattern("Оқылмайтын әріптер (kn, wr, mb, gh)", "Оқылмайтын әріптерді қарындашпен сызып тастап, сөзді қайта оқыңыздар (knee, write, lamb, night)."),
  "en-cluster": pattern("Сөз басында не соңында қатар келген дауыссыздар", "Дауыссыздардың арасына дауысты қоспай, алдымен st, содан кейін stop, одан соң nd және hand деп оқыңыздар."),
};

const en: typeof PATTERN_COPY = {
  "ru-cluster3": pattern("Three or more consonants in a row", "Add one letter at a time to the tricky part (в, вс, вст, вста), then read the whole word."),
  "ru-cluster2": pattern("Two consonants in a row", "Uncover one syllable at a time and blend the consonants with the vowel, as in кры."),
  "ru-hissing": pattern("The letters ж, ш, щ, ч and ц", "Read similar syllables in pairs (ша and ща, чу and цу, жи and ши), then try words containing them."),
  "ru-sign": pattern("The soft and hard signs ь and ъ", "Listen to how the sign changes the sound in мел and мель, угол and уголь, сел and съел."),
  "ru-iotated": pattern("Я, ю, е or ё after a vowel, ь or ъ", "Listen for the short й sound at the start of the next syllable in мо-я, по-ют and дру-зья."),
  "ru-yo": pattern("The letter ё", "Point out the two dots over ё and compare мел with мёл, все with всё and небо with нёбо."),
  "ru-j": pattern("The letter й", "Listen for the longer и and the short й in мои and мой, твои and твой, сараи and сарай."),
  "ru-rl": pattern("The sounds р and л", "Read pairs that differ by just one sound, such as рак and лак, рожки and ложки, игра and игла."),
  "ru-long": pattern("Words with four or more syllables", "Clap once for each syllable as you read it, then read the word in one go."),
  "kk-ә": pattern("The letter ә", "Compare а and ә by reading ал and әл, ар and әр, сан and сән aloud."),
  "kk-ө": pattern("The letter ө", "Compare о and ө by reading от and өт, ор and өр, тор and төр aloud."),
  "kk-ұ": pattern("The letter ұ", "Compare ұ and ү by reading ұн and үн, тұр and түр, ұш and үш aloud."),
  "kk-ү": pattern("The letter ү", "Compare ү and ұ by reading үн and ұн, түр and тұр, үш and ұш aloud."),
  "kk-і": pattern("The letter і", "Compare ы and і by reading тыс and тіс, сыз and сіз, ыс and іс aloud."),
  "kk-қ": pattern("The letter қ", "Listen for the difference between қ and к in қол and көл, қыр and кір, қас and кес."),
  "kk-ғ": pattern("The letter ғ", "Read the syllables ға and ге, then ғы and гі, before trying the words аға, тағы, егін and бүгін."),
  "kk-ң": pattern("The letter ң", "Compare он and оң, мен and мең, тан and таң and show how the tip of the tongue stays down for ң."),
  "kk-һ": pattern("The letter һ", "Read қаһарман, айдаһар and гауһар together with a soft breath out on һ."),
  "kk-mixed": pattern("Back and front vowels in one word", "Read кі-тап and мұ-ға-лім one syllable at a time and listen for the change in vowel sound."),
  "kk-long": pattern("Long words with endings", "Read the root first, then add one ending at a time as in бала, балалар, балаларға."),
  "en-digraph": pattern("Two letters making one sound (th, sh, ch, ph, wh, ck, ng)", "Circle the letters that make one sound and read them together in ship, thin and duck."),
  "en-team": pattern("Vowel pairs (ea, ee, oa, ai, ou, ow, oo)", "Underline each vowel pair and read it as one sound in rain, boat, moon and read."),
  "en-silent-e": pattern("Silent e at the end of a word", "Listen to how the final e changes the vowel in cap and cape, hop and hope, kit and kite."),
  "en-r": pattern("Vowels before r (ar, er, ir, or, ur)", "Read the vowel and r together in car, star and park, then try bird, girl and first."),
  "en-silent": pattern("Silent letters (kn, wr, mb, gh)", "Cross out the silent letters in pencil and reread knee, write, lamb and night."),
  "en-cluster": pattern("Consonants together at the beginning or end of a word", "Blend the consonants without adding an extra vowel, first st then stop, first nd then hand."),
};

export const PATTERNS_BY_LANGUAGE: Record<Language, typeof PATTERN_COPY> = { ru: PATTERN_COPY, kk, en };

export function summaryLine(tags: PatternTag[], language: Language = "ru"): string {
  const parts = tags.slice(0, 3).map(tag => PATTERNS_BY_LANGUAGE[language][tag].inWords);
  if (!parts.length) return "";
  const and = { ru: " и ", kk: " және ", en: " and " }[language];
  const list = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + and + parts[parts.length - 1];
  if (language === "kk") return `Жиі қиындық туғызатын тұстар — ${list}.`;
  if (language === "en") return `Focus practice on ${list}.`;
  return "Чаще всего трудности в словах " + list + ".";
}

function frequency(lift: number, language: Language) {
  if (lift >= 10) return { ru: "как минимум в 10 раз", kk: "кемінде 10 есе", en: "at least 10 times" }[language];
  const n = Math.round(lift * 10) / 10;
  const value = new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(n);
  if (language === "en") return `${value} times`;
  if (language === "kk") return `${value} есе`;
  return `в ${value} ${Number.isInteger(n) ? wordsForm(n, "раз", "раза", "раз") : "раза"}`;
}

const labels = {
  title: "Фонетический разбор", languages: "Язык чтения",
  empty: (name: string) => `Когда ${name} почитает вслух, здесь появятся трудные слова и подсказки для занятий.`,
  comparing: "Сравниваем трудные слова с прочитанными книгами…",
  collecting: (n: number, min: number) => `Пока собрано ${n} ${wordsForm(n, "трудное слово", "трудных слова", "трудных слов")}. Для разбора нужно хотя бы ${min}.`,
  unavailable: "Сохранили трудные слова. Сейчас не удалось сравнить их с прочитанными книгами. Загляните позже.",
  noPattern: "Общей закономерности пока не видно. Можно потренировать слова из списка ниже.",
  count: (n: number, days: number) => `За последние ${days} дней встретилось ${n} ${wordsForm(n, "трудное слово", "трудных слова", "трудных слов")}.`,
  silent: "Не получилось включить озвучку. Проверьте интернет и попробуйте ещё раз.",
  recent: "Недавние трудные слова",
  note: "Учитываем слова от четырёх букв, которые ребёнок прочитал не с первой попытки или пропустил. Отдельные звуки не оцениваем. Чем больше ребёнок читает, тем точнее разбор.",
  listen: (word: string) => `Послушать слово «${word}»`,
  often: (n: number) => `, было трудным ${n} ${wordsForm(n, "раз", "раза", "раз")}`,
  evidence: (words: number, of: number, lift: number, all: boolean) => `Встречается в ${words} из ${of} ${wordsForm(of, "трудного слова", "трудных слов", "трудных слов")}. Это ${frequency(lift, "ru")} чаще, чем среди ${all ? "всех слов" : "слов такой же длины"} в прочитанных книгах.`,
  examples: "Примеры из чтения ребёнка", tip: "Что потренировать.",
};
const kkLabels: typeof labels = {
  title: "Дыбыстық талдау", languages: "Оқу тілі",
  empty: name => `${name} дауыстап оқығаннан кейін мұнда қиын сөздер мен жаттығуға арналған кеңестер шығады.`,
  comparing: "Қиын сөздерді оқылған кітаптардағы сөздермен салыстырып жатырмыз…",
  collecting: (n, min) => `Әзірге ${n} қиын сөз жиналды. Талдау үшін кемінде ${min} сөз қажет.`,
  unavailable: "Қиын сөздер сақталды. Әзірге оларды оқылған кітаптармен салыстыру мүмкін болмады. Кейінірек қарап көріңіз.",
  noPattern: "Әзірге ортақ заңдылық байқалмайды. Төмендегі сөздерді бірге оқып жаттығуға болады.",
  count: (n, days) => `Соңғы ${days} күнде ${n} қиын сөз кездесті.`,
  silent: "Дыбысты қосу мүмкін болмады. Интернет байланысын тексеріп, қайталап көріңіз.",
  recent: "Соңғы кездескен қиын сөздер",
  note: "Бала бірден оқи алмаған немесе өткізіп алған, кемінде төрт әріптен тұратын сөздер ескеріледі. Жеке дыбыстар бағаланбайды. Бала көбірек оқыған сайын талдау дәлірек болады.",
  listen: word => `«${word}» сөзін тыңдау`,
  often: n => `, ${n} рет қиындық туғызды`,
  evidence: (words, of, lift, all) => `${of} қиын сөздің ішінен ${words} мысал табылды. Бұл оқылған кітаптардағы ${all ? "барлық" : "ұзындығы бірдей"} сөздермен салыстырғанда ${frequency(lift, "kk")} жиі.`,
  examples: "Бала оқыған сөздерден мысалдар", tip: "Жаттығуға кеңес.",
};
const enLabels: typeof labels = {
  title: "Letters and sounds", languages: "Reading language",
  empty: name => `After ${name} reads aloud, you’ll see tricky words and practice tips here.`,
  comparing: "Comparing tricky words with the books your child has read…",
  collecting: (n, min) => `We’ve found ${n} tricky ${n === 1 ? "word" : "words"} so far. We need at least ${min} to spot a pattern.`,
  unavailable: "We saved the tricky words but couldn’t compare them with the books your child has read. Please check back later.",
  noPattern: "No clear pattern yet. Try reading the words below together.",
  count: (n, days) => `Your child found ${n} ${n === 1 ? "word" : "words"} tricky in the last ${days} days.`,
  silent: "Couldn’t play the audio. Check your connection and try again.",
  recent: "Recent tricky words",
  note: "We look at words of four letters or more that your child skipped or needed another try to read. Individual sounds aren’t scored. The more your child reads, the more precise the analysis becomes.",
  listen: word => `Listen to “${word}”`,
  often: n => `, found tricky ${n} times`,
  evidence: (words, of, lift, all) => `Appears in ${words} of ${of} tricky words. That’s ${frequency(lift, "en")} as often as in ${all ? "all words" : "words of the same length"} in the books your child has read.`,
  examples: "Examples from your child’s reading", tip: "Try this.",
};
export const PHONETIC_REPORT: Record<Language, typeof labels> = { ru: labels, kk: kkLabels, en: enLabels };
