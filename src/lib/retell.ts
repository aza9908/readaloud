/**
 * Retelling and Shyraq's questions, checked by meaning.
 *
 * Where the Bookser server runs (the VPS build, LOCAL_DATA), the routes retell/evaluate,
 * retell/questions and retell/check ask Gemini and fall back to the offline grader themselves.
 * Anywhere else, and on any network failure or timeout, the same offline grader runs here
 * (server/retellGrade.mjs), so a child always gets a real result, never a silent "accepted".
 */
import { LOCAL_DATA, localRequest } from "./localData";
import type { Language } from "./types";
import { checkAnswer, gradeRetelling, localQuestions,
  type AnswerCheck, type RetellGrade, type StoryQuestion } from "../../server/retellGrade.mjs";

export type { AnswerCheck, AnswerVerdict, QuestionKind, RetellGrade, StoryQuestion } from "../../server/retellGrade.mjs";

/** What the server reads of a book: the same limit it clips to, so nothing is sent for nothing. */
export const STORY_CHARS = 6000;
const WAIT_MS = 20000;

export async function ask<T>(route: string, body: unknown, accept: (value: T) => boolean): Promise<T | null> {
  if (!LOCAL_DATA) return null;
  try {
    const value = await localRequest<T>("retell/" + route, body, AbortSignal.timeout(WAIT_MS));
    return value && accept(value) ? value : null;
  } catch {
    return null;
  }
}

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");

export async function evaluateRetelling(args: { language: Language; age: number; title: string; text: string; retelling: string }): Promise<RetellGrade> {
  const text = args.text.slice(0, STORY_CHARS);
  const result = await ask<RetellGrade>("evaluate", { ...args, text }, value =>
    typeof value.score === "number" && strings(value.covered) && strings(value.missed) && typeof value.feedback === "string");
  return result ?? gradeRetelling({ text, retelling: args.retelling, language: args.language });
}

export async function storyQuestions(args: { language: Language; age: number; title: string; text: string }): Promise<StoryQuestion[]> {
  const text = args.text.slice(0, STORY_CHARS);
  const result = await ask<{ questions: StoryQuestion[] }>("questions", { ...args, text }, value =>
    Array.isArray(value.questions) && value.questions.length > 0 &&
    value.questions.every(q => typeof q.question === "string" && typeof q.answer === "string" && strings(q.accepted)));
  return (result?.questions ?? localQuestions({ text, language: args.language })).slice(0, 3);
}

export async function checkStoryAnswer(args: { language: Language; question: StoryQuestion; answer: string; text: string; turn: number }): Promise<AnswerCheck> {
  const { language, question, answer, turn } = args;
  const local = checkAnswer({ answer, expected: question.answer, accepted: question.accepted, language, kind: question.kind, turn });
  if (local.verdict === "right") return local;
  const result = await ask<AnswerCheck>("check", {
    language, question: question.question, expected: question.answer, accepted: question.accepted, kind: question.kind,
    answer, turn, text: args.text.slice(0, STORY_CHARS),
  }, value => ["right", "partly", "wrong"].includes(value.verdict) && typeof value.feedback === "string");
  return result ?? local;
}

/** Stars for a retelling score: one for trying, three for the whole story. */
export function retellStars(score: number): 1 | 2 | 3 {
  return score >= 75 ? 3 : score >= 40 ? 2 : 1;
}
