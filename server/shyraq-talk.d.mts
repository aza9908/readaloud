import type { Language } from "../src/lib/types";

export interface ShyraqTurn {
  language: Language;
  question: string;
  title?: string;
  page?: string;
  word?: string;
  /** A real picture description of the current page; without it Shyraq never talks about a picture. */
  scene?: string;
  /** Earlier turns of this talk, so a question is not asked twice. */
  history?: { role: "child" | "shyraq"; text: string }[];
}

export function childSafe(text: string): boolean;
export function sentences(text: string): string[];
export function shortReply(text: string, limit?: number): string;
export function sentenceAbout(page: string | undefined, question: string | undefined): string;
export function scriptedReply(turn: ShyraqTurn): string;
export function fitForChild(answer: string, turn: ShyraqTurn): string;
export function spokenReply(text: string): string;
export function nextQuestion(language: Language, options?: { title?: string; history?: { role: string; text: string }[]; seed?: number }): string;
