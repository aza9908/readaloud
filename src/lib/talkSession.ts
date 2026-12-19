/**
 * talkSession.ts — the turn-taking of a hands-free conversation with Shyraq.
 *
 * Pure and tested. The screen feeds it events (the child spoke, the answer came, Shyraq finished
 * talking, a tap, the exit button) and it answers with the next state and the effects to run:
 * say a line, open the microphone, ask the model, end. No audio and no network live here, so the
 * whole loop — greeting, listening, thinking, speaking, barge-in, two silences and goodbye — can
 * be checked in Node.
 *
 * Rules a child can feel:
 *  - After the greeting Shyraq listens on his own; nothing has to be tapped between turns.
 *  - A tap while he speaks cuts him off and he listens at once (barge-in).
 *  - Two listens in a row with nothing said end the talk with a friendly goodbye, never a blank screen.
 *  - He remembers the last turns of this talk (HISTORY_TURNS), nothing from earlier talks.
 *  - He always shows what he heard ("Я услышал: …"), and says plainly when he heard nothing,
 *    when the speech server failed, or when the microphone gives no sound: a child must never
 *    get a canned answer to a question that was never understood.
 *  - "Давай потренируем слова" (or the button) turns the talk into a word game (wordPractice.ts):
 *    he says a word slowly, listens, checks it with hearWord and goes on, hands-free as ever;
 *    five words, a summary, and back to chatting.
 *  - Every line carries a mood for the voice (cheerful greeting, gentle "say it again", the
 *    model's own mood for its answer), so Shyraq's intonation follows what he says.
 *  - What the child says about themselves ("у меня есть кот Барсик") becomes a fact (aboutMe.ts):
 *    the session keeps them, each question to the model carries them, the screen saves them on
 *    the device.
 */
import type { Language } from "./types";
import { talkGreetings } from "./guideClips";
import { parentHandoff } from "./bookserConversation";
import { nextQuestion, sentences, type VoiceMood } from "../../server/shyraq-talk.mjs";
import { rememberTurn, type ChildFact } from "./aboutMe";
import { maskProfanity } from "../../server/profanity.mjs";
import { hearWord } from "./trickyWords";
import { practiceIntro, practiceLines, practiceReply, practiceStep, startPractice, wantsMore, wantsPractice, wantsToStop,
  type PracticeState, type PracticeWord, type SpeechPart } from "./wordPractice";

export type TalkState = "idle" | "greeting" | "listening" | "thinking" | "speaking" | "retryGreeting" | "retryAnswer" | "goodbye" | "ended";
export type TalkReason = "stopped" | "silence" | "microphone" | "trouble";
/**
 * What went wrong with the last turn, for the screen's own copy (never spoken twice):
 * no-input: the microphone delivers no sound. denied: no microphone or permission refused.
 * transcribe: the speech server failed or timed out. chat: the conversation service is temporarily unavailable.
 */
export type TalkTrouble = "no-input" | "denied" | "transcribe" | "chat";

export interface TalkTurn { role: "child" | "shyraq"; text: string }

export interface TalkSession {
  state: TalkState;
  /** The last turns of this talk, oldest first, at most HISTORY_TURNS. */
  history: TalkTurn[];
  /** Listens in a row that heard nothing. */
  silences: number;
  /** Number of the child's turn in progress; an answer to an older turn is ignored. */
  turn: number;
  /** What Shyraq is saying right now, sentence by sentence. */
  saying: string[];
  reason?: TalkReason;
  /** What he understood of the child's last turn (masked), "" when nothing; undefined before the first turn. */
  heard?: string;
  /** Speech-server failures in a row; two end the talk with an explanation. */
  failures: number;
  trouble?: TalkTrouble;
  delivery?: VoiceMood;
  retryQuestion?: string;
  /** The word game in progress, if any. */
  practice?: PracticeState;
  /** Word-game rounds finished in this talk, so the next round brings new words. */
  rounds?: number;
  /** A round just ended with "say «ещё»": a yes starts the next one. */
  offerMore?: boolean;
  /** What the child told Shyraq about themselves, this talk and before (aboutMe.ts). */
  facts?: ChildFact[];
}

export type TalkEvent =
  | { type: "start" }
  /** Shyraq finished (or could not play) what he was saying. */
  | { type: "spoken"; played?: boolean }
  /** Replay the same text after an output failure, without requesting another answer. */
  | { type: "replay" }
  /** A listen ended: the transcript, or "" when nothing was heard. */
  | { type: "heard"; text: string }
  /** The speech server failed or did not answer in time: not the child's silence. */
  | { type: "unheard" }
  | { type: "chatFailed"; turn: number; limited: boolean }
  /** A safety handoff is spoken but kept out of later model history. */
  | { type: "answered"; text: string; turn: number; guarded?: boolean; mood?: VoiceMood; cue?: import("./flameResponse").FlameCue }
  /** A tap on Shyraq. */
  | { type: "tap" }
  /** The microphone failed or was taken away: refused/absent ("denied") or delivering no sound ("no-input"). */
  | { type: "fault"; cause?: "denied" | "no-input" }
  /** Start the word game (the button or a voice request). */
  | { type: "practise" }
  /** Leave the word game and chat. */
  | { type: "chat" }
  | { type: "stop" };

export type TalkEffect =
  /** `parts`, in the word game: how each sentence is voiced (slowly, by syllables). */
  | { kind: "speak"; sentences: string[]; parts?: SpeechPart[]; mood?: VoiceMood }
  | { kind: "listen" }
  | { kind: "ask"; question: string; history: TalkTurn[]; turn: number; facts: ChildFact[] }
  | { kind: "end"; reason: TalkReason };

export const HISTORY_TURNS = 6;
/** Listens with nothing said before Shyraq says goodbye. */
export const SILENT_LISTENS = 2;
/** Speech-server failures in a row before Shyraq explains and says goodbye. */
export const FAILED_LISTENS = 2;
/** Quiet after speech that ends a turn, the longest wait for a first word, and the longest turn, in seconds. */
export const LISTEN_LIMITS = { endSilence: 0.8, waitForSpeech: 8, maxSeconds: 8 } as const;
/** Longest wait for the transcript and for the chat answer, in milliseconds; "Думаю" shows meanwhile. */
export const TRANSCRIBE_TIMEOUT_MS = 15000;
export const CHAT_TIMEOUT_MS = 15000;

export const talkLines: Record<Language, {
  title: string; start: string; stop: string; listening: string; thinking: string; speaking: string; tapHint: string; replay: string;
  greeting: string; greetingBook: (title: string) => string; unheard: string; goodbye: string; goodbyeSilent: string; noMicrophone: string;
  /** Spoken when the microphone gives no sound at all. */
  noInput: string;
  /** Spoken when the speech server failed; and the goodbye after it failed twice. */
  transcribeFailed: string; goodbyeTrouble: string;
  /** Captions under the bubble. */
  heardCaption: (text: string) => string; heardNothing: string;
  troubleCopy: Record<TalkTrouble, string>;
}> = {
  ru: {
    title: "Поговорить с Bookser", start: "Поговорить", stop: "Хватит", replay: "Послушать ещё раз",
    listening: "Слушаю", thinking: "Думаю", speaking: "Говорю", tapHint: "Нажми на Bookser, чтобы перебить",
    greeting: talkGreetings.ru.hello,
    greetingBook: () => talkGreetings.ru.book,
    unheard: "Я тебя не расслышал. Скажи ещё раз, погромче.",
    goodbye: "Пока! Было здорово поговорить. Возвращайся!",
    goodbyeSilent: "Кажется, ты задумался. Я рядом, позови, когда захочешь. Пока!",
    noMicrophone: "Микрофон не работает. Попробуем в другой раз!",
    noInput: "Я не слышу микрофон. Проверь, что он включён, и позови меня снова.",
    transcribeFailed: "Ой, связь подвела, и я не разобрал слова. Скажи ещё раз?",
    goodbyeTrouble: "Связь сегодня капризничает. Давай поговорим чуть позже. Пока!",
    heardCaption: text => `Я услышал: «${text}»`, heardNothing: "Я ничего не расслышал",
    troubleCopy: {
      "no-input": "Микрофон не передаёт звук. Проверь, не выключен ли он.",
      denied: "Нет доступа к микрофону. Разреши его в настройках.",
      transcribe: "Не получилось распознать речь: сервер не ответил.",
      chat: "Связь прервалась. Можешь повторить вопрос.",
    },
  },
  kk: {
    title: "Bookser-мен сөйлесу", start: "Сөйлесу", stop: "Болды", replay: "Қайта тыңдау",
    listening: "Тыңдап тұрмын", thinking: "Ойланып тұрмын", speaking: "Айтып тұрмын", tapHint: "Сөзін бөлу үшін Bookser-ді бас",
    greeting: talkGreetings.kk.hello,
    greetingBook: () => talkGreetings.kk.book,
    unheard: "Естімей қалдым. Қаттырақ қайта айтшы.",
    goodbye: "Сау бол! Сөйлескеніміз керемет болды. Қайта кел!",
    goodbyeSilent: "Ойланып қалдың білем. Мен осындамын, қалаған кезде шақыр. Сау бол!",
    noMicrophone: "Микрофон істемей тұр. Басқа жолы көрейік!",
    noInput: "Микрофонды естімей тұрмын. Қосулы екенін тексеріп, мені қайта шақыр.",
    transcribeFailed: "Ой, байланыс үзіліп, сөзіңді түсінбей қалдым. Қайта айтшы?",
    goodbyeTrouble: "Бүгін байланыс нашар. Кейінірек сөйлесейік. Сау бол!",
    heardCaption: text => `Мен естідім: «${text}»`, heardNothing: "Ештеңе естімедім",
    troubleCopy: {
      "no-input": "Микрофоннан дыбыс келмей тұр. Өшіп тұрған жоқ па, тексер.",
      denied: "Микрофонға рұқсат жоқ. Баптаулардан рұқсат бер.",
      transcribe: "Сөзді тану мүмкін болмады: сервер жауап бермеді.",
      chat: "Байланыс үзілді. Сұрағыңды қайталай аласың.",
    },
  },
  en: {
    title: "Talk to Bookser", start: "Talk", stop: "Stop", replay: "Listen again",
    listening: "Listening", thinking: "Thinking", speaking: "Speaking", tapHint: "Tap Bookser to interrupt",
    greeting: talkGreetings.en.hello,
    greetingBook: () => talkGreetings.en.book,
    unheard: "I didn't catch that. Say it again, a little louder.",
    goodbye: "Bye! That was a lovely chat. Come back soon!",
    goodbyeSilent: "Looks like you're thinking. I'm right here, call me when you like. Bye!",
    noMicrophone: "The microphone isn't working. Let's try another time!",
    noInput: "I can't hear the microphone. Check that it's on, and call me again.",
    transcribeFailed: "Oops, the connection slipped and I missed your words. Say it again?",
    goodbyeTrouble: "The connection is grumpy today. Let's talk a bit later. Bye!",
    heardCaption: text => `I heard: "${text}"`, heardNothing: "I didn't hear anything",
    troubleCopy: {
      "no-input": "The microphone sends no sound. Check that it isn't muted.",
      denied: "No access to the microphone. Allow it in the settings.",
      transcribe: "Couldn't recognise the speech: the server didn't answer.",
      chat: "The connection dropped. You can ask again.",
    },
  },
};

/** The sentences Shyraq will say one after another: the first plays while the next is synthesised. */
export function splitReply(text: string): string[] {
  const parts = sentences(text);
  return parts.length ? parts : [text.trim()].filter(Boolean);
}

/** The last HISTORY_TURNS turns, oldest first. */
export function capHistory(history: TalkTurn[], limit = HISTORY_TURNS): TalkTurn[] {
  return history.length > limit ? history.slice(history.length - limit) : history;
}

export function startSession(): TalkSession {
  return { state: "idle", history: [], silences: 0, failures: 0, turn: 0, saying: [] };
}

/** Recogniser noise that is not a question: unknown-word marks, masked words, hesitations. */
const FILLERS = new Set(["э", "ээ", "эм", "мм", "м", "а", "ну", "ой", "uh", "um", "ah", "erm", "hm", "hmm"]);

/**
 * The child's words as Shyraq understood them, or "" when there is nothing to answer: no letters,
 * only "[unk]", only hesitations. Swear words are masked as "***" (shown so, never a question by itself).
 */
export function talkQuestion(text: string): string {
  const plain = maskProfanity(String(text ?? "")).replace(/\[unk\]/gu, " ").replace(/\s+/gu, " ").trim();
  const words = plain.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  return words.some(word => !FILLERS.has(word) && [...word].length >= 2) ? plain : "";
}

export interface TalkContext {
  language: Language;
  /** The title of the open book, for the greeting. */
  title?: string;
  /** Words for the word game (wordPractice.practicePool); none means no game. */
  pool?: PracticeWord[];
  /** Facts remembered from earlier talks with this child (aboutMe.loadFacts). */
  facts?: ChildFact[];
}

/** The next session and the effects to run for it. Unknown or late events change nothing. */
export function reduceTalk(session: TalkSession, event: TalkEvent, context: TalkContext): { session: TalkSession; effects: TalkEffect[] } {
  const lines = talkLines[context.language];
  const speak = (next: Partial<TalkSession>, text: string, state: TalkState = "speaking", mood: VoiceMood = "gentle") => {
    // The opening is a single short utterance. Separate requests for "Hi!",
    // the name and the question could leave just the first fragment audible.
    const saying = state === "greeting" ? [text] : splitReply(text);
    return { session: { ...session, ...next, state, saying, delivery: mood }, effects: [{ kind: "speak", sentences: saying, mood } as TalkEffect] };
  };
  const listen = (next: Partial<TalkSession> = {}) =>
    ({ session: { ...session, ...next, state: "listening" as TalkState, saying: [] }, effects: [{ kind: "listen" } as TalkEffect] });
  const end = (reason: TalkReason) =>
    ({ session: { ...session, state: "ended" as TalkState, saying: [], reason }, effects: [{ kind: "end", reason } as TalkEffect] });
  const same = { session, effects: [] as TalkEffect[] };
  const say = (next: Partial<TalkSession>, parts: SpeechPart[], state: TalkState = "speaking") => {
    const saying = parts.map(part => part.text);
    return { session: { ...session, ...next, state, saying }, effects: [{ kind: "speak", sentences: saying, parts } as TalkEffect] };
  };
  const beginPractice = (next: Partial<TalkSession> = {}) => {
    const practice = startPractice(context.pool ?? [], session.rounds ?? 0);
    if (!practice) return null;
    // A new turn number: an answer still on its way from the model is ignored.
    return say({ ...next, practice, offerMore: false, turn: session.turn + 1, silences: 0, failures: 0, trouble: undefined, reason: undefined },
      practiceIntro(context.language, practice));
  };
  const leavePractice = (next: Partial<TalkSession> = {}) => {
    const text = practiceLines[context.language].backToChat + " " + nextQuestion(context.language, { title: context.title, history: session.history, seed: session.turn });
    return speak({ ...next, practice: undefined, offerMore: false, history: capHistory([...session.history, { role: "shyraq", text }]) }, text, "speaking", "cheerful");
  };

  if (session.state === "ended") return same;
  switch (event.type) {
    case "unheard": {
      if (session.state !== "listening") return same;
      // The server failed, not the child: say so, and after two in a row explain and leave.
      const failures = session.failures + 1;
      if (failures >= FAILED_LISTENS) return speak({ failures, heard: "", trouble: "transcribe", reason: "trouble" }, lines.goodbyeTrouble, "goodbye", "calm");
      return speak({ failures, heard: "", trouble: "transcribe" }, lines.transcribeFailed, "speaking", "gentle");
    }
    case "start":
      if (session.state !== "idle") return same;
      // The title still goes to chat separately, so a long or mixed-language
      // title cannot break up the single recorded opening.
      return speak({ facts: context.facts ?? [] }, context.title ? lines.greetingBook(context.title) : lines.greeting, "greeting", "cheerful");
    case "stop":
      return end("stopped");
    case "practise":
      if (session.practice || !["greeting", "listening", "thinking", "speaking"].includes(session.state)) return same;
      return beginPractice() ?? same;
    case "chat":
      if (!session.practice || session.state === "goodbye") return same;
      return leavePractice();
    case "fault":
      // Something a child cannot fix: one line and out, rather than listening to nothing.
      if (session.state === "goodbye") return same;
      return event.cause === "no-input"
        ? speak({ reason: "microphone", trouble: "no-input" }, lines.noInput, "goodbye", "calm")
        : speak({ reason: "microphone", trouble: "denied" }, lines.noMicrophone, "goodbye", "calm");
    case "spoken":
      if (session.state === "goodbye") return end(session.reason ?? "stopped");
      // A failed audio route must not clear the question or start timing the
      // child's silence. Only an explicit tap can skip the unheard line.
      if (event.played === false && (session.state === "greeting" || (session.state === "speaking" && !session.practice && !session.offerMore))) {
        return { session: { ...session, state: session.state === "greeting" ? "retryGreeting" : "retryAnswer" }, effects: [] };
      }
      if (session.state === "greeting") {
        return listen({ history: [{ role: "shyraq", text: session.saying.join(" ") }] });
      }
      if (session.state === "speaking") return listen();
      return same;
    case "replay":
      if (session.state === "listening" && !session.practice && !session.turn && !session.silences &&
          session.heard === undefined && session.history.length === 1 && session.history[0].role === "shyraq") {
        return speak({ history: [] }, session.history[0].text, "greeting", "cheerful");
      }
      if (session.state !== "retryGreeting" && session.state !== "retryAnswer") return same;
      return speak({}, session.saying.join(" "), session.state === "retryGreeting" ? "greeting" : "speaking", session.delivery);
    case "tap":
      // Barge-in: the child wants to talk now. While he already listens, a tap changes nothing.
      if (["greeting", "speaking", "retryGreeting", "retryAnswer", "goodbye"].includes(session.state)) return listen({ silences: 0, reason: undefined });
      return same;
    case "heard": {
      if (session.state !== "listening") return same;
      const question = talkQuestion(event.text);
      // Do this before saving facts or showing a transcript in the speech bubble.
      const handoff = parentHandoff(context.language, question);
      if (handoff) return speak({ heard: undefined, retryQuestion: undefined, trouble: undefined, silences: 0,
        offerMore: false, practice: undefined }, handoff.text, "speaking", handoff.mood);
      if (session.practice) {
        const practice = session.practice;
        if (question && wantsToStop(question, context.language)) return leavePractice({ silences: 0, heard: question, trouble: undefined });
        if (!question) {
          const silences = session.silences + 1;
          if (silences >= SILENT_LISTENS) return speak({ silences, practice: undefined, heard: "", trouble: undefined, reason: "silence" }, lines.goodbyeSilent, "goodbye", "gentle");
          return say({ silences, heard: "", trouble: undefined }, practiceReply(context.language, practice, practiceStep(practice, "silent")));
        }
        // The same forgiving check as the warm-up: near misses of a long word still count.
        const step = practiceStep(practice, hearWord(question, practice.words[practice.index].word));
        const parts = practiceReply(context.language, practice, step);
        return say(step.finished
          ? { practice: undefined, rounds: (session.rounds ?? 0) + 1, offerMore: true, silences: 0, failures: 0, heard: question, trouble: undefined }
          : { practice: step.state, silences: 0, failures: 0, heard: question, trouble: undefined }, parts);
      }
      if (question && (wantsPractice(question, context.language) || (session.offerMore && wantsMore(question, context.language)))) {
        const started = beginPractice({ heard: question });
        if (started) return started;
      }
      if (!question) {
        // Nothing to answer: he says he did not catch it, never a canned answer to nothing.
        const silences = session.silences + 1;
        if (silences >= SILENT_LISTENS) return speak({ silences, failures: 0, heard: "", trouble: undefined, reason: "silence" }, lines.goodbyeSilent, "goodbye", "gentle");
        return speak({ silences, failures: 0, heard: "", trouble: undefined }, lines.unheard, "speaking", "gentle");
      }
      const turn = session.turn + 1;
      const history = capHistory([...session.history, { role: "child", text: question }]);
      // "У меня есть кот Барсик": remembered for this talk and the next ones.
      const facts = rememberTurn(session.facts ?? [], question, context.language);
      return {
        session: { ...session, state: "thinking", silences: 0, failures: 0, retryQuestion: undefined, turn, history, facts, saying: [], heard: question, trouble: undefined, offerMore: false },
        // The model sees the turns before this question; the question itself travels separately.
        effects: [{ kind: "ask", question, history: session.history, turn, facts }],
      };
    }
    case "chatFailed": {
      if (session.state !== "thinking" || event.turn !== session.turn) return same;
      // Never insert a network message in the dialogue or send an unanswered
      // question twice. A retry reuses the transcript, without opening a new mic.
      return listen({ history: session.history.slice(0, -1), trouble: "chat",
        retryQuestion: event.limited ? undefined : session.heard });
    }
    case "answered": {
      if (session.state !== "thinking" || event.turn !== session.turn) return same;
      const text = event.text.trim();
      if (!text) return listen();
      return speak({ history: event.guarded ? session.history.slice(0, -1) : capHistory([...session.history, { role: "shyraq", text }]), trouble: undefined, retryQuestion: undefined }, text,
        "speaking", event.mood ?? "gentle");
    }
  }
  return same;
}
