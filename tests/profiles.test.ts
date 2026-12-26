import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Dexie } from "dexie";
import {
  parseArtifact,
  parseArtifactVersion,
  parseSave,
  type ActivePack,
  type ArtifactRecord,
  type ArtifactVersionRecord,
} from "../packages/contracts/src/index.ts";
import { newGame } from "../packages/core/src/game.ts";
import { newStudio } from "../packages/core/src/studio.ts";
import {
  DEFAULT_PROFILE_ID,
  DEFAULT_SAVE_NAME,
  DataTransferRepository,
  HardlyDatabase,
  PortfolioRepository,
  ProfileRepository,
  StudioRepository,
  decodeProfileBundle,
} from "../packages/persistence/src/index.ts";

let dbCounter = 0;

function uniqueName(label: string): string {
  return `hd-profile-${label}-${process.pid}-${Date.now()}-${++dbCounter}`;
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

async function fixture<T>(name: string): Promise<T> {
  return JSON.parse(
    await readFile(
      new URL(`./fixtures/contracts/${name}.json`, import.meta.url),
      "utf8",
    ),
  ) as T;
}

async function portfolioFixture() {
  const rawArtifact = await fixture<ArtifactRecord>("artifact");
  const artifact = parseArtifact({ ...rawArtifact, latestVersionId: null });
  const version = parseArtifactVersion(
    await fixture<ArtifactVersionRecord>("artifact-version"),
  );
  return { artifact, version };
}

const BASE_PACK: ActivePack = {
  id: "base",
  version: "1.0.0",
  stateVersion: 1,
};

function legacyStudioSaveRow(id: string, seed: number, updatedAt: number) {
  const studio = newStudio(seed);
  const record = parseSave({
    schemaVersion: 1,
    id,
    seed,
    rngState: studio.rngState,
    clock: { day: studio.day, week: studio.week },
    companyId: studio.companyId,
    activePacks: [BASE_PACK],
  });
  return {
    ...record,
    revision: 0,
    updatedAt,
    studio,
    actions: [],
  };
}

function legacyGameSaveRow(id: string) {
  const seed = 42;
  const state = newGame(seed);
  const record = parseSave({
    schemaVersion: 1,
    id,
    seed,
    rngState: state.rngState,
    clock: { day: state.day, week: Math.ceil(state.day / 7) },
    companyId: "cmp_northlight",
    activePacks: [BASE_PACK],
  });
  return { ...record, revision: 0, state, actions: [] };
}

async function openLegacyV2Db(name: string): Promise<Dexie> {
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
  return legacy;
}

test("v2 to v3 migration moves legacy saves, artifacts and versions into Player 1", async () => {
  const name = uniqueName("migrate");
  const legacy = await openLegacyV2Db(name);
  const rawArtifact = parseArtifact(await fixture<ArtifactRecord>("artifact"));
  const rawVersion = parseArtifactVersion(
    await fixture<ArtifactVersionRecord>("artifact-version"),
  );
  await legacy
    .table("studioSaves")
    .add(legacyStudioSaveRow("save_main", 42, 1));
  await legacy.table("artifacts").add(rawArtifact);
  await legacy.table("versions").add(rawVersion);
  await legacy.table("saves").add(legacyGameSaveRow("save_legacy"));
  legacy.close();

  const db = new HardlyDatabase(name);
  try {
    await db.open();
    const profiles = await new ProfileRepository(db).list();
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].id, DEFAULT_PROFILE_ID);
    assert.equal(profiles[0].name, "Player 1");
    assert.equal(profiles[0].activeSaveId, "save_main");
    assert.equal(profiles[0].kind, "local");
    assert.equal(profiles[0].cloudId, null);
    assert.equal(profiles[0].baseRevision, 0);
    assert.equal(profiles[0].dirty, false);
    assert.equal(profiles[0].lastSyncedAt, null);
    assert.equal(profiles[0].conflictNotice, null);
    assert.ok(
      (await db.studioSaves.get("save_main"))?.profileId === DEFAULT_PROFILE_ID,
    );
    assert.equal(
      (await db.studioSaves.get("save_main"))?.name,
      DEFAULT_SAVE_NAME,
    );
    assert.ok(
      (await db.artifacts.get("art_early_bird"))?.profileId ===
        DEFAULT_PROFILE_ID,
    );
    assert.ok(
      (await db.versions.get("ver_early_bird_1"))?.profileId ===
        DEFAULT_PROFILE_ID,
    );
    assert.equal(await db.saves.count(), 1);
    assert.equal((await db.saves.get("save_legacy"))?.id, "save_legacy");
    const loaded = await new StudioRepository(db).getSave("save_main");
    assert.equal(loaded?.studio.day, 1);
    assert.equal((await new PortfolioRepository(db).listVersions()).length, 1);
  } finally {
    await cleanup(db);
  }
});

test("v3 migration picks the newest legacy studio save as the default active save and names others", async () => {
  const name = uniqueName("migrate-newest");
  const legacy = await openLegacyV2Db(name);
  await legacy
    .table("studioSaves")
    .add(legacyStudioSaveRow("save_main", 42, 1));
  await legacy
    .table("studioSaves")
    .add(legacyStudioSaveRow("save_extra", 7, 12));
  legacy.close();

  const db = new HardlyDatabase(name);
  try {
    await db.open();
    const profiles = await new ProfileRepository(db).list();
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].activeSaveId, "save_extra");
    assert.equal((await db.studioSaves.get("save_main"))?.name, "Main save");
    assert.equal((await db.studioSaves.get("save_extra"))?.name, "Save extra");
    assert.equal(
      (await db.studioSaves.get("save_extra"))?.profileId,
      DEFAULT_PROFILE_ID,
    );
    const listed = await new StudioRepository(db).listSaves();
    assert.deepEqual(
      listed.map((snapshot) => snapshot.save.id),
      ["save_main", "save_extra"],
    );
  } finally {
    await cleanup(db);
  }
});

test("profile repositories isolate saves and portfolios", async () => {
  const db = await openDb("isolate");
  try {
    const profiles = new ProfileRepository(db);
    await profiles.ensureDefault();
    const second = await profiles.create("Second");
    const one = new StudioRepository(db);
    const two = new StudioRepository(db, second.id);
    const pOne = new PortfolioRepository(db);
    const pTwo = new PortfolioRepository(db, second.id);
    await one.createSave({ id: "save_one", seed: 1 });
    await two.createSave({ id: "save_two", seed: 2 });
    assert.deepEqual(
      (await one.listSaves()).map((s) => s.save.id),
      ["save_one"],
    );
    assert.deepEqual(
      (await two.listSaves()).map((s) => s.save.id),
      ["save_two"],
    );
    assert.equal(await one.getSave("save_two"), undefined);
    assert.equal(await two.getSave("save_one"), undefined);
    await assert.rejects(
      () => two.applyAction("save_one", { type: "advance_day" }, []),
      /not found/,
    );
    assert.equal(
      (await db.studioSaves.get("save_one"))?.profileId,
      DEFAULT_PROFILE_ID,
    );
    assert.equal((await db.studioSaves.get("save_two"))?.profileId, second.id);
    assert.equal((await db.studioSaves.get("save_one"))?.name, "Save one");
    assert.deepEqual(await pOne.listVersions(), []);
    assert.deepEqual(await pTwo.listVersions(), []);
    assert.deepEqual(await one.listArtifactVersions(), []);
    assert.deepEqual(await two.listArtifactVersions(), []);
    // Global save-id uniqueness is preserved across profiles.
    await assert.rejects(
      () => two.createSave({ id: "save_one", seed: 9 }),
      /already exists/,
    );
  } finally {
    await cleanup(db);
  }
});

test("portfolio repositories isolate artifacts and versions per profile", async () => {
  const db = await openDb("portfolio-isolate");
  try {
    const profiles = new ProfileRepository(db);
    await profiles.ensureDefault();
    const second = await profiles.create("Second");
    const pOne = new PortfolioRepository(db);
    const pTwo = new PortfolioRepository(db, second.id);
    const { artifact, version } = await portfolioFixture();
    const secondArtifact = parseArtifact({
      ...artifact,
      id: "art_second",
      title: "Second",
      latestVersionId: null,
      ownerSaveId: null,
    });

    await pOne.addArtifact(artifact);
    await pOne.commitVersion(version);
    await pTwo.addArtifact(secondArtifact);

    assert.deepEqual(
      (await pOne.listArtifacts()).map((row) => row.id),
      [artifact.id],
    );
    assert.deepEqual(
      (await pTwo.listArtifacts()).map((row) => row.id),
      [secondArtifact.id],
    );
    assert.deepEqual(
      (await pOne.listVersions()).map((row) => row.id),
      [version.id],
    );
    assert.deepEqual(
      (await new StudioRepository(db).listArtifactVersions()).map(
        (row) => row.id,
      ),
      [version.id],
    );
    assert.deepEqual(
      await new StudioRepository(db, second.id).listArtifactVersions(),
      [],
    );
    assert.equal(await pTwo.getArtifact(artifact.id), undefined);
    assert.equal(await pTwo.getVersion(version.id), undefined);
    assert.equal(await pOne.getArtifact(secondArtifact.id), undefined);
    await assert.rejects(
      () =>
        pTwo.commitVersion(
          parseArtifactVersion({
            ...version,
            id: "ver_foreign_1",
            artifactId: artifact.id,
          }),
        ),
      /not found/,
    );
    assert.deepEqual(await pTwo.listVersions(), []);
    const returnedVersion = await pOne.getVersion(version.id);
    assert.deepEqual(returnedVersion, version);
    assert.equal(Object.hasOwn(returnedVersion ?? {}, "profileId"), false);
    assert.equal(
      (await db.artifacts.get(artifact.id))?.profileId,
      DEFAULT_PROFILE_ID,
    );
    assert.equal(
      (await db.versions.get(version.id))?.profileId,
      DEFAULT_PROFILE_ID,
    );
    assert.equal(
      (await db.artifacts.get(secondArtifact.id))?.profileId,
      second.id,
    );
    // Artifact ids stay globally unique across profiles.
    await assert.rejects(() => pTwo.addArtifact(artifact), /already exists/);
  } finally {
    await cleanup(db);
  }
});

test("profile repository CRUD, metadata and sync fields", async () => {
  const db = await openDb("crud");
  try {
    const profiles = new ProfileRepository(db);
    const ensured = await profiles.ensureDefault();
    assert.equal(ensured.id, DEFAULT_PROFILE_ID);
    assert.equal(ensured.name, "Player 1");
    assert.equal((await profiles.ensureDefault()).id, DEFAULT_PROFILE_ID);
    assert.equal((await profiles.list()).length, 1);

    const created = await profiles.create("Desk");
    assert.match(created.id, /^prf_[0-9a-f]{16}$/);
    assert.notEqual(created.id, DEFAULT_PROFILE_ID);
    assert.equal(created.kind, "local");
    assert.equal(created.cloudId, null);
    assert.equal(created.activeSaveId, null);
    assert.equal(created.baseRevision, 0);
    assert.equal(created.dirty, false);
    assert.equal(created.createdAt > 0, true);
    assert.equal(created.updatedAt, created.createdAt);

    const cloud = await profiles.create("Cloud desk", {
      kind: "cloud",
      cloudId: "cloud_profile_1",
    });
    assert.match(cloud.id, /^prf_[0-9a-f]{16}$/);
    assert.equal(cloud.kind, "cloud");
    assert.equal(cloud.cloudId, "cloud_profile_1");

    assert.deepEqual(
      (await profiles.list()).map((profile) => profile.id),
      [DEFAULT_PROFILE_ID, created.id, cloud.id],
    );
    assert.equal(await profiles.get("prf_missing"), undefined);

    await assert.rejects(() => profiles.rename(created.id, "  "));
    await assert.rejects(
      () => profiles.rename("prf_missing", "Nope"),
      /not found/,
    );
    await assert.rejects(() => profiles.remove("prf_missing"), /not found/);
    const renamed = await profiles.rename(created.id, "Renamed");
    assert.equal(renamed.name, "Renamed");
    assert.ok(renamed.updatedAt >= created.updatedAt);

    const activated = await profiles.setActiveSave(created.id, "save_desk");
    assert.equal(activated.activeSaveId, "save_desk");
    assert.equal(
      (await profiles.setActiveSave(created.id, null)).activeSaveId,
      null,
    );

    const dirtyAt = Date.now() + 5000;
    const dirty = await profiles.markDirty(created.id, dirtyAt);
    assert.equal(dirty.dirty, true);
    assert.equal(dirty.updatedAt, dirtyAt);

    const syncedAt = dirtyAt + 5000;
    const synced = await profiles.markSynced(created.id, 4, syncedAt);
    assert.equal(synced.baseRevision, 4);
    assert.equal(synced.dirty, false);
    assert.equal(synced.lastSyncedAt, syncedAt);
    assert.equal(synced.updatedAt, syncedAt);

    const patched = await profiles.setCloud(cloud.id, {
      kind: "cloud",
      cloudId: "cloud_profile_2",
      baseRevision: 7,
      dirty: true,
      lastSyncedAt: 99,
      conflictNotice: "Conflict copy created — Cloud desk (conflict)",
    });
    assert.equal(patched.kind, "cloud");
    assert.equal(patched.cloudId, "cloud_profile_2");
    assert.equal(patched.baseRevision, 7);
    assert.equal(patched.dirty, true);
    assert.equal(patched.lastSyncedAt, 99);
    assert.equal(
      patched.conflictNotice,
      "Conflict copy created — Cloud desk (conflict)",
    );
    assert.ok(patched.updatedAt > 0);

    const preserved = await profiles.setCloud(cloud.id, {
      kind: "local",
      cloudId: null,
      baseRevision: 0,
      dirty: false,
    });
    assert.equal(preserved.kind, "local");
    assert.equal(preserved.cloudId, null);
    assert.equal(preserved.lastSyncedAt, 99);
    assert.equal(
      preserved.conflictNotice,
      "Conflict copy created — Cloud desk (conflict)",
    );
  } finally {
    await cleanup(db);
  }
});

test("deleting a profile removes only its data and refuses the last profile", async () => {
  const db = await openDb("delete");
  try {
    const profiles = new ProfileRepository(db);
    await profiles.ensureDefault();
    const second = await profiles.create("Second");
    await new StudioRepository(db, second.id).createSave({
      id: "save_second",
      seed: 3,
    });
    await new StudioRepository(db).createSave({ id: "save_main", seed: 4 });
    const { artifact, version } = await portfolioFixture();
    await new PortfolioRepository(db, second.id).addArtifact(artifact);
    await new PortfolioRepository(db, second.id).commitVersion(version);
    await profiles.remove(second.id);
    assert.equal(await profiles.get(second.id), undefined);
    assert.equal(await db.studioSaves.get("save_second"), undefined);
    assert.equal(await db.artifacts.get(artifact.id), undefined);
    assert.equal(await db.versions.count(), 0);
    assert.ok(await profiles.get(DEFAULT_PROFILE_ID));
    assert.ok(await db.studioSaves.get("save_main"));
    // Only profile refuses removal.
    await assert.rejects(
      () => profiles.remove(DEFAULT_PROFILE_ID),
      /only profile/,
    );
  } finally {
    await cleanup(db);
  }
});

test("profile names are capped at 80 characters when created or renamed", async () => {
  const db = await openDb("name-cap");
  try {
    const profiles = new ProfileRepository(db);
    await profiles.ensureDefault();
    const exact = await profiles.create("x".repeat(80));
    assert.equal(exact.name.length, 80);
    await assert.rejects(
      () => profiles.create("x".repeat(81)),
      /80 characters or fewer/,
    );
    await assert.rejects(
      () => profiles.create("   "),
      /Profile name is required/,
    );
    const renamed = await profiles.rename(exact.id, "y".repeat(80));
    assert.equal(renamed.name.length, 80);
    await assert.rejects(
      () => profiles.rename(exact.id, "y".repeat(81)),
      /80 characters or fewer/,
    );
    assert.equal((await profiles.get(exact.id))?.name.length, 80);
  } finally {
    await cleanup(db);
  }
});

test("profile-scoped studio and portfolio mutations mark cloud profiles dirty transactionally", async () => {
  const db = await openDb("transactional-dirty");
  try {
    const profiles = new ProfileRepository(db);
    const local = await profiles.ensureDefault();
    const cloud = await profiles.create("Cloud", {
      kind: "cloud",
      cloudId: "cloud_dirty",
    });
    const reset = () =>
      profiles.setCloud(cloud.id, {
        kind: "cloud",
        cloudId: "cloud_dirty",
        baseRevision: 1,
        dirty: false,
      });

    const studio = new StudioRepository(db, cloud.id);
    const created = await studio.createSave({ id: "save_cloud", seed: 9 });
    assert.equal((await profiles.get(cloud.id))?.dirty, true);
    await reset();
    await studio.applyAction("save_cloud", { type: "advance_day" }, []);
    const afterAction = await profiles.get(cloud.id);
    assert.equal(afterAction?.dirty, true);
    assert.equal(afterAction?.baseRevision, 1);
    await reset();
    await profiles.setActiveSave(cloud.id, "save_cloud");
    assert.equal((await profiles.get(cloud.id))?.dirty, true);
    assert.equal(created.studio.day, 1);

    const localStudio = new StudioRepository(db, local.id);
    await localStudio.createSave({ id: "save_local", seed: 10 });
    await localStudio.applyAction("save_local", { type: "advance_day" }, []);
    assert.equal((await profiles.get(local.id))?.dirty, false);

    await reset();
    const { artifact, version } = await portfolioFixture();
    const portfolio = new PortfolioRepository(db, cloud.id);
    await portfolio.addArtifact(artifact);
    assert.equal((await profiles.get(cloud.id))?.dirty, true);
    await reset();
    await portfolio.commitVersion(version);
    assert.equal((await profiles.get(cloud.id))?.dirty, true);

    const localPortfolio = new PortfolioRepository(db, local.id);
    const localArtifact = parseArtifact({ ...artifact, id: "art_local_dirty" });
    const localVersion = parseArtifactVersion({
      ...version,
      id: "ver_local_dirty_1",
      artifactId: "art_local_dirty",
    });
    await localPortfolio.addArtifact(localArtifact);
    await localPortfolio.commitVersion(localVersion);
    assert.equal((await profiles.get(local.id))?.dirty, false);
  } finally {
    await cleanup(db);
  }
});

test("export clamps already-stored profile and save names above 80 characters", async () => {
  const db = await openDb("long-export");
  try {
    const profiles = new ProfileRepository(db);
    const profile = await profiles.ensureDefault();
    const transfer = new DataTransferRepository(db);
    const studio = new StudioRepository(db, profile.id);
    await studio.createSave({ id: "save_long", seed: 11 });
    const saveRow = await db.studioSaves.get("save_long");
    assert.ok(saveRow);
    await db.studioSaves.put({
      ...saveRow,
      name: "S".repeat(100),
    });
    const profileRow = await db.profiles.get(profile.id);
    assert.ok(profileRow);
    await db.profiles.put({
      ...profileRow,
      name: "P".repeat(100),
    });
    const bundle = decodeProfileBundle(
      await transfer.exportProfile(profile.id),
    );
    assert.equal(bundle.name.length, 80);
    assert.equal(bundle.name, "P".repeat(80));
    assert.equal(bundle.saves[0]?.slot.name.length, 80);
    assert.equal(bundle.saves[0]?.slot.name, "S".repeat(80));
  } finally {
    await cleanup(db);
  }
});
