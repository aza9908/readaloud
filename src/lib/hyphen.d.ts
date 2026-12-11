/** English hyphenation patterns (`hyphen` package, ISC; TeX en-US patterns), loaded on demand by syllableDisplay.ts. */
declare module "hyphen/en-us" {
  export function hyphenateSync(text: string, options?: { hyphenChar?: string; minWordLength?: number }): string;
}
