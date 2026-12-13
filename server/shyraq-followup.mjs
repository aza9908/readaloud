// Small, self-contained continuations for when the conversation service is
// unavailable. The previous question supplies the missing subject of "yes",
// "blue", "because…" etc. Never interpolate a child's free text into speech.
const colours = [
  [/(?:красн(?:ый|ая|ое|ую|ым|ого)|қызыл|red)/u, "Как спелая клубника!", "Піскен құлпынай сияқты!", "Red like a ripe strawberry!"],
  [/(?:син(?:ий|яя|ее|юю|его|им|ие)|голуб(?:ой|ая|ое)|көк|blue)/u, "Цвет ясного неба!", "Ашық аспанның түсі ғой!", "Blue like a clear sky!"],
  [/(?:зелен(?:ый|ая|ое|ую|ым|ого)|жасыл|green)/u, "Как первый листочек весной!", "Көктемдегі алғашқы жапырақ сияқты!", "Green like the first leaf of spring!"],
  [/(?:желт(?:ый|ая|ое|ую|ым|ого)|сары|yellow)/u, "У нас с солнышком такой же цвет!", "Күн де, мен де осындай түстіміз!", "Yellow like the sun and my flame!"],
  [/(?:фиолетов(?:ый|ая|ое|ую|ым|ого)|күлгін|purple)/u, "Похоже на цвет спелой сливы!", "Піскен қара өріктің түсі сияқты!", "Purple like a ripe plum!"],
  [/(?:розов(?:ый|ая|ое|ую|ым|ого)|қызғылт|pink)/u, "Как облака на закате!", "Күн батардағы бұлттар сияқты!", "Pink like clouds at sunset!"],
];

const subjects = [
  [/(?:лис(?:а|у|е|ы|ой|ичк\p{L}*)|түлкі\p{L}*|fox(?:es)?)/u,
    "Лиса умеет удивлять! Какой её поступок тебе запомнился?", "Түлкі таңғалдыра біледі! Оның қай қылығы есіңде қалды?", "A fox can be full of surprises! What did the fox do that stood out to you?"],
  [/(?:заяц|зай\p{L}*|қоян\p{L}*|bunny|rabbit|hare)/u,
    "Представь, как зайчик навострил ушки. Что он услышал?", "Қоян құлағын тікірейте қалды. Ол не естіді екен?", "Imagine the rabbit pricking up its ears. What did it hear?"],
  [/(?:кошк\p{L}*|кот(?:а|ик|енок|енка|ы)?|мысық\p{L}*|мысығ\p{L}*|марғау\p{L}*|cats?|kittens?)/u,
    "Я уже представляю кошачьи усы! А что лучше для игры, клубок или мячик?", "Мұртты мысықты елестетіп тұрмын! Оған жіп орамы ұнай ма, әлде доп па?", "I can just imagine those whiskers! Would a cat prefer yarn or a ball?"],
  [/(?:собак\p{L}*|щен\p{L}*|пес|ит|иті\p{L}*|күші\p{L}*|dogs?|puppy|pup)/u,
    "Представляю, как виляет хвост! А во что любит играть собака?", "Иттің құйрығын бұлғап тұрғанын елестеттім! Ол не ойнағанды жақсы көреді?", "I can imagine that tail wagging! What does the dog like to play?"],
  [/(?:дракон\p{L}*|айдаһар\p{L}*|dragons?)/u,
    "У меня тоже есть огонёк! А твой дракон летает или ходит пешком?", "Мен де кішкентай отпын! Сенің айдаһарың ұша ма, әлде жаяу жүре ме?", "I have a little flame too! Does your dragon fly or walk?"],
  [/(?:мяч\p{L}*|доп\p{L}*|ball|fetch)/u,
    "Мячик уже покатился! Кто первым его догонит?", "Доп домалап кетті! Оны кім бірінші қуып жетеді?", "There goes the ball! Who will catch it first?"],
  [/(?:пицц\p{L}*|pizza)/u,
    "Испечём пиццу в форме звезды! Какую начинку выберем?", "Жұлдыз пішінді пицца пісірейік! Үстіне не саламыз?", "Let’s make a star-shaped pizza! What toppings should we add?"],
  [/(?:футбол\p{L}*|football|soccer)/u,
    "Я бы подсвечивал ворота! Тебе больше нравится забивать голы или ловить мяч?", "Мен қақпаны жарық қылар едім! Гол соққан ұнай ма, әлде допты ұстаған ба?", "I could light up the goal! Would you rather score or make a save?"],
];

const book = /как тебе кни|нравится книжка|кітап саған ұнай|кітабы саған ұнай|how do you like it|do you like the book/u;
const feeling = /как (у тебя )?дела|как настроение|қалың қалай|көңіл күйің қалай|how are you|how.s your day/u;
const colour = /цвет|түст|қай түс|қандай түс|colou?r/u;
const why = /почему|за что|понрави|запомни|неге|ұнады|есіңде|why|what did you like|stood out/u;
const sad = /что случилось|не болғанын|what happened/u;
const uncertain = /^(?:не знаю|не уверен|білмеймін|білмедім|i (?:don['’]?t know|am not sure)|not sure)(?!\p{L})/u;
const negative = /^(?:нет|неа|не |мне не |жоқ|ұнама|ұнаған жоқ|no\b|nope|i (?:don['’]?t|didn['’]?t|dislike))/u;
const because = /^(?:потому|за то|он[ао]? хитр|хитр|себебі|өйткені|ол қу|because|he.s clever|she.s clever|it.s clever)/u;
const again = /^(?:а у тебя|а ты|өзің ше|ал сен|сен ше|and you|what about you|how about you)[ ?!.]*$/u;

export function continueConversation(language, asked, said, mood) {
  const index = { ru: 1, kk: 2, en: 3 }[language];
  const last = said.at(-1)?.toLowerCase() ?? "";
  if (!last) return;
  const choose = (ru, kk, en) => [ru, kk, en][index - 1];
  const say = (text, tone = "curious") => ({ text, mood: tone });
  const answer = asked.replace(/[.!?]+$/u, "").trim();
  if (again.test(asked)) {
    if (colour.test(last) || colour.test(said.at(-2)?.toLowerCase() ?? "")) return say(choose("Мне нравится янтарный, как мой огонёк.", "Маған өз жалынымдай алтын сары түс ұнайды.", "I like amber, the colour of my flame."), "cheerful");
    return say(choose("Мне радостно, когда мы читаем вместе!", "Бірге кітап оқығанда көңілім көтеріледі!", "Reading together makes me glow!"), "cheerful");
  }
  if (!last.includes("?") || mood === "asked" || mood === "sad") return;
  if (feeling.test(last) && /не очень|так себе|онша емес|онша жақсы емес|not (?:so |very )?(?:good|great|well)/u.test(answer)) {
    return say(choose("Я рядом. Хочешь рассказать, что случилось?", "Мен қасыңдамын. Не болғанын айтып бересің бе?", "I’m here with you. Do you want to tell me what happened?"), "gentle");
  }
  if (mood === "yes" && /отвечу первым|мен жауап берейін|me to go first/u.test(last)) {
    const previous = said.at(-2)?.toLowerCase() ?? "";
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
      const row = rows.find(([pattern]) => pattern.exec(word)?.[0] === word);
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
  if (colour.test(last) && !no && mood !== "yes" && words.length <= 2) return say(choose("Представь огонёк такого цвета. Где он мог бы жить?", "Сол түсті отты елестетші. Ол қайда тұрар еді?", "Imagine a flame that colour. Where would it live?"));
  if (/кто из героев|кто тебе больше|қай кейіпкер|кім көбірек|which character|who do you like most/u.test(last) && !no) return say(choose("А какой поступок этого героя тебе запомнился?", "Сол кейіпкердің қай ісі есіңде қалды?", "Which part of that character’s story do you remember best?"));
}
