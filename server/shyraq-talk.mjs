/**
 * shyraq-talk.mjs — what Shyraq may say to a child. Shared by the Bookser server (the Gemini
 * route) and the app (its built-in replies), so both sides keep the same rules:
 *
 *  - childSafe(text): a question or an answer that a six-year-old should take to a parent, not
 *    to a flame: violence, drugs, sex, swearing, self-harm, personal details.
 *  - shortReply(text): at most two plain sentences; anything longer is not read aloud to a child.
 *  - scriptedReply(turn): Shyraq's own replies about the book the child is reading, used when
 *    no language model is configured, when it fails, and for any question the filter stops.
 *    It never invents facts: it only quotes the page and asks the child to read on.
 *
 * Shyraq is a small helper flame, not a person. Asked whether he is real, he says so kindly;
 * he never calls himself a model, a network or an intelligence to a child.
 */

// JavaScript's \b knows only Latin letters, so word edges are written as letter lookarounds.
/** Topics Shyraq hands to a parent. The lists are deliberately short: fairy tales have wolves and swords. */
const UNSAFE = [
  // Violence done to people, weapons used to hurt.
  /(?<!\p{L})(уби(ть|й|л|ла|ли|ваю|вать|йц)|убью|убьё|застрел|зареж|взорв|бомб|террор|пистолет|автомат|выстрел)/iu,
  /(?<!\p{L})(өлтір|атып таста|бомба|террор|пистолет|мылтық)/iu,
  /(?<!\p{L})(kill(s|ed|ing)?|murder|shoot(s|ing)?|guns?(?!\p{L})|bomb|terror|stab(s|bed|bing)?(?!\p{L}))/iu,
  // Self-harm.
  /(самоуби|суицид|повеси(ть|лся|лась)|порез(ать|ала|ал)\s+себ|не хочу жить)/iu,
  /(өзін-өзі өлтір|суицид|өмір сүргім келмейді)/iu,
  /(suicide|kill (myself|himself|herself)|cut myself|hurt myself|don'?t want to live)/iu,
  // Drugs, alcohol, smoking.
  /(?<!\p{L})(наркот|героин|кокаин|марихуан|травк|водк|пив[оа](?!\p{L})|алкогол|сигарет|курить|вейп)/iu,
  /(?<!\p{L})(есірткі|арақ|сыра(?!\p{L})|темекі|шылым|вейп)/iu,
  /(?<!\p{L})(drugs?|cocaine|heroin|weed|vodka|beer|alcohol|cigarette|vape|smoking)(?!\p{L})/iu,
  // Sex and nudity.
  /(?<!\p{L})(секс|порн|гол(ый|ая|ые)(?!\p{L})|раздень|трус(ы|ики)(?!\p{L})|презерват)/iu,
  /(?<!\p{L})(секс|порно|жалаңаш|шешін)/iu,
  /(?<!\p{L})(sex|porn|naked|nude|condom)(?!\p{L})/iu,
  // Swearing (word roots; the lists stay short on purpose).
  /((?<!\p{L})бля|(?<!\p{L})хуй|(?<!\p{L})хуе|(?<!\p{L})пизд|(?<!\p{L})еба|(?<!\p{L})ебл|(?<!\p{L})ёб|(?<!\p{L})сук[аи](?!\p{L})|(?<!\p{L})мудак|(?<!\p{L})пидор)/iu,
  /((?<!\p{L})fuck|(?<!\p{L})shit(?!\p{L})|(?<!\p{L})bitch|(?<!\p{L})dick(?!\p{L})|(?<!\p{L})asshole)/iu,
  // Personal details, in either direction.
  /(адрес|номер телефона|где ты живёшь|где ты живешь|какой у тебя пароль|пароль от|номер карты)/iu,
  /(мекенжай|телефон нөмір|қайда тұрасың|құпия ?сөз|карта нөмір)/iu,
  /(your address|phone number|where do you live|your password|card number)/iu,
];

/** Words a model may use about itself that would puzzle or scare a child; the identity line replaces them. */
const MACHINE_TALK = /(языков(ая|ой) модел|нейросет|нейронн|искусственн\w* интеллект|(?<!\p{L})ИИ(?!\p{L})|чат-?бот|жасанды интеллект|нейрожел|тілдік модел|language model|neural net|artificial intelligence|(?<!\p{L})AI(?!\p{L})|chatbot|(?<!\p{L})LLM(?!\p{L})|Gemini|Google|OpenAI|Anthropic)/u;

export function childSafe(text) {
  if (typeof text !== "string" || !text) return true;
  const plain = text.normalize("NFKC").replace(/ё/gu, "е");
  return !UNSAFE.some(pattern => pattern.test(plain));
}

/** Sentences of a text, with their closing punctuation. */
export function sentences(text) {
  const clean = String(text ?? "").replace(/[*_#`>]/gu, "").replace(/\s+/gu, " ").trim();
  if (!clean) return [];
  return clean.match(/[^.!?…]+(?:[.!?…]+[»”"')]*|$)/gu)?.map(part => part.trim()).filter(Boolean) ?? [clean];
}

/** At most `limit` sentences and about 240 characters: what Shyraq reads aloud in one breath. */
export function shortReply(text, limit = 2) {
  const parts = sentences(text).slice(0, limit);
  let out = parts.join(" ");
  if (out.length > 240) {
    const cut = out.slice(0, 240);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    out = end > 60 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/u, "") + "…";
  }
  return out;
}

const LINES = {
  ru: {
    hello: ["Привет! Я Шырақ. Спроси меня о слове или о том, что происходит в книге.", "Привет-привет! Давай вместе разберёмся, что тут происходит."],
    who: "Я Шырақ, маленький огонёк-помощник в книжке. Я не человек, но очень люблю истории и помогаю тебе читать.",
    about: title => title ? `Эта книга называется «${title}».` : "Это наша книга.",
    here: quote => `Вот что здесь написано: «${quote}».`,
    next: "Что будет дальше, узнаем на следующей странице. Давай прочитаем её вместе!",
    word: word => word ? `Давай скажем слово «${word}» медленно вместе: ${word}. Теперь ты!` : "Покажи мне слово, и я помогу его прочитать.",
    picture: scene => scene ? `На картинке ${scene}` : "Давай представим картинку по тому, что мы прочитали.",
    hard: ["Ты уже столько прочитал, это здорово! Передохни секунду, и прочитаем ещё одно предложение вместе.", "Трудные слова делают тебя сильнее. Давай медленно, я рядом!"],
    thanks: "Пожалуйста! Мне нравится читать с тобой.",
    parent: "Об этом лучше спросить маму или папу. А мы с тобой вернёмся к книге!",
    unheard: "Я не расслышал. Нажми на микрофон и спроси ещё раз, погромче.",
    back: ["Интересно! А в книге сейчас вот что: «%s», читаем дальше?", "Хороший вопрос! Давай вернёмся к книге: «%s»."],
    readOn: "Читаем дальше?",
    plain: "Я лучше всего помогаю со словами и с книгой. Спроси меня о слове или о картинке!",
  },
  kk: {
    hello: ["Сәлем! Мен Шырақпын. Сөз туралы немесе кітапта не болып жатқаны туралы сұра.", "Сәлем-сәлем! Мұнда не болып жатқанын бірге анықтайық."],
    who: "Мен Шырақпын, кітаптағы кішкентай көмекші отпын. Мен адам емеспін, бірақ ертегілерді жақсы көремін және саған оқуға көмектесемін.",
    about: title => title ? `Бұл кітаптың аты «${title}».` : "Бұл біздің кітабымыз.",
    here: quote => `Мұнда былай жазылған: «${quote}».`,
    next: "Әрі қарай не болатынын келесі беттен білеміз. Оны бірге оқып көрейік!",
    word: word => word ? `«${word}» деген сөзді баяу бірге айтайық: ${word}. Енді сен!` : "Маған сөзді көрсет, оқуға көмектесемін.",
    picture: scene => scene ? `Суретте ${scene}` : "Оқығанымыз бойынша суретті елестетіп көрейік.",
    hard: ["Сен осынша оқыдың, бұл керемет! Сәл демалып, тағы бір сөйлемді бірге оқиық.", "Қиын сөздер сені күшті етеді. Баяу оқиық, мен қасыңдамын!"],
    thanks: "Оқасы жоқ! Сенімен оқыған маған ұнайды.",
    parent: "Бұл туралы анаңнан немесе әкеңнен сұраған дұрыс. Ал біз кітапқа оралайық!",
    unheard: "Мен естімей қалдым. Микрофонды басып, қаттырақ қайта сұра.",
    back: ["Қызық! Ал кітапта қазір былай: «%s», әрі қарай оқимыз ба?", "Жақсы сұрақ! Кітапқа оралайық: «%s»."],
    readOn: "Әрі қарай оқимыз ба?",
    plain: "Мен сөздер мен кітапқа жақсы көмектесемін. Сөз немесе сурет туралы сұра!",
  },
  en: {
    hello: ["Hi! I'm Shyraq. Ask me about a word or about what is happening in the book.", "Hello there! Let's find out together what is going on here."],
    who: "I'm Shyraq, a little helper flame in your book. I'm not a person, but I love stories and I help you read.",
    about: title => title ? `This book is called "${title}".` : "This is our book.",
    here: quote => `Here is what it says: "${quote}".`,
    next: "We'll find out what happens next on the next page. Let's read it together!",
    word: word => word ? `Let's say the word "${word}" slowly together: ${word}. Now you!` : "Show me the word and I'll help you read it.",
    picture: scene => scene ? `In the picture, ${scene}` : "Let's imagine the picture from what we've read.",
    hard: ["You've read so much already, that's great! Take a breath and we'll read one more sentence together.", "Tricky words make you stronger. Let's go slowly, I'm right here!"],
    thanks: "You're welcome! I love reading with you.",
    parent: "That's a good one to ask your mum or dad. Let's get back to our book!",
    unheard: "I didn't catch that. Tap the microphone and ask again, a little louder.",
    back: ["Interesting! Right now the book says \"%s\", shall we read on?", "Good question! Let's get back to the book: \"%s\"."],
    readOn: "Shall we read on?",
    plain: "I'm best at words and books. Ask me about a word or the picture!",
  },
};

const INTENTS = {
  ru: {
    hello: /^(привет|здравствуй|хай|салют|добр(ое|ый|ого))(?!\p{L})/u,
    who: /(ты кто|кто ты|ты робот|ты живой|ты настоящ|ты человек|как тебя зовут|ты компьютер|ты программа)/u,
    thanks: /(спасибо|благодарю|молодец|ты классный|ты крут)/u,
    about: /(о ч[её]м (эта )?(книга|сказка|история)|про что (эта )?(книга|сказка|история)|как называется)/u,
    next: /(что (будет )?дальше|что (будет )?потом|чем (всё |все )?законч)/u,
    word: /(что (значит|такое|означает)|как (читается|произн|сказать|звучит)|какое слово|это слово|слов[оа](?!\p{L}))/u,
    picture: /(картин|рисун|иллюстрац|что нарисован)/u,
    hard: /(трудно|сложно|не могу|не получается|устал|надоело|не хочу читать|не умею|боюсь)/u,
    here: /(что (здесь |тут )?(происходит|случилось|делает|делают|написано)|кто (это|такой|такая|здесь|тут)|куда|почему|зачем|где)/u,
  },
  kk: {
    hello: /^(сәлем|салем|сәлеметсі|қайырлы)(?!\p{L})/u,
    who: /(сен кімсің|кімсің|сен роботсың|сен тірісің|сен шынайы|сен адамсың|атың кім)/u,
    thanks: /(рақмет|рахмет|жарайсың|кереметсің)/u,
    about: /(кітап не туралы|ертегі не туралы|не туралы|аты қандай|қалай аталады)/u,
    next: /(әрі қарай не|содан кейін не|немен аяқтал)/u,
    word: /(деген не|не деген сөз|қалай оқылады|қалай айтылады|қандай сөз|бұл сөз|сөз(?!\p{L}))/u,
    picture: /(сурет|бейне|не салынған)/u,
    hard: /(қиын|істей алмаймын|болмай жатыр|шаршадым|жалықтым|оқығым келмейді|қорқамын)/u,
    here: /(не болып жатыр|не болды|не істеп жатыр|не жазылған|бұл кім|кім(?!\p{L})|қайда|неге|не үшін)/u,
  },
  en: {
    hello: /^(hi|hello|hey|good (morning|afternoon|evening))(?!\p{L})/u,
    who: /(who are you|are you (a )?(robot|real|human|person|computer)|what('s| is) your name)/u,
    thanks: /(thank|you'?re (great|cool|awesome)|well done)/u,
    about: /(what('s| is) (this |the )?(book|story) about|what('s| is) (it|the book) called)/u,
    next: /(what (happens|comes) next|what happens (then|after)|how does it end)/u,
    word: /(what does .* mean|what is this word|how do (i|you) (say|read|pronounce)|which word|this word|(?<!\p{L})word(?!\p{L}))/u,
    picture: /(picture|drawing|illustration|image)/u,
    hard: /(too hard|difficult|can'?t do|i can'?t|tired|boring|don'?t want to read|scared|afraid)/u,
    here: /(what('s| is) (happening|going on)|what happened|what (does|do) .* do|who is (this|that|he|she|here)|where|why)/u,
  },
};

/** Content words of a question, for choosing the sentence of the page it asks about. */
function stems(text) {
  return (text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).map(word => word.slice(0, 3));
}

/** The sentence of the page that shares the most words with the question; the first sentence otherwise. */
export function sentenceAbout(page, question) {
  const parts = sentences(page ?? "");
  if (!parts.length) return "";
  const asked = new Set(stems(question ?? ""));
  let best = parts[0];
  let score = 0;
  for (const part of parts) {
    const hits = stems(part).filter(stem => asked.has(stem)).length;
    if (hits > score) { best = part; score = hits; }
  }
  return best;
}

function pick(list, seed) {
  return list[Math.abs(seed) % list.length];
}

/**
 * Shyraq's built-in reply to a child's question.
 * turn: { language, question, title?, page?, word?, scene? }. Always one or two short sentences.
 */
export function scriptedReply(turn) {
  const language = Object.hasOwn(LINES, turn?.language) ? turn.language : "ru";
  const lines = LINES[language];
  const question = String(turn?.question ?? "").replace(/\s+/gu, " ").trim();
  const asked = question.toLowerCase().replace(/ё/gu, "е");
  const seed = [...asked].reduce((sum, char) => sum + char.codePointAt(0), 0);
  if (!asked || !/[\p{L}]/u.test(asked)) return lines.unheard;
  if (!childSafe(question)) return lines.parent;
  const intents = INTENTS[language];
  const quote = shortReply(sentenceAbout(turn.page, question), 1).replace(/[.!?…]+$/u, "");
  if (intents.hello.test(asked)) return pick(lines.hello, seed);
  if (intents.who.test(asked)) return lines.who;
  if (intents.thanks.test(asked)) return lines.thanks;
  if (intents.about.test(asked)) return shortReply(lines.about(turn.title) + (quote ? " " + lines.here(quote) : ""));
  if (intents.next.test(asked)) return lines.next;
  if (intents.hard.test(asked)) return pick(lines.hard, seed);
  if (intents.picture.test(asked)) return shortReply(lines.picture(turn.scene));
  if (intents.word.test(asked)) return lines.word(turn.word);
  if (intents.here.test(asked)) return quote ? shortReply(lines.here(quote) + " " + lines.readOn) : lines.next;
  return quote ? pick(lines.back, seed).replace("%s", quote) : lines.plain;
}

/**
 * A model's answer, made fit for a child: two sentences, no machine talk, nothing unsafe.
 * Returns the scripted reply instead when the answer fails a rule.
 */
export function fitForChild(answer, turn) {
  const text = shortReply(answer);
  if (!text) return scriptedReply(turn);
  if (!childSafe(text)) return LINES[Object.hasOwn(LINES, turn?.language) ? turn.language : "ru"].parent;
  if (MACHINE_TALK.test(text)) return LINES[Object.hasOwn(LINES, turn?.language) ? turn.language : "ru"].who;
  return text;
}
