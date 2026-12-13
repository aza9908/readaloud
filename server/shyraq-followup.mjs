// Small, self-contained continuations for when the conversation service is
// unavailable. The previous question supplies the missing subject of "yes",
// "blue", "because…" etc. Never interpolate a child's free text into speech.
// Keep each open question with a way to follow an unfamiliar answer. Use the
// same words for asking and matching, even after a short lead-in or a resume.
// Each entry holds the original question, a follow-up, and Shyraq’s own answer.
const smallTalk = {
  ru: [
    [
      "Что сегодня было интересного?",
      "Вот это денёк! Какой момент хочется пережить ещё раз?",
      "Больше всего мне понравилось, как мы вместе придумываем истории.",
    ],
    [
      "Какое у тебя любимое животное?",
      "Представим, что это животное умеет говорить. Что оно скажет тебе первым делом?",
      "Мне нравятся светлячки. Мы бы светили вдвоём!",
    ],
    [
      "Во что ты любишь играть?",
      "Можно я тоже сыграю? С чего начнём?",
      "Я люблю прятки, только мой свет всегда меня выдаёт!",
    ],
    [
      "Какая у тебя любимая еда?",
      "Представляю, как вкусно пахнет! С кем хочется разделить это блюдо?",
      "Я не ем, но мне очень нравится запах тёплых булочек.",
    ],
    [
      "Какой твой любимый цвет?",
      "Представь огонёк такого цвета. Где он мог бы жить?",
      "Мне нравится янтарный. Он похож на тёплый мёд!",
    ],
    [
      "Какие сказки ты любишь?",
      "Давай придумаем такую сказку вместе! С кого начнём?",
      "Люблю сказки про путешествия, особенно когда дорогу освещают звёзды.",
    ],
    [
      "Чем ты любишь заниматься в выходные?",
      "Мне бы тоже понравились такие выходные! Что для этого понадобится?",
      "Я бы устроил театр теней на стене!",
    ],
    [
      "Кем ты хочешь стать, когда вырастешь?",
      "Представь свой первый рабочий день. Что ты сделаешь первым делом?",
      "Я бы стал маяком и помогал кораблям найти дорогу.",
    ],
    [
      "Что тебя сегодня порадовало?",
      "Вот и я улыбаюсь! С кем хочется поделиться этой радостью?",
      "Мне радостно, когда мы читаем вместе!",
    ],
    [
      "А какое время года тебе нравится больше всего?",
      "Я уже представляю это время года. Что тебе больше всего нравится тогда делать?",
      "Я люблю зиму. На снегу мой свет видно издалека!",
    ],
  ],
  kk: [
    [
      "Бүгін не қызық болды?",
      "Қызық күн болыпты ғой! Қай сәтті тағы бір рет бастан кешіргің келеді?",
      "Бірге әңгіме ойлап тапқанымыз маған қатты ұнайды.",
    ],
    [
      "Сенің сүйікті жануарың қандай?",
      "Сол жануар сөйлей алады деп елестетші. Саған алдымен не айтар еді?",
      "Маған жарқырауық қоңыз ұнайды. Екеуіміз бірге жарқырар едік!",
    ],
    [
      "Қандай ойын ойнағанды ұнатасың?",
      "Мен де ойнайыншы! Алдымен не істейміз?",
      "Жасырынбақты жақсы көремін, бірақ жарығым мені бірден ұстап береді!",
    ],
    [
      "Сенің сүйікті тағамың не?",
      "Иісі қандай тамаша шығар! Бұл тағамды кіммен бөліскің келеді?",
      "Мен тамақ жемеймін, бірақ жаңа піскен бауырсақтың иісін жақсы көремін.",
    ],
    [
      "Қай түсті жақсы көресің?",
      "Сол түсті отты елестетші. Ол қайда тұрар еді?",
      "Маған алтын сары түс ұнайды. Ол балға ұқсайды!",
    ],
    [
      "Қандай ертегілерді ұнатасың?",
      "Ондай ертегіні бірге ойлап табайық! Алдымен қай кейіпкерді қосамыз?",
      "Саяхат туралы ертегілерді ұнатамын, әсіресе жолды жұлдыздар жарық қылса!",
    ],
    [
      "Демалыс күні не істегенді ұнатасың?",
      "Маған да демалысты осылай өткізген ұнар еді! Ол үшін бізге не қажет?",
      "Мен қабырғада көлеңке театрын көрсетер едім!",
    ],
    [
      "Үлкен болғанда кім болғың келеді?",
      "Жұмыстағы алғашқы күніңді елестетші. Ең алдымен не істер едің?",
      "Мен теңіз шамшырағы болып, кемелерге жол көрсетер едім.",
    ],
    [
      "Бүгін сені не қуантты?",
      "Күлкің маған да жұқты! Бұл қуанышыңды кіммен бөліскің келеді?",
      "Бірге кітап оқығанда көңілім көтеріледі!",
    ],
    [
      "Жылдың қай мезгілі саған көбірек ұнайды?",
      "Сол мезгілді елестетіп тұрмын. Ол кезде не істегенді ұнатасың?",
      "Маған қыс ұнайды. Қар үстінде жарығым алыстан көрінеді!",
    ],
  ],
  en: [
    [
      "What was the best part of your day?",
      "I wish I could have seen that! Which part would you like to do again?",
      "Making up stories together is my favourite part.",
    ],
    [
      "What's your favourite animal?",
      "Imagine that animal could talk. What would it say to you first?",
      "I love fireflies. We could glow together!",
    ],
    [
      "What games do you like to play?",
      "Can I play too? What do I do first?",
      "I love hide-and-seek, but my glow always gives me away!",
    ],
    [
      "What's your favourite food?",
      "That sounds delicious! Who would you share it with?",
      "I don’t eat, but I love the smell of warm bread.",
    ],
    [
      "What's your favourite colour?",
      "Imagine a flame that colour. Where would it live?",
      "I like amber. It reminds me of honey!",
    ],
    [
      "What kind of stories do you like?",
      "Let’s make up a story like that together! Who should be in it?",
      "I love adventure stories, especially when the stars light the way.",
    ],
    [
      "What do you like to do at the weekend?",
      "That sounds like my kind of weekend! What would we need to bring?",
      "I’d put on a shadow show on the wall!",
    ],
    [
      "What do you want to be when you grow up?",
      "Imagine your first day on the job. What would you do first?",
      "I’d be a lighthouse and help ships find their way home.",
    ],
    [
      "What made you smile today?",
      "Now I’m smiling too! Who would you like to share that with?",
      "Reading together makes me glow!",
    ],
    [
      "Which season do you like best?",
      "I can picture that season already. What’s your favourite thing to do then?",
      "I like winter. My glow shines so far across the snow!",
    ],
  ],
};

export const smallTalkQuestions = language => smallTalk[language].map(([question]) => question);

// Anchor the whole alternative, so a short stem can't mask its longer form
// (e.g. ит and итім) and partial matches inside another word don't count.
const wholeWord = ([pattern, ...replies]) => [new RegExp("^(?:" + pattern.source + ")$", "u"), ...replies];
const colours = [
  [/(?:красн(?:ый|ая|ое|ую|ым|ого)|қызыл|red)/u, "Как спелая клубника!", "Піскен құлпынай сияқты!", "Red like a ripe strawberry!"],
  [/(?:син(?:ий|яя|ее|юю|его|им|ие)|голуб(?:ой|ая|ое)|көк|blue)/u, "Цвет ясного неба!", "Ашық аспанның түсі ғой!", "Blue like a clear sky!"],
  [/(?:зелен(?:ый|ая|ое|ую|ым|ого)|жасыл|green)/u, "Как первый листочек весной!", "Көктемдегі алғашқы жапырақ сияқты!", "Green like the first leaf of spring!"],
  [/(?:желт(?:ый|ая|ое|ую|ым|ого)|сары|yellow)/u, "У нас с солнышком такой же цвет!", "Күн де, мен де осындай түстіміз!", "Yellow like the sun and my flame!"],
  [/(?:фиолетов(?:ый|ая|ое|ую|ым|ого)|күлгін|purple)/u, "Похоже на цвет спелой сливы!", "Піскен қара өріктің түсі сияқты!", "Purple like a ripe plum!"],
  [/(?:розов(?:ый|ая|ое|ую|ым|ого)|қызғылт|pink)/u, "Как облака на закате!", "Күн батардағы бұлттар сияқты!", "Pink like clouds at sunset!"],
].map(wholeWord);

const subjects = [
  [/(?:лис(?:а|у|е|ы|ой|ичк\p{L}*)|түлкі\p{L}*|fox(?:es)?)/u,
    "Лиса умеет удивлять! Какой её поступок тебе запомнился?", "Түлкі таңғалдыра біледі! Оның қай қылығы есіңде қалды?", "A fox can be full of surprises! What did the fox do that stood out to you?"],
  [/(?:заяц|зай\p{L}*|қоян\p{L}*|bunny|rabbit|hare)/u,
    "Представь, как зайчик навострил ушки. Что он услышал?", "Қоян құлағын тікірейте қалды. Ол не естіді екен?", "Imagine the rabbit pricking up its ears. What did it hear?"],
  [/(?:кошк\p{L}*|кот(?:а|ик|енок|енка|ы)?|мысық\p{L}*|мысығ\p{L}*|марғау\p{L}*|cats?|kittens?)/u,
    "Я уже представляю кошачьи усы! А что лучше для игры, клубок или мячик?", "Мұртты мысықты елестетіп тұрмын! Оған жіп орамы ұнай ма, әлде доп па?", "I can just imagine those whiskers! Would a cat prefer yarn or a ball?"],
  [/(?:собак\p{L}*|щен\p{L}*|пес|ит|иті\p{L}*|күші\p{L}*|dogs?|puppy|pup)/u,
    "Представляю, как виляет хвост! А во что любит играть собака?", "Иттің құйрығын бұлғап тұрғанын елестеттім! Ол не ойнағанды жақсы көреді?", "I can imagine that tail wagging! What does the dog like to play?"],
  [/(?:тигр(?:а|ы|енок)?|жолбарыс\p{L}*|tigers?)/u,
    "В высокой траве тигру помогают прятаться полоски. А где бы мы его заметили сразу?", "Жолбарыстың жолақтары биік шөпке жасырынуға көмектеседі. Оны қай жерден бірден көрер едік?", "A tiger’s stripes help it hide in tall grass. Where would it be easy to spot?"],
  [/(?:лев|льва|львенок|арыстан\p{L}*|lions?)/u,
    "У льва такая пышная грива! Как думаешь, что в ней может застрять?", "Арыстанның жалы қандай қалың! Оған не ілініп қалуы мүмкін?", "A lion has such a fluffy mane! What might get tangled in it?"],
  [/(?:дракон\p{L}*|айдаһар\p{L}*|dragons?)/u,
    "У меня тоже есть огонёк! А твой дракон летает или ходит пешком?", "Мен де кішкентай отпын! Сенің айдаһарың ұша ма, әлде жаяу жүре ме?", "I have a little flame too! Does your dragon fly or walk?"],
  [/(?:мяч\p{L}*|доп\p{L}*|ball|fetch)/u,
    "Мячик уже покатился! Кто первым его догонит?", "Доп домалап кетті! Оны кім бірінші қуып жетеді?", "There goes the ball! Who will catch it first?"],
  [/(?:пицц\p{L}*|pizza)/u,
    "Испечём пиццу в форме звезды! Какую начинку выберем?", "Жұлдыз пішінді пицца пісірейік! Үстіне не саламыз?", "Let’s make a star-shaped pizza! What toppings should we add?"],
  [/(?:футбол\p{L}*|football|soccer)/u,
    "Я бы подсвечивал ворота! Тебе больше нравится забивать голы или ловить мяч?", "Мен қақпаны жарық қылар едім! Гол соққан ұнай ма, әлде допты ұстаған ба?", "I could light up the goal! Would you rather score or make a save?"],
].map(wholeWord);

const book = /как тебе кни|нравится книжка|кітап саған ұнай|кітабы саған ұнай|how do you like it|do you like the book/u;
const feeling = /как (у тебя )?дела|как настроение|қалың қалай|көңіл күйің қалай|how are you|how.s your day/u;
const colour = /цвет|түст|қай түс|қандай түс|colou?r/u;
const why = /почему|за что|понрави|запомни|неге|ұнады|есіңде|why|what did you like|stood out/u;
const sad = /что случилось|не болғанын|what happened/u;
const uncertain = /^(?:не знаю|не уверен|білмеймін|білмедім|i (?:don['’]?t know|am not sure)|not sure)(?!\p{L})/u;
const negative = /^(?:нет|неа|не |мне не |жоқ|ұнама|ұнаған жоқ|no\b|nope|i (?:don['’]?t|didn['’]?t|dislike))/u;
const because = /^(?:потому|за то|он[ао]? хитр|хитр|себебі|өйткені|ол қу|because|he.s clever|she.s clever|it.s clever)/u;
const decline = {
  ru: /^(?:(?:я )?не (?:хочу|буду)(?: (?:об этом|отвечать|говорить|рассказывать|обсуждать|сейчас))*(?:[., ]+спасибо)?|давай (?:о другом|сменим тему)|нет[, ]+спасибо)$/u,
  kk: /^(?:(?:мен )?(?:жауап бергім|сөйлескім|әңгімелескім|айтқым) келмейді|басқа тақырып|жоқ[, ]+ра[хқ]мет)$/u,
  en: /^(?:(?:(?:i )?(?:don['’]?t want to|would rather not)|i['’]d rather not)(?: (?:answer|say|tell you|talk(?: about (?:that|it))?))?|(?:let['’]s )?change the subject|skip(?: it)?|no[, ]+thanks)$/u,
};
const acknowledgement = /^(?:ок|окей|ладно|понятно|хорошо|жақсы|жарайды|түсінікті|ok(?:ay)?|alright|sure)$/u;

export function changeSubject(language, asked) {
  if (!decline[language].test(asked.replace(/[.!?]+$/u, "").trim())) return;
  const text = {
    ru: "Хорошо, оставим это. Можешь выбрать другую тему.",
    kk: "Жарайды, қоя тұрайық. Басқа тақырыпты өзің таңдай аласың.",
    en: "Sure, we can skip that. You can pick another topic.",
  };
  return { text: text[language], mood: "calm" };
}

const askingBack = /(?:^|[ ,.!]+)(?:а у тебя(?: как(?: дела)?)?|а ты|өзің (?:ше|қалай)|өзіңнің қалың қалай|ал сен(?: ше)?|сен ше|and you|what about you|how about you|how are you)[ ?!.]*$/u;
const again = /^(?:а у тебя|а ты|өзің ше|ал сен|сен ше|and you|what about you|how about you)[ ?!.]*$/u;

export function continueConversation(language, asked, said, mood) {
  const index = { ru: 1, kk: 2, en: 3 }[language];
  const last = said.at(-1)?.toLowerCase() ?? "";
  if (!last) return;
  const choose = (ru, kk, en) => [ru, kk, en][index - 1];
  const say = (text, tone = "curious") => ({ text, mood: tone });
  const answer = asked.replace(/[.!?]+$/u, "").trim();
  const prompt = line => {
    const pair = smallTalk[language].find(([question]) => line?.toLowerCase().endsWith(question.toLowerCase()));
    if (pair) return { followUp: pair[1], ownReply: pair[2] };
  };
  const current = prompt(last);
  if (mood !== "sad" && (again.test(asked) || (feeling.test(last) && askingBack.test(asked)))) {
    const topic = current ?? (!feeling.test(last) && prompt(said.at(-2)));
    if (topic) return say(topic.ownReply, "cheerful");
    if (colour.test(last) || (!feeling.test(last) && colour.test(said.at(-2)?.toLowerCase() ?? ""))) return say(choose("Мне нравится янтарный, как мой огонёк.", "Маған өз жалынымдай алтын сары түс ұнайды.", "I like amber, the colour of my flame."), "cheerful");
    return say(choose("Мне радостно, когда мы читаем вместе!", "Бірге кітап оқығанда көңілім көтеріледі!", "Reading together makes me glow!"), "cheerful");
  }
  if (!last.includes("?") || mood === "asked" || mood === "sad") return;
  if (feeling.test(last) && /не очень|так себе|онша емес|онша жақсы емес|not (?:so |very )?(?:good|great|well)/u.test(answer)) {
    return say(choose("Я рядом. Хочешь рассказать, что случилось?", "Мен қасыңдамын. Не болғанын айтып бересің бе?", "I’m here with you. Do you want to tell me what happened?"), "gentle");
  }
  if (mood === "yes" && /отвечу первым|мен жауап берейін|me to go first/u.test(last)) {
    const previous = said.at(-2)?.toLowerCase() ?? "";
    const topic = prompt(previous);
    if (topic) return say(topic.ownReply, "cheerful");
    if (colour.test(previous)) return say(choose("Мне нравится янтарный. Он похож на тёплый мёд!", "Маған алтын сары түс ұнайды. Ол балға ұқсайды!", "I like amber. It reminds me of honey!"), "cheerful");
    return say(choose("Я бы выбрал что-то тёплое и доброе, как сказка перед сном.", "Мен ұйықтар алдындағы ертегідей жылы нәрсені таңдар едім.", "I’d pick something warm and cosy, like a bedtime story."), "gentle");
  }
  if (uncertain.test(answer)) {
    if (book.test(last) || why.test(last)) return say(choose("Давай вспомним начало. Кто появился первым?", "Басын еске түсірейік. Алғаш кім шықты?", "Let’s go back to the start. Who appeared first?"));
    return say(choose("Можно не спешить. Хочешь, я отвечу первым?", "Асықпайық. Алдымен мен жауап берейін бе?", "Take your time. Would you like me to go first?"), "gentle");
  }
  if (sad.test(last) && (mood === "no" || mood === "yes")) {
    return mood === "no" ? say(choose("Хорошо, я рядом. Можем просто посидеть вместе.", "Жарайды, қасыңдамын. Біраз бірге отырайық.", "That’s okay. I can just stay here with you."), "calm")
      : say(choose("Я слушаю. Расскажи столько, сколько хочется.", "Тыңдап отырмын. Қалағаныңша айтып бер.", "I’m listening. Tell me as much as you like."), "gentle");
  }

  // A correction can reverse the choice. Match only the replacement, and
  // prefer the last named option in "no, I meant blue" or "қызыл емес, көк".
  const corrected = answer.split(/(?:,?\s+а\s+|емес[ ,]+|(?:but|meant|instead)\s+)/u).at(-1);
  const words = corrected.match(/[\p{L}]+/gu) ?? [];
  const match = rows => {
    for (const word of [...words].reverse()) {
      const row = rows.find(([pattern]) => pattern.test(word));
      if (row) return row[index];
    }
  };
  const dislike = /ұнамайды|ұнамады|(?<!\p{L})не (?:понравил|нравит|люблю)|(?:don|didn)['’]?t (?:like|love)/u.test(answer);
  const no = negative.test(answer) || dislike;
  const correction = corrected !== answer || (!dislike && /^(нет|жоқ|no)[, ]+\p{L}/u.test(answer));
  if (no && !correction) {
    if (book.test(last)) return say(choose("Понимаю, эта история не зацепила. Что в ней хочется изменить?", "Бұл ертегі ұнамады екен. Нені өзгертер едің?", "That story didn’t win you over. What would you change?"), "gentle");
    if (dislike) return say(choose("Понимаю, вкусы у всех разные. А что тебе по душе?", "Түсіндім, әркімнің талғамы әртүрлі. Ал саған не ұнайды?", "We all like different things. What do you prefer?"), "gentle");
    if (mood === "no" && answer.split(/\s+/u).length <= 2) return say(choose("Ладно, не будем. Я послушаю тебя.", "Онда қоя тұрайық. Сені тыңдайын.", "Okay, we can leave that. I’m listening."), "calm");
  }
  if (feeling.test(last) && mood === "happy" && words.length <= 3 && !no) {
    return say(choose("Я даже засиял! Что тебя сегодня порадовало?", "Мен де жарқырап кеттім! Бүгін сені не қуантты?", "That makes me glow! What made you smile today?"), "cheerful");
  }
  if (because.test(answer) && (why.test(last) || book.test(last))) {
    if (/хитр|қу |ол қу|clever|sly/u.test(answer)) return say(choose("Хитрость иногда помогает найти выход. Как можно помочь герою?", "Тапқырлық кейде қиындықтан құтқарады. Сен кейіпкерге қалай көмектесер едің?", "Being clever can get you out of a tight spot. How would you help the character?"));
    return say(choose("Теперь я понимаю, почему это важно для тебя. Что хочется изменить в этой истории?", "Енді түсіндім. Осы оқиғада нені өзгертер едің?", "Now I see why that mattered to you. What would you change in the story?"));
  }
  if (/в (?:прятки|догонялки)|hide.and.seek|жасырынбақ/u.test(last) && /прятк|hide|жасырынбақ/u.test(answer)) {
    return say(choose("В прятках меня сразу выдаст свет! Как мне спрятать огонёк?", "Жасырынбақта жарығым бірден көрініп қалады! Қалай тығылсам екен?", "My glow would give me away in hide-and-seek! How could I hide it?"));
  }
  if (/помочь герою|кейіпкерге қалай|help the character/u.test(last) && !no) {
    return say(choose("Вот это добрый поступок! Как думаешь, что герой скажет в ответ?", "Қандай мейірімді іс! Кейіпкер саған не дер еді?", "That’s a kind thing to do! What do you think the character would say?"), "proud");
  }
  if (/герой скажет|кейіпкер саған не дер|character would say/u.test(last)) {
    return say(choose("У нас получился свой конец сказки!", "Ертегінің соңын өзіміз ойлап таптық!", "We’ve made up our own ending!"), "proud");
  }
  if (/дракон|айдаһар|dragon/u.test(last) && /бумаг|бумаж|қағаз|paper/u.test(answer)) {
    return say(choose("Бумажный дракон! Построим ему замок из бумаги?", "Қағаз айдаһар екен ғой! Оған қағаздан қамал жасаймыз ба?", "A paper dragon! Shall we fold it a little paper castle?"), "excited");
  }
  if (/замок|қамал|castle/u.test(last) && /пещер|үңгір|cave/u.test(answer)) {
    return say(choose("Значит, пещера! Какое сокровище там спрячем?", "Онда үңгір болсын! Ішіне қандай қазына жасырамыз?", "A cave it is! What treasure shall we hide inside?"));
  }
  if (/кто первым|кім бірінші|who will catch/u.test(last) && !no) {
    return say(choose("Вот это скорость! Куда покатим мячик теперь?", "Неткен жылдамдық! Енді допты қайда домалатамыз?", "That was quick! Where shall we roll the ball next?"), "excited");
  }
  if (!no || correction) {
    const shade = match(colours);
    if (shade && (colour.test(last) || words.length <= 3 || correction)) {
      return say(shade + " " + choose("Что ещё бывает такого цвета?", "Тағы не осындай түсті болады?", "What else is that colour?"));
    }
    const subject = match(subjects);
    if (subject && !said.includes(subject)) return say(subject);
    if (subject && correction) return say(choose("Спасибо за поправку. Расскажешь об этом побольше?", "Түзеткеніңе рақмет. Толығырақ айтып бересің бе?", "Thanks for correcting me. Can you tell me a little more?"), "gentle");
  }
  if (/начинк|үстіне не|toppings/u.test(last) && !no) {
    return say(choose("Начинка готова, можно печь! Как назовём нашу пиццу?", "Енді пиццаны пісірейік! Оған қандай ат қоямыз?", "Our toppings are ready! What shall we call our pizza?"));
  }
  if (book.test(last) && (mood === "yes" || mood === "like" || mood === "happy")) {
    return say(choose("Рад, что тебе нравится! Кто из героев запомнился больше всего?", "Ұнағанына қуаныштымын! Қай кейіпкер есіңде қалды?", "I’m glad you like it! Which character stood out to you?"), "cheerful");
  }
  if (/что ещё бывает|тағы не осындай|what else is that colour/u.test(last)) return say(choose("А я представил, как всё вокруг стало такого цвета!", "Айналамның бәрі сол түске боялғанын елестеттім!", "I just imagined everything around us turning that colour!"), "cheerful");
  if (current && acknowledgement.test(answer)) {
    return say(choose("Хочешь, я отвечу первым?", "Алдымен мен жауап берейін бе?", "Would you like me to go first?"), "gentle");
  }
  if (!no && mood !== "yes" && words.length <= 6) {
    if (/когда вырастешь|үлкен болғанда|when you grow up/u.test(last)) {
      if (/врач|доктор|дәрігер|doctor/u.test(answer)) return say(choose("В твоей больнице для игрушек очередь! Как поможем мишке, у которого болит лапа?", "Ойыншықтар емханаңа кезекке тұрды! Табаны ауырған қонжыққа қалай көмектесеміз?", "The toys are lining up at your clinic! How can we help a teddy with a sore paw?"));
      if (/пожарн|өрт сөндір|firefighter/u.test(answer)) return say(choose("Вижу красную пожарную машину! Зачем ей такая длинная лестница?", "Қызыл өрт сөндіру көлігін елестеттім! Оған ұзын саты не үшін керек?", "I can picture a big red fire engine! What would you use its long ladder for?"));
    }
    if (current && !said.includes(current.followUp)) return say(current.followUp);
  }
  if (/кто из героев|кто тебе больше|қай кейіпкер|кім көбірек|which character|who do you like most/u.test(last) && !no) return say(choose("А какой поступок этого героя тебе запомнился?", "Сол кейіпкердің қай ісі есіңде қалды?", "Which part of that character’s story do you remember best?"));
}
