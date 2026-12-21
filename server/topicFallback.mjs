// A second question gets a fresh detail. Only the public topic ID and the
// language select a pair. No reader text, history or profile is needed.
import { topics } from "./editorialTopics.mjs";

const replies = new Map([
  ["Why is the daytime sky blue?", {
    ru: ["Солнечный свет состоит из разных цветов. Воздух сильнее рассеивает голубой свет, и он приходит к нам со всех сторон.",
      "На закате свет проходит сквозь более толстый слой воздуха. Голубые лучи рассеиваются по пути, и мы видим больше красного."],
    kk: ["Күн сәулесінде түрлі түс бар. Ауа көк сәулені көбірек шашырататындықтан, ол бізге жан-жақтан жетеді.",
      "Күн батарда жарық ауада ұзағырақ жол жүреді. Көк сәуле жолда шашырап, қызыл түс айқынырақ көрінеді."],
    en: ["Sunlight has many colours. Air scatters blue light more than red, so blue reaches us from all over the sky.",
      "At sunset, light travels through more air. Much of the blue scatters away, leaving more red for us to see."],
  }],
  ["What makes a rainbow?", {
    ru: ["В капле дождя солнечный луч поворачивает, отражается и выходит наружу. Разные цвета выходят под разными углами, и появляется радуга.",
      "После дождя посмотри на небо, стоя спиной к солнцу. Если впереди ещё падают капли, можно увидеть радугу!"],
    kk: ["Күн сәулесі жаңбыр тамшысының ішінде сынып, шағылады. Әр түсті сәуле әртүрлі бағытта шығып, кемпірқосақ пайда болады.",
      "Жаңбырдан кейін күнге арқаңды беріп, аспанға қарашы. Алдыңда жаңбыр тамшылары әлі түсіп жатса, кемпірқосақ көрінуі мүмкін!"],
    en: ["Sunlight bends and bounces inside raindrops. Each colour comes out at a different angle, making a rainbow.",
      "Stand with your back to the sun after a shower. If there’s still rain ahead, you might spot a rainbow!"],
  }],
  ["Why do stars twinkle?", {
    ru: ["Звёздный свет проходит сквозь движущийся воздух. Луч то и дело меняет направление, и звезда кажется то ярче, то тусклее.",
      "У самого горизонта свет проходит сквозь более толстый слой воздуха. Поищи там звезду, которая особенно сильно мерцает!"],
    kk: ["Жұлдыз сәулесі қозғалып тұрған ауадан өткенде бағытын сәл өзгертеді. Сондықтан жұлдыз бірде жарқырап, бірде бәсеңдеп көрінеді.",
      "Көкжиекке жақын жұлдыздың сәулесі ауаның қалың қабатынан өтеді. Ондай жұлдыз көбіне қаттырақ жымыңдайды."],
    en: ["Moving air bends starlight a little differently every moment. That makes a star look brighter, then dimmer.",
      "Light from stars near the horizon passes through more air. See if those stars twinkle more than the ones overhead!"],
  }],
  ["Why does the moon appear to change shape?", {
    ru: ["Солнце освещает половину Луны. Луна движется вокруг Земли, и мы видим то больше, то меньше её светлой половины.",
      "Нарисуй Луну сегодня и через несколько дней. Интересно, как изменится светлая часть?"],
    kk: ["Күн Айдың бір жартысын жарық қылады. Ай Жерді айналғанда, бізге сол жарық бөліктің бірде көбі, бірде азы көрінеді.",
      "Бүгін Айдың суретін салып көрші. Бірнеше күннен кейін оның жарық бөлігі қалай өзгерер екен?"],
    en: ["The sun lights up half the moon. As the moon circles Earth, we see more or less of that bright half.",
      "Draw the moon tonight and again in a few days. How much of the bright side can you see each time?"],
  }],
  ["How do birds fly?", {
    ru: ["Крылья птицы направляют воздух вниз. В ответ воздух подталкивает птицу вверх и удерживает её в полёте.",
      "Орёл может долго кружить без единого взмаха крыльев. Его поднимает поток тёплого воздуха!"],
    kk: ["Құс қанатымен ауаны төмен қарай итереді. Ал ауа құсты жоғары көтеріп, әуеде ұстап тұрады.",
      "Бүркіт қанатын қақпай ұзақ қалықтай алады. Оны жоғары көтерілген жылы ауа ағыны демеп тұрады!"],
    en: ["A bird’s wings push air down. The air pushes back up on the wings and keeps the bird aloft.",
      "An eagle can circle without flapping for a long time. Rising warm air gives it a lift!"],
  }],
  ["Why do cats purr?", {
    ru: ["Кошки часто мурлычут, когда им уютно. Иногда они так успокаивают себя, если им тревожно.",
      "Котята умеют мурлыкать ещё до того, как откроют глаза. Так они общаются с мамой."],
    kk: ["Мысық көбіне жайланып жатқанда пырылдайды. Кейде мазасызданғанда да пырылдап, өзін тыныштандырады.",
      "Марғаулар көзі ашылмай тұрып-ақ пырылдай алады. Олар анасымен осылай тілдеседі."],
    en: ["Cats often purr when they feel cosy. Sometimes they purr to calm themselves when they’re worried.",
      "Kittens can purr before they even open their eyes. It’s one way they communicate with their mother."],
  }],
  ["Where does rain come from?", {
    ru: ["В облаке крошечные капельки воды соединяются. Когда капли становятся достаточно тяжёлыми, они падают дождём.",
      "А откуда вода в облаках? Вода испаряется с земли и водоёмов, а в прохладном воздухе пар превращается в капельки."],
    kk: ["Бұлттағы ұсақ су тамшылары бір-біріне қосылады. Тамшылар үлкейіп, ауырлағанда жерге жаңбыр болып жауады.",
      "Бұлтқа су қайдан келеді? Көлдер мен өзендерден көтерілген су буы салқындап, ұсақ тамшыларға айналады."],
    en: ["Tiny drops of water join together inside a cloud. When they get heavy enough, they fall as rain.",
      "How does water get up there? Water evaporates from lakes and oceans, then cools into tiny drops high in the air."],
  }],
  ["Why does it snow?", {
    ru: ["В холодном облаке водяной пар превращается в крошечные кристаллы льда. Они растут и падают на землю снежинками.",
      "Попробуй поймать снежинку на тёмную варежку. У снежинки в форме звёздочки можно сосчитать шесть лучей!"],
    kk: ["Суық бұлтта су буынан ұсақ мұз кристалдары түзіледі. Олар үлкейіп, жерге қар болып түседі.",
      "Қара қолғапыңа қар ұшқынын қондырып көрші. Жұлдызға ұқсас ұшқынның алты сәулесі бар!"],
    en: ["Water vapour turns into tiny ice crystals in cold clouds. They grow and fall to the ground as snowflakes.",
      "Try catching a snowflake on a dark mitten. If it looks like a star, can you count its six arms?"],
  }],
  ["Why is seawater salty?", {
    ru: ["Вода понемногу растворяет соли в горных породах. Реки несут их в море, а когда вода испаряется, соль остаётся.",
      "Представь, как высохла капля морской воды. На её месте могут остаться крошечные кристаллы соли."],
    kk: ["Су тау жыныстарындағы тұздарды ерітеді. Өзендер тұзды теңізге жеткізеді, ал су буланғанда тұз теңізде қалады.",
      "Теңіз суының бір тамшысы кеуіп қалды деп елестетші. Орнында ұсақ тұз кристалдары қалуы мүмкін."],
    en: ["Water dissolves salts in rocks. Rivers carry them to the sea, and when water evaporates, the salts stay behind.",
      "Imagine a drop of seawater drying on a smooth rock. It can leave tiny salt crystals behind."],
  }],
  ["How does a seed become a plant?", {
    ru: ["Внутри семечка уже есть крошечный росток. Когда ему хватает воды, воздуха и тепла, он начинает расти.",
      "Обычно первым из семечка показывается корешок. Он помогает растению получать воду."],
    kk: ["Тұқымның ішінде кішкентай ұрық бар. Су, ауа мен жылу жеткілікті болса, ол өсе бастайды.",
      "Тұқымнан көбіне алдымен тамыр шығады. Ол өсімдікке топырақтан су сіңіруге көмектеседі."],
    en: ["A tiny plant is already tucked inside a seed. With enough water, air and warmth, it starts to grow.",
      "A little root usually comes out first. It helps the new plant take up water."],
  }],
  ["How do bees make honey?", {
    ru: ["Пчёлы собирают сладкий цветочный нектар и перерабатывают его в улье. Лишняя вода испаряется, и получается густой мёд.",
      "Пчёлы машут крыльями у сот, словно маленькими веерами. Так вода из нектара испаряется быстрее."],
    kk: ["Аралар гүлден тәтті шырын жинап, оны ұяда өңдейді. Артық су буланып, қою бал түзіледі.",
      "Аралар қанаттарын қағып, ұяны желдетеді. Сонда шырындағы су тезірек буланады."],
    en: ["Bees collect sweet nectar from flowers and change its sugars. As water evaporates, the nectar thickens into honey.",
      "Bees fan the honeycomb with their wings. All that moving air helps the water evaporate faster."],
  }],
  ["Why do autumn leaves change colour?", {
    ru: ["Осенью зелёное вещество в листьях понемногу разрушается. Тогда становятся видны жёлтые и оранжевые краски, которые там уже были.",
      "Зелёное вещество называется хлорофиллом. Оно помогает листьям ловить солнечный свет, чтобы растение могло производить себе пищу."],
    kk: ["Күзде жапырақтағы жасыл бояу біртіндеп ыдырайды. Сонда бұрыннан бар сары және қызғылт сары түстер көрінеді.",
      "Жапыраққа жасыл түс беретін затты хлорофилл дейді. Ол өсімдікке күн сәулесін пайдаланып, қорек жасауға көмектеседі."],
    en: ["In autumn, the green pigment in leaves breaks down. Now we can see the yellows and oranges that were there all along.",
      "That green pigment is called chlorophyll. It helps plants capture sunlight to make their own food."],
  }],
  ["How do rockets reach space?", {
    ru: ["Ракета с огромной скоростью выбрасывает горячие газы назад. Это толкает её вперёд, и она набирает скорость.",
      "Ракете не нужно отталкиваться от воздуха. Поэтому её двигатель работает даже в пустоте космоса!"],
    kk: ["Зымыран ыстық газды артқа қарай үлкен жылдамдықпен шығарады. Соның әсерінен зымыран алға қозғалып, жылдамдығы артады.",
      "Зымыранға ұшу үшін ауаны тірек ету қажет емес. Сондықтан оның қозғалтқышы ауасыз ғарышта да жұмыс істейді!"],
    en: ["A rocket sends hot gas backwards at great speed. That pushes the rocket forwards, faster and faster.",
      "A rocket doesn’t need air to push against. Its engine can work even in the emptiness of space!"],
  }],
  ["How does an echo work?", {
    ru: ["Звук летит до стены или скалы и отражается обратно. Если преграда далеко, ты слышишь свой голос ещё раз!",
      "Чем дальше скала, тем дольше звук добирается до неё и обратно. Поэтому эхо немного запаздывает."],
    kk: ["Дыбыс қабырғаға не жартасқа жетіп, кері шағылады. Жартас алыс болса, өз даусыңды қайта естисің!",
      "Жартас алыстаған сайын дыбыстың барып қайтуына көбірек уақыт керек. Сондықтан жаңғырық сәл кешігіп естіледі."],
    en: ["Sound bounces off a wall or a cliff and travels back. From far enough away, you hear your voice again!",
      "The farther away the cliff is, the longer the round trip takes. That’s why an echo arrives a little late."],
  }],
  ["How does a caterpillar become a butterfly?", {
    ru: ["Гусеница растёт и превращается в куколку. Внутри постепенно формируются крылья и другие части тела бабочки.",
      "Когда бабочка выходит из куколки, её крылья ещё сложены. Она расправляет их и ждёт, пока они окрепнут."],
    kk: ["Жұлдызқұрт өсіп, қуыршаққа айналады. Оның ішінде көбелектің қанаттары мен басқа дене мүшелері қалыптасады.",
      "Қуыршақтан шыққанда көбелектің қанаттары әлі бүктеулі болады. Ол қанаттарын жайып, қатайғанша күтеді."],
    en: ["A caterpillar grows and becomes a chrysalis. Inside, the wings and other parts of the butterfly gradually take shape.",
      "When a butterfly emerges, its wings are still folded. It spreads them out and waits for them to firm up."],
  }],
]);

export function topicFallback(language, index) {
  if (!Number.isInteger(index) || index < 0 || index >= topics.length) return null;
  if (language !== "ru" && language !== "kk" && language !== "en") return null;
  const pair = replies.get(topics[index][0])?.[language];
  return pair ? { answer: pair[0], more: pair[1] } : null;
}
