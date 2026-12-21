import type { ShyraqTurn, VoiceMood } from "./shyraq-talk.mjs";
export function privateConversation(turn: ShyraqTurn, editorial?: {page?: string; meaning?: string}): {text:string; mood:VoiceMood};
export function conversationWord(turn: ShyraqTurn): string;
export function asksMeaning(turn: ShyraqTurn): boolean;
