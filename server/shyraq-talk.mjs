/**
 * shyraq-talk.mjs — what Shyraq may say to a child. Shared by the Bookser server (the Gemini
 * route) and the app (its built-in replies), so both sides keep the same rules:
 *
 *  - childSafe(text): a question or an answer that a six-year-old should take to a parent, not
 *    to a flame: violence, drugs, sex, swearing, self-harm, personal details.
 *  - shortReply(text): at most two plain sentences; anything longer is not read aloud to a child.
 *  - scriptedReply(turn): Shyraq's own replies, used when no language model is configured, when
 *    it fails, and for any question the filter stops. He reacts to what the child said and asks
 *    one simple question back (nextQuestion, never the same twice in a talk). He quotes the page
 *    only when asked about the book, and never invents facts about it.
 *
 * Shyraq is a small helper flame, not a person. Asked whether he is real, he says so kindly;
 * he never calls himself a model, a network or an intelligence to a child.
 */
import { hasProfanity } from "./profanity.mjs";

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
  // Swearing lives in profanity.mjs, shared with the speech server and the reading cursor.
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
  return !hasProfanity(plain) && !UNSAFE.some(pattern => pattern.test(plain));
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

/**
 * Shyraq's own lines. He talks like a warm, curious friend: he reacts to what the child said and
 * usually ends with one simple question, so the child always knows it is their turn. The book
 * comes up when the child asks about it, never on every turn, and a picture only when the page
 * really has one (turn.scene).
 */
const LINES = {
  ru: {
    hello: ["Привет! Как у тебя дела?", "Привет-привет! Что у тебя сегодня нового?", "Привет! Я так рад тебя слышать. Как настроение?"],
    who: "Я Шырақ, маленький огонёк-помощник, а не человек. А ты любишь сказки?",
    about: title => title ? `Эта книга называется «${title}».` : "Это наша книга.",
    here: quote => `Вот что здесь написано: «${quote}».`,
    next: "Что будет дальше, узнаем на следующей странице. Как думаешь, что там случится?",
    word: word => word ? `Давай скажем слово «${word}» медленно вместе: ${word}. Теперь ты!` : "Хочешь поиграть в слова? Скажи: давай потренируем слова!",
    picture: scene => `На картинке ${scene}`,
    hard: ["Ты молодец, что стараешься! Давай чуть передохнём и попробуем ещё раз.", "Трудное становится лёгким, если не сдаваться. Я рядом!"],
    thanks: "Пожалуйста! Мне очень нравится с тобой болтать.",
    parent: "Об этом лучше спросить маму или папу. Давай поговорим о чём-нибудь другом?",
    unheard: "Я не расслышал. Скажи ещё раз, погромче.",
    readOn: "Читаем дальше?",
    react: {
      yes: ["Здорово!", "Ура!", "Вот это да!"],
      no: ["Понятно.", "Ничего страшного.", "Хорошо, я понял."],
      like: ["Как здорово, что ты это любишь!", "О, это и мне нравится!", "Звучит очень интересно!"],
      sad: ["Ох, понимаю тебя, я рядом.", "Бывает, не грусти, я с тобой."],
      happy: ["Ура, я так рад!", "Как здорово!", "Отлично!"],
      asked: ["Хороший вопрос!", "Интересный вопрос!", "Ого, вот это вопрос!"],
      other: ["Интересно!", "Вот это да!", "Понятно!", "Спасибо, что рассказываешь!"],
    },
    thinkBack: "А ты как думаешь?",
    sadAsk: "Хочешь рассказать, что случилось?",
    questions: ["Что сегодня было интересного?", "Какое у тебя любимое животное?", "Во что ты любишь играть?", "Какая у тебя любимая еда?",
      "Какой твой любимый цвет?", "Какие сказки ты любишь?", "Чем ты любишь заниматься в выходные?", "Кем ты хочешь стать, когда вырастешь?",
      "Что тебя сегодня порадовало?", "А какое время года тебе нравится больше всего?"],
    bookQuestions: title => [`Тебе нравится книжка «${title}»?`, "Кто тебе больше всех понравился в книжке?", "Как думаешь, что будет дальше?"],
  },
  kk: {
    hello: ["Сәлем! Қалың қалай?", "Сәлем-сәлем! Бүгін не жаңалық бар?", "Сәлем! Сені естігеніме қуаныштымын. Көңіл-күйің қалай?"],
    who: "Мен Шырақпын, кішкентай көмекші отпын, адам емеспін. Сен ертегі жақсы көресің бе?",
    about: title => title ? `Бұл кітаптың аты «${title}».` : "Бұл біздің кітабымыз.",
    here: quote => `Мұнда былай жазылған: «${quote}».`,
    next: "Әрі қарай не болатынын келесі беттен білеміз. Сен қалай ойлайсың, не болады?",
    word: word => word ? `«${word}» деген сөзді баяу бірге айтайық: ${word}. Енді сен!` : "Сөз ойнағың келе ме? Айт: сөз үйренейік!",
    picture: scene => `Суретте ${scene}`,
    hard: ["Тырысып жатқаның керемет! Сәл демалып, тағы көрейік.", "Берілмесең, қиын нәрсе оңай болады. Мен қасыңдамын!"],
    thanks: "Оқасы жоқ! Сенімен сөйлескен маған ұнайды.",
    parent: "Бұл туралы анаңнан немесе әкеңнен сұраған дұрыс. Басқа нәрсе туралы сөйлесейік пе?",
    unheard: "Мен естімей қалдым. Қаттырақ қайта айтшы.",
    readOn: "Әрі қарай оқимыз ба?",
    react: {
      yes: ["Керемет!", "Ура!", "Тамаша!"],
      no: ["Түсіндім.", "Ештеңе етпейді.", "Жарайды."],
      like: ["Мұны жақсы көретінің қандай тамаша!", "О, бұл маған да ұнайды!", "Өте қызық екен!"],
      sad: ["Түсінемін, мен қасыңдамын.", "Болады ондай, мұңайма, мен сенімен біргемін."],
      happy: ["Ура, қуанып тұрмын!", "Қандай керемет!", "Тамаша!"],
      asked: ["Жақсы сұрақ!", "Қызық сұрақ!", "Ого, қандай сұрақ!"],
      other: ["Қызық екен!", "Ойпырмай!", "Түсіндім!", "Айтып бергеніңе рақмет!"],
    },
    thinkBack: "Ал сен қалай ойлайсың?",
    sadAsk: "Не болғанын айтып бересің бе?",
    questions: ["Бүгін не қызық болды?", "Сенің сүйікті жануарың қандай?", "Қандай ойын ойнағанды ұнатасың?", "Сенің сүйікті тағамың не?",
      "Қай түсті жақсы көресің?", "Қандай ертегілерді ұнатасың?", "Демалыс күні не істегенді ұнатасың?", "Үлкен болғанда кім болғың келеді?",
      "Бүгін сені не қуантты?", "Жылдың қай мезгілі саған көбірек ұнайды?"],
    bookQuestions: title => [`«${title}» кітабы саған ұнай ма?`, "Кітапта саған кім көбірек ұнады?", "Әрі қарай не болады деп ойлайсың?"],
  },
  en: {
    hello: ["Hi! How are you today?", "Hello there! What's new with you today?", "Hi! I'm so happy to hear you. How are you feeling?"],
    who: "I'm Shyraq, a little helper flame, not a person. Do you like stories?",
    about: title => title ? `This book is called "${title}".` : "This is our book.",
    here: quote => `Here is what it says: "${quote}".`,
    next: "We'll find out what happens next on the next page. What do you think will happen?",
    word: word => word ? `Let's say the word "${word}" slowly together: ${word}. Now you!` : "Want to play with words? Just say: let's practise words!",
    picture: scene => `In the picture, ${scene}`,
    hard: ["Great job for trying! Let's take a little break and try again.", "Hard things get easy when you keep going. I'm right here!"],
    thanks: "You're welcome! I love chatting with you.",
    parent: "That's a good one to ask your mum or dad. Shall we talk about something else?",
    unheard: "I didn't catch that. Say it again, a little louder.",
    readOn: "Shall we read on?",
    react: {
      yes: ["Great!", "Hooray!", "Wow!"],
      no: ["I see.", "That's okay.", "Alright."],
      like: ["How cool that you love that!", "Oh, I like that too!", "That sounds so fun!"],
      sad: ["Oh, I understand, I'm right here.", "That happens, don't be sad, I'm with you."],
      happy: ["Hooray, I'm so glad!", "How wonderful!", "Brilliant!"],
      asked: ["Good question!", "What an interesting question!", "Ooh, great question!"],
      other: ["Interesting!", "Wow!", "I see!", "Thanks for telling me!"],
    },
    thinkBack: "What do you think?",
    sadAsk: "Do you want to tell me what happened?",
    questions: ["What was the best part of your day?", "What's your favourite animal?", "What games do you like to play?", "What's your favourite food?",
      "What's your favourite colour?", "What kind of stories do you like?", "What do you like to do at the weekend?", "What do you want to be when you grow up?",
      "What made you smile today?", "Which season do you like best?"],
    bookQuestions: title => [`Do you like the book "${title}"?`, "Who do you like most in the book?", "What do you think will happen next?"],
  },
};

/** What the child's words sound like, for a fitting reaction before the question. */
const MOODS = {
  ru: {
    yes: /^(да|ага|угу|конечно|ну да|да да)(?!\p{L})/u,
    no: /^(нет|неа|не-а|не знаю)(?!\p{L})/u,
    sad: /(грустно|плохо|обидно|скучно|боюсь|страшно|плакал|болит)/u,
    like: /(люблю|нравится|нравятся|обожаю|любимый|любимая|любимое)/u,
    happy: /(весело|хорошо|отлично|классно|супер|здорово|круто|нормально)/u,
    asked: /(\?$|^(а )?(почему|зачем|как|что|кто|где|когда|сколько|какой|какая|какое|какие|ты)(?!\p{L}))/u,
  },
  kk: {
    yes: /^(иә|ия|йә|әрине|ыхы|иа)(?!\p{L})/u,
    no: /^(жоқ|білмеймін)(?!\p{L})/u,
    sad: /(мұңды|жаман|қорқамын|қорқынышты|жыладым|ауырады|жалықтым)/u,
    like: /(жақсы көремін|ұнайды|сүйікті|ұнатамын)/u,
    happy: /(көңілді|жақсы|керемет|тамаша|супер|қалыпты)/u,
    asked: /(\?$|(неге|неліктен|қалай|кім|қайда|қашан|қанша|қандай)(?!\p{L})|(ма|ме|ба|бе|па|пе)\??$)/u,
  },
  en: {
    yes: /^(yes|yeah|yep|sure|of course|uh-huh)(?!\p{L})/u,
    no: /^(no|nope|nah|i don'?t know)(?!\p{L})/u,
    sad: /(sad|bad|bored|scared|afraid|cried|hurts|upset)/u,
    like: /(i (love|like)|favou?rite)/u,
    happy: /(happy|good|great|fine|fun|awesome|cool|okay)/u,
    asked: /(\?$|^(why|how|what|who|where|when|which|do you|are you|can you|is it)(?!\p{L}))/u,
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
    page: /(что (здесь |тут )?(происходит|случилось|написано)|что (делает|делают|сделал|сделала)|кто (это|такой|такая|здесь|тут)|в (книге|книжке|сказке)|на (странице|страничке))/u,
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
    page: /(не болып жатыр|не болды|не істеп жатыр|не істеді|не жазылған|бұл кім|кітапта|ертегіде|бетте)/u,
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
    page: /(what('s| is) (happening|going on)|what happened|what (does|do|did) .* do|who is (this|that|he|she|here)|in the (book|story)|on (this|the) page)/u,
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

/** Lower case, ё → е, no edge punctuation except a closing question mark. */
function folded(text) {
  return String(text ?? "").toLowerCase().replace(/ё/gu, "е").replace(/\s+/gu, " ").trim();
}

/**
 * One simple question to keep the talk going, never one Shyraq already asked in this talk.
 * The book's questions join the list only when a book is open.
 */
export function nextQuestion(language, { title, history, seed = 0 } = {}) {
  const lines = LINES[Object.hasOwn(LINES, language) ? language : "ru"];
  const pool = [...lines.questions, ...(title ? lines.bookQuestions(title) : [])];
  const said = (Array.isArray(history) ? history : []).filter(turn => turn?.role === "shyraq" && typeof turn.text === "string")
    .map(turn => turn.text).join(" ");
  const asked = (Array.isArray(history) ? history : []).filter(turn => turn?.role === "shyraq").length;
  const start = Math.abs(seed + asked * 7) % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const question = pool[(start + i) % pool.length];
    if (!said.includes(question)) return question;
  }
  return pool[start];
}

/** A short reaction to what the child said, then (usually) a question back. */
function chatReply(language, asked, seed, turn) {
  const lines = LINES[language];
  const moods = MOODS[language];
  const mood = ["yes", "no", "sad", "like", "happy", "asked"].find(name => moods[name].test(asked)) ?? "other";
  const reaction = pick(lines.react[mood], seed);
  // A child's own question gets it back: "And what do you think?" — a friend, not an encyclopedia.
  if (mood === "asked") return reaction + " " + lines.thinkBack;
  if (mood === "sad") return reaction + " " + lines.sadAsk;
  return reaction + " " + nextQuestion(language, { title: turn?.title, history: turn?.history, seed });
}

/**
 * Shyraq's built-in reply to a child.
 * turn: { language, question, title?, page?, word?, scene?, history? }. Always one or two short sentences.
 * The book is talked about only when the child asks about it; the picture only when there is one.
 */
export function scriptedReply(turn) {
  const language = Object.hasOwn(LINES, turn?.language) ? turn.language : "ru";
  const lines = LINES[language];
  const question = String(turn?.question ?? "").replace(/\s+/gu, " ").trim();
  const asked = folded(question);
  const seed = [...asked].reduce((sum, char) => sum + char.codePointAt(0), 0);
  if (!asked || !/[\p{L}]/u.test(asked)) return lines.unheard;
  if (!childSafe(question)) return lines.parent;
  const intents = INTENTS[language];
  const page = typeof turn.page === "string" ? turn.page.trim() : "";
  const scene = typeof turn.scene === "string" ? turn.scene.trim() : "";
  const quote = page ? shortReply(sentenceAbout(page, question), 1).replace(/[.!?…]+$/u, "") : "";
  if (intents.hello.test(asked)) return pick(lines.hello, seed);
  if (intents.who.test(asked)) return lines.who;
  if (intents.thanks.test(asked)) return lines.thanks;
  if (turn.title && intents.about.test(asked)) return shortReply(lines.about(turn.title) + (quote ? " " + lines.here(quote) : ""));
  if (page && intents.next.test(asked)) return lines.next;
  if (intents.hard.test(asked)) return pick(lines.hard, seed);
  if (scene && intents.picture.test(asked)) return shortReply(lines.picture(scene));
  if (intents.word.test(asked) && !intents.picture.test(asked)) return lines.word(turn.word);
  if (quote && intents.page.test(asked)) return shortReply(lines.here(quote) + " " + lines.readOn);
  return chatReply(language, asked, seed, turn);
}

/**
 * Two sentences for the voice, but a closing question survives: "That's great. Cats are soft.
 * Do you have one?" keeps "That's great. Do you have one?", so the child hears it is their turn.
 */
export function spokenReply(text) {
  const parts = sentences(text);
  if (parts.length > 2 && /\?[»”"')]*$/u.test(parts[parts.length - 1])) {
    const kept = parts[0] + " " + parts[parts.length - 1];
    return kept.length <= 240 ? kept : shortReply(parts[parts.length - 1], 1);
  }
  return shortReply(text);
}

/**
 * A model's answer, made fit for a child: two sentences, no machine talk, nothing unsafe.
 * Returns the scripted reply instead when the answer fails a rule.
 */
export function fitForChild(answer, turn) {
  const text = spokenReply(answer);
  if (!text) return scriptedReply(turn);
  if (!childSafe(text)) return LINES[Object.hasOwn(LINES, turn?.language) ? turn.language : "ru"].parent;
  if (MACHINE_TALK.test(text)) return LINES[Object.hasOwn(LINES, turn?.language) ? turn.language : "ru"].who;
  return text;
}
