# Bookser library on the VPS

The Bookser API keeps the library, reader profiles, bookmarks, reports and application sessions in SQLite on the Kazakhstan VPS. Existing document IDs and reading positions carry over. Google sign-in uses the existing Google provider in Firebase Auth to prove the identity to Bookser. Bookser then issues its own HTTP-only cookie. New guests use the VPS directly. A previous guest can prove ownership using the saved Firebase session on the same browser or the one-time handoff from the old domain.

## Release and migration

- Run `node --test server/test/*.test.mjs`. The browser workflow also exercises the saved bookmark, a new checkpoint and the PIN-protected report against the VPS API.
- Install the service and Nginx configuration in `deploy`. The service runs on loopback and requires a verified snapshot at `/var/lib/bookser-data/library.sqlite`. The runtime uses Node 22 and the Firebase Admin dependency already installed for speech verification.
- Create a rehearsal snapshot with `node server/import-firestore.mjs SNAPSHOT`. Pass a temporary Firebase project access token on stdin from an authenticated operator. Run this on the VPS so no reader records are written to the operator's computer. Keep the SQLite file private.
- Once the rehearsal passes, publish `deploy/firestore-archive.rules` to stop client writes. Create a fresh snapshot after the write barrier and compare its document counts and digest. Install it with the owner and group of the service's state directory before exposing the data API. The archived Firebase data allows recovery from the migration boundary.
- Publish both web entry points with `VITE_BOOKSER_LOCAL_DATA=1`. The old web entry point moves a returning guest to `bookser.airl.kz`. The active app uses `/api/bookser/` on first-party HTTPS. The speech service checks the local cookie through the loopback session endpoint.

Preserve the SQLite database when updating the service. Restoring the original Firebase rules after the VPS accepts writes requires reconciling checkpoints made since the cutover.

## iPhone app

The Capacitor app's page is on `capacitor://localhost`. WebKit does not send the Bookser cookie from there, so for that origin the API returns the session key in the response and accepts it as `Authorization: Bearer`. Cookies are ignored for the app, and bearer keys are ignored for the website. The speech service accepts the same key and checks it through the loopback session endpoint.

- Deploy `server/` first, then `speech/kazakhstan.js`. No Nginx change is needed for the API: `/api/bookser/` and `/api/speech/` already reach both services.
- On-device speech models load from `bookser.airl.kz/assets/speech/`. The release automatically adds `add_header Access-Control-Allow-Origin "capacitor://localhost";` only to the model location, preserving cache and security headers.
- `POST account/delete` erases the family's documents, books, leaderboard rows, sessions and subscription record in one transaction, and removes the child's name from shared matches. A Google family must send a fresh ID token. SQLite backups and the archived Firestore data are not touched: remove those copies separately when a family asks, and do not restore a deleted family from a snapshot.
- Subscription status needs `/etc/bookser-data.env`, owned by root with mode 600:

```
REVENUECAT_SECRET_API_KEY=sk_…
REVENUECAT_WEBHOOK_AUTH=a long random string
```

Use the Actions secrets of the same names and redeploy, or set both directly in the root-only file. Empty deploy values preserve existing keys. For a manual installation reinstall the unit, then `systemctl daemon-reload` and restart the service. In RevenueCat → Integrations → Webhooks set the URL to `https://bookser.airl.kz/api/bookser/revenuecat` and the Authorization header to the same random string. Without these keys the paywall still works and asks RevenueCat directly.

## Bookser reading assistance on GPT-5.4 mini

The family profile, selected name, reading progress and coins stay in Bookser. Other families receive a generated leaderboard alias. Raw dialogue, retellings and quiz answers are handled by the device in the iOS candidate. The server's legacy chat and assessment routes also keep their provider disconnected, including when a legacy ZDR flag is present. Local assessment is approximate. Private books are never model prompts.

The authenticated endpoint `retell/material` takes only one public catalogue key. It selects fixed topics, vocabulary or built-in book passages from server-side editorial data. The only provider-capable path is this editorial service. No incoming HTTP headers, profile fields, audio, conversation history, submitted text, identifiers or answers should be added to a model request. Responses use `store: false` and moderation. This does not enable Zero Data Retention. Treat topic selection as potentially sensitive even without an identifier. Prefer offline materials unless the processing has been reviewed.

- In the repository root run `npm run test:private-reading` with no key. Run `node scripts/pack-reading.mjs` before packaging the server and include the generated `server/reading-public.json` in the server distribution. A catalogue change requires review and an updated integrity check. Never generate it from imported books.
- Default to offline materials. Optional editorial inference requires both `BOOKSER_PUBLIC_MATERIALS=1` and a server-only production `OPENAI_API_KEY`. Never put a key into Vite, the iPhone project or logs. A test key is not a production credential. Failure, missing configuration or invalid output must preserve local assistance.
- Review the [guidance for young users](https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance) and permissions before activation. Voice recognition on Bookser and narration through ElevenLabs have separate data flows. Never send a child's personal information to an external model by enabling an environment flag.
- The iOS candidate uses Apple Vision for supported photo languages. It has no remote fallback for photos, proofreading or generated covers. The website uses local Tesseract on the VPS after parent confirmation. Do not re-enable legacy remote processing. Print recognition requires the kaz, rus and eng language packs. Confirm the transcript and illustration before saving.
- For site and account server changes, prefix the deploy/vps commit with `[web-data] `. The build includes only synthetic OCR checks. The installer verifies the language packs, checks health, backs up application code and the web entry point and restarts only bookser-data. It leaves speech, nginx, certificates, keys, accounts and the storage configuration alone.
