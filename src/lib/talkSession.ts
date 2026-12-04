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
 */
import type { Language } from "./types";
import { sentences } from "../../server/shyraq-talk.mjs";

export type TalkState = "idle" | "greeting" | "listening" | "thinking" | "speaking" | "goodbye" | "ended";
export type TalkReason = "stopped" | "silence" | "microphone";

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
}

export type TalkEvent =
  | { type: "start" }
  /** Shyraq finished (or could not play) what he was saying. */
  | { type: "spoken" }
  /** A listen ended: the transcript, or "" when nothing was heard. */
  | { type: "heard"; text: string }
  /** The answer to the child's turn `turn`. */
  | { type: "answered"; text: string; turn: number }
  /** A tap on Shyraq. */
  | { type: "tap" }
  /** The microphone failed or was taken away. */
  | { type: "fault" }
  | { type: "stop" };

export type TalkEffect =
  | { kind: "speak"; sentences: string[] }
  | { kind: "listen" }
  | { kind: "ask"; question: string; history: TalkTurn[]; turn: number }
  | { kind: "end"; reason: TalkReason };

export const HISTORY_TURNS = 6;
/** Listens with nothing said before Shyraq says goodbye. */
export const SILENT_LISTENS = 2;
/** Quiet after speech that ends a turn, the longest wait for a first word, and the longest turn, in seconds. */
export const LISTEN_LIMITS = { endSilence: 0.8, waitForSpeech: 8, maxSeconds: 8 } as const;

export const talkLines: Record<Language, {
  title: string; start: string; stop: string; listening: string; thinking: string; speaking: string; tapHint: string;
  greeting: string; greetingBook: (title: string) => string; unheard: string; goodbye: string; goodbyeSilent: string; noMicrophone: string;
}> = {
  ru: {
    title: "Поговорить с Шыраком", start: "Поговорить", stop: "Хватит",
    listening: "Слушаю", thinking: "Думаю", speaking: "Говорю", tapHint: "Нажми на Шырака, чтобы перебить",
    greeting: "Привет! Я Шырақ. О чём поговорим?",
    greetingBook: title => `Привет! Мы читаем «${title}». Спрашивай, я слушаю.`,
    unheard: "Я тебя не расслышал. Скажи ещё раз, погромче.",
    goodbye: "Пока! Было здорово поговорить. Возвращайся!",
    goodbyeSilent: "Кажется, ты задумался. Я рядом, позови, когда захочешь. Пока!",
    noMicrophone: "Микрофон не работает. Попробуем в другой раз!",
  },
  kk: {
    title: "Шырақпен сөйлесу", start: "Сөйлесу", stop: "Болды",
    listening: "Тыңдап тұрмын", thinking: "Ойланып тұрмын", speaking: "Айтып тұрмын", tapHint: "Сөзін бөлу үшін Шырақты бас",
    greeting: "Сәлем! Мен Шырақпын. Не туралы сөйлесеміз?",
    greetingBook: title => `Сәлем! Біз «${title}» оқып жатырмыз. Сұрай бер, тыңдап тұрмын.`,
    unheard: "Естімей қалдым. Қаттырақ қайта айтшы.",
    goodbye: "Сау бол! Сөйлескеніміз керемет болды. Қайта кел!",
    goodbyeSilent: "Ойланып қалдың білем. Мен осындамын, қалаған кезде шақыр. Сау бол!",
    noMicrophone: "Микрофон істемей тұр. Басқа жолы көрейік!",
  },
  en: {
    title: "Talk to Shyraq", start: "Talk", stop: "Stop",
    listening: "Listening", thinking: "Thinking", speaking: "Speaking", tapHint: "Tap Shyraq to interrupt",
    greeting: "Hi! I'm Shyraq. What shall we talk about?",
    greetingBook: title => `Hi! We're reading "${title}". Ask me anything, I'm listening.`,
    unheard: "I didn't catch that. Say it again, a little louder.",
    goodbye: "Bye! That was a lovely chat. Come back soon!",
    goodbyeSilent: "Looks like you're thinking. I'm right here, call me when you like. Bye!",
    noMicrophone: "The microphone isn't working. Let's try another time!",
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
  return { state: "idle", history: [], silences: 0, turn: 0, saying: [] };
}

export interface TalkContext {
  language: Language;
  /** The title of the open book, for the greeting. */
  title?: string;
}

/** The next session and the effects to run for it. Unknown or late events change nothing. */
export function reduceTalk(session: TalkSession, event: TalkEvent, context: TalkContext): { session: TalkSession; effects: TalkEffect[] } {
  const lines = talkLines[context.language];
  const speak = (next: Partial<TalkSession>, text: string, state: TalkState = "speaking") => {
    const saying = splitReply(text);
    return { session: { ...session, ...next, state, saying }, effects: [{ kind: "speak", sentences: saying } as TalkEffect] };
  };
  const listen = (next: Partial<TalkSession> = {}) =>
    ({ session: { ...session, ...next, state: "listening" as TalkState, saying: [] }, effects: [{ kind: "listen" } as TalkEffect] });
  const end = (reason: TalkReason) =>
    ({ session: { ...session, state: "ended" as TalkState, saying: [], reason }, effects: [{ kind: "end", reason } as TalkEffect] });
  const same = { session, effects: [] as TalkEffect[] };

  if (session.state === "ended") return same;
  switch (event.type) {
    case "start":
      if (session.state !== "idle") return same;
      return speak({}, context.title ? lines.greetingBook(context.title) : lines.greeting, "greeting");
    case "stop":
      return end("stopped");
    case "fault":
      // Something a child cannot fix: one line and out, rather than listening to nothing.
      if (session.state === "goodbye") return same;
      return speak({ reason: "microphone" }, lines.noMicrophone, "goodbye");
    case "spoken":
      if (session.state === "goodbye") return end(session.reason ?? "stopped");
      if (session.state === "greeting" || session.state === "speaking") return listen();
      return same;
    case "tap":
      // Barge-in: the child wants to talk now. While he already listens, a tap changes nothing.
      if (session.state === "greeting" || session.state === "speaking" || session.state === "goodbye") return listen({ silences: 0, reason: undefined });
      return same;
    case "heard": {
      if (session.state !== "listening") return same;
      const question = event.text.replace(/\s+/gu, " ").trim();
      if (!question) {
        const silences = session.silences + 1;
        if (silences >= SILENT_LISTENS) return speak({ silences, reason: "silence" }, lines.goodbyeSilent, "goodbye");
        return speak({ silences }, lines.unheard);
      }
      const turn = session.turn + 1;
      const history = capHistory([...session.history, { role: "child", text: question }]);
      return {
        session: { ...session, state: "thinking", silences: 0, turn, history, saying: [] },
        // The model sees the turns before this question; the question itself travels separately.
        effects: [{ kind: "ask", question, history: history.slice(0, -1), turn }],
      };
    }
    case "answered": {
      if (session.state !== "thinking" || event.turn !== session.turn) return same;
      const text = event.text.trim();
      if (!text) return listen();
      return speak({ history: capHistory([...session.history, { role: "shyraq", text }]) }, text);
    }
  }
  return same;
}
