# HardlyDeveloping App Packaging, Profiles, Accounts and Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the existing HardlyDeveloping Astro build into an offline-first installable PWA with local profiles, small compressed save/profile backups, an open-signup hosted server and conflict-safe cross-device sync.

**Architecture:** IndexedDB becomes profile-scoped (Dexie v3) and keeps the working copy; the same build adds a Data tab and a service worker. A separate Node 24 + `node:sqlite` server serves the same static build and a small auth/profile-sync JSON API, storing one gzip profile bundle per profile with revision compare-and-swap. The client sync engine pushes locally dirty bundles and pulls newer revisions, keeping a conflict copy instead of overwriting.

**Tech Stack:** Astro 7 / Svelte 5 / TypeScript, Dexie 4, fflate 0.8, Node 24 (`node:sqlite`, `node:crypto`, `node:test`), Playwright Python with Chromium, Docker compose artifact.

**Spec:** `docs/superpowers/specs/2026-12-25-app-packaging-accounts-sync-design.md`

## Global Constraints

- The existing Astro web build (`apps/game/dist`) stays the single UI and source; no UI fork, native shell, IPA or store packaging.
- Q8 A offline-first: IndexedDB is the working copy; local play and autosave never wait on the network; signed-in sync uses revision checks and never silently overwrites.
- Q9 A PWA only: manifest, icons and generated `sw.js`; `/api/*` is never cached.
- Q10 A open signup with local dialogue only: `apps/cloud` has no provider keys, provider proxy or `/api/dialogue` route; hosted play uses the existing deterministic local dialogue/Wailer lines.
- Node ≥24; no new npm dependencies (use existing fflate, Dexie, Node `node:sqlite`/`node:crypto`).
- Save/profile formats: `hardlydeveloping-save` v1 and `hardlydeveloping-profile` v1, gzip JSON, validated with existing parsers, secret-scanned, and never containing the Studio `actions` replay log.
- Server bundle caps: 2 MiB compressed and 8 MiB decoded. Reject before writing.
- All IndexedDB imports/writes and account/profile server mutations are transactional or all-or-nothing; no password/session token/secret in logs or responses.
- Any cloud profile rename/delete requires a signed-in connection; local profiles and saves work offline. Deleting the only local profile is refused.
- No production VPS/domain/DNS deployment in this plan; Docker/compose and docs only. All tests use temp DBs and fake providers with zero real API spend.
- Run Node commands with `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH"`. Minimum verification: targeted test per task, final `npm test`, `npm run check`, `npm run build`, `npm run format:check`, and the browser journeys once.
- Update `docs/progress.md` and `docs/board.json`; run `npm run sync:board`.

## Review Focus

1. **Malformed, oversized or secret-bearing imports/uploads** — a gzip bomb, wrong format/version, extra `actions` field or `api_key`/`password` key must fail before changing DB or server state. Pinned by `tests/transfer.test.ts` and `tests/cloud-sync.test.ts`.
2. **Revision race between two devices** — when local is dirty and the server moved past `baseRevision`, the server copy and this device's edits must both survive as separate profiles and no data is overwritten. Pinned by `tests/cloud-sync.test.ts` and `tests/sync.test.ts`.
3. **Logout/delete account with unsynced or local-only data** — local-only profiles must remain, cached cloud data must be removed, and dirty cloud profiles must warn before sign-out/account delete. Pinned by `tests/sync.test.ts` and `tests/cloud-auth.test.ts`.
4. **Service worker caching and offline boot** — `/api/*` must bypass the cache, old build caches must be deleted and an offline reload must still boot the app shell and read IndexedDB saves. Pinned by `tests/pwa.test.ts` and `tests/accounts.py`.
5. **Legacy/multi-profile isolation** — existing `save_main` and portfolio must migrate into Player 1 without loss, legacy demo tests must keep passing, and profiles must never see each other's saves or artifact versions. Pinned by `tests/profiles.test.ts` and `tests/workspace.test.ts`.

---

## File Map

- `packages/persistence/src/db.ts` — Dexie schema v3: `profiles` table and `profileId` indexes/metadata on `studioSaves`, `artifacts`, `versions`.
- `packages/persistence/src/profiles.ts` — `ProfileRepository` CRUD/active-save/dirty/sync metadata.
- `packages/persistence/src/repositories.ts` — profile-scoped `StudioRepository` and `PortfolioRepository`; shared secret scan import.
- `packages/contracts/src/secrets.ts` — exported `scanSecrets`.
- `packages/persistence/src/codec.ts` — versioned compact save/profile bundle encode/decode, bounded inflate and validation (`BundleError`).
- `packages/persistence/src/transfer.ts` — `DataTransferRepository`: compact list/export/import with ID remapping, atomic transactions.
- `apps/game/src/lib/workspace.ts` — open/switch profile and active save state.
- `apps/game/src/lib/profiles.ts` — active-profile localStorage helpers, later sync account helpers.
- `apps/game/src/lib/DataPanel.svelte` — Data tab UI: Profile/Saves/Backup and later Account.
- `apps/game/src/lib/drawer.ts`, `ManagementDrawer.svelte`, `Studio.svelte` — Data tab wiring, profile/save UI actions, autosave status, sync triggers.
- `tools/build-pwa.ts`, `tools/build-sw.ts`, `apps/game/public/{manifest.webmanifest,icon-192.png,icon-512.png,icon-maskable-512.png}` — PWA assets and generated service worker.
- `apps/game/src/pages/index.astro` — manifest/theme/apple-touch tags.
- `apps/gateway/src/static.ts` — shared safe static-file resolver/types/cache headers; used by local play server and cloud server.
- `apps/gateway/src/play.ts` — serves public/PWA static files through the shared helper.
- `apps/cloud/src/{auth,config,store,server,main}.ts` — auth helpers, provider-env guard, SQLite store, HTTP API/static server, entrypoint.
- `apps/cloud/{Dockerfile,compose.yaml,.dockerignore}`, `docs/hosted.md` — hostable deployment artifact and run/backup/limits docs.
- `apps/game/src/lib/sync.ts` — HTTP transport, sync engine, login/logout reconciliation/conflict copy.
- `tests/{profiles,transfer,workspace,pwa,static,cloud-auth,cloud-sync,sync}.test.ts`, `tests/accounts.py` — new proof.
- `docs/progress.md`, `docs/board.json`, `docs/HardlyDeveloping-Board-v2.html` — evidence/HS-137..140 after implementation.

---

### Task 1: Dexie v3 profiles and profile-scoped repositories (HS-137a)

**Files:**
- Modify: `packages/persistence/src/db.ts`
- Create: `packages/persistence/src/profiles.ts`
- Modify: `packages/persistence/src/repositories.ts`
- Modify: `packages/persistence/src/index.ts`
- Test: `tests/profiles.test.ts`

**Interfaces:**
- Consumes existing `SaveRecord`, `ArtifactRecord`, `ArtifactVersionRecord`, `StudioRepository`, `PortfolioRepository` call sites.
- Produces `DEFAULT_PROFILE_ID = "prf_local_default"`, `DEFAULT_SAVE_NAME = "Main save"`, types `ProfileKind = "local" | "cloud"` and `StoredProfile` with fields `{id,name,kind,cloudId,activeSaveId,baseRevision,dirty,lastSyncedAt,conflictNotice,createdAt,updatedAt}`.
- Produces `StoredStudioSave` extra optional fields `profileId?: string`, `name?: string`; stored artifacts/versions carry optional `profileId?: string`.
- Produces `ProfileRepository(db)` methods: `ensureDefault()`, `list()`, `get(id)`, `create(name, init?: {kind?: ProfileKind; cloudId?: string | null})`, `rename(id, name)`, `remove(id)`, `setActiveSave(id, saveId | null)`, `markDirty(id, at?)`, `markSynced(id, revision, at?)`, `setCloud(id, patch: {kind, cloudId, baseRevision, dirty, lastSyncedAt?, conflictNotice?})`.
- Scoped constructors: `new StudioRepository(db, profileId = DEFAULT_PROFILE_ID)` and `new PortfolioRepository(db, profileId = DEFAULT_PROFILE_ID)`.

- [ ] **Step 1: Write the failing tests in `tests/profiles.test.ts`**

```ts
import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import Dexie from "dexie";
import {
  DEFAULT_PROFILE_ID,
  HardlyDatabase,
  PortfolioRepository,
  ProfileRepository,
  StudioRepository,
} from "../packages/persistence/src/index.ts";

test("v2 to v3 migration moves legacy saves, artifacts and versions into Player 1", async () => {
  const name = `hd-profile-migrate-${process.pid}-${Date.now()}`;
  const legacy = new Dexie(name);
  legacy.version(2).stores({
    saves: "id",
    artifacts: "id, latestVersionId, ownerSaveId",
    versions: "id, artifactId, parentVersionId",
    ledger: "id, &sourceKey, companyId, day",
    jobs: "id, projectId, state, idempotencyKey",
    studioSaves: "id",
  });
  await legacy.open();
  await legacy.table("studioSaves").add({/* valid save_main row built with newStudio(42) */});
  await legacy.table("artifacts").add({/* valid art_* row */});
  await legacy.table("versions").add({/* valid ver_* row */});
  await legacy.table("saves").add({/* legacy save row */});
  legacy.close();

  const db = new HardlyDatabase(name);
  await db.open();
  const profiles = await new ProfileRepository(db).list();
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].id, DEFAULT_PROFILE_ID);
  assert.equal(profiles[0].name, "Player 1");
  assert.equal(profiles[0].activeSaveId, "save_main");
  assert.ok((await db.studioSaves.get("save_main"))?.profileId === DEFAULT_PROFILE_ID);
  assert.ok((await db.artifacts.get("art_early_bird"))?.profileId === DEFAULT_PROFILE_ID);
  assert.equal(await db.saves.count(), 1);
  const loaded = await new StudioRepository(db).getSave("save_main");
  assert.equal(loaded?.studio.day, 1);
  assert.equal((await new PortfolioRepository(db).listVersions()).length, 1);
  db.close();
});

test("profile repositories isolate saves and portfolios", async () => {
  const db = new HardlyDatabase(`hd-profile-isolate-${Date.now()}`);
  await db.open();
  const profiles = new ProfileRepository(db);
  await profiles.ensureDefault();
  const second = await profiles.create("Second");
  const one = new StudioRepository(db);
  const two = new StudioRepository(db, second.id);
  const pOne = new PortfolioRepository(db);
  const pTwo = new PortfolioRepository(db, second.id);
  await one.createSave({ id: "save_one", seed: 1 });
  await two.createSave({ id: "save_two", seed: 2 });
  assert.deepEqual((await one.listSaves()).map((s) => s.save.id), ["save_one"]);
  assert.deepEqual((await two.listSaves()).map((s) => s.save.id), ["save_two"]);
  assert.equal(await one.getSave("save_two"), undefined);
  assert.equal(await two.getSave("save_one"), undefined);
  await assert.rejects(() => two.applyAction("save_one", { type: "advance_day" }, []), /not found/);
  assert.deepEqual(await pOne.listVersions(), []);
  assert.deepEqual(await pTwo.listVersions(), []);
  db.close();
});

test("deleting a profile removes only its data and refuses the last profile", async () => {
  const db = new HardlyDatabase(`hd-profile-delete-${Date.now()}`);
  await db.open();
  const profiles = new ProfileRepository(db);
  await profiles.ensureDefault();
  const second = await profiles.create("Second");
  await new StudioRepository(db, second.id).createSave({ id: "save_second", seed: 3 });
  await assert.rejects(() => profiles.remove(DEFAULT_PROFILE_ID), /only profile/);
  await profiles.remove(second.id);
  assert.equal(await profiles.get(second.id), undefined);
  assert.equal(await db.studioSaves.get("save_second"), undefined);
  assert.ok(await profiles.get(DEFAULT_PROFILE_ID));
  db.close();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/profiles.test.ts`
Expected: FAIL (`profiles`/`ProfileRepository` not exported; v3 schema/upgrade missing).

- [ ] **Step 3: Implement schema v3 and migration in `db.ts`**

Add the types/defaults above. Version 3 stores:
```ts
profiles: "id",
studioSaves: "id, profileId, updatedAt",
artifacts: "id, profileId, latestVersionId, ownerSaveId",
versions: "id, profileId, artifactId, parentVersionId",
```
The v3 upgrade runs in one Dexie upgrade transaction: if no profile exists create `{id: DEFAULT_PROFILE_ID, name: "Player 1", kind: "local", cloudId: null, activeSaveId: newestExistingSaveIdOrNull, baseRevision: 0, dirty: false, lastSyncedAt: null, conflictNotice: null, createdAt: now, updatedAt: now}`; assign `profileId ?? DEFAULT_PROFILE_ID` and save `name ?? defaultSaveName(id)` (`save_main` → `"Main save"`, others `Save <suffix>` or the id) to every studio save, artifact and version row. Keep legacy `saves`/`ledger`/`jobs` tables untouched.

- [ ] **Step 4: Implement `ProfileRepository` and scope repositories**

`ProfileRepository.ensureDefault()` creates the default only when the profiles table is empty. IDs are `prf_` + 16 lowercase hex chars. `remove` refuses when only one profile remains, otherwise deletes the profile row and every row whose normalized profileId matches inside one `rw` transaction over all four tables. `setActiveSave`, `markDirty`, `markSynced`, `setCloud` update `updatedAt`.

In `repositories.ts`, add `private readonly profileId` from the constructor. Every studio/portfolio read normalizes rows missing `profileId` to `DEFAULT_PROFILE_ID`, persists that normalization when writing back, and returns/operates only when normalized `profileId === this.profileId`. `createSave` keeps global save-id uniqueness and checks existing IDs; `listSaves`/`listArtifactVersions`/`listArtifacts`/`listVersions` filter to the profile; `get*` returns `undefined` for another profile; writes stamp `profileId` and `name` on new studio saves; returned public records strip `profileId`/`name` as needed so contract parsers still pass. Export `ProfileRepository` from `index.ts`.

- [ ] **Step 5: Verify targeted and existing persistence tests pass**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/profiles.test.ts tests/persistence.test.ts tests/growth.test.ts tests/allocation.test.ts tests/studio.test.ts`
Expected: PASS (legacy direct-table tests keep working because defaults normalize missing `profileId`).

- [ ] **Step 6: Commit**

```bash
git add packages/persistence/src/db.ts packages/persistence/src/profiles.ts packages/persistence/src/repositories.ts packages/persistence/src/index.ts tests/profiles.test.ts
git commit -m "feat: add profile-scoped persistence with Dexie v3 migration"
```

---

### Task 2: Compact save/profile codec and atomic transfer (HS-137b)

**Files:**
- Create: `packages/contracts/src/secrets.ts`; modify `packages/contracts/src/index.ts` and `packages/persistence/src/repositories.ts` (use shared `scanSecrets`)
- Create: `packages/persistence/src/codec.ts`, `packages/persistence/src/transfer.ts`; modify `packages/persistence/src/index.ts`
- Test: `tests/transfer.test.ts`

**Interfaces:**
- Consumes Task 1 profile-scoped rows, existing `parseSave`, `parseArtifact`, `parseArtifactVersion`, `migrateStudioState`, `studioSnapshot`, `fflate.gzipSync`/streaming `Gunzip`.
- Produces constants `SAVE_FORMAT = "hardlydeveloping-save"`, `PROFILE_FORMAT = "hardlydeveloping-profile"`, `FORMAT_VERSION = 1`, `MAX_COMPRESSED_BYTES = 2 * 1024 * 1024`, `MAX_DECODED_BYTES = 8 * 1024 * 1024`.
- Produces types `SaveSlotMeta {name,updatedAt,revision}`, `CompactSave {slot,save,studio}`, `SaveFile {format,version,snapshot:CompactSave,artifacts,versions}`, `ProfileBundle {format,version,name,activeSaveId,saves:CompactSave[],artifacts,versions}`.
- Produces `BundleError extends Error {code: "too_large" | "invalid_bundle"}`, `encodeSaveFile(file): Uint8Array`, `decodeSaveFile(bytes, limits?): SaveFile`, `encodeProfileBundle(bundle): Uint8Array`, `decodeProfileBundle(bytes, limits?): ProfileBundle`, `validateProfileBundle(raw): ProfileBundle` (server uses this), `referencedForSave(saveId, studio, artifacts, versions)`.
- Produces `DataTransferRepository(db)`: `listSaves(profileId): Promise<SaveSlotSummary[]>` (`{id,name,updatedAt,revision,bytes,active}`), `exportSave(profileId, saveId)`, `importSave(profileId, bytes, opts?)`, `exportProfile(profileId)`, `importProfile(bytes)`.

- [ ] **Step 1: Write failing tests in `tests/transfer.test.ts`**

```ts
test("profile bundle round-trips gzip without the replay log", (t) => {
  const bundle = fixtureProfileBundle(); // save_main + artifact/version + several projects
  const bytes = encodeProfileBundle(bundle);
  assert.equal(bytes[0], 0x1f);
  assert.equal(bytes[1], 0x8b);
  const decoded = decodeProfileBundle(bytes);
  assert.equal(decoded.format, "hardlydeveloping-profile");
  assert.equal(decoded.saves[0].save.id, "save_main");
  const raw = new TextDecoder().decode(gunzipSync(bytes));
  assert.ok(!raw.includes('"actions"'));
  const rawJsonBytes = new TextEncoder().encode(JSON.stringify(bundle)).length;
  t.diagnostic(`profile-size raw=${rawJsonBytes} gzip=${bytes.length}`);
  assert.ok(bytes.length < rawJsonBytes);
  assert.ok(bytes.length <= MAX_COMPRESSED_BYTES);
});

test("save file carries only artifacts and versions referenced by that save", () => {
  const file = fixtureSaveFileWithUnrelatedArtifact();
  const decoded = decodeSaveFile(encodeSaveFile(file));
  assert.deepEqual(decoded.artifacts.map((a) => a.id), ["art_cafe-1"]);
});

test("decoder rejects wrong format/version, extra actions, secrets, oversize and bombs", () => {
  assert.throws(() => decodeProfileBundle(encodeRaw({ format: "nope", version: 1 })), /format|invalid/i);
  assert.throws(() => decodeProfileBundle(encodeRaw({ ...valid, version: 2 })), /version|invalid/i);
  assert.throws(() => decodeProfileBundle(encodeRaw({ ...valid, extra: 1 })), /unknown|invalid/i);
  assert.throws(() => decodeRaw({ ...valid, api_key: "x" }), /secret/i);
  assert.throws(() => decodeProfileBundle(new Uint8Array(MAX_COMPRESSED_BYTES + 1)), (e) => e.code === "too_large");
  assert.throws(() => decodeProfileBundle(gzipSync(new Uint8Array(MAX_DECODED_BYTES + 1))), (e) => e.code === "too_large");
});

test("import save remaps colliding save id and failed import changes nothing", async () => {
  // fixture profile has save_main; import same .hdsave twice => save_main, then save_imported_*
  // corrupt second save before encode => rejection; counts unchanged after failed import
});

test("import profile always creates a new profile and remaps save/artifact/version references", async () => {
  // export profile -> import twice; second has new prf_ id, distinct save/art/ver ids,
  // studio project artifactId/approvedVersionId and artifact.latestVersionId point to new ids.
});
```

- [ ] **Step 2: Run to verify failure**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/transfer.test.ts`
Expected: FAIL (codec/transfer modules missing).

- [ ] **Step 3: Implement shared secret scan and codec**

Move `SECRET_KEY_PATTERN`/`scanSecrets` verbatim to `packages/contracts/src/secrets.ts` and export from contracts; repositories import it. In `codec.ts`, validate the full structure before returning: compressed size check, bounded streaming inflate that aborts over decoded cap, UTF-8/JSON parse, exact shape (no unknown keys — so top-level or save `actions` is rejected), format/version, `parseSave`/`parseArtifact`/`parseArtifactVersion`, `migrateStudioState` + `studioSnapshot`, metadata/id/owner reference consistency, secret scan over the raw parsed object, and `activeSaveId` must exist when non-null. Gzip output is UTF-8 JSON of the typed object. `referencedForSave` collects artifacts referenced by the save's studio projects (`artifactId`) and versions belonging to those artifacts plus approved/latest version IDs, never unrelated records.

- [ ] **Step 4: Implement `DataTransferRepository`**

`exportSave` builds `SaveFile` from one scoped row plus referenced records. `exportProfile` builds `ProfileBundle` from profile name/activeSaveId and all rows scoped to that profile (no actions). `importSave` decodes/validates first, then in one transaction over `studioSaves/artifacts/versions`: if save id exists, allocate fresh `save_imported_<base36>` and rewrite imported artifacts' `ownerSaveId` when it equals the old save id; identical existing artifact/version rows are reused, conflicting IDs reject and roll back; profileId is target profile; update profile `updatedAt`; do not auto-switch active save. `importProfile` decodes first, then allocates new `prf_` id and fresh ids for all saves/artifacts/versions (always remap, never collide), rewrites `activeSaveId`, artifact `ownerSaveId/latestVersionId/parentArtifactId`, version `artifactId/parentVersionId`, and studio project `artifactId`/`approvedVersionId`; writes new profile + all rows in one transaction. UI sizes come from encoded gzip bytes in `listSaves`.

- [ ] **Step 5: Run targeted tests and check**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/transfer.test.ts tests/profiles.test.ts && PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run check`
Expected: PASS, exit 0.

- [ ] **Step 6: Commit**

```bash
git add packages/contracts/src/secrets.ts packages/contracts/src/index.ts packages/persistence/src/codec.ts packages/persistence/src/transfer.ts packages/persistence/src/repositories.ts packages/persistence/src/index.ts tests/transfer.test.ts
git commit -m "feat: add compact save/profile codec and transactional import/export"
```

---

### Task 3: Workspace profiles, Data tab and autosave status (HS-137c)

**Files:**
- Create: `apps/game/src/lib/workspace.ts`, `apps/game/src/lib/profiles.ts`, `apps/game/src/lib/DataPanel.svelte`
- Modify: `apps/game/src/lib/drawer.ts`, `apps/game/src/lib/ManagementDrawer.svelte`, `apps/game/src/lib/Studio.svelte`
- Test: `tests/workspace.test.ts`, `tests/drawer.test.ts`

**Interfaces:**
- Consumes Task 1/2 repositories; existing `Studio.svelte` mount and `startNewGame`/`runAction` paths.
- Produces `Workspace {profile: StoredProfile; profiles: StoredProfile[]; snapshot: StudioSnapshot; studioRepo: StudioRepository; portfolio: PortfolioRepository}`; `openWorkspace(db, preferredProfileId?: string | null): Promise<Workspace>`; `switchWorkspace(db, profileId: string): Promise<Workspace>`; `openProfileSaves(db, profileId): Promise<SaveSlotSummary[]>`.
- Produces localStorage helpers in `apps/game/src/lib/profiles.ts`: `ACTIVE_PROFILE_KEY = "hardlydeveloping.profile.active"`, `readActiveProfileId()`, `writeActiveProfileId(id)` (guarded against storage errors).
- Produces `DRAWER_PANELS` including `{id:"data", label:"Data"}` and `DrawerPanelId` union including `"data"`; `ManagementDrawer` optional `onpanelchange?: (panel: DrawerPanelId) => void` and optional Data props/callbacks.

- [ ] **Step 1: Write failing tests**

`tests/workspace.test.ts`: open a fresh DB with no saves creates Player 1 + `save_main` ("Main save") and sets activeSaveId; existing `save_main` is loaded rather than replaced; two profiles each reopen their own active save; missing preferred profile falls back to the first; `switchWorkspace` throws for unknown profile. `tests/drawer.test.ts`: Data is the fifth tab, roving `panelForKey` reaches it with ArrowRight/End and wraps.

```ts
test("openWorkspace creates default profile/save once and reopens its active save", async () => {
  const db = new HardlyDatabase(`hd-ws-${Date.now()}`);
  await db.open();
  const first = await openWorkspace(db, null);
  assert.equal(first.profile.name, "Player 1");
  assert.equal(first.snapshot.save.id, "save_main");
  await first.studioRepo.applyAction("save_main", { type: "advance_day" }, offers);
  const reopened = await openWorkspace(db, first.profile.id);
  assert.equal(reopened.snapshot.studio.day, 2);
});
test("profiles reopen their own active saves", async () => {
  // p1 save_one (active) + save_extra; p2 save_two (active); switchWorkspace returns matching save and repos.
});
```

- [ ] **Step 2: Run to verify failure**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/workspace.test.ts tests/drawer.test.ts`
Expected: FAIL (workspace module, Data tab missing).

- [ ] **Step 3: Implement `workspace.ts` and profile active-id helpers**

`openWorkspace` ensures default, chooses preferred profile when it exists else first profile, constructs profile-scoped repos, selects profile `activeSaveId` if present else latest save, else creates `save_main` (or next free `save_<n>` if globally occupied), persists active save; returns workspace. Persist preferred id via `writeActiveProfileId` in Studio.

- [ ] **Step 4: Build `DataPanel.svelte` and wire Studio/ManagementDrawer**

DataPanel sections and exact visible labels (accessible button names):
- **Profile**: current profile name/kind (`Local`/`Cloud`), `New profile`, `Rename profile`, `Delete profile` (uses `confirm()`, refuses last), `Switch to <name>` buttons. A local profile shows `Sync this profile to my account` only after Task 7 account hooks exist (keep prop optional).
- **Saves**: list active profile saves with `Active` marker, last-updated label, exported byte size (`formatBytes`), controls `Switch`, `Rename`, `Delete` (confirm), plus `New save`, `Export .hdsave`, `Import .hdsave`; hidden file input `accept=".hdsave"`. Import reads `arrayBuffer`, calls `DataTransferRepository.importSave`, surfaces errors in existing notice/error line, refreshes list; failed import changes nothing.
- **Backup**: `Export .hdprofile`, `Import .hdprofile` (hidden input `.hdprofile`), import creates and switches to the new profile.
- **Install hint** text: `Install this app from your browser's Install option. On iPhone: Share → Add to Home Screen.`
- **Autosave line**: shows `Saved locally · <time>` when `lastSavedAt` set, or `Nothing saved yet.`; errors keep using existing `error`/`notice`.

Studio changes: keep `profilesRepo`, `profiles`, `activeProfileId`, `saves`, `lastSavedAt`. On mount open workspace via `openWorkspace(db, readActiveProfileId())`; load snapshot into the existing `studio/saveId/revision/dialogue/catalog` setup. Extract helper `activateSnapshot(snapshot, message?)` from duplicated new-save/load code so switching save/profile resets design/popup/moment state consistently. `startNewGame` stays inside active profile and sets save name `Save N`; update profile activeSaveId. After successful `runAction` set `lastSavedAt = Date.now()` and `profilesRepo.setActiveSave(activeProfileId, saveId)` (keep dirty hook Task 7). `ManagementDrawer` adds Data panel rendering DataPanel with Data props; `onpanelchange` lets Studio call `openProfileSaves` when Data opens. Keep 44 px/16 px/scrollable-tabs phone behavior inherited from drawer CSS; ensure DataPanel wraps without horizontal overflow.

- [ ] **Step 5: Verify tests, check and build**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/workspace.test.ts tests/drawer.test.ts && PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run check && PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run build`
Expected: PASS, exit 0.

- [ ] **Step 6: Commit**

```bash
git add apps/game/src/lib/workspace.ts apps/game/src/lib/profiles.ts apps/game/src/lib/DataPanel.svelte apps/game/src/lib/drawer.ts apps/game/src/lib/ManagementDrawer.svelte apps/game/src/lib/Studio.svelte tests/workspace.test.ts tests/drawer.test.ts
git commit -m "feat: add local profiles, active saves and Data manager tab"
```

---

### Task 4: PWA assets, generated service worker and static serving (HS-138)

**Files:**
- Create: `tools/build-pwa.ts`, `tools/build-sw.ts`, `apps/gateway/src/static.ts`, `tests/pwa.test.ts`, `tests/static.test.ts`
- Modify: `package.json` (`build` script), `apps/game/src/pages/index.astro`, `apps/game/src/lib/Studio.svelte` (PROD service-worker registration), `apps/gateway/src/play.ts`
- Generated/committed: `apps/game/public/{manifest.webmanifest,icon-192.png,icon-512.png,icon-maskable-512.png}`

**Interfaces:**
- Produces `writePwaAssets(publicDir = "apps/game/public")` writing manifest + PNGs (pure Node `zlib` PNG writer, no deps); CLI runs it.
- Produces `buildServiceWorker(distDir = "apps/game/dist"): Promise<{buildId, precache, swPath}>` writing `dist/sw.js`; CLI runs it.
- Produces static helpers in `apps/gateway/src/static.ts`: `readStatic(distDir, requestPath): Promise<{body: Buffer; contentType: string} | null>`, `staticHeaders(path): Record<string,string>`, `contentTypeFor(path)`.

- [ ] **Step 1: Write failing tests**

`tests/pwa.test.ts`:
- Run `writePwaAssets(tmpPublic)`; parse manifest and assert exact `name: "HardlyDeveloping — Port Juniper"`, `short_name: "HardlyDeveloping"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, colors `#0c090e`, icons `192x192`, `512x512` and maskable `512x512`; read PNG IHDR width/height bytes at offsets 16..24 and PNG signature.
- Run `buildServiceWorker(tmpDist)` on temp dist with `index.html`, `_astro/app-abc.js`, `_astro/app-x.css`, manifest/icons and a stale `sw.js`; assert returned `precache` contains `/`, every asset, manifest/icons and excludes `sw.js`; `sw.js` contains `caches.delete`, an `/api/` bypass before any cache lookup, network fallback to cached `/` for navigation; rebuild unchanged gives same `buildId`, changing `_astro/app-abc.js` changes it.
- Read `apps/game/src/pages/index.astro` and assert manifest link, theme-color, apple-touch-icon.

`tests/static.test.ts`: temp dist files; `"/"` resolves index html `text/html`; `manifest.webmanifest` gives `application/manifest+json`; png/JS/CSS/SVG types; `_astro/*` gets `Cache-Control: public, max-age=31536000, immutable`, `sw.js`/manifest/index get `no-cache`; traversal `"/../package.json"`, encoded `%2e%2e`, null byte and missing files return `null`.

- [ ] **Step 2: Run to verify failure**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/pwa.test.ts tests/static.test.ts`
Expected: FAIL (tools/static helper missing).

- [ ] **Step 3: Implement PWA tools and page tags**

Manifest fields as asserted. Icons are generated RGBA pixel art (ink background, ember port/juniper mark) at 192/512 and a safe-zone maskable 512 PNG. `build-sw.ts` hashes sorted `path:sha256(content)` (excluding `sw.js`) to build cache name `hardlydeveloping-<12 hex>`, precache URL list, install `cache.addAll`, activate deletes other `hardlydeveloping-*` caches + `clients.claim()`, fetch ignores non-GET/cross-origin/`/api/*`, navigation is network-first falling back to `caches.match("/")`, other precached assets are cache-first. Update `package.json`:
```json
"build": "node tools/build-pwa.ts && astro build --root apps/game && node tools/build-sw.ts"
```
Add `<link rel="manifest" href="/manifest.webmanifest">`, `<meta name="theme-color" content="#0c090e">`, `<link rel="apple-touch-icon" href="/icon-192.png">` to `index.astro`. Register `/sw.js` in Studio `onMount` only when `import.meta.env.PROD && "serviceWorker" in navigator`, catching failures silently.

- [ ] **Step 4: Implement shared static helper and use it in `playServer`**

`static.ts` resolves within `distDir` via `resolve` + boundary check after URL-decoding, rejects traversal/null, reads files as bytes, maps MIME types and cache headers. `playServer` uses it for non-API GETs (preserving the session meta injection for keyed `/` HTML); `/api/dialogue` behavior and host/origin checks stay unchanged. Build now includes manifest/icons/sw in `dist`.

- [ ] **Step 5: Verify targeted tests and production build output**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/pwa.test.ts tests/static.test.ts && PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run build && ls apps/game/dist/{index.html,sw.js,manifest.webmanifest,icon-192.png,icon-512.png}`
Expected: PASS; build exit 0; listed files exist.

- [ ] **Step 6: Commit**

```bash
git add tools/build-pwa.ts tools/build-sw.ts apps/gateway/src/static.ts apps/gateway/src/play.ts apps/game/public apps/game/src/pages/index.astro apps/game/src/lib/Studio.svelte package.json tests/pwa.test.ts tests/static.test.ts
git commit -m "feat: make the web build an installable offline PWA"
```

---

### Task 5: Hosted server foundation, accounts/auth and static serving (HS-139a)

**Files:**
- Create: `apps/cloud/src/auth.ts`, `apps/cloud/src/config.ts`, `apps/cloud/src/store.ts`, `apps/cloud/src/server.ts`, `apps/cloud/src/main.ts`
- Test: `tests/cloud-auth.test.ts`

**Interfaces:**
- Produces `CloudStore(dbPath)` with SQLite WAL + foreign keys and tables exactly: `users(id PK, email UNIQUE, password_hash, created_at)`, `sessions(token_hash PK, user_id FK cascade, created_at, expires_at)`, `profiles(id PK, user_id FK cascade, name, revision default 0, created_at, updated_at)`, `profile_blobs(profile_id PK FK cascade, revision, payload BLOB, sha256, byte_size)`. Methods include `close`, `createUser`, `findUserByEmail`, `deleteAccount`, `createSession`, `sessionUser`, `deleteSession`, profile CRUD/list/get and `getSync/putSync` (implemented for Task 6; store methods can be added now).
- Produces `hashPassword(password): Promise<string>` (`scrypt$<salt>$<hash>`), `verifyPassword(password, stored): Promise<boolean>`, `normalizeEmail`, `newSessionToken()`, `hashToken`; `assertNoProviderEnv(env)` in config; `createCloudServer(options: {dataDir, distDir?, publicOrigin?, secureCookies?, now?, rateLimit?: {maxAttempts, windowMs}})` returning `{server, store, close}`; `main.ts` reads `PORT` (8080), `DATA_DIR` (`/data`), `PUBLIC_ORIGIN`, `COOKIE_SECURE`.
- Cookie `hd_session` is HttpOnly, SameSite=Lax, Path=/, Secure when `secureCookies`/https origin, 30-day expiry. State changes require same-origin `Origin` and JSON content type; errors `{error:{code,message}}`.

- [ ] **Step 1: Write failing test `tests/cloud-auth.test.ts`**

```ts
test("signup, me, duplicate email, login, logout and cookie flags", async () => {
  const cloud = await startCloud();
  const signup = await cloud.post("/api/auth/signup", { email: " A@Example.COM ", password: "long-enough-1" });
  assert.equal(signup.status, 201);
  assert.match(signup.headers.get("set-cookie") ?? "", /hd_session=.*HttpOnly.*SameSite=Lax/i);
  const me = await cloud.get("/api/auth/me", signup.cookie);
  assert.equal((await me.json()).email, "a@example.com");
  assert.equal((await cloud.post("/api/auth/signup", { email: "a@example.com", password: "long-enough-1" })).status, 409);
  assert.equal((await cloud.post("/api/auth/signup", { email: "bad", password: "long-enough-1" })).status, 400);
  assert.equal((await cloud.post("/api/auth/signup", { email: "b@example.com", password: "short" })).status, 400);
});
test("login errors are generic, logout invalidates, expiry and rate limit work", async () => {
  // wrong email/password both 401 invalid_credentials; correct login sets cookie; logout me=>401;
  // advance injected now 31 days => me 401; rateLimit maxAttempts 2 => third auth POST 429.
});
test("CSRF origin/content type checks, no dialogue route, no provider env", async () => {
  // missing/wrong Origin => 403; non-JSON body => 415; POST /api/dialogue => 404; GET /api/health 200;
  // assertNoProviderEnv({DEEPSEEK_API_KEY:"x"}) throws, {} passes; password hash never contains plaintext.
});
test("delete account verifies password and cascades users/sessions/profiles/blobs", async () => {
  // create profile+blob through CloudStore or routes, wrong password 401 keeps rows,
  // right password 204; counts all zero; old cookie unauthorized.
});
test("serves built static files safely through shared helper", async () => {
  // temp dist manifest+icon; GET returns bytes/types; /../package.json 404; sw.js no-cache.
});
```

- [ ] **Step 2: Run to verify failure**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/cloud-auth.test.ts`
Expected: FAIL (apps/cloud missing).

- [ ] **Step 3: Implement auth helpers, config guard and CloudStore**

Use async `scrypt` (`N: 16384, r: 8, p: 1`, 64-byte key, random 16-byte salt, `timingSafeEqual`), 32-byte base64url session tokens stored as sha256 hex, `node:sqlite` `DatabaseSync` with `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON`, and `BEGIN IMMEDIATE/COMMIT/ROLLBACK` helpers for multi-row writes. `assertNoProviderEnv` throws if any of `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, `MANIFEST_API_KEY`, `STUDIO_PROVIDER_KEY`, `HARDLY_AI_PROVIDER` is set. `main.ts` calls it before creating the server and never imports/forwards provider code.

- [ ] **Step 4: Implement HTTP server auth/static routes**

In `server.ts` install security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`), same-origin + JSON guards on state-changing auth/account routes, 32 KiB JSON body limit, per-IP fixed-window rate limiter on `/api/auth/*`, cookie parsing, and routes `GET /api/health`, `POST /api/auth/signup` (201 user+cookie), `POST /api/auth/login` (200), `POST /api/auth/logout` (204 clear cookie), `GET /api/auth/me` (200/401), `DELETE /api/account` (password re-entry, 204, cascade). Expired sessions fail and are deleted. Unknown `/api/*` including `/api/dialogue` returns JSON 404. Non-API GET serves static from `distDir` using `apps/gateway/src/static.ts` + its headers; never serve files outside dist. Passwords/tokens never logged/returned.

- [ ] **Step 5: Verify targeted tests**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/cloud-auth.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/cloud/src/auth.ts apps/cloud/src/config.ts apps/cloud/src/store.ts apps/cloud/src/server.ts apps/cloud/src/main.ts tests/cloud-auth.test.ts
git commit -m "feat: add hosted HardlyDeveloping server with SQLite accounts and auth"
```

---

### Task 6: Hosted profile sync API, caps and Docker artifact (HS-139b)

**Files:**
- Modify: `apps/cloud/src/store.ts`, `apps/cloud/src/server.ts`
- Create: `apps/cloud/Dockerfile`, `apps/cloud/compose.yaml`, `apps/cloud/.dockerignore`, `docs/hosted.md`
- Test: `tests/cloud-sync.test.ts`

**Interfaces:**
- Consumes Task 5 cookie auth/server and Task 2 codec (`decodeProfileBundle`, `MAX_COMPRESSED_BYTES`, `BundleError`), shared static helper.
- Produces profile routes: `GET /api/profiles` → `{profiles: [{id,name,revision,updatedAt,byteSize}]}`; `POST /api/profiles {name}` → 201 summary; `PATCH /api/profiles/:id {name}` → 200; `DELETE /api/profiles/:id` → 204. All require session and owner; unknown/other-owner ids return 404. Names trimmed 1..80.
- Produces `GET /api/profiles/:id/sync` → gzip bytes (`application/gzip`, `X-Hardly-Revision` header) or 404 when revision 0/no blob; `PUT /api/profiles/:id/sync` with `Content-Type: application/gzip`, `X-Hardly-Base-Revision` nonnegative int and body; CAS base revision; 409 `{error:{code:"revision_conflict",message},revision:current}`; success 200 summary with `revision=base+1`.
- Produces store `putSync(userId, profileId, baseRevision, payload, sha256, byteSize, updatedAt): {ok:true; revision} | {ok:false; revision}` transactionally updating the single blob row and profile revision/updated_at.

- [ ] **Step 1: Write failing tests in `tests/cloud-sync.test.ts`**

```ts
test("profile CRUD is owner-scoped and sync compare-and-swaps", async () => {
  const cloud = await startCloud();
  const a = await cloud.signup("a@example.com", "long-enough-1");
  const b = await cloud.signup("b@example.com", "long-enough-1");
  const created = await cloud.json(a.cookie, "POST", "/api/profiles", { name: "Desk" });
  assert.equal(created.revision, 0);
  assert.equal((await cloud.request(b.cookie, "GET", `/api/profiles/${created.id}/sync`)).status, 404);
  const bytes1 = encodeProfileBundle(fixtureBundle("One"));
  const put1 = await cloud.syncPut(a.cookie, created.id, 0, bytes1);
  assert.equal(put1.status, 200);
  assert.equal((await put1.json()).revision, 1);
  const conflict = await cloud.syncPut(a.cookie, created.id, 0, bytes2);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).revision, 1);
  const got = await cloud.request(a.cookie, "GET", `/api/profiles/${created.id}/sync`);
  assert.equal(got.headers.get("x-hardly-revision"), "1");
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), bytes1);
  const put2 = await cloud.syncPut(a.cookie, created.id, 1, bytes2);
  assert.equal(put2.status, 200);
  assert.equal((await put2.json()).revision, 2);
});

test("sync rejects oversize, bombs, malformed gzip, bad bundle/version, secrets and plain JSON", async () => {
  // 2MiB+1 body -> 413; gzip of 8MiB+ data -> 413 bundle_too_large;
  // not gzip / wrong format / version 2 / api_key secret -> 400 invalid_bundle;
  // text/plain -> 415; bad base header -> 400. No rows changed on failures.
});

test("rename/delete profiles and delete account cascade blobs", async () => {
  // PATCH updates name; DELETE removes profile; deleting user removes every profile/blob; blob gone.
});
```

- [ ] **Step 2: Run to verify failure**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/cloud-sync.test.ts`
Expected: FAIL (routes absent).

- [ ] **Step 3: Implement profile/sync routes and caps**

JSON profile routes validate name and use owner-conditioned SQL. Sync PUT streams body with a hard compressed cap (stop/413 over `MAX_COMPRESSED_BYTES`), requires gzip content type, parses base header, decodes with `decodeProfileBundle` mapping `BundleError.code === "too_large"` to 413 `bundle_too_large` and invalid to 400 `invalid_bundle`, hashes stored compressed bytes with sha256. CAS is a `BEGIN IMMEDIATE` transaction: select profile owner+revision; mismatch rollback + 409; else upsert `profile_blobs`, update `profiles.revision/updated_at`, commit. `GET` returns stored compressed bytes unchanged. Ensure failures never write.

- [ ] **Step 4: Add deployment artifact and docs**

`Dockerfile` multi-stage `node:24-bookworm-slim`: build runs `npm ci` + `npm run build`; runtime copies node_modules, apps, packages, extensions, tsconfig and runs `node apps/cloud/src/main.ts` as non-root `node` user, `DATA_DIR=/data`, volume `/data`, expose 8080, health check `/api/health`. `compose.yaml` builds `context: ../..`, `dockerfile: apps/cloud/Dockerfile`, maps port 8080, sets `PORT=8080`, `DATA_DIR=/data`, `PUBLIC_ORIGIN`, named volume `hardlydeveloping-data:/data`; reverse proxy/TLS external. `docs/hosted.md` documents local run (`npm run build`, temp `DATA_DIR`, `PORT`, `PUBLIC_ORIGIN`, `node apps/cloud/src/main.ts`), env/caps, no provider AI/dialogue on hosted, volume backup (stop/copy SQLite file+WAL or SQLite backup) and that VPS/domain deployment is a separate owner action. `.dockerignore` excludes `.git`, node_modules, dist, temp data.

- [ ] **Step 5: Verify targeted tests and compose syntax if Docker available**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/cloud-sync.test.ts tests/cloud-auth.test.ts && git diff --check`
Expected: PASS; no whitespace errors.

- [ ] **Step 6: Commit**

```bash
git add apps/cloud/src/store.ts apps/cloud/src/server.ts apps/cloud/Dockerfile apps/cloud/compose.yaml apps/cloud/.dockerignore docs/hosted.md tests/cloud-sync.test.ts
git commit -m "feat: add profile sync API with revision CAS and Docker deployment"
```

---

### Task 7: Client sync engine, account reconciliation and Account UI (HS-140a)

**Files:**
- Modify: `apps/game/src/lib/profiles.ts`
- Create: `apps/game/src/lib/sync.ts`
- Modify: `apps/game/src/lib/DataPanel.svelte`, `apps/game/src/lib/ManagementDrawer.svelte`, `apps/game/src/lib/Studio.svelte`
- Test: `tests/sync.test.ts`

**Interfaces:**
- Consumes Task 1-3 persistence/workspace/DataPanel/Studio, Task 2 codec/transfer, Task 6 API.
- Produces in `sync.ts`: `AuthUser {id,email}`, `CloudProfileSummary {id,name,revision,updatedAt,byteSize}`, `PulledBundle {revision,bytes}`, `SyncError {code,status,revision:number|null}`, `SyncTransport` with `me/signup/login/logout/deleteAccount/listProfiles/createProfile/renameProfile/deleteProfile/pullProfile/pushProfile`, `createHttpTransport(fetchImpl?)`, `SyncOutcome {status: "saved_locally"|"syncing"|"synced"|"offline"|"conflict"; profile; conflictProfileId; conflictName; message}`, `SyncEngine(db, transport, opts?: {debounceMs?: number; now?: () => number})` with `syncProfile(profileId)`, `schedule(profileId, debounceMs?)`, `flush()`, `dispose()`.
- Produces reconciliation helpers: `reconcileOnLogin(db, transport): Promise<void>`, `promoteProfileToCloud(db, transport, profileId): Promise<StoredProfile>`, `createFreshCloudProfile(db, transport, name): Promise<StoredProfile>`, `clearCloudCache(db, keepProfileId?): Promise<void>`, `dirtyCloudProfiles(db): Promise<StoredProfile[]>`, `replaceProfileFromBundle(db, profileId, summary, bytes): Promise<StoredProfile>`.
- Constants `SYNC_DEBOUNCE_MS = 1500`, `SYNC_PERIOD_MS = 60000`; conflict copy suffix ` (conflict YYYY-MM-DD HH:mm)` using UTC from `now()`.

- [ ] **Step 1: Write failing tests in `tests/sync.test.ts`**

```ts
test("dirty profile pushes, pull when clean replaces local save data in one transaction", async () => {
  // fake transport starts empty; promote/copy local profile -> cloud rev1;
  // mutate local save -> markDirty + syncProfile -> rev2 clean;
  // on another db login reconcile pulls profile; advance remote via second db; clean local sync pulls newer state.
});
test("conflict keeps both: server original and uploaded conflict copy", async () => {
  // local dirty base rev N, fake remote rev N+1;
  // syncProfile -> status conflict, name matches / \(conflict \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)$/,
  // server original still remote state, conflict cloud/local profile has local dirty state, notice set.
});
test("offline leaves dirty and retries; 409 during push re-enters conflict copy", async () => {
  // transport throws SyncError("offline") -> outcome offline, dirty true; restore -> synced.
});
test("logout cache cleanup removes cloud data, keeps local profiles and reports dirty", async () => {
  // local-only + clean cloud + dirty cloud; dirtyCloudProfiles lists dirty; clearCloudCache deletes cloud rows only.
});
test("HTTP transport sends cookies/same-origin headers and maps 409 revision", async () => {
  // stub fetch records credentials:"include", JSON/gzip headers, X-Hardly-Base-Revision, /api paths;
  // 409 {error:{code:"revision_conflict"},revision:7} throws SyncError revision 7.
});
```

- [ ] **Step 2: Run to verify failure**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/sync.test.ts`
Expected: FAIL (sync module missing).

- [ ] **Step 3: Implement transport, reconciliation helpers and sync engine**

`createHttpTransport` uses relative `/api` URLs, `credentials: "include"`, JSON headers for object bodies, `application/gzip` + `X-Hardly-Base-Revision` for PUT, maps 401 `me` to null, parses error envelope (`revision` on 409), network failures to `SyncError("offline", 0)`. Reconciliation:
- `promoteProfileToCloud`: read local bundle, create remote profile with same name, push base 0, update local profile to cloud/cloudId/baseRevision/dirty false with returned revision.
- `createFreshCloudProfile`: server `createProfile(name)`, create local cloud profile revision base 0 with no saves.
- `reconcileOnLogin`: list remote summaries; for each, if local cloud profile exists and dirty leave it to sync; if exists clean pull newer or update name/revision; if absent pull bundle (or create empty local cloud at revision 0); remove clean cached cloud profiles/saves/artifacts/versions not in remote list, leave local-only untouched. Never touch local-only profiles.
- `clearCloudCache`: delete all `kind === "cloud"` profile rows and their scoped rows in one transaction, keep local profiles and remap active profile to first local. `dirtyCloudProfiles` lists cloud with `dirty === true`.

`SyncEngine` queues per-profile timers coalesced to latest, `syncProfile` algorithm:
1. Read local profile (`kind === "cloud"` with `cloudId`; local-only returns `saved_locally` no network).
2. List remote summaries; find cloudId (missing remote → `offline`/error without destroying local).
3. If local dirty and remote.revision > local.baseRevision → conflict: fetch remote bundle, build local dirty bundle, create new remote profile with conflict name (truncate base to fit 80 chars), push local dirty base 0, create local conflict cloud profile with returned revision and `replaceProfileFromBundle`/write local dirty data, then replace original profile with remote bundle and set notice/message; return `conflict`. If any upload fails, keep original dirty and throw/return offline; never overwrite.
4. If local dirty and remote.revision === baseRevision → push, update baseRevision/dirty false/lastSyncedAt; 409 uses current revision and restarts conflict path.
5. If clean and remote.revision > baseRevision → pull/decode/validate and replace profile rows + name from summary + activeSaveId in one transaction; update baseRevision/lastSyncedAt.
6. Clean and same/older revision → `synced`.
Any offline transport failure returns `offline` leaving dirty intact; schedule retry on next trigger.

- [ ] **Step 4: Add Account UI and wire autosave/sync triggers in Studio**

Extend DataPanel **Account** section with accessible labels: when signed out, email + password fields and `Create account` / `Sign in`; after signup show choice `Upload active profile` / `Start fresh` (nothing auto-merged); when signed in show email, status text (`Saved locally`, `Syncing…`, `Synced`, `Offline — saved locally`, `Conflict copy created — <name>`), `Sync now`, `Sign out`, password + `Delete account`. On Data profile cards, local profiles show `Sync this profile to my account` when signed in. Sign out calls `engine.flush()`, if `dirtyCloudProfiles` non-empty warns with confirm ("N cloud profiles have unsynced changes. Signing out removes them from this device.") before `clearCloudCache`, then transport logout; switch Studio to first local profile. Delete account calls transport delete, then `clearCloudCache`, keeps local profiles. Cloud profile rename/delete call server first and fail cleanly offline.

Studio owns `transport = createHttpTransport()`, `engine`, `user`, sync status for active profile, init `me()` on mount plus reconcile/sync when signed in; local mutations after successful autosave (new/rename/delete/import save, actions) call `profilesRepo.markDirty(activeProfileId, Date.now())` only for cloud profiles and `engine.schedule(activeProfileId)`; set status `Syncing…` when pending and update from `SyncOutcome`. Trigger sync on app start (signed in), `online`, `visibilitychange` visible, `focus`, login, and visible 60 s interval; clean up interval/engine in `onDestroy`. No sync failure blocks local play; status error text in Data. Switching cloud profile loads its active workspace and triggers sync. Keep phone 44 px/16 px controls and no overflow in DataPanel.

- [ ] **Step 5: Verify tests, check and build**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" node --test tests/sync.test.ts tests/workspace.test.ts && PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run check && PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run build`
Expected: PASS, exit 0.

- [ ] **Step 6: Commit**

```bash
git add apps/game/src/lib/profiles.ts apps/game/src/lib/sync.ts apps/game/src/lib/DataPanel.svelte apps/game/src/lib/ManagementDrawer.svelte apps/game/src/lib/Studio.svelte tests/sync.test.ts
git commit -m "feat: add account sync engine, conflict copies and Account data UI"
```

---

### Task 8: End-to-end browser journey, docs and board (HS-140b)

**Files:**
- Create: `tests/accounts.py`
- Modify: `docs/progress.md`, `docs/board.json`, `docs/superpowers/specs/2026-12-25-app-packaging-accounts-sync-design.md`
- Generated by sync: `docs/HardlyDeveloping-Board-v2.html`

**Interfaces:**
- Consumes built `apps/game/dist`, Task 5/6 `createCloudServer`, Task 3/7 Data UI.
- Produces one Playwright journey with temp cloud DB and two browser contexts (desktop 1280×900, phone 390×844), plus final evidence.

- [ ] **Step 1: Write `tests/accounts.py`**

Start `node --input-type=module -e` importing `createCloudServer` from `./apps/cloud/src/server.ts`, temp `DATA_DIR`/temp dist default, listen `127.0.0.1:0`, print port; set `PUBLIC_ORIGIN` to that ephemeral origin. Use `CHROMIUM_PATH`. Journey assertions:
1. Context A desktop opens `/`; page has manifest link, `navigator.serviceWorker.ready`, no console/page errors, no `/api/dialogue` request; Data tab exists.
2. Context A creates account in Data → Account (`Create account`), chooses `Upload active profile`; wait account email visible and sync status `Synced`. Record profile list contains cloud profile.
3. Play one existing game action (e.g. Journal/New save or advance day) so autosave + sync fire; Data shows `Saved locally` then `Synced`; save size/state persists after reload.
4. Context B phone 390×844 opens `/`, signs in with same account; reconciles cloud profile, switches to it, sees the same save/day/cash state; no overflow in Data tab at 390 px, account/Data buttons ≥44 px and inputs ≥16 px.
5. Offline: wait for SW controller, context B `set_offline(True)`, reload → cached shell boots from service worker, IndexedDB save loads and local play works; rename save to `Phone edit` (or take an action), status shows `Offline — saved locally`; zero `/api/dialogue` calls all run.
6. Revision conflict: Context A online renames same save to `Desktop edit` and waits `Synced`; Context B reconnects, clicks `Sync now`; conflict path runs; assert original cloud profile has Desktop edit state, conflict copy profile appears with name matching `Phone edit` / `(conflict ` and status/notice names the copy; neither save lost.
7. Exports/imports: download `.hdsave` and `.hdprofile` from Data; import `.hdsave` after changing/removing save (new save appears), import `.hdprofile` (new profile appears with its saves); switch/rename/delete profile and save with confirmations; create local-only profile and verify it survives sign-out.
8. Sign out on phone: confirm warning if dirty (sync first so none), cloud profiles/cached saves disappear, local-only profile remains; sign back in and cloud profile returns. Delete account with password confirmation; cloud profiles gone locally, local-only remains.
9. Run assertions for both form factors: Data tab no horizontal overflow (`scrollWidth <= innerWidth`), phone touch targets/input sizing, 44 px controls; desktop layout unaffected.
10. Process cleanup in `finally`, print `Accounts + sync + PWA passed`.

- [ ] **Step 2: Run the browser journey**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run build && CHROMIUM_PATH="$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome" PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" /tmp/hd-pw/bin/python tests/accounts.py`
Expected: PASS; no page errors; server uses temp DB only.

- [ ] **Step 3: Update spec, progress and board**

Flip spec status to implemented/verified with measured results and limitations (no email verification/password reset/OAuth, no native shell, PWA iOS install/offline untested on hardware, no production VPS deploy). Add `docs/progress.md` entries HS-137..HS-140 with files, commands, measured raw/gzip sizes, test counts and browser outcome. Add board cards HS-137..HS-140 (`depends`: HS-137 on HS-136; HS-138 on HS-136; HS-139 on HS-136; HS-140 on HS-137/138/139; status Done, order 137..140) then run `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run sync:board`.

- [ ] **Step 4: Final verification once on final tree**

Run: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm test && PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run check && PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run build && PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" npm run format:check`
Then run `tests/accounts.py`, existing `tests/mobile.py` and `tests/dialogue.py` with the Chromium env once.
Expected: all pass; format check clean. Fix only affected checks if a failure occurs.

- [ ] **Step 5: Commit**

```bash
git add tests/accounts.py docs/progress.md docs/board.json docs/HardlyDeveloping-Board-v2.html docs/superpowers/specs/2026-12-25-app-packaging-accounts-sync-design.md
git commit -m "test: prove accounts, sync, profiles and PWA journey; update board"
```

---

## Self-review notes

- Spec coverage: local profiles/migration (Task 1), compact saves/profile bundles/import-export/size evidence (Task 2), Data manager + autosave status (Task 3), PWA manifest/icons/SW/offline shell (Task 4), hosted accounts/auth/no-AI/server (Tasks 5-6), CAS/conflict copy/client sync/account UI (Task 7), end-to-end browser proof + docs/board (Task 8). Deployment is artifact-only with owner deploy explicitly out of scope.
- Interfaces: Task 1 names/defaults feed Task 2/3/7; Task 2 codec/caps feed Task 6 server and Task 7 sync; Task 4 shared static helper feeds both local and cloud servers; Task 5 cookie/API shapes feed Task 7 transport and `tests/accounts.py`.
- Review Focus tests exist: malformed/secret/bomb (Tasks 2/6), revision race conflict copy (Tasks 6/7), logout/dirty/local-only cleanup (Tasks 5/7/8), SW API bypass/offline boot (Tasks 4/8), migration/isolation (Tasks 1/3).
