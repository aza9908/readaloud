// No provider, device storage, external imports or mutable state. This also runs in the client.
// A turn (including page, history, scene, word and facts) is always untrusted. Only the
// second argument, resolved by the caller from the editorial library, may supply quotations.
import { childSafe, LINES, scriptedTurn, sentences, shortReply } from "./shyraq-talk.mjs";
import { contentWords, sameWord } from "./retellGrade.mjs";

const clean = (s, n = 300) => typeof s === "string"
  ? s.slice(0, n).normalize("NFKC").replace(/[\p{Cf}\u0300\u0301]/gu, "").replace(/\s+/gu, " ").trim() : "";
const fold = s => s.toLowerCase().replace(/ё/gu, "е").replace(/[’‘]/gu, "'");
const say = (text, mood = "gentle") => ({ text: shortReply(text), mood });
const contact = /@|https?:|www\.|(?:\p{N}[\s().+-]*){6}|(?:мой|менің|my) (?:номер|нөмір|phone|school)(?!\p{L})/iu;
const safe = text => childSafe(text) && !contact.test(text);
const latest = (history, role) => history.slice().reverse().find(item => item.role === role)?.text;

const meaningRequest = {
  ru: /что (?:такое|значит|означает)|(?:объясни|объясните|значение) (?:мне )?(?:слово|слова)|как понять слово/u,
  kk: /деген(?:іміз)? не|деген сөз|мағынас|нені білдіреді|сөзін түсіндір/u,
  en: /\b(?:what (?:does|do|is)|what's|explain|define|meaning of)\b/u,
};
const token = /^[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*$/u;
const pointer = /^(?:это|этого|слово|мына|осы|бұл|сөз|сөздің|this|that|it|word|the)$/u;
function definitionQuery(turn) {
  const text = fold(clean(turn?.question));
  if (!Object.hasOwn(meaningRequest, turn?.language) || !meaningRequest[turn.language].test(text)) return;
  const quoted = text.match(/[«“"‘']([\p{L}\p{M}’'-]+)[»”"’']/u)?.[1];
  const spoken = text.replace(/[.?!,]+$/u, "").replace(/^bookser[, ]+/u, "");
  let word = quoted;
  if (!word) {
    if (turn.language === "en") {
      word = spoken.match(/(?:what does|what do) (?:the word )?([\p{L}'-]+) mean$/u)?.[1]
        ?? spoken.match(/(?:explain|define|meaning of|what is|what's) (?:the word |the |a |an )?([\p{L}'-]+)$/u)?.[1];
      // Keep "what does the fox do?" and "what is next?" on the story path.
      if (!word && !/(?:this|that|the) word|\bmean$/u.test(spoken)) return;
      if (/^(?:next|happening|your|there)$/u.test(word)) return;
    } else if (turn.language === "ru") {
      word = spoken.match(/(?:что такое|значит|означает|объясни(?:те)?|значение|понять) (?:мне )?(?:слово |слова )?([\p{L}-]+)$/u)?.[1];
    } else {
      word = spoken.match(/([\p{L}-]+) (?:деген(?:іміз)? не|деген сөз|нені білдіреді|сөзін түсіндір|сөзінің мағынасы)/u)?.[1];
    }
  }
  if (!word || pointer.test(word)) word = clean(turn.word, 65);
  return word.length <= 64 && token.test(word) && childSafe(word) ? word : "";
}

export const conversationWord = turn => definitionQuery(turn) ?? "";
export const asksMeaning = turn => definitionQuery(turn) !== undefined;

const copy = {
  ru: {
    why: /(?<!\p{L})(?:почему|зачем|из-за чего)(?!\p{L})/u,
    reason: /(?<!\p{L})(?:потому что|из-за|так как|ведь|чтобы|оттого что|поэтому|вот почему)(?!\p{L})/u,
    where: /(?<!\p{L})(?:где|куда|откуда)(?!\p{L})/u,
    place: /(?<!\p{L})(?:в|во|из|под|за|к|на|у|над|возле|около|из-за|через|вдоль|между) |(?:дома|домой|рядом|наверху|снаружи)(?!\p{L})/u,
    ask: /^(?:а )?(?:что|чем|кто|кому|кого|как|когда|како[йе]|какая|который)(?!\p{L})/u,
    summary: /^(?:что (?:тут |здесь )?(?:произошло|случилось|происходит)|о чем (?:эта )?(?:сказка|история|книга)|с чего все началось)[?.!]*$/u,
    noReason: "Здесь не сказано, почему. Какую причину можно предположить?",
    missing: "На этой странице я не нашёл ответа. Посмотрим вместе на соседнюю?",
    unknown: "Пока не знаю точного значения. Какое слово рядом даёт подсказку?",
    which: "Какое слово разобрать вместе?",
    age: "Я огонёк, и дни рождения у меня пока только в сказках. Что зажжём на праздничном торте?",
    feeling: "У меня сегодня искры от радости! Как у тебя дела?",
    colour: "Мой любимый цвет — янтарный, как у мёда на солнце. Какой твой любимый цвет?",
    help: "Могу подсказать слово или загадать загадку. Что выберешь?",
    next: "Давай попробуем угадать! Что может случиться дальше?",
    hint: n => `Подсказка в предложении номер ${n}. Прочитаем его ещё раз?`,
    light: "Я бы стал маяком для бумажного кораблика. Куда поплывём, к острову или к звёздам?",
    island: "На острове я подсвечу следы на песке. Как думаешь, кто их оставил?",
    stars: "Тогда наш кораблик станет ракетой! Что возьмём в полёт?",
    pride: "Вот это да, сколько старания! Какое слово теперь даётся легче?",
    cheer: "Бывает обидно, когда не получается. Давай начнём с одного слова?",
    comfort: "Я рядом. Можем немного помолчать или придумать добрую сказку.",
    close: "Хорошо, я рядом. Не будем спешить.",
  },
  kk: {
    why: /(?<!\p{L})(?:неге|неліктен|не үшін)(?!\p{L})/u,
    reason: /(?<!\p{L})(?:себебі|өйткені|үшін|сол себепті|сондықтан|деп)(?!\p{L})|(?:ған|ген|қан|кен)(?:дықтан|діктен)(?!\p{L})/u,
    where: /(?<!\p{L})(?:қайда|қайдан|қай жерде)(?!\p{L})/u,
    place: /\p{L}{2,}(?:да|де|та|те|ға|ге|қа|ке|дан|ден|тан|тен|нан|нен|нда|нде|ына|іне)(?!\p{L})/u,
    ask: /(?<!\p{L})(?:кім|кімге|кімді|не|қалай|қандай|қашан|нені|неше|қанша)(?!\p{L})/u,
    summary: /^(?:(?:мұнда |осында )?не болды|(?:бұл )?(?:ертегі|әңгіме|кітап) не туралы|оқиға қалай басталды)[?.!]*$/u,
    noReason: "Бұл бетте себебі айтылмаған. Сен қалай ойлайсың?",
    missing: "Бұл беттен жауабын таппадым. Келесі бетті бірге қарайық па?",
    unknown: "Бұл сөздің нақты мағынасын әзірге білмеймін. Қасындағы сөздерге қарап көрейік пе?",
    which: "Қай сөзді бірге талдайық?",
    age: "Мен кішкентай шырақпын, туған күнім тек ертегіде болады. Торттың үстіне не жағамыз?",
    feeling: "Қуаныштан жарқырап тұрмын! Өзіңнің қалың қалай?",
    colour: "Маған балдай алтын сары түс ұнайды. Қай түсті жақсы көресің?",
    help: "Сөздің мағынасын түсіндіре аламын немесе жұмбақ жасырамын. Қайсысын таңдайсың?",
    next: "Болжап көрейікші! Әрі қарай не болуы мүмкін?",
    hint: n => `Жауабын табу үшін мына сөйлемді қайта оқып көрейік. Сөйлем нөмірі — ${n}.`,
    light: "Мен қағаз кемеге жол көрсететін шам болар едім. Аралға жүземіз бе, әлде жұлдыздарға ұшамыз ба?",
    island: "Аралда құмдағы іздерге жарық түсіремін. Қалай ойлайсың, бұл ненің ізі?",
    stars: "Онда кемеміз зымыранға айналсын! Ғарышқа не аламыз?",
    pride: "Еңбегіңнің жемісін көрдің! Қай сөзді оқу енді оңай?",
    cheer: "Кейде оқу қиын болады. Бір сөзден бастайық па?",
    comfort: "Мен қасыңдамын. Біраз тынығайық немесе бірге қызық ертегі ойлап табайық.",
    close: "Жарайды, мен қасыңдамын. Асықпайық.",
  },
  en: {
    why: /\b(?:why|what for|how come)\b/u,
    reason: /\b(?:because|so that|in order to|that's why|that is why|therefore|to help|to save|to keep|to let|to get)\b/u,
    where: /\bwhere\b/u,
    place: /\b(?:in|on|under|above|at|by|over|out|from|into|inside|outside|behind|between|near|across|beside|home|to|through)\b/u,
    ask: /^(?:and )?(?:what|who|how|when|which|whose|did|was|were)\b/u,
    summary: /^what (?:(?:has )?happened(?: here| first)?|is (?:the|this) (?:book|story) about)[?.!]*$/u,
    noReason: "This page doesn’t tell us why. What might be the reason?",
    missing: "I couldn’t find that answer on this page. Shall we check the next one?",
    unknown: "I’m not sure what that word means here. Do the words next to it give us a clue?",
    which: "Which word shall we explore together?",
    age: "I’m a flame, so I only get birthdays in stories. What would we light on my cake?",
    feeling: "I’m glowing with joy! How are you?",
    colour: "I like amber, like honey in the sunlight. What’s your favourite colour?",
    help: "I can explain a word or tell you a riddle. Which would you like?",
    next: "Let’s make a prediction! What might happen next?",
    hint: n => `Try sentence number ${n}. Can you spot a clue?`,
    light: "I’d light the way for a paper boat. Shall we sail to an island or fly to the stars?",
    island: "I’ll light up the tracks in the sand on the island. Who do you think made them?",
    stars: "Then our boat can turn into a rocket! What shall we take into space?",
    pride: "Your practice paid off! Which word feels easier now?",
    cheer: "It’s okay to find reading hard. Can we start with just one word?",
    comfort: "I’m here. We can take a quiet moment or make up a gentle story together.",
    close: "Okay, I’m here. Take your time.",
  },
};

const filler = /^(?:здесь|написано|книге|сказке|этой|случилось|туралы|неликтен|нени|кайдан|истеди|кандай|айтшы|бетте|ертегиде|story|book|page|happened|about|would|could|here)$/u;
const words = (text, language) => contentWords(text, language).filter(word => !filler.test(word));
const roots = new Map(Object.entries({ found:"find", saw:"see", took:"take", gave:"give", ran:"run", went:"go", hid:"hide", brought:"bring", ate:"eat", built:"build", made:"make", left:"leave", flew:"fly", kept:"keep" }));
function matches(a, b, language) {
  if (language !== "en") return sameWord(a, b);
  const x = roots.get(a) ?? a, y = roots.get(b) ?? b;
  return x === y || [x, x+"s", x+"ed", x+"d", x+"ing", x.replace(/e$/u,"")+"ing"].includes(y);
}

function onPage(language, question, history, rawPage, publicPage) {
  const lines = copy[language];
  const page = publicPage || rawPage;
  if (!page) return;
  if (/^(?:что (?:будет )?дальше|(?:әрі қарай|содан кейін) не (?:болады|болмақ)|what(?:'s| happens| will happen) next)[?.!]*$/u.test(question)) return say(lines.next, "curious");
  const why = lines.why.test(question), where = lines.where.test(question);
  const summary = lines.summary.test(question);
  if (!why && !where && !summary && !lines.ask.test(question)) return;
  const parts = sentences(page);
  let wanted = words(question, language);
  // A bare “why?” can refer to the preceding question. Never treat history as evidence.
  if (!wanted.length && !summary) {
    const before = latest(history, "child");
    if (before) wanted = words(before, language);
  }
  if (!wanted.length && !summary) return;
  let best = -1, rank = 0, related = false;
  for (const [i, part] of parts.entries()) {
    const tokens = words(part, language);
    const found = wanted.filter(term => tokens.some(w => matches(term, w, language))).length;
    if (found > 0) related = true;
    if (!summary && found !== wanted.length) continue;
    const score = 1 + (why && lines.reason.test(fold(part)) || where && lines.place.test(fold(part)) ? 1 : 0);
    if (score > rank) { rank = score; best = i; }
  }
  if (best < 0) return related ? say(lines.missing) : undefined;
  const part = parts[best];
  if (why && !lines.reason.test(fold(part))) return say(lines.noReason, "curious");
  if (where && !lines.place.test(fold(part))) return say(lines.missing);
  // A private page can identify a sentence, but is never spoken back to the reader.
  if (!publicPage || !safe(part) || part.length > 210 || !/[.!…][»”"')]*$/u.test(part)) return say(lines.hint(best+1));
  return say(part);
}

export function privateConversation(turn, editorial = {}) {
  const language = Object.hasOwn(copy, turn?.language) ? turn.language : "ru";
  const lines = copy[language];
  const question = clean(turn?.question);
  const q = fold(question);
  if (!safe(question)) return say(LINES[language].parent, "calm");
  const history = (Array.isArray(turn?.history) ? turn.history.slice(-6) : [])
    .filter(entry => (entry?.role === "child" || entry?.role === "shyraq") && typeof entry.text === "string")
    .map(({role,text}) => ({role,text: clean(text)})).filter(entry => safe(entry.text));
  const last = latest(history, "shyraq");
  const word = definitionQuery(turn);
  if (word !== undefined) {
    if (!word) return say(lines.which);
    const entry = clean(editorial?.meaning, 320);
    return say(entry && safe(entry) ? entry : lines.unknown);
  }
  if (/сколько тебе лет|сен неше жастасың|жасың нешеде|how old are you/u.test(q)) return say(lines.age, "cheerful");
  if (/как (?:у тебя |твои )?дела|қалың қалай|жағдайың қалай|how are you/u.test(q)) return say(lines.feeling, "cheerful");
  if (/твой любимый цвет|какой цвет (?:тебе|ты)|(?:қай|қандай) түсті? (?:жақсы көресің|ұнатасың)|your favou?rite colou?r|what colou?r do you like/u.test(q)) return say(lines.colour, "cheerful");
  if (/что ты умеешь|не істей аласың|what can you do/u.test(q)) return say(lines.help, "curious");

  // Respond to a short choice only when our previous turn actually offered it.
  if (last === lines.light) {
    const answer = q.split(/,? а |емес[ ,]+|\b(?:but|instead|meant) /u).at(-1);
    if (/^(?:нет|не |жоқ|no\b|neither)|емес[.!]?$/u.test(answer)) return say(lines.close, "calm");
    if (/остров|арал|\bisland\b/u.test(answer)) return say(lines.island, "curious");
    if (/зв[её]зд|жұлдыз|\bstars?\b/u.test(answer)) return say(lines.stars, "excited");
  }
  if (/мне грустно|мне одиноко|көңілсізбін|көңілім жоқ|\bi(?:'m| am| feel) (?:sad|lonely)\b/u.test(q)) return say(lines.comfort);
  if (/не могу (?:про)?читать|не получается читать|оқи алмай|оқу қиын|\b(?:can't read|reading is hard)\b/u.test(q)) return say(lines.cheer);
  if (/я (?:сама? )?(?:прочитал|дочитал|справил)|оқып шықтым|оқып бітірдім|\bi (?:finished (?:the|my) book|read it (?:all|myself))\b/u.test(q)) return say(lines.pride, "proud");
  if (/придумай (?:мне )?(?:сказку|историю)|давай придумаем|ертегі (?:ойлап тап|құрастыр)|make up a story|invent a story/u.test(q)) return say(lines.light, "excited");

  const answer = onPage(language, q, history, clean(turn?.page, 6000), clean(editorial?.page, 6000));
  if (answer) return answer;
  // No caller-provided memory, title, word, picture or page reaches the interpolating helpers.
  return scriptedTurn({ language, question, history });
}
