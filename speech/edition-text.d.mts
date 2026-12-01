export function editionKey(text: string): string;
export function reviewedEdition<T extends { source: string; title: string; pages: string[] }>(pages: string[], edition?: T): T | null;
