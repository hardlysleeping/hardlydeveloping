import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  DataTransferRepository,
  HardlyDatabase,
  ProfileRepository,
  StudioRepository,
  decodeProfileBundle,
} from "../packages/persistence/src/index.ts";
import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from "../packages/contracts/src/index.ts";
import {
  readActiveProfileId,
  writeActiveProfileId,
} from "../apps/game/src/lib/profiles.ts";
import {
  openWorkspace,
  renameSave,
  switchWorkspace,
} from "../apps/game/src/lib/workspace.ts";
import {
  SYNC_DEBOUNCE_MS,
  SYNC_PERIOD_MS,
  SyncEngine,
  SyncError,
  clearCloudCache,
  createFreshCloudProfile,
  createHttpTransport,
  dirtyCloudProfiles,
  promoteProfileToCloud,
  reconcileOnLogin,
  replaceProfileFromBundle,
  type AuthUser,
  type CloudProfileSummary,
  type SyncOutcome,
  type SyncTransport,
} from "../apps/game/src/lib/sync.ts";

const offers = studioOffers();

let dbCounter = 0;
function uniqueName(label: string): string {
  return `hd-sync-${label}-${process.pid}-${Date.now()}-${++dbCounter}`;
}

async function openDb(label: string): Promise<HardlyDatabase> {
  const db = new HardlyDatabase(uniqueName(label));
  await db.open();
  return db;
}

async function cleanup(db: HardlyDatabase): Promise<void> {
  db.close();
  await db.delete();
}

type RemoteProfile = {
  summary: CloudProfileSummary;
  bytes: Uint8Array | null;
};

class FakeBackend {
  user: AuthUser | null = { id: "usr_1", email: "player@example.com" };
  profiles = new Map<string, RemoteProfile>();
  offline = false;
  nextProfile = 1;
  clock = 1_700_000_000_000;
  calls: string[] = [];

  now(): number {
    return this.clock++;
  }
}

class FakeTransport implements SyncTransport {
  readonly backend: FakeBackend;

  constructor(backend = new FakeBackend()) {
    this.backend = backend;
  }

  private guard(name: string): void {
    this.backend.calls.push(name);
    if (this.backend.offline) throw new SyncError("offline", 0);
  }

  private requireProfile(id: string): RemoteProfile {
    const profile = this.backend.profiles.get(id);
    if (!profile)
      throw new SyncError("not_found", 404, null, "Profile not found.");
    return profile;
  }

  async me(): Promise<AuthUser | null> {
    this.guard("me");
    return this.backend.user ? { ...this.backend.user } : null;
  }

  async signup(email: string, password: string): Promise<AuthUser> {
    this.guard("signup");
    assert.ok(password.length >= 10);
    if (!this.backend.user) {
      this.backend.user = { id: "usr_1", email };
    }
    return { ...this.backend.user };
  }

  async login(email: string, password: string): Promise<AuthUser> {
    this.guard("login");
    assert.ok(password.length >= 10);
    if (!this.backend.user) {
      this.backend.user = { id: "usr_1", email };
    }
    return { ...this.backend.user };
  }

  async logout(): Promise<void> {
    this.guard("logout");
    this.backend.user = null;
  }

  async deleteAccount(password: string): Promise<void> {
    this.guard("deleteAccount");
    assert.ok(password.length > 0);
    this.backend.profiles.clear();
    this.backend.user = null;
  }

  async listProfiles(): Promise<CloudProfileSummary[]> {
    this.guard("listProfiles");
    return [...this.backend.profiles.values()]
      .map((entry) => ({ ...entry.summary }))
      .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  }

  async createProfile(name: string): Promise<CloudProfileSummary> {
    this.guard("createProfile");
    const id = `cloud_${this.backend.nextProfile++}`;
    const summary: CloudProfileSummary = {
      id,
      name: name.trim(),
      revision: 0,
      updatedAt: this.backend.now(),
      byteSize: 0,
    };
    this.backend.profiles.set(id, { summary, bytes: null });
    return { ...summary };
  }

  async renameProfile(id: string, name: string): Promise<CloudProfileSummary> {
    this.guard("renameProfile");
    const profile = this.requireProfile(id);
    profile.summary = {
      ...profile.summary,
      name: name.trim(),
      updatedAt: this.backend.now(),
    };
    return { ...profile.summary };
  }

  async deleteProfile(id: string): Promise<void> {
    this.guard("deleteProfile");
    this.requireProfile(id);
    this.backend.profiles.delete(id);
  }

  async pullProfile(
    id: string,
  ): Promise<{ revision: number; bytes: Uint8Array }> {
    this.guard("pullProfile");
    const profile = this.requireProfile(id);
    if (profile.summary.revision <= 0 || !profile.bytes)
      throw new SyncError("not_found", 404, null, "Profile sync not found.");
    return {
      revision: profile.summary.revision,
      bytes: profile.bytes.slice(),
    };
  }

  async pushProfile(
    id: string,
    baseRevision: number,
    bytes: Uint8Array,
  ): Promise<CloudProfileSummary> {
    this.guard("pushProfile");
    const profile = this.requireProfile(id);
    if (profile.summary.revision !== baseRevision)
      throw new SyncError(
        "revision_conflict",
        409,
        profile.summary.revision,
        "Profile revision does not match the base revision.",
      );
    const revision = baseRevision + 1;
    const copy = bytes.slice();
    profile.bytes = copy;
    profile.summary = {
      ...profile.summary,
      revision,
      updatedAt: this.backend.now(),
      byteSize: copy.length,
    };
    return { ...profile.summary };
  }
}

function withStaleFirstList(
  base: SyncTransport,
  profileId: string,
  staleRevision: number,
): SyncTransport {
  let served = false;
  const wrapped = Object.create(base) as SyncTransport;
  wrapped.listProfiles = async () => {
    const list = await base.listProfiles();
    if (served) return list;
    served = true;
    return list.map((entry) =>
      entry.id === profileId && entry.revision > staleRevision
        ? { ...entry, revision: staleRevision }
        : entry,
    );
  };
  return wrapped;
}

function withLocalStorage(): { map: Map<string, string>; restore: () => void } {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => map.set(key, value),
      removeItem: (key: string) => map.delete(key),
    },
  });
  return {
    map,
    restore: () => {
      if (original) Object.defineProperty(globalThis, "localStorage", original);
      else Reflect.deleteProperty(globalThis, "localStorage");
    },
  };
}

async function advance(
  db: HardlyDatabase,
  profileId: string,
  saveId: string,
  days = 1,
): Promise<void> {
  const studio = new StudioRepository(db, profileId);
  for (let index = 0; index < days; index += 1) {
    await studio.applyAction(saveId, { type: "advance_day" }, offers);
  }
}

test("dirty profile pushes, pull when clean replaces local save data in one transaction", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db1 = await openDb("push-pull-1");
  const db2 = await openDb("push-pull-2");
  const engines: SyncEngine[] = [];
  try {
    const ws1 = await openWorkspace(db1, null);
    const repo1 = new ProfileRepository(db1);
    const promoted = await promoteProfileToCloud(
      db1,
      transport,
      ws1.profile.id,
    );
    assert.equal(promoted.kind, "cloud");
    assert.ok(promoted.cloudId);
    assert.equal(promoted.baseRevision, 1);
    assert.equal(promoted.dirty, false);
    assert.ok(typeof promoted.lastSyncedAt === "number");
    const remoteId = promoted.cloudId;
    const initialRemote = await transport.listProfiles();
    assert.equal(initialRemote.length, 1);
    assert.equal(initialRemote[0]?.revision, 1);
    assert.ok((initialRemote[0]?.byteSize ?? 0) > 0);

    const fixedNow = Date.UTC(2026, 11, 25, 12, 0);
    await advance(db1, promoted.id, ws1.snapshot.save.id);
    await repo1.markDirty(promoted.id, fixedNow - 1000);
    const engine1 = new SyncEngine(db1, transport, { now: () => fixedNow });
    engines.push(engine1);
    const pushed = await engine1.syncProfile(promoted.id);
    assert.equal(pushed.status, "synced");
    assert.equal(pushed.profile.baseRevision, 2);
    assert.equal(pushed.profile.dirty, false);
    assert.equal(pushed.profile.lastSyncedAt, fixedNow);
    assert.equal(pushed.conflictProfileId, null);
    const afterPush = await transport.listProfiles();
    assert.equal(afterPush[0]?.revision, 2);
    const pushedBundle = decodeProfileBundle(
      (await transport.pullProfile(remoteId)).bytes,
    );
    assert.equal(pushedBundle.saves[0]?.studio.day, 2);

    await openWorkspace(db2, null);
    const repo2 = new ProfileRepository(db2);
    await reconcileOnLogin(db2, transport);
    const profiles2 = await repo2.list();
    const cloud2 = profiles2.find((entry) => entry.kind === "cloud");
    assert.ok(cloud2);
    assert.equal(cloud2.cloudId, remoteId);
    assert.equal(cloud2.baseRevision, 2);
    assert.equal(cloud2.dirty, false);
    const ws2 = await openWorkspace(db2, cloud2.id);
    assert.equal(ws2.profile.id, cloud2.id);
    assert.equal(ws2.snapshot.studio.day, 2);

    await advance(db2, cloud2.id, ws2.snapshot.save.id);
    await renameSave(db2, cloud2.id, ws2.snapshot.save.id, "Remote edit");
    await repo2.markDirty(cloud2.id, fixedNow + 100);
    const engine2 = new SyncEngine(db2, transport, {
      now: () => fixedNow + 1000,
    });
    engines.push(engine2);
    const second = await engine2.syncProfile(cloud2.id);
    assert.equal(second.status, "synced");
    assert.equal(second.profile.baseRevision, 3);
    const remoteRow = await db2.studioSaves.get(ws2.snapshot.save.id);

    const pulled = await engine1.syncProfile(promoted.id);
    assert.equal(pulled.status, "synced");
    assert.equal(pulled.profile.baseRevision, 3);
    assert.equal(pulled.profile.dirty, false);
    assert.equal(pulled.profile.lastSyncedAt, fixedNow);
    assert.ok(remoteRow);
    const localRow = await db1.studioSaves.get(remoteRow.id);
    assert.ok(localRow);
    assert.equal(localRow.name, "Remote edit");
    assert.equal(localRow.studio.day, 3);
    const reopened = await openWorkspace(db1, promoted.id);
    assert.equal(reopened.snapshot.save.id, localRow.id);
    assert.equal(reopened.snapshot.studio.day, 3);
  } finally {
    for (const engine of engines) engine.dispose();
    await cleanup(db1);
    await cleanup(db2);
  }
});

test("conflict keeps both: server original and uploaded conflict copy", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db1 = await openDb("conflict-1");
  const db2 = await openDb("conflict-2");
  const engines: SyncEngine[] = [];
  try {
    const ws1 = await openWorkspace(db1, null);
    const repo1 = new ProfileRepository(db1);
    const promoted = await promoteProfileToCloud(
      db1,
      transport,
      ws1.profile.id,
    );
    const remoteId = promoted.cloudId as string;

    await openWorkspace(db2, null);
    const repo2 = new ProfileRepository(db2);
    await reconcileOnLogin(db2, transport);
    const cloud2 = (await repo2.list()).find((entry) => entry.kind === "cloud");
    assert.ok(cloud2);
    const ws2 = await openWorkspace(db2, cloud2.id);
    await advance(db2, cloud2.id, ws2.snapshot.save.id);
    await renameSave(db2, cloud2.id, ws2.snapshot.save.id, "Remote edit");
    await repo2.markDirty(cloud2.id);
    const engine2 = new SyncEngine(db2, transport, {
      now: () => Date.UTC(2026, 11, 25, 10, 0),
    });
    engines.push(engine2);
    assert.equal((await engine2.syncProfile(cloud2.id)).status, "synced");

    await renameSave(db1, promoted.id, ws1.snapshot.save.id, "Local edit");
    await advance(db1, promoted.id, ws1.snapshot.save.id, 2);
    await repo1.markDirty(promoted.id);
    const conflictTime = Date.UTC(2026, 11, 25, 13, 45);
    const engine1 = new SyncEngine(db1, transport, { now: () => conflictTime });
    engines.push(engine1);
    const outcome = await engine1.syncProfile(promoted.id);
    assert.equal(outcome.status, "conflict");
    assert.ok(outcome.conflictProfileId);
    assert.ok(outcome.conflictName);
    assert.match(outcome.conflictName, / \(conflict 2026-12-25 13:45\)$/);
    assert.ok(outcome.conflictName.startsWith("Player 1 "));
    assert.ok(outcome.conflictName.length <= 80);
    assert.equal(outcome.profile.id, promoted.id);
    assert.equal(outcome.profile.dirty, false);
    assert.equal(outcome.profile.baseRevision, 2);
    assert.ok(outcome.profile.conflictNotice?.includes(outcome.conflictName));
    assert.ok(outcome.message.includes(outcome.conflictName));

    const summaries = await transport.listProfiles();
    assert.equal(summaries.length, 2);
    const originalRemote = summaries.find((entry) => entry.id === remoteId);
    assert.ok(originalRemote);
    assert.equal(originalRemote.revision, 2);
    const originalBundle = decodeProfileBundle(
      (await transport.pullProfile(remoteId)).bytes,
    );
    assert.equal(originalBundle.saves[0]?.slot.name, "Remote edit");
    assert.equal(originalBundle.saves[0]?.studio.day, 2);
    const conflictRemote = summaries.find((entry) => entry.id !== remoteId);
    assert.ok(conflictRemote);
    assert.equal(conflictRemote.name, outcome.conflictName);
    assert.equal(conflictRemote.revision, 1);
    const conflictBundle = decodeProfileBundle(
      (await transport.pullProfile(conflictRemote.id)).bytes,
    );
    assert.equal(conflictBundle.saves[0]?.slot.name, "Local edit");
    assert.equal(conflictBundle.saves[0]?.studio.day, 3);

    const profiles = await repo1.list();
    const localConflict = profiles.find(
      (entry) => entry.id === outcome.conflictProfileId,
    );
    assert.ok(localConflict);
    assert.equal(localConflict.kind, "cloud");
    assert.equal(localConflict.cloudId, conflictRemote.id);
    assert.equal(localConflict.name, outcome.conflictName);
    assert.equal(localConflict.baseRevision, 1);
    assert.equal(localConflict.dirty, false);
    const originalWs = await openWorkspace(db1, promoted.id);
    assert.equal(originalWs.snapshot.studio.day, 2);
    const originalRow = await db1.studioSaves.get(originalWs.snapshot.save.id);
    assert.equal(originalRow?.name, "Remote edit");
    const conflictWs = await openWorkspace(
      db1,
      outcome.conflictProfileId as string,
    );
    assert.equal(conflictWs.snapshot.studio.day, 3);
    const conflictRow = await db1.studioSaves.get(conflictWs.snapshot.save.id);
    assert.equal(conflictRow?.name, "Local edit");
  } finally {
    for (const engine of engines) engine.dispose();
    await cleanup(db1);
    await cleanup(db2);
  }
});

test("offline leaves dirty and retries; 409 during push re-enters conflict copy", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db1 = await openDb("offline-1");
  const db2 = await openDb("offline-2");
  const engines: SyncEngine[] = [];
  try {
    const ws1 = await openWorkspace(db1, null);
    const repo1 = new ProfileRepository(db1);
    const promoted = await promoteProfileToCloud(
      db1,
      transport,
      ws1.profile.id,
    );
    const remoteId = promoted.cloudId as string;
    const fixedNow = Date.UTC(2026, 11, 25, 9, 30);
    const engine1 = new SyncEngine(db1, transport, { now: () => fixedNow });
    engines.push(engine1);

    await renameSave(db1, promoted.id, ws1.snapshot.save.id, "Offline edit");
    await repo1.markDirty(promoted.id);
    backend.offline = true;
    const offline = await engine1.syncProfile(promoted.id);
    assert.equal(offline.status, "offline");
    const stillDirty = await repo1.get(promoted.id);
    assert.equal(stillDirty?.dirty, true);
    assert.equal(stillDirty?.baseRevision, 1);
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 1);
    const localBundle = decodeProfileBundle(
      await new DataTransferRepository(db1).exportProfile(promoted.id),
    );
    assert.equal(localBundle.saves[0]?.slot.name, "Offline edit");

    backend.offline = false;
    const retried = await engine1.syncProfile(promoted.id);
    assert.equal(retried.status, "synced");
    assert.equal(retried.profile.dirty, false);
    assert.equal(retried.profile.baseRevision, 2);
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 2);

    await openWorkspace(db2, null);
    const repo2 = new ProfileRepository(db2);
    await reconcileOnLogin(db2, transport);
    const cloud2 = (await repo2.list()).find((entry) => entry.kind === "cloud");
    assert.ok(cloud2);
    const ws2 = await openWorkspace(db2, cloud2.id);
    await renameSave(db2, cloud2.id, ws2.snapshot.save.id, "Remote 3");
    await advance(db2, cloud2.id, ws2.snapshot.save.id);
    await repo2.markDirty(cloud2.id);
    const engine2 = new SyncEngine(db2, transport, {
      now: () => Date.UTC(2026, 11, 25, 11, 0),
    });
    engines.push(engine2);
    assert.equal((await engine2.syncProfile(cloud2.id)).status, "synced");
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 3);

    await renameSave(db1, promoted.id, ws1.snapshot.save.id, "Stale edit");
    await repo1.markDirty(promoted.id);
    const staleTransport = withStaleFirstList(transport, remoteId, 2);
    const raceEngine = new SyncEngine(db1, staleTransport, {
      now: () => Date.UTC(2026, 11, 25, 14, 5),
    });
    engines.push(raceEngine);
    const conflict = await raceEngine.syncProfile(promoted.id);
    assert.equal(conflict.status, "conflict");
    assert.match(
      conflict.conflictName ?? "",
      / \(conflict 2026-12-25 14:05\)$/,
    );
    const summaries = await transport.listProfiles();
    const original = summaries.find((entry) => entry.id === remoteId);
    assert.equal(original?.revision, 3);
    const originalBundle = decodeProfileBundle(
      (await transport.pullProfile(remoteId)).bytes,
    );
    assert.equal(originalBundle.saves[0]?.slot.name, "Remote 3");
    const conflictRemote = summaries.find((entry) => entry.id !== remoteId);
    assert.ok(conflictRemote);
    assert.equal(conflictRemote.name, conflict.conflictName);
    const conflictBundle = decodeProfileBundle(
      (await transport.pullProfile(conflictRemote.id)).bytes,
    );
    assert.equal(conflictBundle.saves[0]?.slot.name, "Stale edit");
  } finally {
    for (const engine of engines) engine.dispose();
    await cleanup(db1);
    await cleanup(db2);
  }
});

test("logout cache cleanup removes cloud data, keeps local profiles and reports dirty", async () => {
  const storage = withLocalStorage();
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db = await openDb("cache-clear");
  try {
    assert.equal(SYNC_DEBOUNCE_MS, 1500);
    assert.equal(SYNC_PERIOD_MS, 60000);
    const ws = await openWorkspace(db, null);
    const repo = new ProfileRepository(db);
    const promoted = await promoteProfileToCloud(db, transport, ws.profile.id);
    const localOne = await repo.create("Local one");
    const localTwo = await repo.create("Local two");
    const localWs = await switchWorkspace(db, localOne.id);
    const localSaveId = localWs.snapshot.save.id;
    const cloudTwo = await createFreshCloudProfile(db, transport, "Cloud two");
    assert.equal(cloudTwo.kind, "cloud");
    assert.equal(cloudTwo.baseRevision, 0);
    const cloudTwoWs = await switchWorkspace(db, cloudTwo.id);
    const cloudTwoSaveId = cloudTwoWs.snapshot.save.id;
    await repo.markDirty(cloudTwo.id);
    const dirty = await dirtyCloudProfiles(db);
    assert.deepEqual(
      dirty.map((entry) => entry.id),
      [cloudTwo.id],
    );
    assert.equal(promoted.dirty, false);
    assert.ok((await repo.get(localOne.id))?.kind === "local");
    const cloudOneSaveId = ws.snapshot.save.id;
    await db.artifacts.put({
      id: "art_cloud_two",
      profileId: cloudTwo.id,
    } as unknown as ArtifactRecord);
    await db.versions.put({
      id: "ver_cloud_two",
      profileId: cloudTwo.id,
    } as unknown as ArtifactVersionRecord);
    await db.artifacts.put({
      id: "art_local_one",
      profileId: localOne.id,
    } as unknown as ArtifactRecord);
    writeActiveProfileId(cloudTwo.id);

    await clearCloudCache(db, localTwo.id);
    const remaining = await repo.list();
    assert.deepEqual(
      remaining.map((entry) => entry.id).sort(),
      [localOne.id, localTwo.id].sort(),
    );
    assert.ok(remaining.every((entry) => entry.kind === "local"));
    assert.equal(await db.studioSaves.get(cloudOneSaveId), undefined);
    assert.equal(await db.studioSaves.get(cloudTwoSaveId), undefined);
    assert.ok(await db.studioSaves.get(localSaveId));
    assert.equal(await db.artifacts.get("art_cloud_two"), undefined);
    assert.equal(await db.versions.get("ver_cloud_two"), undefined);
    assert.ok(await db.artifacts.get("art_local_one"));
    assert.equal(readActiveProfileId(), localTwo.id);
    assert.equal(storage.map.size > 0, true);
    assert.deepEqual(await dirtyCloudProfiles(db), []);
  } finally {
    storage.restore();
    await cleanup(db);
  }
});

test("HTTP transport sends cookies/same-origin headers and maps 409 revision", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const script: Array<() => Response> = [];
  const jsonHeaders = { "Content-Type": "application/json" };
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    const next = script.shift();
    if (!next) throw Error("unexpected fetch");
    return next();
  }) as typeof fetch;
  const transport = createHttpTransport(fakeFetch);

  script.push(
    () =>
      new Response(
        JSON.stringify({
          error: { code: "unauthorized", message: "Not signed in." },
        }),
        { status: 401, headers: jsonHeaders },
      ),
  );
  assert.equal(await transport.me(), null);
  let call = calls.at(-1);
  assert.equal(call?.url, "/api/auth/me");
  assert.equal(call?.init.method, "GET");
  assert.equal(call?.init.credentials, "include");

  script.push(
    () =>
      new Response(JSON.stringify({ id: "usr_1", email: "a@example.com" }), {
        status: 200,
        headers: jsonHeaders,
      }),
  );
  assert.deepEqual(await transport.me(), {
    id: "usr_1",
    email: "a@example.com",
  });

  script.push(
    () =>
      new Response(JSON.stringify({ id: "usr_1", email: "a@example.com" }), {
        status: 201,
        headers: jsonHeaders,
      }),
  );
  await transport.signup("a@example.com", "long-enough-1");
  call = calls.at(-1);
  assert.equal(call?.url, "/api/auth/signup");
  assert.equal(call?.init.method, "POST");
  assert.equal(
    (call?.init.headers as Record<string, string>)?.["Content-Type"],
    "application/json",
  );
  assert.ok(String(call?.init.body).includes("long-enough-1"));

  const created: CloudProfileSummary = {
    id: "p1",
    name: "Desk",
    revision: 0,
    updatedAt: 123,
    byteSize: 0,
  };
  script.push(
    () =>
      new Response(JSON.stringify(created), {
        status: 201,
        headers: jsonHeaders,
      }),
  );
  assert.equal((await transport.createProfile("Desk")).id, "p1");
  call = calls.at(-1);
  assert.equal(call?.url, "/api/profiles");
  assert.equal(call?.init.method, "POST");
  assert.equal(
    (call?.init.headers as Record<string, string>)?.["Content-Type"],
    "application/json",
  );
  assert.deepEqual(JSON.parse(String(call?.init.body)), { name: "Desk" });

  script.push(
    () =>
      new Response(JSON.stringify({ profiles: [created] }), {
        status: 200,
        headers: jsonHeaders,
      }),
  );
  assert.equal((await transport.listProfiles())[0]?.id, "p1");
  call = calls.at(-1);
  assert.equal(call?.url, "/api/profiles");
  assert.equal(call?.init.method, "GET");

  script.push(
    () =>
      new Response(JSON.stringify({ ...created, name: "Desk 2" }), {
        status: 200,
        headers: jsonHeaders,
      }),
  );
  assert.equal((await transport.renameProfile("p1", "Desk 2")).name, "Desk 2");
  call = calls.at(-1);
  assert.equal(call?.url, "/api/profiles/p1");
  assert.equal(call?.init.method, "PATCH");
  assert.equal(
    (call?.init.headers as Record<string, string>)?.["Content-Type"],
    "application/json",
  );

  const remoteBytes = new Uint8Array([1, 2, 3, 4]);
  script.push(
    () =>
      new Response(remoteBytes, {
        status: 200,
        headers: {
          "Content-Type": "application/gzip",
          "X-Hardly-Revision": "3",
        },
      }),
  );
  const pulled = await transport.pullProfile("p1");
  assert.equal(pulled.revision, 3);
  assert.deepEqual(Array.from(pulled.bytes), [1, 2, 3, 4]);
  call = calls.at(-1);
  assert.equal(call?.url, "/api/profiles/p1/sync");
  assert.equal(call?.init.method, "GET");

  const putBytes = new Uint8Array([9, 8, 7]);
  script.push(
    () =>
      new Response(
        JSON.stringify({
          ...created,
          name: "Desk 2",
          revision: 4,
          byteSize: 3,
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-Hardly-Revision": "4",
          },
        },
      ),
  );
  const pushed = await transport.pushProfile("p1", 3, putBytes);
  assert.equal(pushed.revision, 4);
  call = calls.at(-1);
  assert.equal(call?.url, "/api/profiles/p1/sync");
  assert.equal(call?.init.method, "PUT");
  const putHeaders = call?.init.headers as Record<string, string>;
  assert.equal(putHeaders["Content-Type"], "application/gzip");
  assert.equal(putHeaders["X-Hardly-Base-Revision"], "3");
  assert.deepEqual(call?.init.body, putBytes);

  script.push(
    () =>
      new Response(
        JSON.stringify({
          error: {
            code: "revision_conflict",
            message: "Profile revision does not match the base revision.",
          },
          revision: 7,
        }),
        { status: 409, headers: jsonHeaders },
      ),
  );
  await assert.rejects(
    () => transport.pushProfile("p1", 3, putBytes),
    (error: unknown) => {
      assert.ok(error instanceof SyncError);
      assert.equal(error.code, "revision_conflict");
      assert.equal(error.status, 409);
      assert.equal(error.revision, 7);
      return true;
    },
  );

  script.push(() => new Response(null, { status: 204 }));
  await transport.deleteProfile("p1");
  call = calls.at(-1);
  assert.equal(call?.url, "/api/profiles/p1");
  assert.equal(call?.init.method, "DELETE");

  script.push(() => new Response(null, { status: 204 }));
  await transport.deleteAccount("long-enough-1");
  call = calls.at(-1);
  assert.equal(call?.url, "/api/account");
  assert.equal(call?.init.method, "DELETE");
  assert.equal(
    (call?.init.headers as Record<string, string>)?.["Content-Type"],
    "application/json",
  );
  assert.ok(String(call?.init.body).includes("long-enough-1"));

  script.push(() => new Response(null, { status: 204 }));
  await transport.logout();
  call = calls.at(-1);
  assert.equal(call?.url, "/api/auth/logout");
  assert.equal(call?.init.method, "POST");
  assert.equal(
    (call?.init.headers as Record<string, string>)?.["Content-Type"],
    "application/json",
  );

  assert.ok(calls.every((entry) => entry.init.credentials === "include"));
  assert.ok(calls.every((entry) => entry.url.startsWith("/api/")));

  const failing = createHttpTransport((async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch);
  await assert.rejects(
    () => failing.me(),
    (error: unknown) => {
      assert.ok(error instanceof SyncError);
      assert.equal(error.code, "offline");
      assert.equal(error.status, 0);
      assert.equal(error.revision, null);
      return true;
    },
  );
});

test("local-only profiles return saved_locally without touching the network", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db = await openDb("local-only");
  try {
    const workspace = await openWorkspace(db, null);
    const engine = new SyncEngine(db, transport, { now: () => 42 });
    try {
      const outcome = await engine.syncProfile(workspace.profile.id);
      assert.equal(outcome.status, "saved_locally");
      assert.equal(outcome.profile.id, workspace.profile.id);
      assert.equal(outcome.conflictProfileId, null);
      assert.equal(outcome.conflictName, null);
      assert.equal(backend.calls.length, 0);
    } finally {
      engine.dispose();
    }
  } finally {
    await cleanup(db);
  }
});

test("scheduled syncs coalesce and flush pushes the latest dirty state", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db = await openDb("schedule");
  try {
    const workspace = await openWorkspace(db, null);
    const repo = new ProfileRepository(db);
    const promoted = await promoteProfileToCloud(
      db,
      transport,
      workspace.profile.id,
    );
    await advance(db, promoted.id, workspace.snapshot.save.id);
    await repo.markDirty(promoted.id);
    const engine = new SyncEngine(db, transport, {
      debounceMs: 100000,
      now: () => 1_800_000_000_000,
    });
    try {
      backend.calls = [];
      engine.schedule(promoted.id);
      engine.schedule(promoted.id);
      await engine.flush();
      const after = await repo.get(promoted.id);
      assert.equal(after?.dirty, false);
      assert.equal(after?.baseRevision, 2);
      const pushes = backend.calls.filter(
        (name) => name === "pushProfile",
      ).length;
      assert.equal(pushes, 1);
    } finally {
      engine.dispose();
    }
  } finally {
    await cleanup(db);
  }
});

test("reconcileOnLogin leaves dirty cloud for sync, removes stale clean cloud and keeps local-only", async () => {
  const storage = withLocalStorage();
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db = await openDb("reconcile");
  try {
    const workspace = await openWorkspace(db, null);
    const localId = workspace.profile.id;
    const repo = new ProfileRepository(db);
    const kept = await createFreshCloudProfile(db, transport, "Cloud kept");
    const dirty = await createFreshCloudProfile(db, transport, "Cloud dirty");
    const stale = await createFreshCloudProfile(db, transport, "Cloud stale");
    const staleWs = await switchWorkspace(db, stale.id);
    const staleSaveId = staleWs.snapshot.save.id;
    await repo.setCloud(stale.id, {
      kind: "cloud",
      cloudId: stale.cloudId,
      baseRevision: 1,
      dirty: false,
    });
    await repo.markDirty(dirty.id);
    await transport.deleteProfile(stale.cloudId as string);
    writeActiveProfileId(stale.id);

    await reconcileOnLogin(db, transport);
    const profiles = await repo.list();
    const ids = new Set(profiles.map((entry) => entry.id));
    assert.equal(ids.has(localId), true);
    assert.equal(ids.has(kept.id), true);
    assert.equal(ids.has(dirty.id), true);
    assert.equal(ids.has(stale.id), false);
    assert.equal(await db.studioSaves.get(staleSaveId), undefined);
    const dirtyAfter = await repo.get(dirty.id);
    assert.equal(dirtyAfter?.dirty, true);
    assert.equal(dirtyAfter?.kind, "cloud");
    assert.equal((await repo.get(localId))?.kind, "local");
    assert.equal(readActiveProfileId(), localId);
  } finally {
    storage.restore();
    await cleanup(db);
  }
});

test("replaceProfileFromBundle rejects an invalid bundle without touching rows", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db = await openDb("replace-invalid");
  try {
    const workspace = await openWorkspace(db, null);
    const repo = new ProfileRepository(db);
    const promoted = await promoteProfileToCloud(
      db,
      transport,
      workspace.profile.id,
    );
    const before = await db.studioSaves.get(workspace.snapshot.save.id);
    assert.ok(before);
    const summary: CloudProfileSummary = {
      id: promoted.cloudId as string,
      name: "Broken",
      revision: 5,
      updatedAt: 999,
      byteSize: 3,
    };
    await assert.rejects(() =>
      replaceProfileFromBundle(
        db,
        promoted.id,
        summary,
        new Uint8Array([1, 2, 3]),
      ),
    );
    const after = await db.studioSaves.get(workspace.snapshot.save.id);
    assert.ok(after);
    assert.equal(after.id, before.id);
    assert.equal(after.studio.day, before.studio.day);
    assert.equal((await repo.get(promoted.id))?.name, workspace.profile.name);
  } finally {
    await cleanup(db);
  }
});

function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T | undefined) => void;
} {
  let resolve!: (value: T | undefined) => void;
  const promise = new Promise<T>((done) => {
    resolve = (value) => done(value as T);
  });
  return { promise, resolve };
}

test("local edit during an in-flight push stays dirty and queued follow-up uploads it", async () => {
  const backend = new FakeBackend();
  const base = new FakeTransport(backend);
  const db = await openDb("push-race");
  const engines: SyncEngine[] = [];
  let releaseSecond = () => {};
  const secondGate = deferred();
  const secondStarted = deferred();
  let followUpOutcome: SyncOutcome | null = null;
  const followUpDone = deferred<SyncOutcome>();
  try {
    const ws = await openWorkspace(db, null);
    const repo = new ProfileRepository(db);
    const saveId = ws.snapshot.save.id;
    const promoted = await promoteProfileToCloud(db, base, ws.profile.id);
    const remoteId = promoted.cloudId as string;
    await renameSave(db, promoted.id, saveId, "Before push");
    await repo.markDirty(promoted.id);

    let pushes = 0;
    const racing = Object.create(base) as SyncTransport;
    racing.pushProfile = async (id, baseRevision, bytes) => {
      pushes += 1;
      if (pushes === 1) {
        // The engine already exported `bytes`; mutate the local profile while
        // this upload is still unresolved.
        await renameSave(db, promoted.id, saveId, "Edited during push");
        const previous = await repo.get(promoted.id);
        await repo.markDirty(
          promoted.id,
          (previous?.updatedAt ?? 0) + 1_000_000,
        );
        return base.pushProfile(id, baseRevision, bytes);
      }
      if (pushes === 2) {
        secondStarted.resolve();
        await secondGate.promise;
        return base.pushProfile(id, baseRevision, bytes);
      }
      return base.pushProfile(id, baseRevision, bytes);
    };

    const engine = new SyncEngine(db, racing, {
      debounceMs: 100000,
      now: () => Date.UTC(2026, 11, 25, 15, 0),
      onOutcome: (outcome) => {
        if (followUpOutcome === null) {
          followUpOutcome = outcome;
          followUpDone.resolve(outcome);
        }
      },
    });
    engines.push(engine);

    const first = await engine.syncProfile(promoted.id);
    assert.equal(first.status, "saved_locally");
    assert.equal(first.profile.dirty, true);
    assert.equal(first.profile.baseRevision, 2);
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 2);
    const firstRemote = decodeProfileBundle(
      (await base.pullProfile(remoteId)).bytes,
    );
    assert.equal(firstRemote.saves[0]?.slot.name, "Before push");

    await secondStarted.promise;
    assert.equal(pushes, 2);
    const stillDirty = await repo.get(promoted.id);
    assert.equal(stillDirty?.dirty, true);
    assert.equal(stillDirty?.baseRevision, 2);
    assert.equal(
      (await db.studioSaves.get(saveId))?.name,
      "Edited during push",
    );

    releaseSecond = () => secondGate.resolve();
    releaseSecond();
    const second = await followUpDone.promise;
    assert.equal(second.status, "synced");
    const final = await repo.get(promoted.id);
    assert.equal(final?.dirty, false);
    assert.equal(final?.baseRevision, 3);
    const finalRemote = decodeProfileBundle(
      (await base.pullProfile(remoteId)).bytes,
    );
    assert.equal(finalRemote.saves[0]?.slot.name, "Edited during push");
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 3);
  } finally {
    releaseSecond();
    for (const engine of engines) engine.dispose();
    await cleanup(db);
  }
});

test("local edit during a clean pull is preserved, dirty and queued for conflict sync", async () => {
  const backend = new FakeBackend();
  const base = new FakeTransport(backend);
  const db1 = await openDb("pull-race-1");
  const db2 = await openDb("pull-race-2");
  const engines: SyncEngine[] = [];
  let releaseRemotePull = () => {};
  const followUpPullGate = deferred();
  const followUpPullStarted = deferred();
  const followUpDone = deferred<SyncOutcome>();
  try {
    const ws1 = await openWorkspace(db1, null);
    const repo1 = new ProfileRepository(db1);
    const save1 = ws1.snapshot.save.id;
    const promoted = await promoteProfileToCloud(db1, base, ws1.profile.id);
    const remoteId = promoted.cloudId as string;

    await openWorkspace(db2, null);
    const repo2 = new ProfileRepository(db2);
    await reconcileOnLogin(db2, base);
    const cloud2 = (await repo2.list()).find((entry) => entry.kind === "cloud");
    assert.ok(cloud2);
    const ws2 = await openWorkspace(db2, cloud2.id);
    await advance(db2, cloud2.id, ws2.snapshot.save.id);
    await renameSave(db2, cloud2.id, ws2.snapshot.save.id, "Remote edit");
    await repo2.markDirty(cloud2.id);
    const engine2 = new SyncEngine(db2, base, {
      now: () => Date.UTC(2026, 11, 25, 16, 0),
    });
    engines.push(engine2);
    assert.equal((await engine2.syncProfile(cloud2.id)).status, "synced");
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 2);

    let pulls = 0;
    const racing = Object.create(base) as SyncTransport;
    racing.pullProfile = async (id) => {
      pulls += 1;
      if (pulls === 1) {
        const pulled = await base.pullProfile(id);
        // Mutate while the clean pull is still in flight for the engine. The
        // save rename moves the profile timestamp before markDirty is called.
        await renameSave(db1, promoted.id, save1, "Edited during pull");
        return pulled;
      }
      if (pulls === 2) {
        followUpPullStarted.resolve();
        await followUpPullGate.promise;
      }
      return base.pullProfile(id);
    };

    let followUpSeen = false;
    const engine1 = new SyncEngine(db1, racing, {
      debounceMs: 100000,
      now: () => Date.UTC(2026, 11, 25, 17, 0),
      onOutcome: (outcome) => {
        if (!followUpSeen) {
          followUpSeen = true;
          followUpDone.resolve(outcome);
        }
      },
    });
    engines.push(engine1);

    const first = await engine1.syncProfile(promoted.id);
    assert.equal(first.status, "saved_locally");
    const afterFirst = await repo1.get(promoted.id);
    assert.equal(afterFirst?.dirty, true);
    assert.equal(afterFirst?.baseRevision, 1);
    const preserved = await db1.studioSaves.get(save1);
    assert.equal(preserved?.name, "Edited during pull");
    assert.equal(preserved?.studio.day, 1);

    await followUpPullStarted.promise;
    assert.equal(pulls, 2);
    const stillPreserved = await db1.studioSaves.get(save1);
    assert.equal(stillPreserved?.name, "Edited during pull");
    releaseRemotePull = () => followUpPullGate.resolve();
    releaseRemotePull();

    const followUp = await followUpDone.promise;
    assert.equal(followUp.status, "conflict");
    assert.ok(followUp.conflictProfileId);
    assert.ok(followUp.conflictName);
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 2);
    const originalBundle = decodeProfileBundle(
      (await base.pullProfile(remoteId)).bytes,
    );
    assert.equal(originalBundle.saves[0]?.slot.name, "Remote edit");
    assert.equal(originalBundle.saves[0]?.studio.day, 2);
    const conflictRemote = (await base.listProfiles()).find(
      (entry) => entry.id !== remoteId,
    );
    assert.ok(conflictRemote);
    assert.equal(conflictRemote.name, followUp.conflictName);
    const conflictBundle = decodeProfileBundle(
      (await base.pullProfile(conflictRemote.id)).bytes,
    );
    assert.equal(conflictBundle.saves[0]?.slot.name, "Edited during pull");
    const conflictWs = await openWorkspace(
      db1,
      followUp.conflictProfileId as string,
    );
    const conflictRow = await db1.studioSaves.get(conflictWs.snapshot.save.id);
    assert.equal(conflictRow?.name, "Edited during pull");
    assert.equal(conflictWs.snapshot.studio.day, 1);
    const originalWs = await openWorkspace(db1, promoted.id);
    const originalRow = await db1.studioSaves.get(originalWs.snapshot.save.id);
    assert.equal(originalRow?.name, "Remote edit");
    assert.equal(originalWs.snapshot.studio.day, 2);
    const settled = await engine1.syncProfile(promoted.id);
    assert.equal(settled.status, "synced");
  } finally {
    releaseRemotePull();
    for (const engine of engines) engine.dispose();
    await cleanup(db1);
    await cleanup(db2);
  }
});

test("schedule during an in-flight push queues a second push after it settles", async () => {
  const backend = new FakeBackend();
  const base = new FakeTransport(backend);
  const db = await openDb("schedule-inflight");
  const engines: SyncEngine[] = [];
  let releaseFirstPush = () => {};
  const firstPushGate = deferred();
  const firstPushStarted = deferred();
  const followUpDone = deferred<SyncOutcome>();
  try {
    const ws = await openWorkspace(db, null);
    const repo = new ProfileRepository(db);
    const saveId = ws.snapshot.save.id;
    const promoted = await promoteProfileToCloud(db, base, ws.profile.id);
    const remoteId = promoted.cloudId as string;
    await renameSave(db, promoted.id, saveId, "Edit A");
    await repo.markDirty(promoted.id);

    let pushes = 0;
    const raced = Object.create(base) as SyncTransport;
    raced.pushProfile = async (id, baseRevision, bytes) => {
      pushes += 1;
      if (pushes === 1) {
        firstPushStarted.resolve();
        await firstPushGate.promise;
      }
      return base.pushProfile(id, baseRevision, bytes);
    };

    let followUpSeen = false;
    const engine = new SyncEngine(db, raced, {
      debounceMs: 100000,
      now: () => Date.UTC(2026, 11, 25, 18, 0),
      onOutcome: (outcome) => {
        if (!followUpSeen) {
          followUpSeen = true;
          followUpDone.resolve(outcome);
        }
      },
    });
    engines.push(engine);

    const firstPromise = engine.syncProfile(promoted.id);
    await firstPushStarted.promise;
    await renameSave(db, promoted.id, saveId, "Edit B");
    const previous = await repo.get(promoted.id);
    await repo.markDirty(promoted.id, (previous?.updatedAt ?? 0) + 1_000_000);
    engine.schedule(promoted.id);

    releaseFirstPush = () => firstPushGate.resolve();
    releaseFirstPush();
    const first = await firstPromise;
    assert.equal(first.status, "saved_locally");
    assert.equal(first.profile.dirty, true);

    const second = await followUpDone.promise;
    assert.equal(second.status, "synced");
    assert.equal(pushes, 2);
    const final = await repo.get(promoted.id);
    assert.equal(final?.dirty, false);
    assert.equal(final?.baseRevision, 3);
    const finalRemote = decodeProfileBundle(
      (await base.pullProfile(remoteId)).bytes,
    );
    assert.equal(finalRemote.saves[0]?.slot.name, "Edit B");
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 3);
  } finally {
    releaseFirstPush();
    for (const engine of engines) engine.dispose();
    await cleanup(db);
  }
});

test("conflict upload failure keeps original dirty and deletes the created remote copy", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db1 = await openDb("conflict-upload-fail-1");
  const db2 = await openDb("conflict-upload-fail-2");
  const engines: SyncEngine[] = [];
  try {
    const ws1 = await openWorkspace(db1, null);
    const repo1 = new ProfileRepository(db1);
    const promoted = await promoteProfileToCloud(
      db1,
      transport,
      ws1.profile.id,
    );
    const remoteId = promoted.cloudId as string;

    await openWorkspace(db2, null);
    const repo2 = new ProfileRepository(db2);
    await reconcileOnLogin(db2, transport);
    const cloud2 = (await repo2.list()).find((entry) => entry.kind === "cloud");
    assert.ok(cloud2);
    const ws2 = await openWorkspace(db2, cloud2.id);
    await advance(db2, cloud2.id, ws2.snapshot.save.id);
    await renameSave(db2, cloud2.id, ws2.snapshot.save.id, "Remote edit");
    await repo2.markDirty(cloud2.id);
    const engine2 = new SyncEngine(db2, transport, {
      now: () => Date.UTC(2026, 11, 25, 10, 0),
    });
    engines.push(engine2);
    assert.equal((await engine2.syncProfile(cloud2.id)).status, "synced");
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 2);

    await renameSave(db1, promoted.id, ws1.snapshot.save.id, "Local edit");
    await repo1.markDirty(promoted.id);

    let createdId: string | null = null;
    let deletedId: string | null = null;
    const failing = Object.create(transport) as SyncTransport;
    failing.pushProfile = async (id, baseRevision, bytes) => {
      if (id !== remoteId) {
        createdId = id;
        throw new SyncError("offline", 0);
      }
      return transport.pushProfile(id, baseRevision, bytes);
    };
    failing.deleteProfile = async (id) => {
      deletedId = id;
      await transport.deleteProfile(id);
    };
    const engine1 = new SyncEngine(db1, failing, {
      now: () => Date.UTC(2026, 11, 25, 14, 5),
    });
    engines.push(engine1);

    const outcome = await engine1.syncProfile(promoted.id);
    assert.equal(outcome.status, "offline");
    assert.equal(outcome.profile.dirty, true);
    assert.ok(createdId);
    assert.equal(deletedId, createdId);
    assert.equal(backend.profiles.size, 1);
    assert.ok(backend.profiles.has(remoteId));
    const after = await repo1.get(promoted.id);
    assert.equal(after?.dirty, true);
    assert.equal(after?.baseRevision, 1);
    const profiles = await repo1.list();
    assert.equal(profiles.filter((entry) => entry.kind === "cloud").length, 1);
    const localBundle = decodeProfileBundle(
      await new DataTransferRepository(db1).exportProfile(promoted.id),
    );
    assert.equal(localBundle.saves[0]?.slot.name, "Local edit");
  } finally {
    for (const engine of engines) engine.dispose();
    await cleanup(db1);
    await cleanup(db2);
  }
});

test("mutation between pulled replace and metadata commit keeps dirty and remote base revision", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db1 = await openDb("pull-metadata-race-1");
  const db2 = await openDb("pull-metadata-race-2");
  const engines: SyncEngine[] = [];
  try {
    const ws1 = await openWorkspace(db1, null);
    const promoted = await promoteProfileToCloud(
      db1,
      transport,
      ws1.profile.id,
    );
    const remoteId = promoted.cloudId as string;

    await openWorkspace(db2, null);
    const repo2 = new ProfileRepository(db2);
    await reconcileOnLogin(db2, transport);
    const cloud2 = (await repo2.list()).find((entry) => entry.kind === "cloud");
    assert.ok(cloud2);
    const ws2 = await openWorkspace(db2, cloud2.id);
    await advance(db2, cloud2.id, ws2.snapshot.save.id);
    await renameSave(db2, cloud2.id, ws2.snapshot.save.id, "Remote edit");
    await repo2.markDirty(cloud2.id);
    const engine2 = new SyncEngine(db2, transport, {
      now: () => Date.UTC(2026, 11, 25, 10, 0),
    });
    engines.push(engine2);
    assert.equal((await engine2.syncProfile(cloud2.id)).status, "synced");

    const originalPut = db1.profiles.put.bind(db1.profiles);
    let injected = false;
    db1.profiles.put = (async (
      value: Parameters<typeof originalPut>[0],
      key?: Parameters<typeof originalPut>[1],
    ) => {
      const result = await originalPut(value, key);
      if (
        !injected &&
        typeof value === "object" &&
        value !== null &&
        "id" in value &&
        value.id === promoted.id &&
        "baseRevision" in value &&
        value.baseRevision === 2 &&
        "dirty" in value &&
        value.dirty === false
      ) {
        injected = true;
        await originalPut({
          ...value,
          dirty: true,
          updatedAt: (value.updatedAt as number) + 1,
        });
      }
      return result;
    }) as typeof db1.profiles.put;

    const engine1 = new SyncEngine(db1, transport, {
      now: () => Date.UTC(2026, 11, 25, 12, 0),
      debounceMs: 100000,
    });
    engines.push(engine1);
    const outcome = await engine1.syncProfile(promoted.id);
    engine1.dispose();
    assert.equal(injected, true);
    assert.equal(outcome.status, "saved_locally");
    assert.equal(outcome.profile.dirty, true);
    assert.equal(outcome.profile.baseRevision, 2);
    const after = await new ProfileRepository(db1).get(promoted.id);
    assert.equal(after?.dirty, true);
    assert.equal(after?.baseRevision, 2);
  } finally {
    for (const engine of engines) engine.dispose();
    await cleanup(db1);
    await cleanup(db2);
  }
});

test("reconcileOnLogin preserves a local edit made while its remote pull is in flight", async () => {
  const backend = new FakeBackend();
  const base = new FakeTransport(backend);
  const db1 = await openDb("reconcile-pull-race-1");
  const db2 = await openDb("reconcile-pull-race-2");
  const engines: SyncEngine[] = [];
  try {
    const ws1 = await openWorkspace(db1, null);
    const repo1 = new ProfileRepository(db1);
    const promoted = await promoteProfileToCloud(db1, base, ws1.profile.id);
    const remoteId = promoted.cloudId as string;

    await openWorkspace(db2, null);
    const repo2 = new ProfileRepository(db2);
    await reconcileOnLogin(db2, base);
    const cloud2 = (await repo2.list()).find((entry) => entry.kind === "cloud");
    assert.ok(cloud2);
    const ws2 = await openWorkspace(db2, cloud2.id);
    await advance(db2, cloud2.id, ws2.snapshot.save.id);
    await renameSave(db2, cloud2.id, ws2.snapshot.save.id, "Remote edit");
    await repo2.markDirty(cloud2.id);
    const engine2 = new SyncEngine(db2, base, {
      now: () => Date.UTC(2026, 11, 25, 10, 0),
    });
    engines.push(engine2);
    assert.equal((await engine2.syncProfile(cloud2.id)).status, "synced");
    assert.equal(backend.profiles.get(remoteId)?.summary.revision, 2);

    let mutated = false;
    const racing = Object.create(base) as SyncTransport;
    racing.pullProfile = async (id) => {
      const pulled = await base.pullProfile(id);
      if (!mutated) {
        mutated = true;
        await renameSave(db1, promoted.id, ws1.snapshot.save.id, "Local race");
      }
      return pulled;
    };
    await reconcileOnLogin(db1, racing);
    assert.equal(mutated, true);
    const after = await repo1.get(promoted.id);
    assert.equal(after?.dirty, true);
    assert.equal(after?.baseRevision, 1);
    const row = await db1.studioSaves.get(ws1.snapshot.save.id);
    assert.equal(row?.name, "Local race");
    const profiles = await repo1.list();
    assert.equal(profiles.filter((entry) => entry.kind === "cloud").length, 1);
  } finally {
    for (const engine of engines) engine.dispose();
    await cleanup(db1);
    await cleanup(db2);
  }
});

test("reconcileOnLogin isolates a failed pull without orphan rows and keeps reconciling", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const source = await openDb("reconcile-isolate-source");
  const target = await openDb("reconcile-isolate-target");
  const engines: SyncEngine[] = [];
  try {
    const sourceWs = await openWorkspace(source, null);
    const sourceRepo = new ProfileRepository(source);
    const first = await promoteProfileToCloud(
      source,
      transport,
      sourceWs.profile.id,
    );
    const secondLocal = await sourceRepo.create("Second cloud");
    const secondWs = await switchWorkspace(source, secondLocal.id);
    const second = await promoteProfileToCloud(
      source,
      transport,
      secondLocal.id,
    );
    assert.equal(
      backend.profiles.get(first.cloudId as string)?.summary.revision,
      1,
    );
    assert.equal(
      backend.profiles.get(second.cloudId as string)?.summary.revision,
      1,
    );
    assert.ok(secondWs.snapshot.save.id);

    const remotes = await transport.listProfiles();
    assert.equal(remotes.length, 2);
    const failingId = remotes[0]!.id;
    const healthyId = remotes[1]!.id;
    const failing = Object.create(transport) as SyncTransport;
    failing.pullProfile = async (id) => {
      if (id === failingId) throw new SyncError("offline", 0);
      return transport.pullProfile(id);
    };

    await reconcileOnLogin(target, failing);
    const targetRepo = new ProfileRepository(target);
    const profiles = await targetRepo.list();
    const clouds = profiles.filter((entry) => entry.kind === "cloud");
    assert.equal(clouds.length, 1);
    assert.equal(clouds[0]?.cloudId, healthyId);
    assert.equal(
      profiles.some((entry) => entry.cloudId === failingId),
      false,
    );
    const healthyWs = await openWorkspace(target, clouds[0]!.id);
    assert.equal(healthyWs.snapshot.studio.day, 1);
    assert.equal(await db1CloudIdRows(target, failingId), 0);
  } finally {
    for (const engine of engines) engine.dispose();
    await cleanup(source);
    await cleanup(target);
  }
});

async function db1CloudIdRows(
  db: HardlyDatabase,
  cloudId: string,
): Promise<number> {
  return (await db.profiles.toArray()).filter((row) => row.cloudId === cloudId)
    .length;
}

test("reconcileOnLogin applies a remote rename to an existing clean profile", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db1 = await openDb("reconcile-rename-1");
  const db2 = await openDb("reconcile-rename-2");
  try {
    const ws1 = await openWorkspace(db1, null);
    const promoted = await promoteProfileToCloud(
      db1,
      transport,
      ws1.profile.id,
    );
    const remoteId = promoted.cloudId as string;
    await openWorkspace(db2, null);
    const repo2 = new ProfileRepository(db2);
    await reconcileOnLogin(db2, transport);
    const cloud2 = (await repo2.list()).find((entry) => entry.kind === "cloud");
    assert.ok(cloud2);
    assert.equal(cloud2.name, promoted.name);

    await transport.renameProfile(remoteId, "Renamed cloud");
    await reconcileOnLogin(db2, transport);
    const after = await repo2.get(cloud2.id);
    assert.equal(after?.name, "Renamed cloud");
    assert.equal(after?.dirty, false);
    assert.equal(after?.baseRevision, 1);
    const ws2 = await openWorkspace(db2, cloud2.id);
    assert.equal(ws2.snapshot.studio.day, 1);
  } finally {
    await cleanup(db1);
    await cleanup(db2);
  }
});

test("HTTP transport maps body-read failures to offline and treats any 401 me as signed out", async () => {
  const jsonHeaders = { "Content-Type": "application/json" };
  const failingBody = (headers: HeadersInit = {}) =>
    ({
      ok: true,
      status: 200,
      headers: new Headers(headers),
      json: async () => {
        throw new TypeError("body stream failed");
      },
      arrayBuffer: async () => {
        throw new TypeError("body stream failed");
      },
    }) as unknown as Response;
  const transport = createHttpTransport((async () =>
    failingBody({
      "Content-Type": "application/octet-stream",
      "X-Hardly-Revision": "2",
    })) as unknown as typeof fetch);
  const expectOffline = async (work: () => Promise<unknown>) => {
    await assert.rejects(work, (error: unknown) => {
      assert.ok(error instanceof SyncError);
      assert.equal(error.code, "offline");
      assert.equal(error.status, 0);
      assert.equal(error.revision, null);
      return true;
    });
  };
  await expectOffline(() => transport.me());
  await expectOffline(() => transport.listProfiles());
  await expectOffline(() => transport.createProfile("Desk"));
  await expectOffline(() => transport.pullProfile("p1"));
  await expectOffline(() =>
    transport.pushProfile("p1", 0, new Uint8Array([1, 2])),
  );

  const unauthorized = createHttpTransport(
    (async () =>
      new Response(
        JSON.stringify({
          error: { code: "session_expired", message: "Session expired." },
        }),
        { status: 401, headers: jsonHeaders },
      )) as unknown as typeof fetch,
  );
  assert.equal(await unauthorized.me(), null);
});

test("scheduled sync failure emits an offline outcome and clears syncing", async () => {
  const backend = new FakeBackend();
  const base = new FakeTransport(backend);
  const db = await openDb("scheduled-failure");
  const engines: SyncEngine[] = [];
  try {
    const ws = await openWorkspace(db, null);
    const promoted = await promoteProfileToCloud(db, base, ws.profile.id);
    const broken = Object.create(base) as SyncTransport;
    broken.listProfiles = async () => {
      throw Error("unexpected transport failure");
    };
    const events: string[] = [];
    const outcome = deferred<SyncOutcome>();
    const engine = new SyncEngine(db, broken, {
      debounceMs: 100000,
      onSyncing: () => events.push("syncing"),
      onOutcome: (value) => {
        events.push(`outcome:${value.status}`);
        outcome.resolve(value);
      },
    });
    engines.push(engine);
    engine.schedule(promoted.id, 0);
    await engine.flush();
    const result = await outcome.promise;
    assert.equal(result.status, "offline");
    assert.equal(result.profile.id, promoted.id);
    assert.deepEqual(events, ["syncing", "outcome:offline"]);
  } finally {
    for (const engine of engines) engine.dispose();
    await cleanup(db);
  }
});

test("scheduled follow-up waits for the previous outcome handler to finish", async () => {
  const backend = new FakeBackend();
  const transport = new FakeTransport(backend);
  const db = await openDb("scheduled-outcome-order");
  const engines: SyncEngine[] = [];
  let releaseOutcome = () => {};
  const outcomeGate = deferred();
  const firstOutcomeStarted = deferred();
  const secondOutcome = deferred<SyncOutcome>();
  try {
    const ws = await openWorkspace(db, null);
    const promoted = await promoteProfileToCloud(db, transport, ws.profile.id);
    const events: string[] = [];
    let outcomes = 0;
    let engine!: SyncEngine;
    engine = new SyncEngine(db, transport, {
      debounceMs: 100000,
      onSyncing: () => events.push("syncing"),
      onOutcome: async (value) => {
        outcomes += 1;
        const current = outcomes;
        events.push(`outcome-start:${current}`);
        if (current === 1) {
          firstOutcomeStarted.resolve();
          engine.schedule(promoted.id, 0);
          await outcomeGate.promise;
        } else {
          secondOutcome.resolve(value);
        }
        events.push(`outcome-end:${current}`);
      },
    });
    engines.push(engine);
    engine.schedule(promoted.id, 0);
    await firstOutcomeStarted.promise;
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(events, ["syncing", "outcome-start:1"]);

    releaseOutcome = () => outcomeGate.resolve();
    releaseOutcome();
    const second = await secondOutcome.promise;
    assert.equal(second.status, "synced");
    assert.equal(second.profile.id, promoted.id);
    await engine.flush();
    assert.deepEqual(events, [
      "syncing",
      "outcome-start:1",
      "outcome-end:1",
      "syncing",
      "outcome-start:2",
      "outcome-end:2",
    ]);
  } finally {
    releaseOutcome();
    for (const engine of engines) engine.dispose();
    await cleanup(db);
  }
});

test("stored long profile and save names are clamped on fresh create, promote and sync push", async () => {
  const backend = new FakeBackend();
  const base = new FakeTransport(backend);
  const db = await openDb("long-names-sync");
  const engines: SyncEngine[] = [];
  try {
    const createdNames: string[] = [];
    const pushed: Uint8Array[] = [];
    const side = Object.create(base) as SyncTransport;
    side.createProfile = async (name) => {
      createdNames.push(name);
      return base.createProfile(name);
    };
    side.pushProfile = async (id, revision, bytes) => {
      pushed.push(bytes.slice());
      return base.pushProfile(id, revision, bytes);
    };
    const workspaces = await openWorkspace(db, null);
    const fresh = await createFreshCloudProfile(db, side, "y".repeat(100));
    assert.equal(fresh.name.length, 80);
    assert.deepEqual(createdNames, ["y".repeat(80)]);

    const repo = new ProfileRepository(db);
    const localRow = await db.profiles.get(workspaces.profile.id);
    assert.ok(localRow);
    await db.profiles.put({ ...localRow, name: "P".repeat(100) });
    const saveRow = await db.studioSaves.get(workspaces.snapshot.save.id);
    assert.ok(saveRow);
    await db.studioSaves.put({ ...saveRow, name: "S".repeat(100) });
    pushed.length = 0;
    const promoted = await promoteProfileToCloud(
      db,
      side,
      workspaces.profile.id,
    );
    assert.deepEqual(createdNames, ["y".repeat(80), "P".repeat(80)]);
    const promotedBundle = decodeProfileBundle(pushed[0]!);
    assert.equal(promotedBundle.name, "P".repeat(80));
    assert.equal(promotedBundle.saves[0]?.slot.name, "S".repeat(80));

    const freshWs = await switchWorkspace(db, fresh.id);
    const freshSave = await db.studioSaves.get(freshWs.snapshot.save.id);
    assert.ok(freshSave);
    await db.studioSaves.put({ ...freshSave, name: "N".repeat(100) });
    const freshProfile = await db.profiles.get(fresh.id);
    assert.ok(freshProfile);
    await db.profiles.put({
      ...freshProfile,
      name: "M".repeat(100),
      dirty: true,
    });
    pushed.length = 0;
    const engine = new SyncEngine(db, side);
    engines.push(engine);
    const outcome = await engine.syncProfile(fresh.id);
    assert.equal(outcome.status, "synced");
    assert.equal(pushed.length, 1);
    const syncedBundle = decodeProfileBundle(pushed[0]!);
    assert.equal(syncedBundle.name, "M".repeat(80));
    assert.equal(syncedBundle.saves[0]?.slot.name, "N".repeat(80));
    assert.equal(promoted.name, "P".repeat(100));
  } finally {
    for (const engine of engines) engine.dispose();
    await cleanup(db);
  }
});
