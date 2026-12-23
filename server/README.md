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

## Private classroom rounds

`POST /api/bookser/classroom` uses the existing Bookser session. A signed-in teacher can manage one class or a school of up to ten classes with one administrative owner. Each class has 1–20 numbered seats. Access is checked again on every poll and mutation. A family Pro subscription grants no teacher permissions.

The normal iOS billing route is `POST /api/bookser/classroom/billing`. For separately licensed schools, an operator may supply `BOOKSER_CLASSROOM_GRANTS_JSON` in the server environment and restart the service. It maps existing teacher UIDs to records containing `plan` (`class` or `school`), `expiresAt` (integer Unix milliseconds) and optional school `maxClasses` (1–10). Leave it unset when using only the App Store. A manual grant is independent of StoreKit and must be removed separately when its licence is withdrawn. Keep this mapping off client devices, source control and logs.

A guest submits a reader profile ID and a single-use code. Creation and reissue return the code once. Only its digest is kept and it expires in 24 hours. The teacher approves the specific pending request. Revoke the seat before assigning it to someone else. Profile deletion clears that seat. Class or teacher deletion removes the class and its results.

Every approved guest in a class sees the same short story for the round, in the language chosen by the teacher. The server measures elapsed time between the reader starting and finishing, rejects implausible speeds above 300 words per minute and scores three multiple-choice answers. Speech recognition is a separate service. The classroom endpoint relies on the app to signal completion and cannot independently attest that a reader spoke every word. It receives no audio or transcript and stores only the latest round's start time, pace and correct-answer count per seat. Other participants see seat numbers and aggregate results. Starting a new round clears the previous scores.

Run `node --test server/test/classroom.test.mjs` for the in-memory SQLite and local HTTP checks with simulated purchase data.

### Education plans and deployment

Use a separate App Store subscription group for education. Set School above Class so the two tiers are mutually exclusive. Do not move the family subscription. All three products renew monthly.

| Product ID | Price in Kazakhstan | Access |
| --- | ---: | --- |
| `bookser_class_monthly` | 19 990 ₸ | One teacher, one class of up to 20 readers |
| `bookser_school_monthly` | 149 990 ₸ | One school administrator, up to 10 classes of 20 readers |
| `bookser_pro_monthly` | 2 990 ₸ | Existing family plan |

Create and localize the education products, choose the exact available KZT price points, and submit both for review with the education build. StoreKit supplies the storefront price. If the configured KZT amount differs, the purchase button for that tier stays hidden. Leave Family Sharing off for education. The original teacher account owns the licence.

The Docker image includes the Apple server SDK. The VPS classroom installer stages the locked version `@apple/app-store-server-library@4.0.0` separately from the service code. Use service-only settings and keep private material outside release artifacts.

- Set `BOOKSER_IAP_ENVIRONMENT=Production` for the main data service. An unset or different value disables Apple classroom billing. Production never retries a transaction against Sandbox.
- To support TestFlight and App Review, also set `BOOKSER_IAP_SANDBOX=1`. The service attaches a second private SQLite file named by appending `.education-sandbox.sqlite` to `BOOKSER_DATA_FILE`. This must be a new file or the existing Bookser test classroom database. Never copy the live database to it. Keep it writable by the data service, out of the web root and separate from production backups. Leave it in place after switching sandbox off so account and profile erasure still clears prior test data.
- `BOOKSER_IAP_KEY_FILE` is the path to the In-App Purchase private key. Configure its key ID in `BOOKSER_IAP_KEY_ID` and the issuer UUID in `BOOKSER_IAP_ISSUER_ID`.
- `BOOKSER_IAP_ROOTS` is a comma-separated list of absolute paths to the Apple DER root certificates from [Apple PKI](https://www.apple.com/certificateauthority/). Permit outbound App Store Server API and certificate status checks.

The server issues a random account UUID and binds verified transactions to it. It reads subscription status directly from Apple, validates the signed transaction and checks the product, account, expiry and revocations. Cached grants require a successful recheck within 24 hours. Pending purchases can be restored by the original teacher. With incomplete server configuration purchases remain unavailable. Never put private keys or teacher grants in client builds.

On iOS 16 and later a verified StoreKit AppTransaction selects the classroom routes. Production uses the ordinary classroom endpoints. The sandbox uses `POST /api/bookser/classroom/sandbox` and `POST /api/bookser/classroom/sandbox/billing`, with a signed app transaction and a nested classroom command. Allow 32 KiB JSON at the proxy. Keep body logging off. The Apple sandbox verifier checks the app signature, bundle and environment for each test request. Test purchases additionally require a verified Apple sandbox subscription bound to the teacher UUID issued by the test database. An invalid proof, wrong environment or unavailable verifier never falls back to the live classroom. On iOS 15 the classroom requires a production app receipt. Exercise test purchases on iOS 16 or later.

The family session, profile directory, reading history and speech service are shared. Use fictional test profiles. The test database stores just the linked profile path, classroom seats, results and test licences. A test code cannot join a live room or vice versa. A school licence never unlocks family Pro. Test a fresh install from TestFlight on both teacher and guest devices, then confirm no corresponding school access, rooms or scores in the App Store installation on the same account. Test removal of a profile and account in both environments.

Before enabling sales, check one purchase, a restore, an upgrade, an expired subscription and a refund using the test deployment. Verify that a different teacher cannot restore the original licence. Test the student flow with a fresh guest and the parental consent screen. Verify that joining is pending until explicit approval, and that revoking a seat closes the room and class library. Reissue a code if the one-time sheet was closed. Test each language, microphone interruption and a Wi-Fi to mobile handoff on an iPhone.

### Classroom-only release on the existing Bookser VPS

Use the commit subject prefix `[classroom] ` on `deploy/vps` only after the host has been provisioned. The existing build uses the commit subject to choose the installer. An ordinary commit runs the full web deployment instead. No new workflow, repository credential or application secret is needed for this installer. The existing SSH workflow should have a verified host key before any production use.

1. The existing root-owned, owner-only `/etc/bookser-data.env` must provide `BOOKSER_IAP_KEY_ID`, `BOOKSER_IAP_ISSUER_ID`, `BOOKSER_IAP_ROOTS`, `BOOKSER_IAP_ENVIRONMENT=Production` and `BOOKSER_IAP_SANDBOX=1`. Preserve the other service settings. Do not place the private key, `BOOKSER_IAP_KEY_FILE`, `CREDENTIALS_DIRECTORY` or `NODE_PATH` in this file.
2. The host operator provisions the Apple **In-App Purchase** key as root-only `/etc/bookser-iap/Bookser.p8` with mode 0600. Use the matching issuer and key IDs. Provision Apple root certificates in a separate public certificate directory readable by the service. Do not use a developer signing key or paste keys into logs, support messages, the app or GitHub. Systemd must support DynamicUser, LoadCredential and the credentials directory specifier. It delivers the key privately to the service.
3. Before submitting, verify the app can reach the server over HTTPS. Test the sandbox with the purchase and classroom flows above. The installer checks local key format, SDK resolution and certificates without calling Apple. Successful installation cannot establish that Apple accepts the credentials or that products are ready to sell.
4. The installer modifies only the selected server modules, `speech/kazakhstan.js`, a Bookser data service override and the dedicated nginx routes and limits. It leaves the web entry point, OCR, ranking rules, user database contents, existing environment and signing files untouched by the installer. Starting the service creates the new tables and separate test database. The CI runner installs the locked SDK without lifecycle scripts and packages it outside the public web archive. The VPS installs it in a versioned directory under `/opt/bookser-data`.
5. An installation failure restores the original files, removes new files and restarts affected services if necessary. Backups are private under `/opt/bookser-data/education-backup-` followed by a timestamp. The backup mirrors absolute paths with a list of newly added paths in `added-files`. Retain the old SDK directory until the deployment is verified. Never restore the live database from a code backup or discard the attached test database. For manual recovery, restore the backed-up files and remove only paths listed as added by the failed release. Run `systemctl daemon-reload`, `nginx -t`, restart the two Bookser services, reload nginx and check both services again.

Offline installer checks run with `python3 -IB server/test/education_deploy.py`. The production probe expects 401 responses for unauthenticated classroom, billing and speech requests over the local TLS virtual host. It sends no account data, speech or transaction IDs.

### Shared networks

Apply both the limits and location snippets from each of `server/deploy` and `speech/deploy` together when updating the single-host proxy. Verify the active configuration with `nginx -t` before reloading it. The class endpoint has a separate 40 requests/s address budget and the verified reading endpoint has 100 requests/s. Other routes keep their previous budgets. The speech service also limits a single authenticated family to 6 checks/s with a burst of 18. Class rounds omit the optional second audio stream. These limits are for one classroom behind a shared address. Measure the real decoder queue, upstream bandwidth and 429/503 counts before allowing multiple simultaneous classes on one network.

## Bookser reading assistance on GPT-5.4 mini

The family profile, selected name, reading progress and coins stay in Bookser. Other families receive a generated leaderboard alias. Raw dialogue, retellings and quiz answers are handled by the device in the iOS candidate. The server's legacy chat and assessment routes also keep their provider disconnected, including when a legacy ZDR flag is present. Local assessment is approximate. Private books are never model prompts.

The authenticated endpoint `retell/material` takes only one public catalogue key. It selects fixed topics, vocabulary or built-in book passages from server-side editorial data. The only provider-capable path is this editorial service. No incoming HTTP headers, profile fields, audio, conversation history, submitted text, identifiers or answers should be added to a model request. Responses use `store: false` and moderation. This does not enable Zero Data Retention. Treat topic selection as potentially sensitive even without an identifier. Prefer offline materials unless the processing has been reviewed.

- In the repository root run `npm run test:private-reading` with no key. Run `node scripts/pack-reading.mjs` before packaging the server and include the generated `server/reading-public.json` in the server distribution. A catalogue change requires review and an updated integrity check. Never generate it from imported books.
- Default to offline materials. Optional editorial inference requires both `BOOKSER_PUBLIC_MATERIALS=1` and a server-only production `OPENAI_API_KEY`. Never put a key into Vite, the iPhone project or logs. A test key is not a production credential. Failure, missing configuration or invalid output must preserve local assistance.
- Review the [guidance for young users](https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance) and permissions before activation. Voice recognition on Bookser and narration through ElevenLabs have separate data flows. Never send a child's personal information to an external model by enabling an environment flag.
- The iOS candidate uses Apple Vision for supported photo languages. It has no remote fallback for photos, proofreading or generated covers. The website uses local Tesseract on the VPS after parent confirmation. Do not re-enable legacy remote processing. Print recognition requires the kaz, rus and eng language packs. Confirm the transcript and illustration before saving.
- For site and account server changes, prefix the deploy/vps commit with `[web-data] `. The build includes only synthetic OCR checks. The installer verifies the language packs, checks health, backs up application code and the web entry point and restarts only bookser-data. It leaves speech, nginx, certificates, keys, accounts and the storage configuration alone.
