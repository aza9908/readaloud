import assert from "node:assert/strict";
import test from "node:test";
import { bookserRedirect } from "../src/lib/appAddress.ts";

const oldLink = new URL("https://readai-4f87b.web.app/read/story?profile=reader#page-3");
const newLink = "https://bookser.airl.kz/read/story?profile=reader#page-3";

test("old bookmarks keep the book, profile and place for signed-out and returning Google readers", () => {
  assert.equal(bookserRedirect(oldLink, false, null), newLink);
  assert.equal(bookserRedirect(oldLink, false, { isAnonymous: false }), newLink);
});

test("waits for Firebase to restore the session and offers an authenticated guest transfer", () => {
  assert.equal(bookserRedirect(oldLink, true, null), null);
  const transfer = new URL(bookserRedirect(oldLink, false, { isAnonymous: true }));
  assert.equal(transfer.origin + transfer.pathname, "https://bookser.airl.kz/guest-transfer");
  assert.equal(transfer.searchParams.get("next"), oldLink.pathname + oldLink.search + oldLink.hash);
  assert.equal(bookserRedirect(oldLink, false, { isAnonymous: true }, true), null);
  assert.equal(bookserRedirect(new URL("https://readai-4f87b.web.app/guest-transfer"), false, null), null);
});

test("ignores the live app, previews and Firebase's own routes", () => {
  for (const href of [newLink, "http://localhost:5173", "https://readai-4f87b.firebaseapp.com/__/auth/handler", "https://readai-4f87b.web.app/__/auth/handler"]) {
    assert.equal(bookserRedirect(new URL(href), false, null), null);
  }
});

test("a path starting with two slashes stays on Bookser", () => {
  const result = bookserRedirect(new URL("https://readai-4f87b.web.app//other.example/page"), false, null);
  assert.equal(new URL(result).origin, "https://bookser.airl.kz");
});
