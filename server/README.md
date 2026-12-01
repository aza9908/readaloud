# Bookser library on the VPS

The Bookser API keeps the library, reader profiles, bookmarks, reports and application sessions in SQLite on the Kazakhstan VPS. Existing document IDs and reading positions carry over. Google sign-in uses the existing Google provider in Firebase Auth to prove the identity to Bookser. Bookser then issues its own HTTP-only cookie. New guests use the VPS directly. A previous guest can prove ownership using the saved Firebase session on the same browser or the one-time handoff from the old domain.

## Release and migration

- Run `node --test server/test/*.test.mjs`. The browser workflow also exercises the saved bookmark, a new checkpoint and the PIN-protected report against the VPS API.
- Install the service and Nginx configuration in `deploy`. The service runs on loopback and requires a verified snapshot at `/var/lib/bookser-data/library.sqlite`. The runtime uses Node 22 and the Firebase Admin dependency already installed for speech verification.
- Create a rehearsal snapshot with `node server/import-firestore.mjs SNAPSHOT`. Pass a temporary Firebase project access token on stdin from an authenticated operator. Run this on the VPS so no reader records are written to the operator's computer. Keep the SQLite file private.
- Once the rehearsal passes, publish `deploy/firestore-archive.rules` to stop client writes. Create a fresh snapshot after the write barrier and compare its document counts and digest. Install it with the owner and group of the service's state directory before exposing the data API. The archived Firebase data allows recovery from the migration boundary.
- Publish both web entry points with `VITE_BOOKSER_LOCAL_DATA=1`. The old web entry point moves a returning guest to `bookser.airl.kz`. The active app uses `/api/bookser/` on first-party HTTPS. The speech service checks the local cookie through the loopback session endpoint.

Preserve the SQLite database when updating the service. Restoring the original Firebase rules after the VPS accepts writes requires reconciling checkpoints made since the cutover.
