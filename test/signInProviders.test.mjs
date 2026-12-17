// Google / Apple sign-in errors reach the parent as sentences in three languages, never as raw Firebase codes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTH_ERRORS, providerProblem } from "../src/lib/accessCopy.ts";

test("a provider that is not switched on is named, a cancel says nothing", () => {
  assert.equal(providerProblem("auth/operation-not-allowed", "apple"), "appleDisabled");
  assert.equal(providerProblem("auth/invalid-oauth-client-id", "apple"), "appleDisabled");
  assert.equal(providerProblem("auth/operation-not-allowed", "google"), "disabled");
  assert.equal(providerProblem("auth/unauthorized-domain", "google"), "domain");
  assert.equal(providerProblem("auth/network-request-failed", "apple"), "network");
  assert.equal(providerProblem("auth/popup-closed-by-user", "google"), null);
  assert.equal(providerProblem("auth/redirect-cancelled-by-user", "apple"), null);
  assert.equal(providerProblem("auth/internal-error", "apple"), "apple");
});

test("every sign-in sentence exists in Russian, Kazakh and English and hides Firebase", () => {
  for (const [key, copy] of Object.entries(AUTH_ERRORS)) for (const language of ["ru", "kk", "en"]) {
    assert.ok(copy[language]?.length > 10, `${key}.${language}`);
    assert.doesNotMatch(copy[language], /firebase|auth\//i, `${key}.${language}`);
  }
});
