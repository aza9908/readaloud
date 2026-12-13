import { ChevronDown, Coins } from "lucide-react";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { COMPLETION_BONUS, DAILY_SOFT_CAP, OVER_CAP_RATE, WORD_VALUE_BY_AGE } from "@/lib/coins";

const bonuses = Object.values(COMPLETION_BONUS);
const bonus = `${Math.min(...bonuses)}–${Math.max(...bonuses)}`;
const rate = `${Math.round(OVER_CAP_RATE * 100)}%`;
const [young, older] = WORD_VALUE_BY_AGE.map(band => band.value);

const copy = {
  ru: {
    title: "Что такое тиыны?",
    earn: `Тиыны — это монеты за чтение вслух. После каждой новой страницы ребёнок получает за каждое верно прочитанное слово ${young} тиына в 6–7 лет и ${older} тиын с 8 лет. Младшие читают медленнее, и так за минуту чтения все зарабатывают примерно поровну. За дочитанную книгу добавляется ещё ${bonus} тиынов в зависимости от её сложности.`,
    limit: `За повторное чтение страницы тиыны не начисляются. После ${DAILY_SOFT_CAP} тиынов за день ребёнок получает ${rate} обычной награды. На следующий день ставка восстанавливается.`,
    spend: "На что можно потратить тиыны?",
    shop: "Магазин героев.", buy: "Ребёнок сам выбирает героя. Тиыны списываются сразу.",
    rewards: "Ваши награды.", ask: "Вы задаёте награду и цену. Когда ребёнок просит её, тиыны списываются только после вашего подтверждения.",
    money: "Тиыны можно только заработать чтением. Купить их за деньги нельзя.",
  },
  kk: {
    title: "Тиын қалай жиналады?",
    earn: `Бала жаңа бетті дауыстап оқып шыққанда, дұрыс оқылған әр сөз үшін 6–7 жаста ${young} тиын, 8 жастан бастап ${older} тиын алады. Кішкентай балалар баяу оқиды, сондықтан бір минутта бәрі шамамен бірдей тиын жинайды. Кітапты аяқтағанда оның күрделілігіне қарай тағы ${bonus} тиын қосылады.`,
    limit: `Бетті қайта оқығаны үшін тиын берілмейді. Бір күнде ${DAILY_SOFT_CAP} тиын жиналған соң, бала әдеттегі сыйақының ${rate}-ын алады. Келесі күні сыйақы қайтадан толық беріледі.`,
    spend: "Тиынды неге жұмсауға болады?",
    shop: "Кейіпкерлер дүкені.", buy: "Бала кейіпкерді өзі таңдайды. Тиын бірден шегеріледі.",
    rewards: "Сіз ұсынған сыйлықтар.", ask: "Сыйлық пен оның бағасын өзіңіз белгілейсіз. Бала сыйлық сұраса, тиын сіз растағаннан кейін ғана шегеріледі.",
    money: "Тиынды тек кітап оқып жинауға болады. Оны ақшаға сатып алу мүмкін емес.",
  },
  en: {
    title: "How do coins work?",
    earn: `After each new page read aloud, children earn ${young} coins per correctly read word at ages 6–7 and ${older} coin from age 8. Younger readers read more slowly, so everyone earns about the same per minute. Finishing a book adds ${bonus} coins depending on its difficulty.`,
    limit: `Rereading a page earns no extra coins. After ${DAILY_SOFT_CAP} coins in a day, children earn ${rate} of the usual reward until the next day.`,
    spend: "What can children spend coins on?",
    shop: "Hero shop.", buy: "Your child chooses a hero and pays with coins right away.",
    rewards: "Your rewards.", ask: "You set a reward and its price. Coins are deducted only after you approve your child’s request.",
    money: "Coins can only be earned by reading. They can’t be bought with money.",
  },
};

export function TiynExplainer() {
  const { language } = useGuidePreferences();
  const text = copy[language];
  return <details lang={language} className="card tiyn-explainer">
    <summary>
      <Coins size={19} aria-hidden="true" />
      <span>{text.title}</span>
      <ChevronDown className="tiyn-chevron" size={18} aria-hidden="true" />
    </summary>
    <div className="tiyn-explainer-body">
      <p>{text.earn}</p>
      <p>{text.limit}</p>
      <p>{text.spend}</p>
      <ul>
        <li><strong>{text.shop}</strong> {text.buy}</li>
        <li><strong>{text.rewards}</strong> {text.ask}</li>
      </ul>
      <p>{text.money}</p>
    </div>
  </details>;
}
