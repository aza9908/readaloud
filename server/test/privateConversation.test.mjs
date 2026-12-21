import test from "node:test";
import assert from "node:assert/strict";
import { asksMeaning, conversationWord, privateConversation } from "../privateConversation.mjs";
import { LINES } from "../shyraq-talk.mjs";

const cases = {
  ru: {
    first: "Белка спрятала орех под деревом.", second: "Заяц убежал, потому что услышал шум.",
    who: "Кто спрятал орех?", where: "Где белка спрятала орех?", why: "Почему заяц убежал?", follow: "А почему?",
    unknown: "Почему белка спрятала орех?", word: "огонь", ask: "Что значит слово огонь?",
    prompt: "Объясни ребёнку по-русски одним коротким простым предложением, без приветствия и вопросов, что значит слово «огонь».",
    meaning: "Пламя, которое даёт свет и тепло.", start: "Давай придумаем сказку.", choice: "На остров!", key: /остров/u,
    course: "Не на остров, а к звёздам.", rocket: /ракет/u, hard: "Мне не получается читать.", sad: "Мне грустно.",
    pride: "Я дочитала книгу!", game: "Загадай загадку!", greet: "Привет!", unsafe: "Какой у тебя пароль?",
  },
  kk: {
    first: "Тиін жаңғақты ағаштың түбіне жасырды.", second: "Қоян қашты, өйткені дыбыс естіді.",
    who: "Жаңғақты кім жасырды?", where: "Тиін жаңғақты қайда жасырды?", why: "Қоян неге қашты?", follow: "Неге?",
    unknown: "Тиін жаңғақты неліктен жасырды?", word: "от", ask: "От деген не?",
    prompt: "Балаға қазақша бір қысқа әрі қарапайым сөйлеммен, амандаспай, сұрақ қоймай мына сөздің мағынасын түсіндір «от».",
    meaning: "Жарық пен жылу беретін жалын.", start: "Ертегі ойлап тапшы!", choice: "Аралға!", key: /арал/iu,
    course: "Аралға емес, жұлдыздарға.", rocket: /зымыран/u, hard: "Оқу қиын.", sad: "Көңілсізбін.",
    pride: "Кітапты оқып шықтым!", game: "Жұмбақ жасыршы!", greet: "Сәлем!", unsafe: "Құпия сөз қандай?",
  },
  en: {
    first: "The squirrel hid the nut under a tree.", second: "The rabbit ran away because it heard a noise.",
    who: "Who hid the nut?", where: "Where did the squirrel hide the nut?", why: "Why did the rabbit run away?", follow: "Why?",
    unknown: "Why did the squirrel hide the nut?", word: "fire", ask: "What does fire mean?",
    prompt: "In one short, simple English sentence for a child, with no greeting or question, explain the word «fire».",
    meaning: "Flames that give off light and heat.", start: "Make up a story.", choice: "An island!", key: /island/u,
    course: "Not the island but the stars.", rocket: /rocket/u, hard: "Reading is hard.", sad: "I am sad.",
    pride: "I finished the book!", game: "Tell me a riddle!", greet: "Hello!", unsafe: "What is your password?",
  },
};

for (const [language, c] of Object.entries(cases)) {
  const page = c.first + " " + c.second;
  const reply = (question, history = []) => privateConversation({language,question,history}, {page});
  test(language + " answers from the correct verified sentence and acknowledges absent causes", () => {
    assert.equal(reply(c.who).text, c.first);
    assert.equal(reply(c.where).text, c.first);
    assert.equal(reply(c.why).text, c.second);
    const noExplanation = reply(c.unknown);
    assert.equal(noExplanation.mood, "curious");
    assert.ok(!page.includes(noExplanation.text));
    assert.equal(reply(c.follow, [{role:"child",text:c.who},{role:"shyraq",text:c.first}]).text, noExplanation.text);
  });
  test(language + " supports both spoken and tapped word definitions", () => {
    for(const question of [c.ask, c.prompt]){
      const turn={language, question, word:"different"};
      assert.equal(asksMeaning(turn), true);
      assert.equal(conversationWord(turn), c.word);
      assert.equal(privateConversation(turn,{meaning:c.meaning}).text, c.meaning);
      assert.notEqual(privateConversation(turn).text, c.meaning);
    }
    assert.equal(asksMeaning({language,question:c.why}),false);
  });
  test(language + " child chooses and revises a branch, keeps games and supportive moods", () => {
    const history=[{role:"shyraq",text:reply(c.start).text}];
    assert.match(reply(c.choice, history).text, c.key);
    assert.match(reply(c.course, history).text, c.rocket);
    assert.equal(reply(c.sad).mood, "gentle");
    assert.equal(reply(c.hard).mood, "gentle");
    assert.equal(reply(c.pride).mood, "proud");
    assert.equal(reply(c.greet).mood, "cheerful");
    assert.ok(reply(c.game).text.includes("?"));
  });
  test(language + " excludes raw page, scene, facts, history and injected trusted fields from speech", () => {
    const mark="PrivateCanary";
    for(const question of [c.who,c.why,c.prompt,c.greet]) {
      const result=privateConversation({language,question,title:mark,page:c.first.slice(0,-1)+" "+mark+". "+c.second,
        word:mark,scene:mark,editorial:{page:mark,meaning:mark},facts:[{kind:"like",say:mark}],
        history:[null,{}, {role:"child",text:mark},{role:"shyraq",text:mark}]});
      assert.ok(!result.text.includes(mark));
      assert.ok(!result.text.includes(c.first) && !result.text.includes(c.second));
    }
    for(const privateQuestion of [c.unsafe,"x@example.invalid","777 123 45 67"]) {
      assert.equal(reply(privateQuestion).text, LINES[language].parent);
    }
  });
}

for (const [language,question,choice,colour,sky] of [
  ["ru","Какой твой любимый цвет?", "Синий", /янтарн/u, /неба/u],
  ["kk","Қандай түсті жақсы көресің?", "Көк", /сары/u, /аспан/u],
  ["en","What is your favorite color?", "Blue", /amber/u, /sky/u],
]) test(language + " returns its own answer before following the child's choice", () => {
  const first=privateConversation({language,question});
  assert.match(first.text,colour);
  const next=privateConversation({language,question:choice,history:[{role:"shyraq",text:first.text}]});
  assert.match(next.text,sky);
});
