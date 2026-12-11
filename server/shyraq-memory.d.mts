import type { Language } from "../src/lib/types";

export type ChildFactKind = "name" | "age" | "pet" | "like" | "today" | "feeling";
/** Something the child told Shyraq: their own words, and for pets and likes a phrase addressed back to them. */
export interface ChildFact { kind: ChildFactKind; value: string; say?: string }

export const MAX_FACTS: number;
export const FACT_KINDS: ChildFactKind[];
export function factIsSafe(fact: unknown): fact is ChildFact;
export function extractFacts(text: string, language: Language): ChildFact[];
export function mergeFacts(facts: ChildFact[] | undefined, added: ChildFact[] | undefined, cap?: number): ChildFact[];
export function cleanFacts(facts: unknown): ChildFact[];
export function factLines(facts: unknown): string[];
