// The descriptions are public writing assignments, never model inputs assembled from conversations.
// The local matcher only returns a finite numeric index. No names, memories, emotions or personal topics.
export const topics = [
  ["Why is the daytime sky blue?", /неб[ао].*голуб|небо.*син|аспан.*көк|sky.*blue|blue.*sky/iu],
  ["What makes a rainbow?", /радуг|кемпірқосақ|rainbows?/iu],
  ["Why do stars twinkle?", /зв[её]зд.*(?:мига|мерца)|жұлдыз.*жымың|stars?.*twinkl/iu],
  ["Why does the moon appear to change shape?", /лун.*(?:меня|кругл)|ай.*(?:пішін|өзгер)|moon.*(?:shape|change)/iu],
  ["How do birds fly?", /птиц.*лет|лета.*птиц|құс.*ұш|birds?.*fly/iu],
  ["Why do cats purr?", /(?:кош|кот).*мур|мур.*(?:кош|кот)|мысық.*пыр|cats?.*purr/iu],
  ["Where does rain come from?", /дожд|жаңбыр|\brain\b/iu],
  ["Why does it snow?", /снег|қар (?:жауа|қалай|неге)|\bsnow\b/iu],
  ["Why is seawater salty?", /мор.*сол[её]н|теңіз.*тұз|(?:sea|ocean).*salty/iu],
  ["How does a seed become a plant?", /семеч|семян|тұқым|\bseeds?\b/iu],
  ["How do bees make honey?", /пч[её]л.*м[её]д|ара.*бал|bees?.*honey/iu],
  ["Why do autumn leaves change colour?", /лист.*(?:желт|меня)|жапырақ.*(?:сарғ|өзгер)|leaves.*(?:colou?r|yellow)/iu],
  ["How do rockets reach space?", /ракет|зымыран|rockets?/iu],
  ["How does an echo work?", /эхо|жаңғырық|\becho\b/iu],
  ["How does a caterpillar become a butterfly?", /бабочк|көбелек|butterfl/iu],
];
export function topicNumber(text) {
  const q = typeof text === "string" ? text.slice(0,300) : "";
  if (!/(?:почему|как |откуда|зачем|расскажи|қандай|неге|қалай|неліктен|айтшы|қайдан|\b(?:why|how|where|tell me)\b)/iu.test(q)) return -1;
  return topics.findIndex(([,match]) => match.test(q));
}
