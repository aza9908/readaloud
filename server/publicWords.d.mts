import type { Language } from "../src/lib/types";
export function publicWords(books: {language:string; pages:string[]}[]): Record<Language,Map<string,string>>;
