export type TaleProblem = "profanity" | "unsafe";
export function taleProblem(text: string): TaleProblem | null;
export function titleSafe(title: string): boolean;
