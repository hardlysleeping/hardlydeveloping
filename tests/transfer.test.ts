import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { gunzipSync, gzipSync } from "fflate";
import {
  parseArtifact,
  type ArtifactRecord,
  type ArtifactVersionRecord,
} from "../packages/contracts/src/index.ts";
import {
  activeProject,
  newStudio,
  reduceStudio,
  type StudioAction,
  type StudioState,
} from "../packages/core/src/studio.ts";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  artifactInput,
  artifactVersionInput,
  checkStarterFiles,
  starterForOffer,
} from "../packages/artifacts/src/index.ts";
import {
  BundleError,
  DataTransferRepository,
  FORMAT_VERSION,
  HardlyDatabase,
  MAX_COMPRESSED_BYTES,
  MAX_DECODED_BYTES,
  PROFILE_FORMAT,
  ProfileRepository,
  SAVE_FORMAT,
  decodeProfileBundle,
  decodeSaveFile,
  encodeProfileBundle,
  encodeSaveFile,
  type CompactSave,
  type ProfileBundle,
  type SaveFile,
  type SaveSlotMeta,
} from "../packages/persistence/src/index.ts";

const offers = studioOffers();
const cafe = offers.find((offer) => offer.briefId === "base.cafe")!;

function step(state: StudioState, action: StudioAction): StudioState {
  const result = reduceStudio(state, action, offers);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
}

let fixtureCache:
  | {
      snapshot: CompactSave;
      artifact: ArtifactRecord;
      version: ArtifactVersionRecord;
    }
  | undefined;

function fixtureRecords() {
  if (fixtureCache) return fixtureCache;
  let studio = step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  studio = step(studio, { type: "advance_day" });
  studio = step(studio, { type: "advance_day" });
  const project = activeProject(studio);
  assert.ok(project);
  const files = starterForOffer(cafe);
  const checks = checkStarterFiles(files, cafe.tests);
  const artifactId = "art_cafe-1";
  const versionId = "ver_cafe-1-1";
  const version = artifactVersionInput({
    id: versionId,
    artifactId,
    files,
    provenance: {
      source: "starter",
      recipeId: cafe.briefId,
      recipeVersion: "1.0.0",
      packVersions: { base: "1.0.0" },
      model: null,
      jobId: null,
    },
    evidenceRefs: cafe.tests,
  });
  const artifact = parseArtifact({
    ...artifactInput({
      id: artifactId,
      title: cafe.title,
      profile: cafe.kind,
      createdAtDay: 1,
      ownerSaveId: "save_main",
    }),
    latestVersionId: versionId,
  });
  studio = step(studio, {
    type: "attach_artifact",
    projectId: project.id,
    artifactId,
    versionId,
    digest: version.digest,
    checks,
  });
  studio = step(studio, { type: "approve_review", projectId: project.id });
  studio = step(studio, {
    type: "deliver",
    projectId: project.id,
    versionId,
  });
  studio = step(studio, {
    type: "accept_contract",
    briefId: "base.tasks",
  });
  const save = {
    schemaVersion: 1 as const,
    id: "save_main",
    seed: studio.seed,
    rngState: studio.rngState,
    clock: { day: studio.day, week: studio.week },
    companyId: studio.companyId,
    activePacks: [{ id: "base", version: "1.0.0", stateVersion: 1 }],
  };
  const slot: SaveSlotMeta = {
    name: "Main save",
    updatedAt: 1000,
    revision: 3,
  };
  fixtureCache = {
    snapshot: { slot, save, studio },
    artifact,
    version,
  };
  return fixtureCache;
}

function fixtureProfileBundle(): ProfileBundle {
  const { snapshot, artifact, version } = fixtureRecords();
  return {
    format: PROFILE_FORMAT,
    version: FORMAT_VERSION,
    name: "Desk profile",
    activeSaveId: "save_main",
    saves: [snapshot],
    artifacts: [artifact],
    versions: [version],
  };
}

function fixtureSaveFileWithUnrelatedArtifact(): SaveFile {
  const { snapshot, artifact, version } = fixtureRecords();
  const unrelatedArtifact = parseArtifact({
    schemaVersion: 1,
    id: "art_unrelated",
    title: "Unrelated portfolio piece",
    profile: "site",
    createdAtDay: 1,
    parentArtifactId: null,
    latestVersionId: null,
    ownerSaveId: "save_main",
  });
  const files = starterForOffer(cafe);
  const unrelatedVersion = artifactVersionInput({
    id: "ver_unrelated_1",
    artifactId: "art_unrelated",
    files,
    provenance: {
      source: "starter",
      recipeId: cafe.briefId,
      recipeVersion: "1.0.0",
      packVersions: { base: "1.0.0" },
      model: null,
      jobId: null,
    },
    evidenceRefs: cafe.tests,
  });
  return {
    format: SAVE_FORMAT,
    version: FORMAT_VERSION,
    snapshot,
    artifacts: [artifact, unrelatedArtifact],
    versions: [version, unrelatedVersion],
  };
}

function encodeRaw(value: unknown): Uint8Array {
  return gzipSync(new TextEncoder().encode(JSON.stringify(value)));
}

function decodeRaw(value: unknown): ProfileBundle {
  return decodeProfileBundle(encodeRaw(value));
}

function tooLarge(error: unknown): boolean {
  return error instanceof BundleError && error.code === "too_large";
}

let dbCounter = 0;
function uniqueName(label: string): string {
  return `hd-transfer-${label}-${process.pid}-${Date.now()}-${++dbCounter}`;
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

async function counts(db: HardlyDatabase) {
  return {
    profiles: await db.profiles.count(),
    saves: await db.studioSaves.count(),
    artifacts: await db.artifacts.count(),
    versions: await db.versions.count(),
  };
}

test("profile bundle round-trips gzip without the replay log", (t) => {
  const bundle = fixtureProfileBundle();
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
  assert.deepEqual(
    decoded.artifacts.map((a) => a.id),
    ["art_cafe-1"],
  );
  assert.deepEqual(
    decoded.versions.map((v) => v.id),
    ["ver_cafe-1-1"],
  );
});

test("decoder rejects wrong format/version, extra actions, secrets, oversize and bombs", () => {
  const valid = fixtureProfileBundle();
  assert.throws(
    () => decodeProfileBundle(encodeRaw({ format: "nope", version: 1 })),
    /format|invalid/i,
  );
  assert.throws(
    () => decodeProfileBundle(encodeRaw({ ...valid, version: 2 })),
    /version|invalid/i,
  );
  assert.throws(
    () => decodeProfileBundle(encodeRaw({ ...valid, extra: 1 })),
    /unknown|invalid/i,
  );
  assert.throws(
    () =>
      decodeProfileBundle(
        encodeRaw({
          ...valid,
          saves: [{ ...valid.saves[0], actions: [] }],
        }),
      ),
    /unknown|invalid|actions/i,
  );
  assert.throws(
    () =>
      decodeProfileBundle(
        encodeRaw({
          ...valid,
          saves: [
            {
              ...valid.saves[0],
              save: { ...valid.saves[0].save, actions: [] },
            },
          ],
        }),
      ),
    /unknown|invalid|actions/i,
  );
  assert.throws(() => decodeRaw({ ...valid, api_key: "x" }), /secret/i);
  assert.throws(
    () => decodeProfileBundle(new Uint8Array(MAX_COMPRESSED_BYTES + 1)),
    tooLarge,
  );
  assert.throws(
    () => decodeProfileBundle(gzipSync(new Uint8Array(MAX_DECODED_BYTES + 1))),
    tooLarge,
  );
});

test("decodeSaveFile wraps validation failures in BundleError", () => {
  const { snapshot, artifact, version } = fixtureRecords();
  const valid: SaveFile = {
    format: SAVE_FORMAT,
    version: FORMAT_VERSION,
    snapshot,
    artifacts: [artifact],
    versions: [version],
  };
  assert.throws(
    () =>
      decodeSaveFile(
        encodeRaw({
          ...valid,
          snapshot: {
            ...snapshot,
            save: { ...snapshot.save, actions: [] },
          },
        }),
      ),
    (error: unknown) =>
      error instanceof BundleError && error.code === "invalid_bundle",
  );
  assert.throws(
    () =>
      decodeSaveFile(
        encodeRaw({
          ...valid,
          snapshot: {
            ...snapshot,
            save: { ...snapshot.save, api_key: "x" },
          },
        }),
      ),
    (error: unknown) =>
      error instanceof BundleError &&
      error.code === "invalid_bundle" &&
      /secret/i.test(error.message),
  );
});

test("import save rejects dangling artifact owner and parent references", async () => {
  const db = await openDb("import-save-dangling");
  try {
    const profiles = new ProfileRepository(db);
    const profile = await profiles.ensureDefault();
    const transfer = new DataTransferRepository(db);
    const records = structuredClone(fixtureRecords());

    const danglingOwner: SaveFile = {
      format: SAVE_FORMAT,
      version: FORMAT_VERSION,
      snapshot: records.snapshot,
      artifacts: [{ ...records.artifact, ownerSaveId: "save_missing" }],
      versions: [records.version],
    };
    await assert.rejects(
      () => transfer.importSave(profile.id, encodeSaveFile(danglingOwner)),
      /invalid|owner|missing|reference/i,
    );
    assert.deepEqual(await counts(db), {
      profiles: 1,
      saves: 0,
      artifacts: 0,
      versions: 0,
    });

    const beforeProfile = await profiles.get(profile.id);
    const danglingParent: SaveFile = {
      format: SAVE_FORMAT,
      version: FORMAT_VERSION,
      snapshot: records.snapshot,
      artifacts: [{ ...records.artifact, parentArtifactId: "art_missing" }],
      versions: [records.version],
    };
    await assert.rejects(
      () => transfer.importSave(profile.id, encodeSaveFile(danglingParent)),
      /invalid|parent|missing|reference/i,
    );
    assert.deepEqual(await counts(db), {
      profiles: 1,
      saves: 0,
      artifacts: 0,
      versions: 0,
    });
    assert.equal(
      (await profiles.get(profile.id))?.updatedAt,
      beforeProfile?.updatedAt,
    );

    const accepted = await transfer.importSave(
      profile.id,
      encodeSaveFile({
        format: SAVE_FORMAT,
        version: FORMAT_VERSION,
        snapshot: records.snapshot,
        artifacts: [records.artifact],
        versions: [records.version],
      }),
    );
    assert.equal(accepted.id, "save_main");
  } finally {
    await cleanup(db);
  }
});

test("import save remaps colliding save id, reuses identical records and rolls back failures", async () => {
  const db = await openDb("import-save");
  try {
    const profiles = new ProfileRepository(db);
    const profile = await profiles.ensureDefault();
    const transfer = new DataTransferRepository(db);
    const bytes = encodeSaveFile(fixtureSaveFileWithUnrelatedArtifact());

    const first = await transfer.importSave(profile.id, bytes);
    assert.equal(first.id, "save_main");
    assert.equal(first.active, false);
    assert.ok(await db.studioSaves.get("save_main"));
    assert.equal((await profiles.get(profile.id))?.activeSaveId, null);
    assert.equal(await db.artifacts.count(), 1);
    assert.equal((await db.artifacts.get("art_cafe-1"))?.profileId, profile.id);
    assert.equal(await db.versions.count(), 1);
    assert.equal(
      (await db.versions.get("ver_cafe-1-1"))?.profileId,
      profile.id,
    );
    const afterFirst = await profiles.get(profile.id);
    assert.ok(afterFirst);
    assert.ok(afterFirst.updatedAt >= profile.updatedAt);

    const second = await transfer.importSave(profile.id, bytes);
    assert.match(second.id, /^save_imported_[0-9a-z]+$/);
    assert.notEqual(second.id, "save_main");
    assert.ok(await db.studioSaves.get(second.id));
    assert.equal(await db.studioSaves.count(), 2);
    assert.equal(await db.artifacts.count(), 1);
    assert.equal(await db.versions.count(), 1);
    // Importing does not auto-switch the active save.
    assert.equal((await profiles.get(profile.id))?.activeSaveId, null);

    const summaries = await transfer.listSaves(profile.id);
    assert.equal(summaries.length, 2);
    assert.deepEqual(
      summaries.map((s) => s.id).sort(),
      ["save_main", second.id].sort(),
    );
    const mainSummary = summaries.find((s) => s.id === "save_main");
    assert.ok(mainSummary);
    assert.equal(mainSummary.name, "Main save");
    assert.equal(mainSummary.revision, 3);
    assert.equal(mainSummary.updatedAt, 1000);
    assert.equal(mainSummary.bytes > 0, true);
    assert.equal(mainSummary.active, false);
    const importedSummary = summaries.find((s) => s.id === second.id);
    assert.ok(importedSummary);
    assert.equal(importedSummary.name, "Main save");
    assert.equal(importedSummary.bytes > 0, true);
    const exported = await transfer.exportSave(profile.id, "save_main");
    assert.equal(mainSummary.bytes, exported.length);
    assert.deepEqual(
      decodeSaveFile(exported).artifacts.map((a) => a.id),
      ["art_cafe-1"],
    );

    const beforeFailure = await counts(db);
    const beforeProfile = await profiles.get(profile.id);
    const broken = structuredClone(fixtureSaveFileWithUnrelatedArtifact());
    broken.snapshot.save.rngState = (broken.snapshot.save.rngState + 1) >>> 0;
    await assert.rejects(
      () => transfer.importSave(profile.id, encodeRaw(broken)),
      /invalid|metadata|rng/i,
    );
    assert.deepEqual(await counts(db), beforeFailure);
    assert.equal(
      (await profiles.get(profile.id))?.updatedAt,
      beforeProfile?.updatedAt,
    );

    // Conflicting artifact ID rolls back the whole transaction.
    const records = structuredClone(fixtureRecords());
    const conflict: SaveFile = {
      format: SAVE_FORMAT,
      version: FORMAT_VERSION,
      snapshot: records.snapshot,
      artifacts: [records.artifact],
      versions: [records.version],
    };
    conflict.snapshot.save.id = "save_conflict";
    conflict.artifacts[0] = {
      ...conflict.artifacts[0],
      title: "Different content under same artifact id",
      ownerSaveId: "save_conflict",
    };
    await assert.rejects(
      () => transfer.importSave(profile.id, encodeRaw(conflict)),
      /invalid|conflict|exists|different/i,
    );
    assert.deepEqual(await counts(db), beforeFailure);
    assert.equal(
      (await profiles.get(profile.id))?.updatedAt,
      beforeProfile?.updatedAt,
    );
  } finally {
    await cleanup(db);
  }
});

test("import profile always creates a new profile and remaps save/artifact/version references", async () => {
  const db = await openDb("import-profile");
  try {
    const profiles = new ProfileRepository(db);
    const original = await profiles.ensureDefault();
    const transfer = new DataTransferRepository(db);
    const bytes = encodeProfileBundle(fixtureProfileBundle());

    const first = await transfer.importProfile(bytes);
    assert.match(first.id, /^prf_[0-9a-f]{16}$/);
    assert.notEqual(first.id, original.id);
    assert.equal(first.name, "Desk profile");
    assert.equal(first.kind, "local");
    assert.equal(first.cloudId, null);
    assert.equal(first.baseRevision, 0);
    assert.equal(first.dirty, false);
    assert.equal(first.lastSyncedAt, null);
    assert.equal(first.conflictNotice, null);

    const firstSave = await db.studioSaves.get(first.activeSaveId!);
    assert.ok(firstSave);
    assert.equal(firstSave.profileId, first.id);
    assert.notEqual(firstSave.id, "save_main");
    assert.equal(firstSave.id, first.activeSaveId);
    assert.equal(firstSave.name, "Main save");
    assert.equal(firstSave.revision, 3);
    assert.equal(firstSave.updatedAt, 1000);
    assert.deepEqual(firstSave.actions, []);

    const firstArtifact = (await db.artifacts.toArray()).find(
      (row) => row.profileId === first.id,
    );
    const firstVersion = (await db.versions.toArray()).find(
      (row) => row.profileId === first.id,
    );
    assert.ok(firstArtifact);
    assert.ok(firstVersion);
    assert.notEqual(firstArtifact.id, "art_cafe-1");
    assert.notEqual(firstVersion.id, "ver_cafe-1-1");
    assert.equal(firstVersion.artifactId, firstArtifact.id);
    assert.equal(firstArtifact.latestVersionId, firstVersion.id);
    assert.equal(firstArtifact.ownerSaveId, firstSave.id);
    assert.equal(firstVersion.parentVersionId, null);
    assert.equal(firstSave.studio.projects[0].artifactId, firstArtifact.id);
    assert.equal(
      firstSave.studio.projects[0].approvedVersionId,
      firstVersion.id,
    );
    assert.equal(
      firstSave.studio.projects[0].candidateVersionId,
      firstVersion.id,
    );

    const second = await transfer.importProfile(bytes);
    assert.match(second.id, /^prf_[0-9a-f]{16}$/);
    assert.notEqual(second.id, first.id);
    assert.notEqual(second.id, original.id);
    const secondSave = await db.studioSaves.get(second.activeSaveId!);
    assert.ok(secondSave);
    assert.notEqual(secondSave.id, firstSave.id);
    assert.notEqual(secondSave.id, "save_main");
    assert.equal(secondSave.profileId, second.id);
    const secondArtifact = (await db.artifacts.toArray()).find(
      (row) => row.profileId === second.id,
    );
    const secondVersion = (await db.versions.toArray()).find(
      (row) => row.profileId === second.id,
    );
    assert.ok(secondArtifact);
    assert.ok(secondVersion);
    assert.notEqual(secondArtifact.id, firstArtifact.id);
    assert.notEqual(secondVersion.id, firstVersion.id);
    assert.equal(secondVersion.artifactId, secondArtifact.id);
    assert.equal(secondArtifact.latestVersionId, secondVersion.id);
    assert.equal(secondArtifact.ownerSaveId, secondSave.id);
    assert.equal(secondSave.studio.projects[0].artifactId, secondArtifact.id);
    assert.equal(
      secondSave.studio.projects[0].approvedVersionId,
      secondVersion.id,
    );
    assert.equal(
      secondSave.studio.projects[0].candidateVersionId,
      secondVersion.id,
    );
    assert.equal((await profiles.list()).length, 3);

    const exported = await transfer.exportProfile(first.id);
    const roundTrip = decodeProfileBundle(exported);
    assert.equal(roundTrip.name, "Desk profile");
    assert.equal(roundTrip.activeSaveId, firstSave.id);
    assert.equal(roundTrip.saves.length, 1);
    assert.equal(roundTrip.saves[0].save.id, firstSave.id);
    assert.equal(roundTrip.artifacts[0].id, firstArtifact.id);
    assert.equal(roundTrip.versions[0].id, firstVersion.id);
  } finally {
    await cleanup(db);
  }
});

test("importSave marks only a cloud profile dirty and export clamps stored long names", async () => {
  const db = await openDb("import-dirty-export-long");
  try {
    const profiles = new ProfileRepository(db);
    const local = await profiles.ensureDefault();
    const cloud = await profiles.create("Cloud", {
      kind: "cloud",
      cloudId: "cloud_transfer",
    });
    const transfer = new DataTransferRepository(db);
    const file = fixtureSaveFileWithUnrelatedArtifact();
    const before = await profiles.get(cloud.id);
    assert.ok(before);
    await transfer.importSave(cloud.id, encodeSaveFile(file));
    const after = await profiles.get(cloud.id);
    assert.equal(after?.dirty, true);
    assert.ok((after?.updatedAt ?? 0) >= before.updatedAt);

    const localFile = JSON.parse(
      JSON.stringify(file)
        .replaceAll("art_cafe-1", "art_cafe-local")
        .replaceAll("ver_cafe-1-1", "ver_cafe-local-1"),
    ) as SaveFile;
    await transfer.importSave(local.id, encodeSaveFile(localFile));
    assert.equal((await profiles.get(local.id))?.dirty, false);

    const cloudSave = (await db.studioSaves.toArray()).find(
      (row) => row.profileId === cloud.id,
    );
    assert.ok(cloudSave);
    await db.studioSaves.put({ ...cloudSave, name: "N".repeat(95) });
    const storedProfile = await db.profiles.get(cloud.id);
    assert.ok(storedProfile);
    await db.profiles.put({ ...storedProfile, name: "L".repeat(95) });
    const bundle = decodeProfileBundle(await transfer.exportProfile(cloud.id));
    assert.equal(bundle.name.length, 80);
    assert.equal(bundle.name, "L".repeat(80));
    const slot = bundle.saves.find((entry) => entry.save.id === cloudSave.id);
    assert.ok(slot);
    assert.equal(slot.slot.name.length, 80);
    assert.equal(slot.slot.name, "N".repeat(80));
  } finally {
    await cleanup(db);
  }
});
