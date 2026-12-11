# Bookser (repo: readaloud)

Children's read-aloud app (ages 6-10, RU/KK/EN). Words light up as the child
reads aloud (Web Speech API). React 18 + Vite + TypeScript, Firebase Auth,
Firestore, Hosting, optional Cloud Functions for AI. Live project: `readai-4f87b`.

**Before changing anything, read `.claude/skills/readaloud/SKILL.md`.** It holds
the architecture and the invariants that have caused real bugs (no setState per
speech event, exactly one `word-current`, memoize on `words`, offline fallback
for every AI feature, public-domain text and original art only, correct Russian
grammatical gender).

## Layout

- `src/hooks/useSpeechReader.ts`: reading engine, performance-critical
- `src/lib/firestore.ts`: all data access (there is no backend server)
- `src/lib/ai.ts`: AI callables with offline fallbacks
- `functions/`: Cloud Functions (AI, STT proxy, math check). `aiQuota.js` is the daily AI limit
- `firestore.rules`: the only security boundary. Tests in `test/rules/`
- `test/*.test.mjs`: plain Node tests; `audit.mjs`: architecture audit

## Commands

```bash
npm ci                 # install
npm run dev            # http://localhost:5173
npm run build          # tsc --noEmit && vite build
npm test               # unit tests + audit
npm run test:rules     # Firestore rules tests in the emulator (needs Java 11+)
npm run check          # typecheck + unit tests + rules tests: run before every commit
```

## Rules for changes

- Any change to `firestore.rules` needs a test in `test/rules/firestore.rules.test.mjs`
  for both the allowed and the refused case.
- Shared collections (`leaderboard`, `matches`, `matchQueue`) are written by
  clients. Every write must be limited to its owner; never relax a rule to
  `request.auth != null` (sign-in can be anonymous).
- New paid AI calls go through `askClaudeFor` in `functions/index.js` so they
  count against the daily quota, and the client must keep an offline fallback.
- Add new tests to the `test` script in `package.json`.

## Do not

- Push to `main` casually: `.github/workflows/deploy.yml` deploys hosting,
  Firestore rules and functions to production on every push to `main`.
- Run `npm run seed`, `npm run deploy` or the `seed.yml` workflow: they write to
  the live project.
- Commit secrets. `.env.production` is committed on purpose (public web config).
  `FIREBASE_SERVICE_ACCOUNT` lives in GitHub secrets; `ANTHROPIC_API_KEY` and
  `FREEDOM_STT_KEY` in Secret Manager. `serviceAccountKey.json` is gitignored.
- Import text from anywhere but Wikisource, or third-party character art.
