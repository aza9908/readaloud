import type { Language } from "../src/lib/types";

export type QuestionKind = "who" | "what" | "how";
export type AnswerVerdict = "right" | "partly" | "wrong";

export interface RetellGrade {
  score: number;
  covered: string[];
  missed: string[];
  feedback: string;
  offline: boolean;
}

export interface StoryQuestion {
  kind: QuestionKind;
  question: string;
  answer: string;
  accepted: string[];
}

export interface AnswerCheck {
  verdict: AnswerVerdict;
  feedback: string;
  offline: boolean;
}

export interface KeyPoint {
  point: string;
  words: string[];
  weight: number;
  character: boolean;
}

export function normalizeWord(raw: string): string;
export function stem(word: string): string;
export function sameWord(a: string, b: string): boolean;
export function contentWords(text: string, language: Language): string[];
export function storySentences(text: string): string[];
export function storyCharacters(text: string, language: Language): string[];
export function keyPoints(text: string, language: Language, limit?: number): KeyPoint[];
export function retellFeedback(language: Language, score: number, missed: string[]): string;
export function gradeRetelling(args: { text: string; retelling: string; language: Language }): RetellGrade;
export function localQuestions(args: { text: string; language: Language }): StoryQuestion[];
export function answerFeedback(language: Language, verdict: AnswerVerdict, answer: string, turn?: number): string;
export function checkAnswer(args: { answer: string; expected: string; accepted?: string[]; language: Language; kind?: QuestionKind; turn?: number }): AnswerCheck;
/** Fixed spoken copy (for the line inventory, scripts/shyraq-lines.mjs). */
export const FEEDBACK: Record<Language, Record<string, string>>;
export const QUESTIONS: Record<Language, Record<string, string>>;
export const VERDICT: Record<Language, { right: string[]; partly: string; wrong: string }>;
