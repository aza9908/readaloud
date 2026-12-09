import type { Language } from "../src/lib/types";
import type { ChildFact } from "./shyraq-memory.mjs";

/** How Shyraq feels in a line: steers his voice (settings on Multilingual v2, an audio tag on eleven_v3). */
export type VoiceMood = "cheerful" | "curious" | "gentle" | "excited" | "calm" | "proud";
export const VOICE_MOODS: VoiceMood[];
export function voiceMood(mood: unknown): VoiceMood;

export interface ShyraqTurn {
  language: Language;
  question: string;
  title?: string;
  page?: string;
  word?: string;
  /** A real picture description of the current page; without it Shyraq never talks about a picture. */
  scene?: string;
  /** Earlier turns of this talk, so a question is not asked twice and no reply starts like another. */
  history?: { role: "child" | "shyraq"; text: string }[];
  /** What the child told Shyraq before (kept on the device), for "Как там твой кот Барсик?". */
  facts?: ChildFact[];
}

export function childSafe(text: string): boolean;
export function sentences(text: string): string[];
export function shortReply(text: string, limit?: number): string;
export const SPOKEN_CHARS: number;
export const SENTENCE_CHARS: number;
export function completeSentences(text: string): string;
export function trimSpoken(text: string, options?: { limit?: number; chars?: number; keepQuestion?: boolean }): string;
/** Shyraq's scripted lines per language (strings, lists and small builders), for the line inventory. */
export const LINES: Record<Language, Record<string, unknown>>;
export function sentenceAbout(page: string | undefined, question: string | undefined): string;
export function scriptedReply(turn: ShyraqTurn): string;
export function scriptedTurn(turn: ShyraqTurn): { text: string; mood: VoiceMood };
export function fitForChild(answer: string, turn: ShyraqTurn): string;
export function fitReply(answer: string, turn: ShyraqTurn): { text: string; mood?: VoiceMood };
export function spokenReply(text: string): string;
export function shapeSpoken(text: string, language: Language): string;
export function openerOf(text: string, count?: number): string;
export function recentOpeners(history: { role: string; text: string }[] | undefined, count?: number): string[];
export function avoidRepeatedOpener(text: string, history: { role: string; text: string }[] | undefined, language: Language): string;
export function nextQuestion(language: Language, options?: { title?: string; history?: { role: string; text: string }[]; seed?: number }): string;
