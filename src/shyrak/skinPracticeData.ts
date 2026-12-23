import type { ChildProfile, Language } from "@/lib/types";
import { SKINS, SKIN_PREFIX, type SkinId } from "./drawShyrak";

export type PracticeSkin = Exclude<SkinId, "classic">;
type Three = [string, string, string];
type Question = { ask: string; choices: Three; answer: number };
export interface MiniStory {
  lines: Three;
  emerald: Question;
  gold: Question;
}

// The same story supports four different skills. No profile text, recording,
// score, or reading history is needed to run a practice round.
export const stories: Record<Language, MiniStory[]> = {
  ru: [
    {
      lines: ["Мира посадила семечко.", "Каждый день она поливала землю.", "Через неделю показался росток."],
      emerald: { ask: "Что такое росток?", choices: ["Молодое растение", "Капля воды", "Гладкий камешек"], answer: 0 },
      gold: { ask: "Как Мира ухаживала за семечком?", choices: ["Прятала его от солнца", "Каждый день поливала землю", "Меняла землю"], answer: 1 },
    },
    {
      lines: ["Ночью выпал снег.", "Утром Айдар слепил снеговика.", "Вместо носа он вставил морковку."],
      emerald: { ask: "Что значит «слепил» в этой истории?", choices: ["Нарисовал", "Нашёл", "Сделал из снега"], answer: 2 },
      gold: { ask: "Зачем Айдару понадобилась морковка?", choices: ["Сделать нос снеговику", "Накормить зайца", "Сварить суп"], answer: 0 },
    },
    {
      lines: ["На прогулке у Лены промокли варежки.", "Дома она положила их на тёплую батарею.", "К вечеру варежки высохли."],
      emerald: { ask: "Что значит «промокли»?", choices: ["Потерялись", "Стали мокрыми", "Порвались"], answer: 1 },
      gold: { ask: "Что помогло варежкам высохнуть?", choices: ["Холодный ветер", "Снег", "Тепло батареи"], answer: 2 },
    },
  ],
  kk: [
    {
      lines: ["Мира дән екті.", "Ол күн сайын топыраққа су құйды.", "Бір аптадан кейін өскін шықты."],
      emerald: { ask: "Өскін деген не?", choices: ["Жаңа шыққан өсімдік", "Су тамшысы", "Тегіс тас"], answer: 0 },
      gold: { ask: "Мира еккен дәніне қалай күтім жасады?", choices: ["Күннен жасырды", "Күн сайын су құйды", "Топырағын ауыстырды"], answer: 1 },
    },
    {
      lines: ["Түнде қар жауды.", "Таңертең Айдар аққала жасады.", "Мұрнының орнына сәбіз қадады."],
      emerald: { ask: "Мұнда «қадады» деген нені білдіреді?", choices: ["Суретін салды", "Тауып алды", "Шаншып қойды"], answer: 2 },
      gold: { ask: "Айдарға сәбіз не үшін керек болды?", choices: ["Аққалаға мұрын жасау үшін", "Қоянға беру үшін", "Сорпа пісіру үшін"], answer: 0 },
    },
    {
      lines: ["Серуенде Ленаның қолғабы су болды.", "Үйге келгенде ол қолғабын жылы батареяға қойды.", "Кешке қарай қолғабы кепті."],
      emerald: { ask: "«Су болды» дегенді қалай түсінесің?", choices: ["Жоғалды", "Суланды", "Жыртылды"], answer: 1 },
      gold: { ask: "Қолғаптың кебуіне не көмектесті?", choices: ["Суық жел", "Қар", "Батареяның жылуы"], answer: 2 },
    },
  ],
  en: [
    {
      lines: ["Mira planted a seed.", "Every day she watered the soil.", "A week later a sprout appeared."],
      emerald: { ask: "What is a sprout?", choices: ["A young plant", "A drop of water", "A smooth stone"], answer: 0 },
      gold: { ask: "How did Mira care for her seed?", choices: ["She hid it from the sun", "She watered the soil every day", "She changed the soil"], answer: 1 },
    },
    {
      lines: ["Snow fell in the night.", "In the morning Aidar built a snowman.", "He gave it a carrot for a nose."],
      emerald: { ask: "What does “built” mean here?", choices: ["Drew a picture", "Found something", "Made something out of snow"], answer: 2 },
      gold: { ask: "Why did Aidar need a carrot?", choices: ["To make a nose", "To feed a rabbit", "To cook soup"], answer: 0 },
    },
    {
      lines: ["Lena got her mittens wet on a walk.", "At home she put them on a warm radiator.", "By evening the mittens were dry."],
      emerald: { ask: "What are mittens?", choices: ["Warm boots", "Warm covers for your hands", "Woolly hats"], answer: 1 },
      gold: { ask: "What helped the mittens dry?", choices: ["The cold wind", "The snow", "The warm radiator"], answer: 2 },
    },
  ],
};

export const practiceCopy = {
  ru: {
    title: "Образы Bookser", open: "Задание", back: "К образам", more: "Ещё история", next: "Дальше", again: "Повторить",
    classic: "Обычный облик Bookser",
    intro: "Открой образ за монеты и нажми «Задание». Тренировки не влияют на результат на арене.",
    benefit: { moon: "Читаем плавно", emerald: "Узнаём смысл слов", amethyst: "Собираем историю по порядку", gold: "Понимаем и пересказываем" },
    buy: (n: number) => `Открыть за ${n} монет`, error: "Не удалось открыть образ. Проверь связь и попробуй снова.",
    flow: "Читай вслух плавно. В конце предложения сделай паузу и нажми «Дальше».",
    order: "Выбери, что случилось сначала, а что потом.", retry: "Попробуй ещё раз.", right: "Верно!",
    reread: "Теперь прочитай весь отрывок плавно, с паузами в конце предложений.",
    retell: "А теперь расскажи историю своими словами.",
  },
  kk: {
    title: "Bookser бейнелері", open: "Тапсырма", back: "Бейнелерге оралу", more: "Келесі әңгіме", next: "Келесі", again: "Қайталау",
    classic: "Bookser-дің бастапқы бейнесі",
    intro: "Тиынға бейне ашып, «Тапсырма» түймесін бас. Жаттығулар аренадағы нәтижеге әсер етпейді.",
    benefit: { moon: "Мәнерлеп оқимыз", emerald: "Сөздің мағынасын табамыз", amethyst: "Оқиғаларды ретімен қоямыз", gold: "Түсініп, әңгімелеп береміз" },
    buy: (n: number) => `${n} тиынға ашу`, error: "Бейне ашылмады. Байланысты тексеріп, қайталап көр.",
    flow: "Дауыстап, бірқалыпты оқы. Әр сөйлемнің соңында кідіріп, «Келесі» түймесін бас.",
    order: "Алдымен не болды? Оқиғаларды ретімен таңда.", retry: "Тағы бір рет байқап көр.", right: "Дұрыс!",
    reread: "Енді әр сөйлемнің соңында кідіріп, үзіндіні толық оқып шық.",
    retell: "Енді оқиғаны өз сөзіңмен айтып бер.",
  },
  en: {
    title: "Bookser skins", open: "Practice", back: "Back to skins", more: "Next story", next: "Next", again: "Try again",
    classic: "Bookser’s original look",
    intro: "Unlock a skin with reading coins and tap “Practice”. These activities do not affect your arena score.",
    benefit: { moon: "Read smoothly", emerald: "Learn word meanings", amethyst: "Put events in order", gold: "Understand and retell" },
    buy: (n: number) => `Unlock for ${n} coins`, error: "Couldn’t unlock this skin. Check your connection and try again.",
    flow: "Read aloud smoothly. Pause at the end of each sentence and tap “Next”.",
    order: "Choose what happened first, then what happened next.", retry: "Try again.", right: "That's right!",
    reread: "Now read the whole passage smoothly. Pause at the end of each sentence.",
    retell: "Now tell the story in your own words.",
  },
};

export function ownedSkins(profile: Pick<ChildProfile, "unlockedAvatars">) {
  return SKINS.filter(({ id }) => id === "classic" || profile.unlockedAvatars?.includes(SKIN_PREFIX + id));
}

export function grantSkin(current: ChildProfile | null, profileId: string, id: PracticeSkin, coinsLeft?: number) {
  if (!current || current.id !== profileId) return current;
  return { ...current, coins: coinsLeft ?? current.coins,
    unlockedAvatars: Array.from(new Set([...(current.unlockedAvatars ?? []), SKIN_PREFIX + id])) };
}

export type Progress = { step: number; wrong?: number };
export const steps = (id: PracticeSkin) => id === "moon" || id === "amethyst" ? 3 : 1;

export function pick(id: PracticeSkin, story: MiniStory, state: Progress, choice: number): Progress {
  if (state.step >= steps(id) || !Number.isInteger(choice) || choice < 0 || choice > 2) return state;
  const expected = id === "moon" || id === "amethyst" ? state.step : story[id].answer;
  if (choice < state.step) return state;
  return choice === expected ? { step: state.step + 1 } : { step: state.step, wrong: choice };
}
