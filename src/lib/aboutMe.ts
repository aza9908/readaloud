/**
 * aboutMe.ts — what Shyraq remembers about one child, on this device only.
 *
 * Facts the child states while talking ("у меня есть кот Барсик", "мне семь лет") are picked out
 * by extractFacts (server/shyraq-memory.mjs, shared with the server's checks), capped at
 * MAX_FACTS and kept per profile in localStorage under `bookser.aboutMe.<profileId>`. They travel
 * with each chat request so Shyraq can come back to them, and are never stored on the server or
 * in Firestore. A broken or foreign value in storage is dropped, never trusted.
 */
import { cleanFacts, extractFacts, mergeFacts, MAX_FACTS, type ChildFact } from "../../server/shyraq-memory.mjs";
import type { Language } from "./types";

export type { ChildFact } from "../../server/shyraq-memory.mjs";
export { extractFacts, mergeFacts, MAX_FACTS };

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export const aboutMeKey = (profileId: string) => `bookser.aboutMe.${profileId}`;

/** The remembered facts of a profile; [] without a profile, storage or a valid value. */
export function loadFacts(storage: Storage | undefined, profileId: string | undefined): ChildFact[] {
  if (!storage || !profileId) return [];
  try { return cleanFacts(JSON.parse(storage.getItem(aboutMeKey(profileId)) ?? "[]")); }
  catch { return []; }
}

/** Keep the facts of a profile (an empty list removes the entry). Quiet on a full or blocked storage. */
export function saveFacts(storage: Storage | undefined, profileId: string | undefined, facts: ChildFact[]) {
  if (!storage || !profileId) return;
  try {
    const clean = cleanFacts(facts);
    if (clean.length) storage.setItem(aboutMeKey(profileId), JSON.stringify(clean));
    else storage.removeItem(aboutMeKey(profileId));
  } catch { /* Memory is a comfort, not a requirement. */ }
}

/** The facts after one turn of the child: what it states merged in, capped. */
export function rememberTurn(facts: ChildFact[], text: string, language: Language): ChildFact[] {
  const found = extractFacts(text, language);
  return found.length ? mergeFacts(facts, found) : facts;
}
