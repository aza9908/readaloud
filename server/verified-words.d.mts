import type { ReadingSession } from "../src/lib/types";
type Progress = Pick<ReadingSession, "wordsRead" | "verifiedPages">;

export function validVerifiedPages(value: unknown): value is NonNullable<ReadingSession["verifiedPages"]>;
export function mergeVerifiedWords(old: Partial<Progress>, next: Progress): Progress;
