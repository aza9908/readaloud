export type Process = "fact" | "infer" | "interpret" | "evaluate";
export interface Slot { process: Process; task: string }
export interface ReadingItem {
  task: string; question: string; answer: string; wrongOne: string; wrongTwo: string; passage: number;
  word: string; otherText: string;
}
export function readingPlan(age: number): Slot[];
export function passagesFor(text: string): string[];
export function validItem(item: unknown, slot: Slot, passages: string[], safe: (s: string) => boolean): item is ReadingItem;
