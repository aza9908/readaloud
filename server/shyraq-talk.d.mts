import type { Language } from "../src/lib/types";

export interface ShyraqTurn {
  language: Language;
  question: string;
  title?: string;
  page?: string;
  word?: string;
  scene?: string;
}

export function childSafe(text: string): boolean;
export function sentences(text: string): string[];
export function shortReply(text: string, limit?: number): string;
export function sentenceAbout(page: string | undefined, question: string | undefined): string;
export function scriptedReply(turn: ShyraqTurn): string;
export function fitForChild(answer: string, turn: ShyraqTurn): string;
