import { childSafe, LINES, voiceMood, type ShyraqTurn, type VoiceMood } from "../../server/shyraq-talk.mjs";
import { flameCue, type FlameCue } from "./flameResponse";
import type { Language } from "./types";

// Only a direct request may take over the reading controls. Questions about
// a page, a picture or the meaning of a word belong to the conversation.
type Instruction = "word" | "page" | "story";
const requests: Record<Language, Record<Instruction, RegExp>> = {
  ru: {
    page: /^(?:прочти|прочитай|почитай|озвучь)(?: мне)?(?: эту| всю)? (?:страницу|страничку)(?: мне)?$/u,
    word: /^(?:слово|(?:повтори|прочитай|скажи|произнеси|озвучь|как звучит|как произносится)(?: мне)?(?: это| выделенное)? слово)$/u,
    story: /^(?:картинка|(?:покажи|опиши)(?: мне)?(?: эту)? (?:картинку|иллюстрацию)|что на (?:этой )?картинке)$/u,
  },
  kk: {
    page: /^(?:маған )?(?:осы |мына |бұл )?(?:бетті|бетін|парақты) (?:оқы|оқышы|оқып бер|оқып берші)$/u,
    word: /^(?:сөз|(?:мына |осы )?сөзді (?:айт|айтшы|қайтала|оқы|оқышы|оқып берші)|(?:осы |мына )?сөз қалай (?:айтылады|оқылады))$/u,
    story: /^(?:сурет|(?:осы |мына )?суретті (?:көрсет|сипатта|сипаттап берші)|суретте не бар)$/u,
  },
  en: {
    page: /^read (?:me )?(?:the |this |my )?page(?: to me)?$/u,
    word: /^(?:word|(?:say|speak|read|repeat|pronounce) (?:the |this |that |highlighted |the highlighted )?word|how do (?:you|i) pronounce (?:this|the) word)$/u,
    story: /^(?:picture|(?:show|describe) (?:me )?(?:the |this )?(?:picture|illustration)|what(?:'s| is) in (?:the|this) picture)$/u,
  },
};

export function readingRequest(language: Language, text: string) {
  const line = text.toLowerCase().replace(/’/gu, "'").replace(/[^\p{L}\p{N}']+/gu, " ").trim()
    .replace(/^(?:буксер|bookser) /u, "").replace(/^(?:пожалуйста|please|можешь|can you|could you) /u, "")
    .replace(/ (?:пожалуйста|please)$/u, "");
  return (["word", "page", "story"] as const).find(key => requests[language][key].test(line));
}

export const retryCopy = {
  ru: { retry: "Попробовать ещё раз", failed: "Не получилось ответить. Давай попробуем ещё раз?", later: "Давай продолжим разговор позже." },
  kk: { retry: "Қайталап көру", failed: "Жауап бере алмадым. Қайталап көрейік пе?", later: "Әңгімемізді кейін жалғастырайық." },
  en: { retry: "Try again", failed: "I couldn’t answer that. Shall we try again?", later: "Let’s talk again later." },
};

// Use the child's actual words and the reply's delivery. Never infer anger
// from loudness, an incorrect reading or a safety handoff.
export function reaction(question: string, mood: VoiceMood, guarded = false): FlameCue {
  if (guarded) return "gold";
  const direct = flameCue(question);
  if (direct !== "gold") return direct;
  if (mood === "proud") return "proud";
  if (mood === "cheerful") return "happy";
  if (mood === "excited") return "surprised";
  return "gold";
}

export type ChatResponse = { answer?: string; mood?: unknown; scripted?: boolean };

// Catch contact details even when the child does not call them an address or
// phone number. Use the same localized handoff for incoming and outgoing text.
export function parentHandoff(language: Language, text: string) {
  const line = text.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/gu, "");
  if (childSafe(line) && !/(?:\d[\s().-]*){7}|[\w.+-]+@[\w.-]+\.\w+|https?:\/\/|www\./iu.test(line)) return;
  return { text: String(LINES[language].parent), mood: "calm" as const, cue: "gold" as const, guarded: true };
}

export async function getBookserReply(turn: ShyraqTurn, send: () => Promise<ChatResponse>) {
  // Keep the existing safety handoff on-device. Sensitive requests need
  // neither the network nor a second attempt when the service is down.
  const handoff = parentHandoff(turn.language, turn.question);
  if (handoff) return handoff;
  const reply = await send();
  const text = reply.answer?.trim();
  if (!text) throw Object.assign(new Error("chat-unavailable"), { code: "chat-unavailable" });
  const unsafe = parentHandoff(turn.language, text);
  if (unsafe) return unsafe;
  const mood = voiceMood(reply.mood);
  return { text, mood, cue: reaction(turn.question, mood, reply.scripted), guarded: !!reply.scripted };
}
