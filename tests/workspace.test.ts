import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  DEFAULT_PROFILE_ID,
  DEFAULT_SAVE_NAME,
  HardlyDatabase,
  PortfolioRepository,
  ProfileRepository,
  StudioRepository,
} from "../packages/persistence/src/index.ts";
import {
  ACTIVE_PROFILE_KEY,
  readActiveProfileId,
  writeActiveProfileId,
} from "../apps/game/src/lib/profiles.ts";
import {
  formatBytes,
  openProfileSaves,
  openWorkspace,
  removeSave,
  renameSave,
  switchWorkspace,
} from "../apps/game/src/lib/workspace.ts";

const offers = studioOffers();

let dbCounter = 0;
function uniqueName(label: string): string {
  return `hd-ws-${label}-${process.pid}-${Date.now()}-${++dbCounter}`;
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

test("openWorkspace creates default profile/save once and reopens its active save", async () => {
  const db = await openDb("default");
  try {
    const first = await openWorkspace(db, null);
    assert.equal(first.profile.id, DEFAULT_PROFILE_ID);
    assert.equal(first.profile.name, "Player 1");
    assert.equal(first.snapshot.save.id, "save_main");
    assert.equal(first.profiles.length, 1);
    assert.equal(first.profile.activeSaveId, "save_main");
    const stored = await db.studioSaves.get("save_main");
    assert.ok(stored);
    assert.equal(stored?.name, DEFAULT_SAVE_NAME);
    assert.equal(stored?.profileId, first.profile.id);
    assert.ok(first.studioRepo instanceof StudioRepository);
    assert.ok(first.portfolio instanceof PortfolioRepository);

    await first.studioRepo.applyAction(
      "save_main",
      { type: "advance_day" },
      offers,
    );
    const reopened = await openWorkspace(db, first.profile.id);
    assert.equal(reopened.snapshot.save.id, "save_main");
    assert.equal(reopened.snapshot.studio.day, 2);
    assert.equal(await db.studioSaves.count(), 1);
    assert.equal(await db.profiles.count(), 1);
  } finally {
    await cleanup(db);
  }
});

test("openWorkspace loads an existing save_main instead of replacing it", async () => {
  const db = await openDb("existing-main");
  try {
    const repo = new StudioRepository(db);
    await repo.createSave({ id: "save_main", seed: 7 });
    await repo.applyAction("save_main", { type: "advance_day" }, offers);
    await repo.applyAction("save_main", { type: "advance_day" }, offers);

    const workspace = await openWorkspace(db, null);
    assert.equal(workspace.profile.name, "Player 1");
    assert.equal(workspace.snapshot.save.id, "save_main");
    assert.equal(workspace.snapshot.save.seed, 7);
    assert.equal(workspace.snapshot.studio.day, 3);
    assert.equal(await db.studioSaves.count(), 1);
    assert.equal(await db.profiles.count(), 1);
  } finally {
    await cleanup(db);
  }
});

test("profiles reopen their own active saves", async () => {
  const db = await openDb("profiles");
  try {
    const profiles = new ProfileRepository(db);
    const p1 = await profiles.ensureDefault();
    const p1Repo = new StudioRepository(db, p1.id);
    await p1Repo.createSave({ id: "save_one", seed: 1 });
    await p1Repo.createSave({ id: "save_extra", seed: 2 });
    await profiles.setActiveSave(p1.id, "save_one");

    const p2 = await profiles.create("Player 2");
    const p2Repo = new StudioRepository(db, p2.id);
    await p2Repo.createSave({ id: "save_two", seed: 3 });
    await profiles.setActiveSave(p2.id, "save_two");

    const first = await switchWorkspace(db, p1.id);
    assert.equal(first.profile.id, p1.id);
    assert.equal(first.snapshot.save.id, "save_one");
    assert.equal(first.snapshot.studio.seed, 1);
    assert.deepEqual(
      (await first.studioRepo.listSaves()).map((save) => save.save.id),
      ["save_one", "save_extra"],
    );
    await first.studioRepo.applyAction(
      "save_one",
      { type: "advance_day" },
      offers,
    );

    const second = await switchWorkspace(db, p2.id);
    assert.equal(second.profile.id, p2.id);
    assert.equal(second.snapshot.save.id, "save_two");
    assert.equal(second.snapshot.studio.seed, 3);
    assert.deepEqual(
      (await second.portfolio.listArtifacts()).map((item) => item.id),
      [],
    );
    assert.equal(second.snapshot.studio.day, 1);

    const reopened = await switchWorkspace(db, p1.id);
    assert.equal(reopened.snapshot.save.id, "save_one");
    assert.equal(reopened.snapshot.studio.day, 2);

    const summaries = await openProfileSaves(db, p1.id);
    assert.deepEqual(
      summaries.map((summary) => [summary.id, summary.active]),
      [
        ["save_extra", false],
        ["save_one", true],
      ],
    );
  } finally {
    await cleanup(db);
  }
});

test("openWorkspace falls back to first profile for missing preferred id", async () => {
  const db = await openDb("preferred");
  try {
    const profiles = new ProfileRepository(db);
    const first = await profiles.ensureDefault();
    await profiles.create("Second");
    const workspace = await openWorkspace(db, "prf_does_not_exist");
    assert.equal(workspace.profile.id, first.id);
    assert.equal(workspace.profiles.length, 2);
    assert.equal(workspace.snapshot.save.id, "save_main");
  } finally {
    await cleanup(db);
  }
});

test("openWorkspace uses the latest save when no active save is set", async () => {
  const db = await openDb("latest");
  try {
    const profiles = new ProfileRepository(db);
    const profile = await profiles.ensureDefault();
    const repo = new StudioRepository(db, profile.id);
    await repo.createSave({ id: "save_main", seed: 42 });
    const second = await repo.createSave({ id: "save_2", seed: 43 });
    await repo.applyAction("save_2", { type: "advance_day" }, offers);

    const workspace = await openWorkspace(db, profile.id);
    assert.equal(workspace.snapshot.save.id, "save_2");
    assert.equal(workspace.snapshot.studio.day, 2);
    assert.equal(workspace.profile.activeSaveId, "save_2");
    assert.equal(second.save.id, "save_2");
  } finally {
    await cleanup(db);
  }
});

test("openWorkspace picks a free save_<n> when save_main is globally occupied", async () => {
  const db = await openDb("free-id");
  try {
    const profiles = new ProfileRepository(db);
    const p1 = await profiles.ensureDefault();
    const p2 = await profiles.create("Player 2");
    const p1Repo = new StudioRepository(db, p1.id);
    await p1Repo.createSave({ id: "save_main", seed: 1 });
    await profiles.setActiveSave(p1.id, "save_main");

    const workspace = await switchWorkspace(db, p2.id);
    assert.match(workspace.snapshot.save.id, /^save_\d+$/);
    assert.notEqual(workspace.snapshot.save.id, "save_main");
    assert.equal(
      (await db.studioSaves.get(workspace.snapshot.save.id))?.profileId,
      p2.id,
    );
    assert.equal(workspace.profile.activeSaveId, workspace.snapshot.save.id);
  } finally {
    await cleanup(db);
  }
});

test("switchWorkspace throws for an unknown profile", async () => {
  const db = await openDb("unknown");
  try {
    await new ProfileRepository(db).ensureDefault();
    await assert.rejects(
      () => switchWorkspace(db, "prf_missing"),
      /not found|unknown/i,
    );
  } finally {
    await cleanup(db);
  }
});

test("renameSave and removeSave stay inside the profile transactionally", async () => {
  const db = await openDb("save-edit");
  try {
    const profiles = new ProfileRepository(db);
    const p1 = await profiles.ensureDefault();
    const p2 = await profiles.create("Player 2");
    const workspace = await openWorkspace(db, p1.id);
    const p2Workspace = await switchWorkspace(db, p2.id);
    assert.equal(workspace.snapshot.save.id, "save_main");
    assert.notEqual(p2Workspace.snapshot.save.id, "save_main");

    await renameSave(db, p1.id, "save_main", "  Renamed save  ");
    assert.equal((await db.studioSaves.get("save_main"))?.name, "Renamed save");
    await assert.rejects(() => renameSave(db, p1.id, "save_main", "   "));
    await assert.rejects(() => renameSave(db, p2.id, "save_main", "Nope"));
    assert.equal((await db.studioSaves.get("save_main"))?.name, "Renamed save");

    await removeSave(db, p1.id, "save_main");
    assert.equal(await db.studioSaves.get("save_main"), undefined);
    assert.equal((await profiles.get(p1.id))?.activeSaveId, null);
    assert.ok(await db.studioSaves.get(p2Workspace.snapshot.save.id));
    await assert.rejects(() => removeSave(db, p2.id, "save_main"));
  } finally {
    await cleanup(db);
  }
});

test("active profile id helpers read, write and tolerate storage failures", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    const map = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => map.set(key, value),
        removeItem: (key: string) => map.delete(key),
      },
    });
    assert.equal(ACTIVE_PROFILE_KEY, "hardlydeveloping.profile.active");
    assert.equal(readActiveProfileId(), null);
    writeActiveProfileId("prf_abc");
    assert.equal(map.get(ACTIVE_PROFILE_KEY), "prf_abc");
    assert.equal(readActiveProfileId(), "prf_abc");
    writeActiveProfileId(null);
    assert.equal(readActiveProfileId(), null);

    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: () => {
          throw Error("blocked");
        },
        setItem: () => {
          throw Error("quota");
        },
        removeItem: () => {
          throw Error("blocked");
        },
      },
    });
    assert.equal(readActiveProfileId(), null);
    assert.doesNotThrow(() => writeActiveProfileId("prf_abc"));
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("formatBytes renders exported sizes compactly", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(256), "256 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(2 * 1024 * 1024), "2 MB");
  assert.equal(formatBytes(5.25 * 1024 * 1024 * 1024), "5.3 GB");
});

test("save rename and removal cap names and dirty cloud profiles inside their transaction", async () => {
  const db = await openDb("save-dirty");
  try {
    const profiles = new ProfileRepository(db);
    const local = await profiles.ensureDefault();
    const localWs = await switchWorkspace(db, local.id);
    await renameSave(db, local.id, localWs.snapshot.save.id, "Local save");
    assert.equal((await profiles.get(local.id))?.dirty, false);
    await assert.rejects(
      () => renameSave(db, local.id, localWs.snapshot.save.id, "x".repeat(81)),
      /80 characters or fewer/,
    );

    const cloud = await profiles.create("Cloud", {
      kind: "cloud",
      cloudId: "cloud_workspace",
    });
    const cloudWs = await switchWorkspace(db, cloud.id);
    const clean = await profiles.setCloud(cloud.id, {
      kind: "cloud",
      cloudId: "cloud_workspace",
      baseRevision: 2,
      dirty: false,
    });
    assert.equal(clean.dirty, false);
    await renameSave(db, cloud.id, cloudWs.snapshot.save.id, "Cloud save");
    const afterRename = await profiles.get(cloud.id);
    assert.equal(afterRename?.dirty, true);
    assert.ok((afterRename?.updatedAt ?? 0) > clean.updatedAt);
    assert.equal(
      (await db.studioSaves.get(cloudWs.snapshot.save.id))?.name,
      "Cloud save",
    );
    await assert.rejects(
      () => renameSave(db, cloud.id, cloudWs.snapshot.save.id, "y".repeat(81)),
      /80 characters or fewer/,
    );

    const cleaned = await profiles.setCloud(cloud.id, {
      kind: "cloud",
      cloudId: "cloud_workspace",
      baseRevision: 2,
      dirty: false,
    });
    await removeSave(db, cloud.id, cloudWs.snapshot.save.id);
    const afterRemove = await profiles.get(cloud.id);
    assert.equal(afterRemove?.dirty, true);
    assert.equal(afterRemove?.activeSaveId, null);
    assert.ok((afterRemove?.updatedAt ?? 0) > cleaned.updatedAt);
  } finally {
    await cleanup(db);
  }
});
