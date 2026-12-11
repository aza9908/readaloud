export function foldWord(raw: string): string;
export function isProfane(raw: string): boolean;
export function hasProfanity(text: string): boolean;
export function replaceProfanity(text: string, replacement?: string, allowed?: Set<string>): string;
export function maskProfanity(text: string): string;
export function dropProfanity(text: string, allowed?: Set<string>): string;
