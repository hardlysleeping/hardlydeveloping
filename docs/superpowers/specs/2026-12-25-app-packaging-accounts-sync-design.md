# HardlyDeveloping app packaging, profiles, accounts and cross-device saves — design

- Date: 2026-12-25
- Status: implemented and verified — 2026-12-25; implementation plan at
  `docs/superpowers/plans/2026-12-25-app-packaging-accounts-sync.md`
- Choices: Q8 A (offline-first + hosted sync), Q9 A (installable PWA only),
  Q10 A (open signup, local dialogue only)
- Size: program — local data, PWA shell, hosted service, client sync
- Tickets: HS-137 local data, HS-138 PWA shell, HS-139 hosted server,
  HS-140 sync client and end-to-end proof (all Done)

## Intent

The existing Astro web build stays the single source of the game. Around it,
add the things a player expects from an app and from a hosted game:

- install the web build as an app (PWA — no native wrapper or store listing);
- autosave that is visible and reliable, multiple local or account profiles,
  and a data manager to switch, rename, delete, export and import data;
- a self-hostable web version where anyone can create an email+password
  account, log in on another device and keep their profiles and saves;
- saves that stay small in storage and transfer.

The game already works fully offline with deterministic local dialogue and
Wailer lines. That stays true for guests, for signed-in profiles while offline,
and on the hosted server itself.

## Decisions locked in

- **Offline-first (Q8 A).** IndexedDB is the working copy. Every game action
  autosaves locally immediately; signed-in cloud profiles sync compressed
  bundles to the server in the background with revision checks. The server
  never silently overwrites a newer version.
- **PWA only (Q9 A).** `manifest.webmanifest`, generated icons and a service
  worker that precaches the built app shell. No Tauri/Capacitor shell, IPA or
  store workflow in this design.
- **Open signup, local dialogue only (Q10 A).** Anyone can create an account.
  Hosted profiles use the deterministic local dialogue/Wailer lines. The
  hosted server has no provider keys, no provider proxy and no `/api/dialogue`
  route; the existing local dev gateway keeps its current role.
- **Web build is the UI (Q7).** No second UI or fork. The hosted service serves
  the same `apps/game/dist` build; local play, PWA and hosted pages all use it.

## Data model

### Local profiles (Dexie schema v3)

A profile is an independent player workspace: its own saves, its own
artifact/version portfolio and its own active-save pointer. Display and
accessibility settings (theme, reduced motion, mute) remain device-level in
`localStorage`.

- Add a `profiles` table: `id`, `name`, `createdAt`, `updatedAt`,
  `kind: "local" | "cloud"`, optional `cloudId`, `baseRevision`, `dirty`,
  `lastSyncedAt`, `conflictNotice`.
- Scope `studioSaves`, `artifacts` and `versions` by profile (composite key or
  profile index). Save slot metadata such as `name` lives beside the validated
  record, not inside `SaveRecord`; the contract stays unchanged.
- **Migration v2 → v3:** create one default local profile ("Player 1") and move
  every existing studio save, artifact and version into it in one transaction.
  The existing save id (`save_main`) and portfolio stay playable. Legacy
  `saves`/`ledger`/`jobs` tables remain untouched for the old demo tests.
- `StudioRepository` gets a profile context (default profile when omitted so
  current call sites and tests keep working). All save/artifact reads and
  writes are scoped; there is no cross-profile portfolio sharing.

### Profiles, accounts and local data

- Local-only profiles work signed out forever; they are never uploaded unless
  the player chooses **Sync this profile to my account**.
- Signing in fetches the account's profiles. A cloud profile is cached locally
  for offline play; its server copy is authoritative for conflict resolution.
- Signing out removes cached cloud profiles/artifacts from the device after
  pending writes settle; local-only profiles remain. The account UI warns if a
  cloud profile still has unsynced changes.
- Creating an account on a device with an existing local profile offers to
  copy/upload it as the first cloud profile or start with a fresh one. Nothing
  is auto-merged or auto-deleted.

## Compact saves and data management

### Formats

Both formats are versioned JSON, gzip-compressed with `fflate` (already a
dependency), validated with the existing parsers and scanned for secrets.

- **Save snapshot (`hardlydeveloping-save`, v1):** `SaveRecord` metadata plus
  the current `StudioState`, plus only the artifact/version records referenced
  by that save. It deliberately omits the unbounded Studio `actions` replay
  log. Local IndexedDB may keep the replay log for existing repository tests;
  it is never part of a save file, a profile bundle or a sync upload.
- **Profile bundle (`hardlydeveloping-profile`, v1):** name, active save id,
  all save slots (each a compact save snapshot) and the profile's artifact and
  version records. This exact bundle is both the `.hdprofile` backup and the
  compressed sync payload, so backup and cloud can round-trip without loss.
- Import validates the whole file first, rejects malformed/unknown versions,
  secrets and oversize data, then writes in one IndexedDB transaction. A failed
  import changes nothing. Importing a save into a profile with an id collision
  assigns a new id; importing a profile always creates a new profile.
- Sizes: the UI shows each save/profile's stored and exported size. Server caps
  are enforced (proposed: 2 MiB compressed, 8 MiB decoded per profile bundle);
  oversized local data still saves and exports locally with a clear sync error.
  Tests record measured raw vs gzip bytes for a representative mid-game fixture
  as evidence toward "small saves".

### Data manager UI

Add a **Data** tab to the management drawer (`DRAWER_PANELS`, phone and desktop
sheet rules already in place; 44 px controls, 16 px fields, scrollable tabs):

1. **Profile** — active profile, switch, create, rename, delete (confirm),
   "Sync this profile to my account" for local profiles.
2. **Account** — create account / sign in (email + password), signed-in email,
   sync state (`Saved locally`, `Syncing…`, `Synced`, `Offline — saved
   locally`, conflict copy created), Sync now, Sign out, Delete account
   (password confirmation).
3. **Saves** — active profile's saves with active marker, last-played time,
   size; New, Switch, Rename, Delete (confirm), Export `.hdsave`, Import
   `.hdsave`. "New save" in the portfolio keeps working on the active profile.
4. **Backup** — Export profile `.hdprofile`, Import profile.

Autosave stays what the game already does — each validated action commits to
IndexedDB atomically — with a visible last-saved/status line in Data and the
existing status/alert notice for failures or conflicts. Switching profile
reloads the active profile's latest save; the active profile id is remembered
on the device.

## PWA packaging

- `apps/game/public/manifest.webmanifest` with name/short name, standalone
  display, theme/background colors matching the ink/ember palette, start URL
  `/`, scope `/`, 192/512 PNG icons plus maskable icon; `index.astro` links the
  manifest and Apple touch icon for iOS home-screen installs.
- A post-build tool (`tools/build-sw.ts` wired into `npm run build`) emits
  `dist/sw.js` with a precache list of `index.html`, hashed `_astro` JS/CSS,
  manifest and icons, keyed by a build id. On activate it deletes old caches;
  navigations fall back to cached `index.html`; `/api/*` requests are never
  cached and always go to the network. Data remains in IndexedDB.
- The local `playServer` learns to serve `manifest.webmanifest`, `sw.js`, icons
  and other static public files with correct content types so built-app checks
  exercise the same installable shell.
- Install is via the browser/PWA install affordance; the Data tab includes a
  short install hint for desktop and iOS (Share → Add to Home Screen).

## Hosted service (`apps/cloud`)

A small same-origin Node 24 server that serves the built web app and the JSON
API. It uses Node's built-in `node:sqlite` (no native dependency) with a data
file at `DATA_DIR/hardlydeveloping.sqlite`, WAL mode and foreign keys on. It is
separate from `apps/gateway`: the hosted process refuses to start with provider
AI routes/keys enabled and has no code path to call a model.

### Tables

- `users`: `id`, unique normalised `email`, `password_hash` (scrypt, per-user
  salt), `created_at`.
- `sessions`: hashed session token id, `user_id`, `created_at`, `expires_at`.
- `profiles`: `id`, `user_id`, `name`, `revision` (0 = no payload yet),
  `created_at`, `updated_at`.
- `profile_blobs`: `profile_id`, `revision`, gzip `payload`, `sha256`,
  `byte_size`. One current blob per profile; updates are compare-and-swap on
  the base revision.

### Auth API

- `POST /api/auth/signup` `{email, password}` — creates account + session
  cookie and returns `{id, email}`. Password minimum 10 characters; normalised
  email uniqueness; generic errors; per-IP rate limit.
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
- `DELETE /api/account` with password re-entry deletes the user, sessions and
  every profile/blob in one transaction.
- Session cookie is HttpOnly, Secure (when served over HTTPS), SameSite=Lax,
  Path=/; random 32-byte token stored hashed, expires after 30 days.
- State-changing requests require same-origin `Origin` and JSON content type
  (CSRF defence); no wildcard CORS. Passwords/session tokens are never logged
  or returned.
- First slice has no email verification, password-reset email or OAuth; the
  Data tab documents that limit. Email is only the login identifier.

### Profile and sync API

- `GET /api/profiles` → account profiles with `{id, name, revision, updatedAt,
  byteSize}`; mutations require the session cookie and owner check.
- `POST /api/profiles {name}` → empty profile at revision 0.
- `PATCH /api/profiles/:id {name}`, `DELETE /api/profiles/:id`.
- `GET /api/profiles/:id/sync` → gzip profile bundle (`application/gzip`,
  revision in a header) or 404 when empty.
- `PUT /api/profiles/:id/sync` with header `X-Hardly-Base-Revision` and gzip
  body. Server enforces size caps, safely inflates with a decoded-size bound,
  validates the bundle with the shared codec/parsers, rejects secrets, then
  atomically stores revision `base + 1`. A wrong base returns 409 with the
  current revision and no write.
- Errors are `{error:{code,message}}`; `GET /api/health` for container checks.

### Client sync

- New `apps/game/src/lib/profiles.ts` (local profile/session state) and
  `apps/game/src/lib/sync.ts` (pure-ish sync engine using `fetch`, testable
  with a fake transport).
- On local mutation the profile becomes `dirty`; a debounced push (about 1.5 s,
  coalesced to the latest state) uploads the compressed bundle with its
  `baseRevision`. Sync also retries on app start, visibility/focus, online
  event, login and a lightweight periodic check while visible.
- Pull when clean and server revision is newer: fetch bundle, validate, replace
  the local cache in one transaction.
- **Conflict rule — keep both:** if local is dirty and the server revision
  moved past `baseRevision`, fetch the server bundle, save the local dirty
  bundle as a new conflict copy (local profile plus new cloud profile named
  `"<name> (conflict YYYY-MM-DD HH:mm)"`), upload that copy, then replace the
  original local cache with the server bundle. Nothing is silently lost; the
  Data tab shows the conflict copy and a notice.
- Offline is a normal state: local play and autosave never wait on the network;
  failed pushes leave `dirty` set and retry.

### Deployment artifact

- `apps/cloud/Dockerfile` (multi-stage Node 24 build of the game + server) and
  a compose example with a named data volume at `/data`, `PORT`, `DATA_DIR`,
  optional `PUBLIC_ORIGIN`/`COOKIE_SECURE`. Reverse proxy/TLS and domain are
  the host's job (Coolify/Traefik fits the existing VPS setup).
- Server serves `apps/game/dist` at `/` with correct cache headers (hashed
  assets immutable, `sw.js` and index no-cache), blocks path traversal, and
  exposes only `/api/auth/*`, `/api/account`, `/api/profiles*`, `/api/health`.
- Docs cover local run, env, volume backup note and the explicit limit that
  actual VPS deployment/domain setup is done by the owner (separate action;
  tests use a temporary local database, never real data).

## Verification

- **Unit (Node):** v2→v3 migration preserves existing saves/portfolio; profile
  isolation; compact codec omits action log, gzip round-trips, rejects
  malformed/unknown/secrets/oversize/bomb inputs; save/profile export-import is
  transactional and collision-safe; server auth (signup, login, logout,
  duplicate email, bad password, session expiry, rate limit, delete account
  cascade); profile/sync API (owner checks, CAS conflict, validation, size
  caps); sync engine (pull, push, offline retry, conflict copy, logout cache
  cleanup); build output has manifest/icons/sw precache list.
- **Browser (Playwright, temp local server/DB):** new hosted journey signs up,
  plays and autosaves locally + syncs, logs in from a second browser context
  and continues the same profile/save, edits offline and reconnects, triggers a
  revision conflict and sees the conflict copy, exports/imports `.hdsave` and
  `.hdprofile`, switches/renames/deletes profiles and saves, signs out and sees
  cloud data removed from the device; PWA manifest/icons/sw register and an
  offline reload boots the cached app shell. Run at desktop and phone sizes.
  Existing `tests/mobile.py` and `tests/dialogue.py` stay green.
- **Commands at the end:** `npm test`, `npm run check`, `npm run build`,
  `npm run format:check`, the browser journeys. Zero provider calls/spend and
  no real VPS/data writes.

## Measured results (2026-12-25)

- **Unit, types, build, format:** `npm test` 287/287 pass (271/271 at initial implementation; 16 regression tests added by the final-review fix wave); `npm run check` exit 0 (now includes `apps/cloud/**/*.ts`); `npm run build` exit 0 (existing Three.js chunk-size warning only); `npm run format:check` exit 0.
- **Browser journey (Chromium):** `tests/accounts.py` passed at desktop 1280×900 and phone 390×844 against `createCloudServer` on an ephemeral `127.0.0.1` port with a temporary `DATA_DIR`. It recorded 67 network requests and zero `/api/dialogue` calls, and proved account signup, upload, autosave `Saved locally` → `Synced`, reload persistence, phone sign-in and cloud switch with identical day/cash, service-worker offline reload and local play (`Offline — saved locally`), a keep-both revision conflict copy, `.hdsave`/`.hdprofile` export and import, profile/save switch/rename/delete with confirmations, a local-only profile surviving sign-out/sign-in, account deletion keeping local profiles, and Data-tab no-overflow plus 44 px phone controls / 16 px fields. `tests/mobile.py` and `tests/dialogue.py` stay green.
- **Compact saves/profile bundles:** representative mid-game profile bundle JSON (with artifact/version records, no replay log) measured at 10,839 raw bytes → 4,113 gzip bytes from `tests/transfer.test.ts`; format validation, secret scan, 2 MiB compressed / 8 MiB decoded caps and transactional import/rollback are covered there and in `tests/cloud-sync.test.ts`.
- **Built PWA output:** service worker build `28610285e039` precaches 11 entries. Measured raw → gzip bytes: `index.html` 6,398 → 2,673; `Studio` JS 563,453 → 183,742; `Studio` CSS 96,964 → 16,514; `three.module` JS 753,094 → 188,288; `sw.js` 1,439 → 642; `manifest.webmanifest` 550 → 246; icons 1,152 / 6,486 / 4,460 raw bytes.
- **Hosted container artifact:** `docker compose -f apps/cloud/compose.yaml config` parsed cleanly; the Docker image itself was not built or run in this environment, so container runtime remains unverified here.

## Out of scope / limits

- No native IPA, desktop binary, App Store listing or custom install prompt.
- No AI dialogue or provider key on the hosted service; hosted players get the
  local deterministic dialogue/Wailer lines.
- No email verification, password-reset email, OAuth, profile sharing or
  realtime same-profile co-op. Conflicts are resolved by keeping a copy.
- No production deployment performed as part of the code work; the container,
  config and docs make it hostable, and the actual VPS write needs the owner's
  explicit go-ahead.
- iOS Safari install/offline storage behavior still needs real-device
  confirmation; Chromium verifies installability and offline boot in tests.
