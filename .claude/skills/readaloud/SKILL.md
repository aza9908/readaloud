---
name: readaloud
description: Work on the Bookser children's read-aloud app (React + Vite + Firebase, RU/KK/EN karaoke reading for ages 6-14). Use when the task touches this repo — reading engine, speech recognition, karaoke highlighting, book library, custom uploads, Wikisource import, story generation, coins, quizzes, retelling, Firestore rules, or the GitHub Actions deploy to Firebase Hosting.
---

# Bookser (ранее ReadAloud)

Bookser helps children 6–14 love reading: they read aloud and coins, heroes and rewards make it a game worth the time (owner's positioning, 2026-12-11). Words highlight in real
time as the child speaks (Web Speech API). Russian, Kazakh, English.

Live: `https://readai-4f87b.web.app` · Repo: `aza9908/readaloud` · Project: `readai-4f87b`

## Architecture — read this before changing anything

**There is no backend server.** The client talks to Firestore directly;
`firestore.rules` is the security boundary, not middleware. Cloud Functions
exist only for optional AI and require the Blaze plan.

```
src/hooks/useSpeechReader.ts   ← reading engine. Performance-critical.
src/lib/firestore.ts           ← all data access (replaces the old Express API)
src/lib/ai.ts                  ← AI calls + offline fallbacks
src/lib/storyGen.ts            ← offline story generator
src/lib/bookSources.ts         ← Wikisource search/fetch + images
functions/index.js             ← optional Cloud Functions (Blaze only)
firestore.rules                ← per-family data isolation
```

Firestore model:
```
users/{uid}/profiles/{pid}/sessions|achievements
books/{bookId}   ownerId=null → shared, ownerId=uid → that family only
                 pages: string[]  (embedded — one read loads a whole book)
```

## Invariants — violating these has caused real bugs

1. **Never call setState per speech event.** `onresult` fires 5–15×/sec.
   Highlighting toggles CSS classes directly on word `<span>`s; React state
   syncs on a 1-second tick. Breaking this reintroduces the reading lag.
2. **Exactly one word may hold `word-current`.** `useSpeechReader` tracks the
   cursor element and releases it explicitly, and cancels stale cascade
   timers on each advance. Skipping this produced the "two cursors" bug.
3. **`ReadingSurface` and `KaraokeText` are memoized on `words` identity.**
   Derive `words`/`paragraphSizes` in a `useMemo` keyed on page content, or
   the per-second tick re-renders the whole reading surface.
4. **Every AI feature needs an offline fallback.** Cloud Functions require
   Blaze; the app must work without them. See `ai.ts` — each function tries
   the callable, then falls back to a local heuristic.
5. **Only import public-domain or openly licensed text.** In-app discovery is
   Wikisource only. Do not add general web scraping — it would pull copyrighted
   books into the product. Built-in books live in `seed/books.full.json` (single
   source of truth; `node scripts/build-library.mjs` derives `starterBooks.json`
   and `libraryBooks.json`): public domain or CC BY 3.0/4.0 / CC BY-SA / CC0 only,
   never NC or ND, each with source URL, author, translator, illustrator, SPDX
   licence and attribution, listed on `/credits` («Источники и лицензии»).
   `test/libraryContent.test.mjs` enforces licence, band, page length and
   orthography; reading pages carry no standalone dashes (dialogue is written
   «Автор сказал: «…»» so the karaoke cursor never stops on «—»).
   The same rule covers artwork: never import third-party game skins or
   character art (Roblox, Minecraft, Disney and the like). Reward characters
   in `src/lib/avatars.ts` are original parametric SVG owned by the project.
   Library pictures are our own: drawn from `seed/illustration-prompts.json` by Gemini
   (`.github/workflows/illustrate.yml` on a push to `illustrate/**`) or, since 2026-12-10, free by
   FLUX.1 [schnell] (Apache-2.0) on the Actions CPU with stable-diffusion.cpp
   (`.github/workflows/illustrate-flux-cpu.yml` on `illustrate/flux-cpu*`, 20-runner matrix, ~20 min a
   picture, official pinned sha256-checked downloads in `scripts/art/setup-flux-cpu.sh`; no reference
   image, so the full character sheet and one seed per set, `seeds` to redraw one). The Pollinations
   anonymous tier now serves only non-commercial Sana with a watermark: not usable. Both draw only missing files.
   The makta set is the owner's style reference (cream rounded border, warm steppe, calm). Pictures are
   looked at one by one (no text on sacks, no repeated characters, calm), then wired with
   `node scripts/art/wire-illustrations.mjs && node scripts/build-library.mjs`, which also adds
   them to `seed/content-audit.json`. A book without art gets a title-hash pattern cover
   (`patternCover` in `storyArt.ts`), never one shared stock picture.
6. **Generated stories draw problem/helper/reward as one bound `Scenario`.**
   Drawing them from independent pools produces incoherent stories.
7. **Russian output must respect grammatical gender.** Heroes carry
   `gender: "m" | "f"`; verbs and adjectives agree. Never interpolate a noun
   where the sentence needs a non-nominative case — restructure instead
   (this produced "нашла полная корзина ягод").
8. **Alignment lives in `src/lib/alignment.ts`, not in the hook.** It is pure
   and covered by `npm test`. Never re-scan the transcript tail: tokens are
   consumed once via a `consumed` pointer. A page turn calls `setPage`, which
   drops pending speech — without that, the previous page's words advance the
   new page instantly.
9. **Never skip more than one word, and only on a `strong` match.** A `weak`
   (prefix) match is accepted at the cursor but must never cause a skip.
10. **The reading prompt subscribes to the cursor** (`subscribeCursor`), it
    does not read throttled state — otherwise it lags a second behind.
11. **Strictness and stalling are a trade-off — measure both.** Strict matching
    alone never runs ahead but freezes on poor recognition. `recoveryAfterMisses`
    widens the search only after repeated misses. `node test/accuracy.sim.mjs`
    reports both drift and page-completion; a change that improves one at the
    cost of the other is not an improvement.
12. **Server reading latency: measure with `speech/evaluation/cursor-latency.mjs`**
    (`.github/workflows/cursor-latency.yml`, push to `eval/cursor-latency`): per word,
    word end → cursor past it, split into microphone block, look cadence, extra looks,
    decode and network, with credit and false credit on the same audio. Three levers
    looked faster and were rejected because they lowered the credit of correctly read
    words: `pauseProbe`/`quietHold` below 0.24 s (the pause probe closes the phrase and
    the next word is decoded without the words before it), shorter windows
    (`minWindow`/`leftContext`), and overlapping looks (`parallel` > 1, which also costs
    ~50 % more server CPU). The rest of the lag is the model: GigaAM is an offline
    transducer, each look re-decodes the window (0.10 s + 0.11 s per second of audio).

13. **The cursor never waits on a word that was read** (owner, 2026-12-11; `test/cursorRules.test.mjs`).
    Two real misses pass a word, one word at a time (`[unk]` is not a miss). The passed word (only
    it) said again at the start of the next attempt, with the next word right after it, is a repeat,
    not a miss (`passContext`; alone it stays an attempt, it is often the audio-context echo);
    crediting it late (`lateCredit`) stays off, it credited a substituted word in the scorecard. One
    false start or `[unk]` right before the whole word («баб бабушка») is not a miss. The purple focus
    (`ReadingFocus`, shared with the harnesses) moves on the partial results of every engine by the
    same exact matching as credit (`VerifiedReadingCursor.ahead`: never a skip, no Kazakh-letter
    fold), also on an unfinished last word of 4+ letters (`focusPrefix`), and settles on the
    verified cursor at a final result, seek, skip and guide pause. Rules are numbers (`VerifiedReadingCursor.rules`, `ReadingFocus.tuning`) so `SIM_TUNE` /
    `LAT_TUNE` can score the old rules as a same-run control.
    Russian pages only (owner, 2026-12-12, «русский опять курсор застревает»; `speech/evaluation/stuck-words.mjs`,
    `.github/workflows/ru-stuck.yml`): a partial result with a wrong word at the cursor and two more words
    after it is an attempt (`partialMiss`); after a failed attempt (or an `[unk]` / echo-only answer at the
    word) the next page word heard exactly moves the cursor one word on (`readOn`); a one- or two-letter
    word heard as another short sound is passed after that one miss (`tinyMiss`); a cursor far behind finds
    the reader on three page words in a row within 40 words (`catchUp`); a pass on a partial result no
    longer drops the rest of the phrase (`phraseRetry`, all languages); Russian homophone spellings
    («-тся/-ться», «-ого» as «-ово», «что» as «што») match (`ruSounds`, both sides; endings that change the
    sound never). None of them credits a word that was not heard. A first omission or misreading still
    holds the page once; following at once (`ruReadOn`, `misreadOn`) is measured and OFF until the owner decides.
    **Run catch-up** (2026-12-16, owner «курсор отстает»; `speech/evaluation/tail-causes.mjs`): the one
    exception to "never a skip", for the FOCUS only. Three page words heard exactly in a row in one server
    answer (a refused tail too), or two long words (10+ letters) followed by another token, unique within
    the search span and starting at most 8 words past the cursor, move the focus to the run's end (the
    last token stays current if it ends the answer); one dropped 1-2 letter page word is allowed; inside
    the exact match from the cursor a run needs one word more. Never on browser interims or the opening
    look; never credits; kept through a final result until the cursor gets there (`ReadingFocus.tuning`
    `runCatchUp` 0 = off). The release focus waited seconds on such a word: it was most of the p95.
    A lost boundary (the last verified word not found again in a window) still passes the words heard
    after it to the focus (`ReadingAudio.tuning.lostTail`). Guard: `cursor-guard.mjs` against
    `cursor-baseline.json` in the same-runner job of `cursor-latency.yml` (also on engine PRs).
    Kazakh word by word: the previous word's last 0.8 s is prepended as context after any phrase
    (`ReadingAudio.tuning.contextAfterKazakh`; RU/EN keep 1.1 s). Without it a word after a longer phrase
    was decoded alone, in Russian or Latin letters («kimga» for «кімге»).

14. **The predictive focus is display only** (`predictiveFocus.ts`, `syllableTracker.ts`, 2026-12-12).
    Syllable nuclei heard on the device move the purple focus past words, anchored by the server's
    answers (`HeardTiming`), bounded, snapped back on a refused phrase; it never credits. On by
    default since 13-15 Dec (`PredictiveFocus.tuning.enabled`, `VITE_PREDICTIVE_FOCUS=0` turns it off); the gliding highlight
    (one `.focus-glide` overlay, shown via `:has(.word-current[data-glide])`) is on. Score variants
    with `predictive-replay.mjs` on the `DUMP` lines of `cursor-latency.mjs` (no model needed).

## Rewards economy

Coins come from `awardForCompletion` (~50 for a typical book). Hero prices are
set against that: common 160–280 (3–6 books), rare 320–480 (6–10), legendary
800–960 (16–19). Whole collection ≈ 125 books. If the earning rate changes,
rebalance hero prices and the parent-reward presets together, or progression
silently breaks.
15 characters, 7 of them Kazakh-themed; keep the girls/boys/neutral split
roughly even when adding more.

Locked characters render in **colour** with a padlock badge — not greyed out.
Desaturating them killed the motivation to earn them; a child has to see the
prize clearly for it to be a prize.
Purchases run through `purchaseAvatar`, which uses a Firestore transaction —
without it a double tap would deduct coins twice.

`profile.avatar` holds either an emoji or `av:<id>`; always render it through
`<ProfileAvatar>` rather than printing the field directly.

Two separate reward tracks, do not conflate them:
- **Hero shop** (`AvatarShop`): child spends coins instantly on avatars they own.
- **Parent rewards** (`ParentRewardsManager` / `RewardsStore`): the parent adds
  real-world rewards (ice cream, cinema, PS5 time) and prices them in coins.
  The child *requests*; coins are deducted only when the parent approves, via
  `approveRewardRequest` (a transaction — never deduct on request, and never
  outside a transaction, or a double tap double-charges). Rewards and requests
  live at account level (`users/{uid}/rewards`, `users/{uid}/rewardRequests`),
  since one parent sets the list for all their children.

## Freedom STT integration (Kazakh fallback)

Confirmed contract (freedom_verify2.sh against the real API): endpoint
`POST https://qazlm.space/api/speech-to-text`, file field `audio` (multipart,
not JSON base64 — base64 tripped a 413), response field `text`, real Kazakh
speech transcribes. The key is not validated on this HTTP endpoint, so billing
attaches elsewhere — treat the endpoint as open and rely on the server budget.

Wiring, all fail-open (any error → stay on the free browser engine):
- `functions/freedomStt.js` — proxy; key in `FREEDOM_STT_KEY` secret, monthly
  minute budget per child enforced transactionally.
- `src/lib/sttEscalation.ts` — pure policy, when to spend (tested).
- `src/lib/freedomStt.ts` — client: records a segment from a **separate**
  getUserMedia stream (Web Speech holds the mic and won't share raw audio) and
  calls the proxy. Never contains the key or the provider URL.
- `src/hooks/useSttEscalation.ts` — orchestrates policy + record + proxy.
- `useSpeechReader` exposes `feedExternal(text)`, which runs the paid transcript
  through the same aligner path as speech, and calls `sttFallback.onStall` when
  the cursor is stuck on Kazakh.

**Off by default.** Gated behind `VITE_STT_FALLBACK=1` and `language === "kk"`.
Shipping the code does not activate the paid path; it needs the Blaze plan, the
secret set, and the flag. This let the integration land and deploy before the
billing model was confirmed.

## Parent gate & Math section

**Parent gate.** The dashboard controls rewards and deducts coins, so a child
with the phone could grant themselves anything. `ParentGate` asks for a 4-digit
code before the dashboard, reward approvals, the rewards manager, subscription
and account deletion. The code is stored **hashed** (SHA-256 salted with the
account uid) so it cannot be read out of Firestore or the console; this is a lock
against a child, not a cryptographic defence (10,000 combinations).

- **Code at registration.** After the first Google/Apple/Telegram sign-in, a new
  family without profiles gets "Придумайте родительский код" before the profiles
  screen (`needsSetupAtSignIn`, `SignInParentStep` in `App.tsx`). Guests and
  existing families without a code get the same step on the first dashboard open.
- **Who is reading.** The profiles screen has child cards (no code) and a separate
  "Я родитель" entry that always locks and asks for the code.
- **One unlock for the app** (`ParentAccess.tsx`): expires after 10 minutes,
  after more than a minute in the background (`visibilitychange`,
  `BACKGROUND_GRACE_MS`) and when a child profile (`/library`, `/read/`) opens.
  Five wrong tries (code or recovery answer) give a 60-second pause; the counter
  lives in localStorage per family so closing the sheet does not reset it.
- **Forgot the code.** While creating the code the parent picks one of three
  questions a child would not know (birth city, mother's maiden name, first job);
  the answer is normalised (`normaliseAnswer`) and hashed with the uid. Code and
  question are saved in one write. Families with an old code are offered the
  question after entering it ("Не сейчас" skips until reload). Re-signing in to
  the parent account remains a second reset path.
- **Face ID / Touch ID** (`parentBiometric.ts`): offered after the code where
  `isUserVerifyingPlatformAuthenticatorAvailable()` is true. A platform WebAuthn
  credential (userVerification required) is created and checked locally; it is a
  convenience on this device only, the code stays the source of truth, and any
  failure (no sensor, `capacitor://` has no valid rpId) silently falls back to
  the code. Resetting the code forgets the credential.
- Server (`checkParentAccess` in `server/store.mjs`) and `firestore.rules` refuse
  anything but 64-char lowercase hex hashes in `parentPinHash` and
  `parentRecovery.answerHash`. Browser suites pass the gate with
  `test/parentCode.browser.mjs` (`passParentGate`).

**Math section.** Peterson workbooks are copyrighted; `mathTasks.ts` contains
ORIGINAL problems written to the same programme and method (reasoning and
pattern-finding over drill), grades 1-4, difficulty A/B/C.

**Photo authenticity — know the limits.** `photoAuthenticity.ts` reliably
detects screenshots and photos-of-screens: missing camera EXIF, exact screen
resolutions, PNG format, near-pure-white background, unnaturally uniform
lighting. It **cannot** detect an AI answer copied out by hand, and the code
must never claim it does. The real defence there is requiring visible working,
which a child who copied an answer usually cannot produce. Thresholds favour the
child: a genuine photo in bad light is marked "suspicious" (parent reviews), never
rejected outright. Authenticity is checked on the ORIGINAL file before
compression, because compression strips the EXIF the check depends on.

## Tournaments (Arena)

A match is ONE Firestore document all participants watch via `onSnapshot`; no
server is needed for five short rounds and at most six players. Each player
writes only their own answer, and the winner is derived identically on every
client from the shared document, so clients cannot disagree.

Two race conditions are handled deliberately and must stay handled:
- **Matchmaking** goes through a transaction on a per-mode queue document.
  Without it, two children pressing Play at the same moment each create a match
  and both wait forever.
- **Round advance** can be triggered by any client, guarded by
  `currentRound == expected` inside a transaction, so duplicate calls are
  harmless and rounds cannot skip.

Every round has a deadline, so a player who closes the tab cannot hang the
match. Ties break on total answer time.

**Matchmaking queue must NOT be segmented.** The queue key is
`${kind}-${mode}` — grade is deliberately excluded. It used to include grade,
and that broke the feature completely: a 10-year-old and a 7-year-old sat in
separate queues and could never meet, each staring at "1 of 2". With a small
user base any extra dimension empties the pool. Questions are built from the
YOUNGEST player's grade once the match fills, which keeps it fair without
splitting the queue.

A waiting match also expires (`STALE_MATCH_MS`): without it, one abandoned
match leaves the queue pointing at a dead room forever and everyone waits in
it. Players are removed from a waiting match when they leave the search screen.

**Interface**: modelled on a sports scoreboard, not a card table. Deliberately
absent: stakes, pots, felt, chips, any win/lose-money language. The timer is a
calm ring rather than a draining red bar — children do not need winding up, and
the loser still earns coins.

**Tournament avatars** (`tournamentOnly: true`) are animated and cannot be
bought at any price. Keep them out of the shop: bought-with-savings is available
to anyone patient, won-in-a-match is not, and that distinction is the reward.

## Native feel on the web

The gap between this and a native app is a handful of perceptual details, not
the framework. All of these are load-bearing — removing any one makes the app
read as "a website in a browser":

- **PWA manifest + apple-touch-icon.** Without it the app opens with a URL bar,
  which is the single strongest tell. iOS ignores the manifest, so it needs the
  separate `apple-mobile-web-app-*` tags too.
- **Safe-area insets** on body, and extra bottom padding inside sheets, or
  content collides with the notch and the home indicator.
- **Touch suppression**: `-webkit-tap-highlight-color: transparent`,
  `touch-action: manipulation` (kills the double-tap zoom), `user-select: none`
  on controls — but text stays selectable, since a parent may want to copy a
  passage.
- **Press states with a spring curve** (`cubic-bezier(0.34, 1.56, 0.64, 1)`).
  Large cards scale less than buttons; a big element snapping hard looks wrong.
- **Sheets slide up from the bottom** on mobile with an iOS-like easing curve.
- **System font in the fallback chain**, so first paint uses SF Pro / Roboto
  rather than a serif default.

`haptics.ts` works on Chrome/Android only — Safari does not implement the
Vibration API, and that is a platform limit, not a gap to fix. Fire it on
meaningful events only (correct answer, coins, win), never per tap.

## Architecture critic

`npm test` ends with `test/architecture.test.mjs`, which checks invariants that
have already broken in production here — each rule exists because that exact
bug shipped:

- a component imported but never rendered (the parent rewards panel sat invisible
  in the dashboard; the build stayed silent),
- a rename applied to some pages only,
- a centred header built on `justify-between` (measured 20px off-centre),
- a server secret or a hardcoded RunPod URL reaching the client bundle
  (pod ids change on restart — one already changed mid-integration),
- coins awarded from more than one place, which would bypass the re-read limits.

The rules are deliberately precise rather than broad: an earlier version flagged
every `justify-between` header, including the landing page where the logo is
correctly left-aligned. A critic that cries wolf gets ignored. Validate any new
rule by reintroducing the bug it targets and confirming it fires.

## Kazakh recognition

`normalizeWord` folds Kazakh-specific letters (ә ғ қ ң ө ұ ү һ і) to their
Russian look-alikes on **both** sides of every comparison. This is not cosmetic:
Chrome's kk-KZ recogniser routinely returns Kazakh words spelled with Russian
letters ("бүркітші" comes back as "буркитши"), and 21% of words in real Kazakh
books carry two or more Kazakh letters — more than the one edit `matchStrength`
tolerates. Without folding those words never matched at all and the cursor
froze. Measured in isolation: page completion went 76% → 100% for a child
reading perfectly. Losing the "қар"/"кар" distinction is harmless here — we
match speech against a known page, not disambiguate meaning.

## Coin economy — pay for new ground, not for finishing

The earlier design awarded everything on book completion to block re-read
farming. That shipped a motivation bug: a 10,000-word book paid nothing for
~77 days of reading and children stopped using the app.

Now `awardPage` pays for each page the FIRST time it is completed, tracked in
`profile.pagesAwarded[bookId]` (highest page paid). Re-reading pays nothing, so
farming stays closed, but a long book feeds the child the whole way. Rates were
doubled (0.5/word); a typical tale now pays ~139 coins instead of 50.

Two motivation mechanics sit on top:
- **Golden words** (`goldenWordIndexes`) — a few words per page are highlighted
  and pay a bonus. Selection is deterministic from bookId+pageIndex so the same
  page always shows the same words; random-per-visit would teach children the
  highlights are meaningless. Short words are excluded.
- **Streak multiplier** — up to x1.5 for consecutive days, capped so one missed
  day does not erase progress.

If the earning rate changes, rebalance hero prices AND parent-reward presets in
the same commit, or progression silently breaks.

**A word is worth more to a younger reader** (`readerWordValue`, by the CHILD's age, not the
book's band): 2 coins at 6-7, 1 from 8. A seven-year-old reads ~35 words a minute aloud,
a ten-year-old over 100, so one price per word paid the youngest about half for the same minute.
The top rate (8+) is unchanged, so hero prices and parent presets were not touched;
a ten-year-old on a picture book still earns 1 per word. `awardPage` and `missionReward` pass it.
Coins never depend on page count; `MIN_PAGES_BY_BAND` (6/6/6/10) only keeps books of a band comparable.

**Age bands since 2026-12-11** (owner): `6-7` / `8-9` / `10-11` / `12-14`; 4-5 is gone. Profiles hold
ages 6–14 (chips in `ProfileSelectPage`); an older profile is read through `readerAge()` (4–5 → 6,
15+ → 14) in `watchProfiles`/`getProfile`, the stored document, coins and progress are untouched.
A book or a saved size with an old band goes through `migrateBand()` (4-5 → 6-7, 10-12 → 10-11 or 12-14
by its text). Drawn age editions (`age-plates`, `page-ornaments`) exist for 6-7, 8-9 and 10-12:
`plateEdition()` maps 10-11 and 12-14 to the 10-12 set; the 4-5 files stay out of the bundle.
12-14 books are long (about a thousand words on average, 750 in Kazakh) and at least ten pages.

## Reading level & coin economy

Two pure, tested modules own these rules. Do not scatter the logic elsewhere.

**`src/lib/readingLevel.ts`** — a book's age band (`6-7` / `8-9` / `10-11` / `12-14`, `BAND_SCORE_FROM`)
is computed **from its text**, never from `ageMin`/`ageMax` (those are legacy and
hardcoded to 6 nearly everywhere). Syllables-per-word differs systematically by
language (en ~1.6, ru ~2.0, kk ~2.25), so word complexity is measured *relative to
that language's baseline* — otherwise every Kazakh book reads as "hard" purely
from orthography. Very short texts damp the complexity terms: six long words are
still only six words. `bandForBook()` prefers a stored `book.band`, else computes.

**`src/lib/coins.ts`** — the single place deciding coin awards. Rates: 0.25/word
plus a completion bonus that grows with band (8/18/30/45), so a typical book pays
~50 (it paid ~180 before, which let a child buy a real parent reward in under two
books). Four anti-farm rules: re-reads pay 100%/30%/0, below-level books pay 35%,
above-level pay 115%, and a 260/day cap.

**Coins are awarded only on book completion** (`completeSession`, transactional).
Never award per word during reading again — that path let a child re-read pages
and bypass every limit above.

`pickBlockReason()` blocks two below-level books in a row. It is a hard block, not
just reduced pay: a child who finds a profitable loop will use it even for few
coins. Always surface `PICK_BLOCK_MESSAGE` so the block is explained, never silent.

## Retelling and Shyraq's questions (checked by meaning)

- Mid-book checkpoints (`retellCheckpoints`) and the end of a book open `RetellDialog`; at the end the
  child then gets `ShyraqQuestions` (who? what? how?, by voice or typing). The old multiple-choice
  `QuizDialog` and the Firebase `evaluateRetell`/`generateQuiz` callables are gone from the app.
- `src/lib/retell.ts` calls `retell/evaluate|questions|check` on the Bookser server (LOCAL_DATA only);
  `server/retell.mjs` asks Gemini with a JSON `responseSchema` and computes the score itself from
  weighted point coverage. No key, a failure or the family's daily allowance (`RETELL_DAILY_LIMIT`)
  all fall back to `server/retellGrade.mjs`, the same pure grader the app uses offline. Never return
  "accepted" without a grade again: that was the old behaviour and nothing was checked.
- Russian copy addressed to the child avoids past-tense «ты» verbs (gender unknown). The last score
  and missed points go into the session (`retell`), shown in the parent's session detail. No coins.

## Retention & parent value

- **Streak** (`.bar-streak` in `ChildBar`, the streak card on home, `updateStreakAndHardWords`): consecutive reading
  days, counted by local date (not UTC). Grows if last read was yesterday,
  holds for same-day, resets on a gap.
- **Weekly report** (`WeeklyReport`): minutes, books, WPM trend, and the words
  the child struggled on. Those come from the aligner: `feed()` returns a
  `struggled` array (a cursor word that took >=3 misses to pass), the hook
  dedupes them, and `updateStreakAndHardWords` banks them in `profile.hardWords`.
  Never fabricate this list — if empty, say there is not enough data yet.

## Own tales («Своя сказка»)

- `OwnTaleDialog` behind the parent code (`ParentGate purpose="upload"`): text (paste, TXT/DOCX/PDF with
  a text layer/EPUB, Wikisource) → pages → cover, saved once at the end with `saveOwnTale` (books are
  immutable). A scanned PDF comes back `noTextLayer` and the sheet says so; there is no OCR.
- `src/lib/talePrep.ts` is pure and tested (`test/talePrep.test.mjs`): language by letters, cleaning
  (page numbers, running heads, hyphenation, quotes and dashes per language), pages by band
  (`PAGE_RULES`: 6-7 up to four sentences … 10-11 up to ~90 words, 12-14 up to ~110). The band comes from
  `bandForText`; never change its thresholds here.
- `server/books.mjs`: `books/proofread` (JSON schema; every change must quote the text exactly and be a
  small edit, so a rewrite is dropped) and `books/cover` (`GEMINI_IMAGE_MODEL`, default
  `gemini-3.1-flash-lite-image`, then `gemini-2.5-flash-image`; 3:2, no text, no real people or known
  characters). Caps: 12 proofreads and 9 covers per family a day, 3 covers per draft; failures are given
  back. No key or any failure → `{ offline: true }` and the tale saves with its BookJacket cover.
- `server/taleSafety.mjs` decides what may become a book (swearing, sex, hard drugs, self-harm) and is
  enforced by the store too (`checkOwnBook`, 422 `unsafe-content`). It deliberately does not use
  `childSafe` on the text: folk tales have wolves, swords and «мёд-пиво». The cover title does use it.
- The cover is converted to WebP in the browser and stored inline in the family's own book document.
- Browser check: `node test/ownTale.browser.mjs` after the local-data build (Gemini mocked).

## Reading aids from the philologist review (2026-12-09)

- **Type size by band** (`readerSettings.ts`): 6-7 opens at 26 px, older at 20; the
  child's A−/A+ choice is stored per band (`bookser.type.<pid>.<band>`; a size saved for 4-5 or 10-12
  still counts for 6-7 and 10-11/12-14), the old single key still counts for 8+.
- **Whole words on the page, never split into syllables** (owner, 2026-12-17). The hyphenated display
  for 6–7 (`syllableDisplay.ts`, `.syl` spans, the parent switch `bookser.syllables.<pid>`) was removed
  everywhere text is shown for reading: both reader shells, «Слушаю Bookser», «Читаю сам», own books,
  the landing mockup and SampleReader. A word element holds exactly the printed word as its only
  text; an old `bookser.syllables.*` key in device storage is ignored. Do not bring it back. Syllables
  stay only where the child asks for them: the tricky-words sheet and the word game (voice cut into
  syllables), the parent's phonetic report, and the invisible `syllableTracker` of the predictive focus.
- **Glossary** (`glossary` in seed → `src/lib/bookAids.json` → `glossary.ts`): every 8-9, 10-11 and 12-14
  book and every folk retelling has one, in the book's language, validated by
  `test/libraryContent.test.mjs`. Words get `.word-gloss`; a tap opens `GlossaryBubble`, Shyraq reads
  `glossarySpeech`. Installed starters find theirs through `creditId` (title + language).
- **Narration stress** (`narrationStress.ts`): U+0301 goes into the text sent to the voice only,
  from the book's `stress` overrides, then `NARRATION_STRESS`, then `pronunciation.ts`. Every Russian
  word on `RU_HOMOGRAPHS` and every name in the library must have a decided stress (test). Kazakh
  and English narration go as written.
- **Our own folk retellings** may live on the library shelf: `LicenseRef-Bookser-Original`,
  `source.basis: "folk-tale"`, attribution starting «Bookser original», no third-party art. A retelling
  of a public-domain author whose text we could not fetch has `basis: "classic"` and `basedOn`
  (Алтынсарин, «Бай баласы мен жарлы баласы»). Verse books carry `form: "verse"`.
- **Nothing frightening** (owner, 2026-12-10): every book and every shelf picture has an entry in
  `seed/content-audit.json` (`calm: true`, review date, decision); the test fails for a book or a
  `src/assets/library` file without one, and removed books may not return. Ages 6–9: no violence,
  being eaten, kidnapping, death, beating, menacing animals, monsters or dark silhouettes; when in
  doubt, remove. 10–11: mild classic tension only. 12–14: classic literature without cruelty or blood;
  cut and say so in the attribution. A band change needs a new review entry. Installed starter copies are never rewritten;
  when a starter text changes, add the previous edition to `starterArtEditions.json`.
- **A local shelf** (owner, 2026-12-10): no African Storybook / Global-ASP books or art; all 30 are in
  the audit's `removed`. The shelf is our own folk retellings (Kazakh, Russian, Ukrainian, English
  tales) and public-domain classics, at least 15 books per language and four or more in each of the
  four bands; new books wait in `illustration-prompts.json` `pending.sets` with the pattern cover, every cover
  the generated BookJacket. A public-domain text goes in only typed from a source we fetched (GitHub
  mirrors work here, Wikisource does not); otherwise write a retelling and say so in the attribution.

## The reader speaks the book's language (owner, 2026-12-10)

- Inside the reader the BOOK's language drives everything: buttons, meters, sheets, Shyraq's bubble,
  his voice and the recorded guide clips (`readerLanguage(book)` in `src/lib/readerCopy.ts`). An English
  book gets an English reader even when the app is in Russian. The app language
  (`useGuidePreferences().language`) is used only before the book loads (`LOAD_COPY`) and outside the reader.
- Every reader string lives in a table in `readerCopy.ts` (or `shyraqLines.ts`, `warmupCopy.ts`,
  `guideLines.json`); `test/readerCopy.test.mjs` fails on a missing language, a Russian string left in the
  Kazakh table, Cyrillic in English, or Cyrillic written straight into the reader components.
- The speech engine reports in Russian; `engineText` shows its messages in the book's language. A new
  engine message must be added to `ENGINE_MESSAGES` (the test scans the engine sources).
- A missing or broken guide clip is spoken live in the SAME language (`guideClips.ts`), never another one.
- Kazakh numbers with a possessive take their own ending (`kkPossessive`: 1-і, 2-сі, 6-сы), never a fixed «-сі».

## One copy of each tale

- `getBooks` folds copies of the same tale (same language and normalised title, or pages ≥ 0.6
  shingled Jaccard) with `foldCopies` (`src/lib/libraryDedupe.ts`): seeded shared starters, installed
  starters and the built-in shelf used to show a tale twice. Copies are never deleted; the built-in edition
  is kept unless the child began another copy (`startedCopies`), so bookmarks and paid pages stay.
  A family's own upload is never folded. `installStarterLibrary` skips tales the family already has.
- `test/libraryDuplicates.test.mjs` forbids two editions of one tale in `seed/books.full.json`.

## Shyraq's voice and talk (v3)

- **Syllables come from one recording of the whole word.** `synthesizeSyllables` asks ElevenLabs
  `with-timestamps` for the slow, stressed word once, maps the syllables onto the character alignment
  (`speech/syllable-align.js`, U+0301 and other marks skipped) and cuts there with 8 ms fades and
  300 ms gaps. Never go back to one TTS request per syllable: each syllable then got its own stress
  and a foreign "lonely syllable" tune. No timings or a mismatch: the whole slow word, unsplit.
  `SYLLABLE_VERSION` is in the cache key; bump it whenever the cut changes.
- **A reduced vowel is slowed, not played as a 20–70 ms slice** (aligned-v4, owner heard «пры-бе-жа-ла»).
  `vowelNuclei` finds each syllable's vowel on the decoded audio (ElevenLabs' character timings are an
  estimate, most vowels come back as 81 ms); `syllableShaping` slows only the vowel (an 80 ms window,
  atempo gives nothing for 20 ms) to 120 ms, at most 3x, and keeps the stressed vowel the longest and
  loudest. Measure a change with the voice-samples workflow on a `voice-samples/syllables*` branch
  (`syllable-cuts.cjs` + `syllable-vowels.py`, results in the job log). Do not send syllables as
  separate sentences («при. бе. жа́. ла.»): the vowels are full, but the stressed one was the longest
  in only 5 of 19 words (sandbox, 10 Dec 2026).
- **Every Russian starter word has a dictionary stress** (`pronunciation.ts`); a test fails if a new
  starter word lacks one. Kazakh loanwords with non-final stress live in `KK_DICTIONARY`.
- **Moods.** Lines carry one of `VOICE_MOODS`; Multilingual v2 gets voice settings, eleven_v3 one audio
  tag and stability 0.5. Multilingual v2 takes no `language_code` (the API ignores it), v3 always does.
  Taught words and page narration carry no mood. The mood is in both cache keys (server and app).
- **Cyrillic never reaches the English voice** (`spoken-text.js voiceLanguage`); numbers are spelled
  in the line's language. Kazakh text is never folded to Russian letters except for the Russian Piper.
- **Gemini answers `{text, mood}`** (`responseSchema`); plain text falls back to mood `gentle`.
  `fitReply` shapes punctuation, drops a repeated opener and keeps the two-sentence cut.
- **About-me facts** (`server/shyraq-memory.mjs`, `src/lib/aboutMe.ts`): extracted from the child's
  words, child-safe, at most 8, per profile in localStorage only, sent with each chat request and
  never stored on the server. Scripted lines slot only a ready `say` phrase or a name, never a noun
  that needs another case.
- `voice-samples.yml` renders real samples (artifact `shyraq-voice-samples`, with `silences.txt`).
- **Shyraq always finishes his line** (owner review 2026-12-10). `useGuideVoice.speak(parts, { automatic })`
  goes through `VoiceQueue` (`src/lib/voiceQueue.ts`): an automatic line (praise, hints, idle lines, the next
  warm-up word, questions after feedback) waits for the current one; a tap interrupts; `stop()` drops the
  waiting ones. Effects play beside the voice. The auto page turn waits for the line, then 0.9 s (never sooner than 2.4 s after the page). Every
  part ends with 250 ms of quiet (`withTail`, recorded clips, syllable cuts), so the iPhone switch to
  recording never eats the last word. Synthesis timeouts scale with length (`spokenTiming.ts`). Spoken text
  is trimmed only between sentences (`trimSpoken`); a Gemini reply cut by MAX_TOKENS keeps its finished
  sentences. `scripts/shyraq-lines.mjs --check` (in `npm test`) checks every fixed line against its time.

## First run, Mission 1 & idle Shyraq

`src/lib/firstRun.ts` (pure, `test/firstRun.test.mjs`) owns the first minutes of a new reader.
State is per profile in localStorage (`bookser.firstRun.<pid>`: `mission` → `done`, plus a
one-time `wallet` flag), so Firestore and the rules are untouched.

- Intro (`FirstRunIntro`) only for a profile with no words read and no state: readers from
  before the feature never see it. Shyraq says two short lines, then opens `pickFirstBook`
  (age band + language, easier band before harder, shortest first page) straight into reading.
- The Mission 1 chip promises `missionReward()`, which runs `awardForVerifiedWords` exactly as
  `awardPage` does. Never hardcode the number or award coins outside `firestore.ts`.
- Idle lines (`useIdleNudge`) run on the library and profiles screens only, once per visit, never
  over another sound or a dialog; one timer re-armed by activity, no per-second state.
- Browser test fixtures set `localStorage["bookser.onboarding"] = "off"` so their sign-up →
  profiles → library path stays as before. New browser tests that create a profile need it too.
- Visual harness: `node screens/onboarding.mjs` after the local-data build.

## iOS app & subscription (Capacitor + RevenueCat)

Hard paywall, iOS app only; the website stays open (`billingEnabled` is false in a
browser). Payments are Apple in-app purchases through RevenueCat, nothing else.

1. **Never resolve a promise with a Capacitor plugin.** It is a Proxy that answers
   `then`, so `return Purchases` from an async function never settles and the app hangs
   on the splash. Return `{ Purchases }`.
2. **The store check has a timeout** (`STORE_TIMEOUT_MS`): no answer → paywall with
   «Повторить»; a known subscriber → straight in.
3. **Parent code before the paywall.** RevenueCat's native paywall covers the WebView.
4. **Never promise a trial Apple won't give.** Plans, order, trial and default come from
   the RevenueCat offering, never from code.
5. **Coins are never sold.**
6. **Only the server writes subscription status** (`server/subscriptions.mjs`). Events
   arrive out of order, so each one re-reads the subscriber from RevenueCat.
7. **In the app the session key is a bearer key** (`appSession.ts`), because the cookie is
   third-party under `capacitor://localhost`. Any new `/api/` call must go through
   `localRequest` or add the key itself, and use `serverOrigin`.
8. **Account deletion is server-side** (`account/delete`). New data that lives outside
   `users/{uid}` and `books` must be added to `erase` in `server/store.mjs`.
9. **The SDK does not say whether an offering has a published paywall.** Without one,
   `presentPaywall` shows RevenueCat's placeholder and our fallback never runs.
10. **No `import.meta.env` as a whole object in client code** — it would bundle the Test
   Store key from `.env.local`.

## Deploy

Push to `main` → GitHub Actions builds and deploys Hosting + Firestore rules.
Functions deploy is `continue-on-error` (needs Blaze + `ANTHROPIC_API_KEY`).

Required secret: `FIREBASE_SERVICE_ACCOUNT` (full service-account JSON).
The workflow validates it and fails with an explicit message if malformed.

A build stamp renders at the bottom of the login screen — use it to confirm
which build is live before debugging "my change didn't appear" (it is almost
always browser cache; hard-refresh).

## Layout and spacing (owner review 2026-12-12)

- Nothing covers a control, the reader's stacked controls are 12 px apart below their 3D edge
  (a button with an edge reserves its depth under itself, `src/rhythm.css`), and the landing callouts
  stand at the sides of the phone mockup, left, right, left (owner, 2026-12-12): on phones they lean on
  the frame, on tablet and desktop they stand outside it. They may cover the frame and a 12 px edge strip
  of the screenshot, never its text, buttons or Shyraq. The frame draws the status bar, camera island
  and home indicator around the screenshot (`scripts/landing-phone-shot.mjs`, 375×728), so nothing
  hides under the island.
- `test/layoutChecks.mjs` measures it on the live layout; `test/layout.browser.mjs` runs it in CI
  (RU/KK/EN, 360 to 1440 px) and `scripts/ui-spacing-screens.mjs` screenshots every screen and reader
  state at five sizes with the full report (small targets, clipped labels, stacked buttons too).
  Both use `test/fixtures/localApp.mjs` after the local-data build; `CHROME=/usr/bin/google-chrome` locally.

## Verifying work

```bash
npm ci && npx tsc --noEmit && npm run build
```
- React DevTools Profiler: `KaraokeText` must show **0 renders** while reading.
- Reading a fast sentence must leave exactly one highlighted word.
- Test with an empty library — several bugs came from components assuming
  books exist (the guide silently no-oped when `books.length === 0`).

## Known constraints

- `kk-KZ` speech recognition quality depends on Chrome's engine; the fuzzy
  matcher (prefix ≥75% + Levenshtein ≤1) compensates.
- Scanned PDFs without a text layer cannot be imported; say so explicitly.
- Firebase console settings (auth providers, authorized domains, IAM roles)
  cannot be changed from code — surface precise, actionable errors instead.
