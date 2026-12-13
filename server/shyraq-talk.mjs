/**
 * shyraq-talk.mjs — what Shyraq may say to a child. Shared by the Bookser server (the Gemini
 * route) and the app (its built-in replies), so both sides keep the same rules:
 *
 *  - childSafe(text): a question or an answer that a six-year-old should take to a parent, not
 *    to a flame: violence, drugs, sex, swearing, self-harm, personal details.
 *  - shortReply(text): at most two plain sentences, trimmed only between sentences (trimSpoken):
 *    Shyraq never stops in the middle of a sentence.
 *  - scriptedReply(turn): Shyraq's own replies, used when no language model is configured, when
 *    it fails, and for any question the filter stops. He reacts to what the child said and asks
 *    one simple question back (nextQuestion, never the same twice in a talk). He quotes the page
 *    only when asked about the book, and never invents facts about it.
 *
 * Shyraq is a small helper flame, not a person. Asked whether he is real, he says so kindly;
 * he never calls himself a model, a network or an intelligence to a child.
 */
import { continueConversation } from "./shyraq-followup.mjs";
import { hasProfanity } from "./profanity.mjs";
import { FUN_FACTS, GAMES, RIDDLES, TOPICS } from "./shyraq-topics.mjs";

/**
 * How Shyraq feels in a line, for his voice (speech/guide-voice.js maps it to voice settings or an
 * audio tag). The chat model picks one per answer; scripted lines carry their own.
 */
export const VOICE_MOODS = ["cheerful", "curious", "gentle", "excited", "calm", "proud"];
export const voiceMood = mood => VOICE_MOODS.includes(mood) ? mood : "gentle";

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

/** What Shyraq says in one breath: about this many characters (two short sentences). */
export const SPOKEN_CHARS = 240;
/**
 * One sentence longer than SPOKEN_CHARS is still said whole up to this length: cutting it in the
 * middle is what made Shyraq "not finish his words" (2026-12-10). Only a sentence longer than this
 * is cut, and then at a clause boundary.
 */
export const SENTENCE_CHARS = 320;

const CLOSED = /[.!?…][»”"')]*$/u;
const ASKS = /\?[»”"')]*$/u;

/**
 * The finished sentences of a text: a trailing fragment without closing punctuation (a model reply
 * cut off by its token limit, "Барсик любит спать на бата") is dropped, never said aloud.
 */
export function completeSentences(text) {
  const parts = sentences(text);
  while (parts.length && !CLOSED.test(parts[parts.length - 1])) parts.pop();
  return parts.join(" ");
}

/** A sentence too long for one breath, cut at its last clause boundary (a comma, a colon) before `limit`. */
function clauseCut(sentence, limit) {
  const cut = sentence.slice(0, limit);
  const clause = Math.max(cut.lastIndexOf(", "), cut.lastIndexOf("; "), cut.lastIndexOf(": "), cut.lastIndexOf(" — "));
  if (clause > limit / 3) return cut.slice(0, clause).replace(/[\s,;:—-]+$/u, "") + ".";
  return cut.replace(/\s+\S*$/u, "") + "…";
}

/**
 * At most `limit` sentences and about `chars` characters, trimmed only between sentences.
 * keepQuestion: a closing question survives ("That's great. Cats are soft. Do you have one?" keeps
 * "That's great. Do you have one?"), so the child hears that it is their turn. When the sentences
 * are too long together, the ones before the closing question go first. A single sentence is said
 * whole up to SENTENCE_CHARS.
 */
export function trimSpoken(text, { limit = 2, chars = SPOKEN_CHARS, keepQuestion = false } = {}) {
  const parts = sentences(text);
  if (!parts.length) return "";
  let kept = parts.slice(0, limit);
  if (keepQuestion && parts.length > limit && ASKS.test(parts[parts.length - 1])) {
    kept = [...parts.slice(0, Math.max(0, limit - 1)), parts[parts.length - 1]];
  }
  while (kept.length > 1 && kept.join(" ").length > chars) {
    if (keepQuestion && ASKS.test(kept[kept.length - 1])) kept.splice(kept.length - 2, 1);
    else kept.pop();
  }
  const out = kept.join(" ");
  return out.length <= Math.max(chars, SENTENCE_CHARS) ? out : clauseCut(out, chars);
}

/** At most `limit` sentences and about 240 characters: what Shyraq reads aloud in one breath. */
export function shortReply(text, limit = 2) {
  return trimSpoken(text, { limit });
}

/**
 * Shyraq's own lines. He talks like a warm, curious friend: he reacts to what the child said and
 * usually ends with one simple question, so the child always knows it is their turn. The book
 * comes up when the child asks about it, never on every turn, and a picture only when the page
 * really has one (turn.scene).
 */
export const LINES = {
  ru: {
    hello: ["Привет! Как у тебя дела?", "Привет-привет! Что у тебя сегодня нового?", "Привет! Я так рад тебя слышать, как настроение?"],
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
      yes: ["Здорово!", "Ура!", "Отлично!", "Класс!", "Вот и хорошо!"],
      no: ["Понятно.", "Ничего страшного.", "Хорошо, я понял.", "Ясно, так бывает."],
      like: ["О, это и мне нравится!", "Звучит очень интересно!", "Здорово, когда есть любимое дело!", "Мне бы тоже такое понравилось!"],
      sad: ["Ох, понимаю тебя, я рядом.", "Бывает, не грусти, я с тобой.", "Я рядом, давай погреемся вместе, я ведь тёплый огонёк."],
      happy: ["Ура, я так рад!", "Отлично!", "Вот это настроение!", "Я прямо засиял от радости!"],
      asked: ["Хороший вопрос!", "Интересный вопрос!", "Ммм, надо подумать.", "Я тоже часто об этом думаю."],
      other: ["Интересно!", "Понятно!", "Спасибо, что рассказываешь!", "Вот оно что!", "Ммм, любопытно."],
    },
    thinkBack: ["А ты как думаешь?", "Мне интересно, а ты как думаешь?", "Давай угадаем вместе: как думаешь, почему?"],
    riddleRight: ["Правильно, молодец! Хочешь ещё одну загадку?", "Верно, вот это смекалка! Загадать ещё?"],
    riddleReveal: [answer => `Ответ: ${answer}. Хочешь ещё одну загадку?`, answer => `Это ${answer}! Загадать ещё одну?`, answer => `Отгадка простая: ${answer}. Хочешь ещё загадку?`],
    riddleMore: /(ещ[её] (одну )?загадк|загадать ещ[её])/u,
    factFollow: ["Как тебе такое?", "Удивительно, правда?", "Хочешь, расскажу ещё?"],
    factMore: /расскажу ещ[её]/u,
    rhymeRight: ["Складно получилось, молодец!", "Ура, отличная рифма!"],
    rhymeTry: example => `Хм, почти! Например, «${example}».`,
    remember: { pet: say => `Как там ${say}?`, like: say => `Помню, ${say}, а что в этом самое интересное?` },
    wantsRiddle: /(загад|отгад)/u,
    wantsFact: /(интересн\S* факт|расскажи (что-нибудь|что нибудь|интересное|факт)|что-нибудь интересное)/u,
    wantsGame: /(поиграем|давай играть|давай поиграем|сыграем)/u,
    sadAsk: "Хочешь рассказать, что случилось?",
    questions: ["Что сегодня было интересного?", "Какое у тебя любимое животное?", "Во что ты любишь играть?", "Какая у тебя любимая еда?",
      "Какой твой любимый цвет?", "Какие сказки ты любишь?", "Чем ты любишь заниматься в выходные?", "Кем ты хочешь стать, когда вырастешь?",
      "Что тебя сегодня порадовало?", "А какое время года тебе нравится больше всего?"],
    bookQuestions: title => [`Тебе нравится книжка «${title}»?`, "Кто тебе больше всех понравился в книжке?", "Как думаешь, что будет дальше?"],
  },
  kk: {
    hello: ["Сәлем! Қалың қалай?", "Сәлем-сәлем! Бүгін не жаңалық бар?", "Сәлем! Сені естігеніме қуаныштымын, көңіл-күйің қалай?"],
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
      yes: ["Керемет!", "Ура!", "Тамаша!", "Өте жақсы!", "Міне, жақсы!"],
      no: ["Түсіндім.", "Ештеңе етпейді.", "Жарайды.", "Болады ондай."],
      like: ["О, бұл маған да ұнайды!", "Өте қызық екен!", "Сүйікті ісің болғаны қандай жақсы!", "Маған да осындай нәрсе ұнар еді!"],
      sad: ["Түсінемін, мен қасыңдамын.", "Болады ондай, мұңайма, мен сенімен біргемін.", "Мен қасыңдамын, бірге жылынайық, мен жылы отпын ғой."],
      happy: ["Ура, қуанып тұрмын!", "Тамаша!", "Көңіл-күйің керемет екен!", "Қуанғанымнан жарқырап кеттім!"],
      asked: ["Жақсы сұрақ!", "Қызық сұрақ!", "Ммм, ойланайық.", "Мен де бұл туралы жиі ойлаймын."],
      other: ["Қызық екен!", "Түсіндім!", "Айтып бергеніңе рақмет!", "Солай ма!", "Ммм, қызық."],
    },
    thinkBack: ["Ал сен қалай ойлайсың?", "Сенің ойыңша, неге?", "Бірге табайық: сен қалай ойлайсың?"],
    riddleRight: ["Дұрыс, жарайсың! Тағы бір жұмбақ айтайын ба?", "Дәл таптың, тапқырсың! Тағы жұмбақ айтайын ба?"],
    riddleReveal: [answer => `Жауабы: ${answer}. Тағы бір жұмбақ айтайын ба?`, answer => `Бұл ${answer}! Тағы жұмбақ айтайын ба?`, answer => `Шешуі оңай: ${answer}. Тағы бір жұмбақ айтайын ба?`],
    riddleMore: /тағы (бір )?жұмбақ/u,
    factFollow: ["Қалай, қызық па?", "Таңғаларлық, солай ма?", "Тағы айтып берейін бе?"],
    factMore: /тағы айтып берейін/u,
    rhymeRight: ["Жақсы ұйқас, жарайсың!", "Ура, керемет ұйқас!"],
    rhymeTry: example => `Хм, кішкене қалды! Мысалы, «${example}».`,
    remember: { pet: say => `${say[0].toLocaleUpperCase("kk")}${say.slice(1)} қалай?`, like: say => `Есімде, ${say}, ең қызығы неде?` },
    wantsRiddle: /(жұмбақ)/u,
    wantsFact: /(қызық (дерек|нәрсе)|бірдеңе айт|қызықты айт)/u,
    wantsGame: /(ойнайық|ойын ойна)/u,
    sadAsk: "Не болғанын айтып бересің бе?",
    questions: ["Бүгін не қызық болды?", "Сенің сүйікті жануарың қандай?", "Қандай ойын ойнағанды ұнатасың?", "Сенің сүйікті тағамың не?",
      "Қай түсті жақсы көресің?", "Қандай ертегілерді ұнатасың?", "Демалыс күні не істегенді ұнатасың?", "Үлкен болғанда кім болғың келеді?",
      "Бүгін сені не қуантты?", "Жылдың қай мезгілі саған көбірек ұнайды?"],
    bookQuestions: title => [`«${title}» кітабы саған ұнай ма?`, "Кітапта саған кім көбірек ұнады?", "Әрі қарай не болады деп ойлайсың?"],
  },
  en: {
    hello: ["Hi! How are you today?", "Hello there! What's new with you today?", "Hi! I'm so happy to hear you, how are you feeling?"],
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
      yes: ["Great!", "Hooray!", "Brilliant!", "Yay!", "Good stuff!"],
      no: ["I see.", "That's okay.", "Alright.", "Fair enough."],
      like: ["Oh, I like that too!", "That sounds so fun!", "It's great to have a favourite thing!", "I think I'd love that too!"],
      sad: ["Oh, I understand, I'm right here.", "That happens, don't be sad, I'm with you.", "I'm right here, let's warm up together, I'm a cosy flame."],
      happy: ["Hooray, I'm so glad!", "How wonderful!", "What a great mood!", "I'm glowing with joy!"],
      asked: ["Good question!", "What an interesting question!", "Hmm, let me think.", "I wonder about that a lot too."],
      other: ["Interesting!", "I see!", "Thanks for telling me!", "Oh, really?", "Ooh, how curious."],
    },
    thinkBack: ["What do you think?", "I'm curious, what do you think?", "Let's guess together: why do you think?"],
    riddleRight: ["That's right, well done! Want another riddle?", "Yes, clever you! Shall I ask another one?"],
    riddleReveal: [answer => `It's ${answer}! Want another riddle?`, answer => `The answer is ${answer}. Shall I ask another one?`, answer => `Ha, it was ${answer}! Want another riddle?`],
    riddleMore: /(another riddle|another one\?)/u,
    factFollow: ["How cool is that?", "Amazing, right?", "Want to hear another one?"],
    factMore: /hear another one/u,
    rhymeRight: ["That rhymes, well done!", "Hooray, a perfect rhyme!"],
    rhymeTry: example => `Hmm, nearly! For example, ${example}.`,
    remember: { pet: say => `How is ${say}?`, like: say => `I remember ${say}, what's the best thing about it?` },
    wantsRiddle: /(riddle|guess something)/u,
    wantsFact: /(fun fact|tell me something|something interesting)/u,
    wantsGame: /(let'?s play|play a game)/u,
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

/** The first words of a line, folded, to compare how two replies begin. */
export function openerOf(text, count = 2) {
  return (folded(text).match(/[\p{L}\p{N}'-]+/gu) ?? []).slice(0, count).join(" ");
}

/** Shyraq's replies so far in this talk (history), oldest first. */
const saidBefore = history => (Array.isArray(history) ? history : [])
  .filter(turn => turn?.role === "shyraq" && typeof turn.text === "string").map(turn => turn.text);

/** How the last `count` replies of Shyraq began, newest last: the model is told not to start like this. */
export function recentOpeners(history, count = 3) {
  return saidBefore(history).slice(-count).map(text => {
    const first = sentences(text)[0] ?? "";
    return (first.split(/\s+/u).length <= 3 ? first : first.split(/\s+/u).slice(0, 3).join(" ")).replace(/[.!?…,]+$/u, "");
  }).filter(Boolean);
}

/**
 * From `list`, starting at `seed`, the first line that does not begin like any reply Shyraq gave in
 * this talk; the seeded one when all do.
 */
function freshPick(list, seed, history) {
  const used = new Set(saidBefore(history).flatMap(text => [openerOf(text, 1), openerOf(text, 2)]));
  for (let i = 0; i < list.length; i++) {
    const line = list[(Math.abs(seed) + i) % list.length];
    if (!used.has(openerOf(line, 1)) && !used.has(openerOf(line, 2))) return line;
  }
  return pick(list, seed);
}

/** A line from `list` not yet said in this talk (by its text), or undefined when all were. */
function unsaid(list, seed, history) {
  const said = saidBefore(history).join(" ");
  for (let i = 0; i < list.length; i++) {
    const line = list[(Math.abs(seed) + i) % list.length];
    if (!said.includes(line)) return line;
  }
  return undefined;
}

/** The riddle, rhyme or offer of Shyraq's last reply that the child is now answering. */
function pending(language, history) {
  const last = saidBefore(history).at(-1) ?? "";
  if (!last) return {};
  const lines = LINES[language];
  return {
    riddle: RIDDLES[language].find(riddle => last.includes(riddle.q)),
    rhyme: GAMES[language].rhymes.find(rhyme => last.includes(rhyme.q)),
    moreRiddles: lines.riddleMore.test(folded(last)),
    moreFacts: lines.factMore.test(folded(last)),
  };
}

function riddleTurn(language, seed, history) {
  const said = saidBefore(history).join(" ");
  const fresh = RIDDLES[language].map(item => item.q).filter(q => !said.includes(q));
  return fresh.length ? { text: freshPick(fresh, seed, history), mood: "curious" } : undefined;
}

function factTurn(language, seed, history) {
  const fact = unsaid(FUN_FACTS[language], seed, history);
  return fact ? { text: fact + " " + pick(LINES[language].factFollow, seed + saidBefore(history).length), mood: "excited" } : undefined;
}

function gameTurn(language, seed, history) {
  const games = GAMES[language];
  const options = seed % 2 ? [...games.imagine, ...games.rhymes.map(rhyme => rhyme.q)] : [...games.rhymes.map(rhyme => rhyme.q), ...games.imagine];
  const game = unsaid(options, seed, history);
  return game ? { text: game, mood: "cheerful" } : undefined;
}

/** A question about something the child told Shyraq earlier ("Как там твой кот Барсик?"), once per fact. */
function memoryQuestion(language, facts, history, asked) {
  const said = folded(saidBefore(history).join(" "));
  const recent = folded(saidBefore(history).slice(-2).join(" "));
  const lines = LINES[language];
  const known = (Array.isArray(facts) ? facts : []).filter(fact => typeof fact?.say === "string" && fact.say);
  // At most one memory question in three replies: a friend remembers, a quiz master repeats.
  if (known.some(fact => recent.includes(folded(fact.say)))) return undefined;
  for (const fact of known.slice().reverse()) {
    if (typeof fact?.say !== "string" || !fact.say || !childSafe(fact.say) || fact.say.length > 80) continue;
    if (said.includes(folded(fact.say)) || said.includes(folded(fact.value ?? ""))) continue;
    // Not about what the child has just talked about: that gets a reaction, not "how is it?".
    const lately = asked + " " + folded((Array.isArray(history) ? history : []).filter(item => item?.role === "child").slice(-2).map(item => item.text).join(" "));
    if ((folded(fact.value ?? "").match(/[\p{L}]{3,}/gu) ?? []).some(word => lately.includes(word))) continue;
    if (fact.kind === "pet") return lines.remember.pet(fact.say);
    if (fact.kind === "like") return lines.remember.like(fact.say);
  }
  return undefined;
}

const REACTION_MOODS = { yes: "cheerful", no: "calm", sad: "gentle", like: "excited", happy: "cheerful", asked: "curious", other: "curious" };

/**
 * A reaction to what the child said, then (usually) a question back. The reaction never begins
 * like an earlier reply of this talk; a topic the child mentions gets its own reaction and a
 * specific question; every few turns Shyraq brings a fun fact, a riddle or a tiny game, and he
 * comes back to what the child told him earlier.
 */
function chatReply(language, asked, seed, turn) {
  const lines = LINES[language];
  const history = turn?.history;
  const turns = saidBefore(history).length;
  const waiting = pending(language, history);
  const moods = MOODS[language];
  const mood = ["yes", "no", "sad", "like", "happy", "asked"].find(name => moods[name].test(asked)) ?? "other";
  const question = () => nextQuestion(language, { title: turn?.title, history, seed });

  // The child answers Shyraq's riddle or rhyme (a sad child is comforted first).
  const answer = waiting.riddle && mood !== "sad" && waiting.riddle.a.some(stem => asked.includes(stem));
  // A longer reply without the answer is the child changing the subject, not a wrong guess.
  if (waiting.riddle && mood !== "sad" && (answer || asked.split(/\s+/u).length <= 2)) {
    if (answer) return { text: freshPick(lines.riddleRight, seed, history), mood: "proud" };
    const reveals = lines.riddleReveal.map(reveal => reveal(waiting.riddle.answer));
    return { text: freshPick(reveals, seed, history), mood: "cheerful" };
  }
  if (waiting.rhyme && mood !== "no" && mood !== "sad") {
    const word = asked.match(/[\p{L}]+/gu)?.at(-1) ?? "";
    const rhymes = word.length >= 2 && word !== waiting.rhyme.word && word.slice(-2) === waiting.rhyme.word.slice(-2);
    return { text: (rhymes ? freshPick(lines.rhymeRight, seed, history) : lines.rhymeTry(waiting.rhyme.example)) + " " + question(),
      mood: rhymes ? "proud" : "gentle" };
  }
  if ((waiting.moreRiddles && mood === "yes") || lines.wantsRiddle.test(asked)) {
    const riddle = riddleTurn(language, seed, history);
    if (riddle) return riddle;
  }
  if ((waiting.moreFacts && mood === "yes") || lines.wantsFact.test(asked)) {
    const fact = factTurn(language, seed, history);
    if (fact) return fact;
  }
  if (lines.wantsGame.test(asked)) {
    const game = gameTurn(language, seed, history);
    if (game) return game;
  }

  const continuation = continueConversation(language, asked, saidBefore(history), mood);
  if (continuation) return continuation;

  // A child's own question gets it back: "And what do you think?" — a friend, not an encyclopedia.
  if (mood === "asked") return { text: freshPick(lines.react.asked, seed, history) + " " + pick(lines.thinkBack, seed + turns), mood: "curious" };
  if (mood === "sad") return { text: freshPick(lines.react.sad, seed, history) + " " + lines.sadAsk, mood: "gentle" };

  // A short answer may not repeat the subject. Keep the topic of our
  // last question for one more turn instead of starting a random game.
  const previous = saidBefore(history).at(-1) ?? "";
  const priorTopic = TOPICS[language].find(item => item.questions.some(q => previous.endsWith(q)));
  const named = TOPICS[language].find(item => item.match.test(asked));
  const topic = named ?? (mood === "other" && asked.split(/\s+/u).length <= 4 ? priorTopic : undefined);
  const reaction = topic && mood !== "no" ? freshPick(topic.reactions, seed, history) : freshPick(lines.react[mood], seed, history);
  const reactionMood = topic && mood !== "no" ? "excited" : REACTION_MOODS[mood];
  // Every few turns something of his own: what the child told him before, a fact, a riddle, a game.
  // Never instead of mirroring a topic the child brought: only after a short "да", "нет", "хорошо".
  if (turns >= 2 && !topic) {
    const remembered = memoryQuestion(language, turn?.facts, history, asked);
    if (remembered) return { text: reaction + " " + remembered, mood: "curious" };
    if (turns % 4 === 2 && ["yes", "no", "happy"].includes(mood)) {
      const special = [factTurn, riddleTurn, gameTurn][Math.floor(turns / 4) % 3](language, seed, history);
      if (special) return { text: special.text, mood: special.mood };
    }
  }
  const specific = topic ? unsaid(topic.questions, seed, history) : undefined;
  return { text: reaction + " " + (specific ?? question()), mood: reactionMood };
}

/**
 * Shyraq's built-in reply to a child, with the mood his voice says it in.
 * turn: { language, question, title?, page?, word?, scene?, history?, facts? }. One or two short sentences.
 * The book is talked about only when the child asks about it; the picture only when there is one.
 */
export function scriptedTurn(turn) {
  const language = Object.hasOwn(LINES, turn?.language) ? turn.language : "ru";
  const lines = LINES[language];
  const question = String(turn?.question ?? "").replace(/\s+/gu, " ").trim();
  const asked = folded(question);
  const seed = [...asked].reduce((sum, char) => sum + char.codePointAt(0), 0);
  const history = turn?.history;
  if (!asked || !/[\p{L}]/u.test(asked)) return { text: lines.unheard, mood: "gentle" };
  if (!childSafe(question)) return { text: lines.parent, mood: "calm" };
  const intents = INTENTS[language];
  const page = typeof turn.page === "string" ? turn.page.trim() : "";
  const scene = typeof turn.scene === "string" ? turn.scene.trim() : "";
  const quote = page ? shortReply(sentenceAbout(page, question), 1).replace(/[.!?…]+$/u, "") : "";
  if (intents.hello.test(asked)) return { text: freshPick(lines.hello, seed, history), mood: "cheerful" };
  if (intents.who.test(asked)) return { text: lines.who, mood: "cheerful" };
  if (intents.thanks.test(asked)) return { text: lines.thanks, mood: "cheerful" };
  if (turn.title && intents.about.test(asked)) return { text: shortReply(lines.about(turn.title) + (quote ? " " + lines.here(quote) : "")), mood: "curious" };
  if (page && intents.next.test(asked)) return { text: lines.next, mood: "curious" };
  if (intents.hard.test(asked)) return { text: freshPick(lines.hard, seed, history), mood: "gentle" };
  if (scene && intents.picture.test(asked)) return { text: shortReply(lines.picture(scene.replace(/[\s.!?…,;:]+$/u, "") + ".")), mood: "curious" };
  // "Загадай загадку" and "расскажи что-нибудь" are a game, not a question about a word or the page.
  const game = lines.wantsRiddle.test(asked) || lines.wantsFact.test(asked) || lines.wantsGame.test(asked) || Object.values(pending(language, history)).some(Boolean);
  if (!game && intents.word.test(asked) && !intents.picture.test(asked)) return { text: lines.word(turn.word), mood: "gentle" };
  if (!game && quote && intents.page.test(asked)) return { text: shortReply(lines.here(quote) + " " + lines.readOn), mood: "curious" };
  return chatReply(language, asked, seed, turn);
}

/** Shyraq's built-in reply as text (scriptedTurn without the mood). */
export function scriptedReply(turn) {
  return scriptedTurn(turn).text;
}

/**
 * Two sentences for the voice, but a closing question survives: "That's great. Cats are soft.
 * Do you have one?" keeps "That's great. Do you have one?", so the child hears it is their turn.
 */
export function spokenReply(text) {
  return trimSpoken(text, { keepQuestion: true });
}

/** Stock openers a talk may use once at most: said twice, they sound like a machine. */
const STOCK_OPENERS = {
  ru: ["как здорово", "ого", "это так весело", "вот это да", "ух ты", "здорово", "отлично", "класс", "супер", "какой интересный вопрос"],
  kk: ["керемет", "ойпырмай", "тамаша", "қандай керемет", "ого", "ой қандай", "жарайсың"],
  en: ["wow", "how cool", "that's so fun", "awesome", "great", "amazing", "oh wow", "what a great question"],
};

/**
 * A reply that would begin like one of Shyraq's earlier replies in this talk, or with a stock
 * opener he already used, loses that short first sentence when there is more to say.
 */
export function avoidRepeatedOpener(text, history, language) {
  const parts = sentences(text);
  if (parts.length < 2) return text;
  const first = parts[0];
  if (first.split(/\s+/u).length > 4) return text;
  const before = saidBefore(history);
  const firstFold = openerOf(first, 4);
  const stock = (STOCK_OPENERS[language] ?? []).find(opener => firstFold === opener || firstFold.startsWith(opener + " "));
  const repeated = before.some(reply => openerOf(reply, 2) === openerOf(first, 2) || openerOf(reply, 1) === openerOf(first, 1));
  const stockUsed = stock && before.some(reply => openerOf(reply, 4).startsWith(stock));
  // Repeating a pronoun or the subject may carry the actual answer.
  // Only discard a stock opener or an exact repeat of the first sentence.
  if (!stockUsed && !(repeated && before.some(reply => folded(sentences(reply)[0]) === folded(first)))) return text;
  const rest = parts.slice(1).join(" ");
  return rest[0] ? rest[0].toLocaleUpperCase() + rest.slice(1) : text;
}

const QUESTION_START = {
  ru: /^(а |и |ну )?(почему|зачем|как|что|кто|где|куда|откуда|когда|сколько|какой|какая|какое|какие|каким|какую|чей|чья|чем|кем|ты (любишь|хочешь|знаешь|умеешь|помнишь|видишь|слышишь)|хочешь|любишь|знаешь|можешь|у тебя есть|а у тебя|правда)(?!\p{L})/u,
  kk: /(?<!\p{L})(қандай|қалай|неге|неліктен|кім|кімді|кімге|қайда|қашан|не(?!\p{L})|нені|неше|қанша|қай(?!\p{L}))|(?<!\p{L})(ма|ме|ба|бе|па|пе|ше|ші)(?!\p{L})[^.]{0,20}$/u,
  en: /^(and |so )?(what|why|how|who|where|when|which|do|does|did|are|is|can|could|would|will|have|has|shall)(?!\p{L})/u,
};
/** Exclamations that start like a question: "Как здорово.", "How cool." stay as they are. */
const NOT_QUESTION = {
  ru: /^(как|какой|какая|какое|какие|что за) (же )?(здоров|интересн|классн|хорош|жаль|красив|весел|чудесн|замечательн|прекрасн|забавн|смешн|удивительн|круто|молод)/u,
  kk: /^(қандай|қалай) (керемет|тамаша|жақсы|қызық|әдемі|көңілді)/u,
  en: /^(how|what an?) (cool|fun|nice|great|lovely|wonderful|amazing|sweet|funny|interesting|clever|exciting)/u,
};
const JOINS = { ru: /,\s+(?=(а|и|но|потому что|поэтому) )/u, kk: /,\s+(?=(ал|бірақ|сосын|себебі|сондықтан) )/u, en: /,\s+(?=(and|but|so|because) )/u };

/**
 * Punctuation that a voice turns into intonation: a sentence that asks ends with "?", one "!" per
 * reply at most (the rest become "."), no emoji, and a sentence of more than 16 words is split at
 * a joining comma (", а", ", but") so it is said in two breaths.
 */
export function shapeSpoken(text, language) {
  const clean = String(text ?? "").replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/!+/gu, "!").replace(/\?+/gu, "?").replace(/[?!]{2,}/gu, "?").replace(/\.{3,}/gu, "…").replace(/\s+/gu, " ").trim();
  if (!clean) return "";
  const lang = Object.hasOwn(QUESTION_START, language) ? language : "ru";
  const out = [];
  for (const sentence of sentences(clean)) {
    const words = sentence.split(/\s+/u);
    const join = JOINS[lang].exec(sentence);
    if (words.length > 16 && join && join.index > 20 && sentence.length - join.index > 20) {
      const head = sentence.slice(0, join.index).replace(/[,;:\s]+$/u, "") + ".";
      const tail = sentence.slice(join.index).replace(/^[,\s]+/u, "");
      out.push(head, tail[0].toLocaleUpperCase() + tail.slice(1));
    } else out.push(sentence);
  }
  let exclaimed = false;
  return out.map(sentence => {
    let line = sentence;
    const body = folded(line).replace(/[.!?…]+$/u, "");
    if (/[.!]$/u.test(line) && QUESTION_START[lang].test(body) && !NOT_QUESTION[lang].test(body)) line = line.replace(/[.!]+$/u, "?");
    if (/!$/u.test(line)) {
      if (exclaimed) line = line.replace(/!+$/u, ".");
      exclaimed = true;
    }
    if (!/[.!?…»”"')]$/u.test(line)) line += ".";
    return line;
  }).join(" ");
}

/**
 * A model's answer, made fit for a child: shaped for the voice, two sentences, a fresh opener, no
 * machine talk, nothing unsafe. Returns the scripted reply instead when the answer fails a rule.
 */
export function fitForChild(answer, turn) {
  return fitReply(answer, turn).text;
}

/** fitForChild, and the mood to say it in when a rule replaced the answer (undefined when it stands). */
export function fitReply(answer, turn) {
  const language = Object.hasOwn(LINES, turn?.language) ? turn.language : "ru";
  const text = spokenReply(avoidRepeatedOpener(shapeSpoken(answer, language), turn?.history, language));
  if (!text) return scriptedTurn(turn);
  if (!childSafe(text)) return { text: LINES[language].parent, mood: "calm" };
  if (MACHINE_TALK.test(text)) return { text: LINES[language].who, mood: "cheerful" };
  return { text, mood: undefined };
}
