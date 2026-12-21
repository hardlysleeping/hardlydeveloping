import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  LATE_DELIVERY_PENALTY_BPS_PER_DAY,
  PRODUCTION_ALLOCATIONS,
  STUDIO_SCHEMA_VERSION,
  activeProject,
  allocationLabel,
  allocationPreview,
  allocationProfile,
  cashCents,
  migrateStudioState,
  newStudio,
  reduceStudio,
  replayStudio,
  studioAllocationProfiles,
  studioSnapshot,
  type StudioAction,
  type StudioState,
} from "../packages/core/src/studio.ts";
import {
  artifactInput,
  artifactVersionInput,
  checkStarterFiles,
  starterForOffer,
} from "../packages/artifacts/src/index.ts";
import {
  HardlyDatabase,
  StudioRepository,
} from "../packages/persistence/src/index.ts";

const offers = studioOffers();
const cafe = offers.find((offer) => offer.briefId === "base.cafe")!;

function step(state: StudioState, action: StudioAction): StudioState {
  const result = reduceStudio(state, action, offers);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
}

function failed(state: StudioState, action: StudioAction) {
  const result = reduceStudio(state, action, offers);
  if (result.ok) throw Error("expected rejection");
  assert.equal(result.state, state);
  return result.error;
}

function reviewFixture(projectId: string, allocation: string) {
  const files = starterForOffer(cafe);
  const checks = checkStarterFiles(files, cafe.tests);
  const artifactId = "art_cafe-1";
  const versionId = "ver_cafe-1-1";
  const artifact = artifactInput({
    id: artifactId,
    title: cafe.title,
    profile: cafe.kind,
    createdAtDay: 1,
    ownerSaveId: "save_main",
  });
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
  const action: StudioAction = {
    type: "attach_artifact",
    projectId,
    artifactId,
    versionId,
    digest: version.digest,
    checks,
  };
  return { allocation, artifact, version, action };
}

test("allocation profiles and preview trade work points, quality and deadline risk predictably", () => {
  assert.deepEqual(
    PRODUCTION_ALLOCATIONS.map((profile) => profile.id),
    ["balanced", "rush", "craft"],
  );
  const profiles = studioAllocationProfiles();
  assert.deepEqual(
    profiles.map((profile) => ({
      id: profile.id,
      label: profile.label,
      workPointsPerDay: profile.workPointsPerDay,
      qualityModifierBps: profile.qualityModifierBps,
      qualityBps: profile.qualityBps,
    })),
    [
      {
        id: "balanced",
        label: "Balanced",
        workPointsPerDay: 10,
        qualityModifierBps: 0,
        qualityBps: 9000,
      },
      {
        id: "rush",
        label: "Rush",
        workPointsPerDay: 20,
        qualityModifierBps: -1000,
        qualityBps: 8000,
      },
      {
        id: "craft",
        label: "Craft",
        workPointsPerDay: 6,
        qualityModifierBps: 1000,
        qualityBps: 10000,
      },
    ],
  );
  assert.equal(allocationLabel("rush"), "Rush");
  assert.equal(allocationProfile("craft").workPointsPerDay, 6);
  assert.throws(
    () => allocationProfile("turbo" as never),
    /Unknown studio allocation/,
  );

  const state = step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  const project = activeProject(state);
  assert.ok(project);
  assert.equal(project.id, "prj_base-cafe-1");
  assert.equal(project.allocation, "balanced");
  assert.equal(project.qualityBps, 9000);

  const balanced = allocationPreview(state, project.id);
  assert.equal(balanced.allocation, "balanced");
  assert.equal(balanced.label, "Balanced");
  assert.equal(balanced.workPointsPerDay, 10);
  assert.equal(balanced.remainingWorkPoints, 20);
  assert.equal(balanced.projectedFinishDay, 3);
  assert.equal(balanced.projectedSlackDays, 0);
  assert.equal(balanced.projectedLateDays, 0);
  assert.equal(balanced.deadlineRiskBps, 2500);
  assert.equal(balanced.deadlineRiskLabel, "low");
  assert.equal(balanced.projectedQualityBps, 9000);
  assert.equal(balanced.qualityAdjustmentCents, 0);
  assert.equal(balanced.projectedLatePenaltyCents, 0);
  assert.equal(balanced.projectedSettlementCents, 68000);
  assert.equal(balanced.isCurrent, true);

  const rush = allocationPreview(state, project.id, "rush");
  assert.equal(rush.allocation, "rush");
  assert.equal(rush.label, "Rush");
  assert.equal(rush.workPointsPerDay, 20);
  assert.equal(rush.projectedFinishDay, 2);
  assert.equal(rush.projectedSlackDays, 1);
  assert.equal(rush.projectedLateDays, 0);
  assert.equal(rush.deadlineRiskBps, 0);
  assert.equal(rush.deadlineRiskLabel, "none");
  assert.equal(rush.projectedQualityBps, 8000);
  assert.equal(rush.qualityAdjustmentCents, -8500);
  assert.equal(rush.projectedLatePenaltyCents, 0);
  assert.equal(rush.projectedSettlementCents, 59500);
  assert.equal(rush.qualityModifierBps, -1000);
  assert.equal(rush.isCurrent, false);

  const craft = allocationPreview(state, project.id, "craft");
  assert.equal(craft.allocation, "craft");
  assert.equal(craft.label, "Craft");
  assert.equal(craft.workPointsPerDay, 6);
  assert.equal(craft.projectedFinishDay, 5);
  assert.equal(craft.projectedSlackDays, -2);
  assert.equal(craft.projectedLateDays, 2);
  assert.equal(craft.deadlineRiskBps, 7500);
  assert.equal(craft.deadlineRiskLabel, "high");
  assert.equal(craft.projectedQualityBps, 10000);
  assert.equal(craft.qualityAdjustmentCents, 8500);
  assert.equal(
    craft.projectedLatePenaltyCents,
    Math.floor((cafe.feeCents * LATE_DELIVERY_PENALTY_BPS_PER_DAY * 2) / 10000),
  );
  assert.equal(craft.projectedSettlementCents, 68000);
  assert.equal(craft.qualityModifierBps, 1000);
  assert.equal(craft.isCurrent, false);

  assert.throws(
    () => allocationPreview(state, project.id, "turbo" as never),
    /Unknown studio allocation/,
  );
  assert.throws(() => allocationPreview(state, "prj_missing"), /not found/);
});

test("reallocation changes daily work points and blends quality deterministically", () => {
  let state = step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  const projectId = activeProject(state)!.id;
  state = step(state, { type: "advance_day" });
  assert.equal(state.day, 2);
  assert.equal(activeProject(state)?.remainingWorkPoints, 10);
  assert.equal(activeProject(state)?.work.spent, 10);
  assert.equal(activeProject(state)?.qualityBps, 9000);

  const beforeRng = state.rngState;
  state = step(state, {
    type: "set_allocation",
    projectId,
    allocation: "craft",
  });
  assert.notEqual(state.rngState, beforeRng);
  assert.equal(state.day, 2);
  assert.equal(state.ledger.length, 1);
  assert.equal(activeProject(state)?.allocation, "craft");
  assert.equal(activeProject(state)?.qualityBps, 9000);

  let preview = allocationPreview(state, projectId);
  assert.equal(preview.allocation, "craft");
  assert.equal(preview.workPointsPerDay, 6);
  assert.equal(preview.projectedFinishDay, 4);
  assert.equal(preview.projectedSlackDays, -1);
  assert.equal(preview.projectedLateDays, 1);
  assert.equal(preview.deadlineRiskBps, 5000);
  assert.equal(preview.deadlineRiskLabel, "moderate");
  assert.equal(preview.projectedQualityBps, 9500);
  assert.equal(preview.qualityAdjustmentCents, 4250);
  assert.equal(preview.projectedLatePenaltyCents, 4250);
  assert.equal(preview.projectedSettlementCents, 68000);

  state = step(state, { type: "advance_day" });
  assert.equal(state.day, 3);
  assert.equal(activeProject(state)?.remainingWorkPoints, 4);
  assert.equal(activeProject(state)?.work.spent, 16);
  assert.equal(activeProject(state)?.qualityBps, 9375);

  state = step(state, { type: "advance_day" });
  assert.equal(state.day, 4);
  assert.equal(activeProject(state)?.remainingWorkPoints, 0);
  assert.equal(activeProject(state)?.work.spent, 20);
  assert.equal(activeProject(state)?.qualityBps, 9500);
  assert.equal(activeProject(state)?.status, "review");
  preview = allocationPreview(state, projectId);
  assert.equal(preview.projectedFinishDay, 4);
  assert.equal(preview.projectedLateDays, 1);

  state = step(state, { type: "advance_day" });
  assert.equal(state.day, 5);
  assert.equal(activeProject(state)?.work.spent, 20);
  assert.equal(activeProject(state)?.qualityBps, 9500);

  // Reallocating before any work applies updates the profile quality directly.
  const fresh = step(newStudio(7), {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  const freshId = activeProject(fresh)!.id;
  const rushed = step(fresh, {
    type: "set_allocation",
    projectId: freshId,
    allocation: "rush",
  });
  assert.equal(activeProject(rushed)?.qualityBps, 8000);
  const rushedDay = step(rushed, { type: "advance_day" });
  assert.equal(rushedDay.day, 2);
  assert.equal(activeProject(rushedDay)?.status, "review");
  assert.equal(activeProject(rushedDay)?.work.spent, 20);
  assert.equal(activeProject(rushedDay)?.qualityBps, 8000);

  // accept_contract can choose an allocation up front.
  const acceptedRush = step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
    allocation: "rush",
  });
  assert.equal(activeProject(acceptedRush)?.allocation, "rush");
  assert.equal(activeProject(acceptedRush)?.qualityBps, 8000);
  const acceptedDay = step(acceptedRush, { type: "advance_day" });
  assert.equal(activeProject(acceptedDay)?.status, "review");
  assert.equal(activeProject(acceptedDay)?.work.spent, 20);
  assert.equal(activeProject(acceptedDay)?.qualityBps, 8000);
});

test("allocation actions reject bad ids, fields, states and malformed state", () => {
  const fresh = newStudio(42);
  assert.equal(
    failed(fresh, {
      type: "accept_contract",
      briefId: "base.cafe",
      allocation: "turbo" as never,
    }).code,
    "invalid_allocation",
  );
  assert.equal(
    failed(fresh, {
      type: "accept_contract",
      briefId: "base.cafe",
      allocation: 5 as never,
    }).code,
    "malformed_action",
  );

  const accepted = step(fresh, {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  const projectId = activeProject(accepted)!.id;
  assert.equal(
    failed(accepted, {
      type: "set_allocation",
      projectId,
      allocation: "balanced",
    }).code,
    "invalid_allocation",
  );
  assert.equal(
    failed(accepted, {
      type: "set_allocation",
      projectId,
      allocation: "turbo" as never,
    }).code,
    "invalid_allocation",
  );
  assert.equal(
    failed(accepted, {
      type: "set_allocation",
      projectId: "prj_missing",
      allocation: "rush",
    }).code,
    "project_not_found",
  );
  assert.equal(
    failed(accepted, {
      type: "set_allocation",
      projectId,
      allocation: 5 as never,
    }).code,
    "malformed_action",
  );
  assert.equal(
    failed(accepted, {
      type: "set_allocation",
      projectId,
      allocation: "rush",
      extra: true,
    } as unknown as StudioAction).code,
    "malformed_action",
  );

  let review = accepted;
  review = step(review, { type: "advance_day" });
  review = step(review, { type: "advance_day" });
  assert.equal(activeProject(review)?.status, "review");
  assert.equal(
    failed(review, {
      type: "set_allocation",
      projectId,
      allocation: "craft",
    }).code,
    "wrong_project_state",
  );

  const cancelled = step(accepted, {
    type: "cancel_contract",
    projectId,
  });
  assert.equal(
    failed(cancelled, {
      type: "set_allocation",
      projectId,
      allocation: "craft",
    }).code,
    "wrong_project_state",
  );

  const badAllocation = {
    ...accepted,
    projects: [{ ...accepted.projects[0], allocation: "turbo" }],
  } as unknown as StudioState;
  const result = reduceStudio(badAllocation, { type: "advance_day" }, offers);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "invalid_state");
    assert.match(
      result.error.message,
      /allocation must be balanced, rush or craft/,
    );
    assert.equal(result.state, badAllocation);
  }

  const badQuality = {
    ...accepted,
    projects: [{ ...accepted.projects[0], qualityBps: 10001 }],
  } as unknown as StudioState;
  const qualityResult = reduceStudio(
    badQuality,
    { type: "set_paused", paused: false },
    offers,
  );
  assert.equal(qualityResult.ok, false);
  if (!qualityResult.ok)
    assert.match(qualityResult.error.message, /qualityBps/);
  assert.throws(
    () =>
      studioSnapshot({
        ...accepted,
        projects: [{ ...accepted.projects[0], qualityBps: 12.5 }],
      } as unknown as StudioState),
    /qualityBps/,
  );

  const actions: StudioAction[] = [
    { type: "accept_contract", briefId: "base.cafe" },
    {
      type: "set_allocation",
      projectId: "prj_base-cafe-1",
      allocation: "craft",
    },
    { type: "advance_day" },
    {
      type: "set_allocation",
      projectId: "prj_base-cafe-1",
      allocation: "rush",
    },
    { type: "advance_day" },
  ];
  const replayed = replayStudio(11, actions, offers);
  assert.equal(
    studioSnapshot(replayed),
    studioSnapshot(replayStudio(11, actions, offers)),
  );
  assert.equal(replayed.day, 3);
  assert.equal(replayed.projects[0].status, "review");
  assert.equal(replayed.projects[0].allocation, "rush");
  assert.equal(replayed.projects[0].work.spent, 20);
  assert.equal(replayed.projects[0].qualityBps, 8600);
  assert.notEqual(
    studioSnapshot(replayed),
    studioSnapshot(replayStudio(12, actions, offers)),
  );
  assert.notEqual(
    studioSnapshot(replayed),
    studioSnapshot(replayStudio(11, actions.slice(0, 3), offers)),
  );
});

test("allocation quality and deadline change delivery settlement and ledger reconciles", () => {
  let rushed = step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
    allocation: "rush",
  });
  const rushId = activeProject(rushed)!.id;
  rushed = step(rushed, { type: "advance_day" });
  assert.equal(activeProject(rushed)?.status, "review");
  assert.equal(activeProject(rushed)?.qualityBps, 8000);
  const rushFixture = reviewFixture(rushId, "rush");
  rushed = step(rushed, rushFixture.action);
  rushed = step(rushed, { type: "approve_review", projectId: rushId });
  rushed = step(rushed, {
    type: "deliver",
    projectId: rushId,
    versionId: rushFixture.version.id,
  });
  let settlements = rushed.ledger.filter((e) => e.type === "settlement");
  assert.equal(settlements.length, 1);
  assert.equal(settlements[0].cents, 85000 - 17000 - 8500);
  assert.equal(cashCents(rushed), 250000 + 17000 + 59500);
  assert.equal(rushed.projects[0].status, "delivered");
  assert.equal(
    rushed.ledger.reduce((sum, entry) => sum + entry.cents, 0),
    cashCents(rushed) - rushed.openingCents,
  );

  // Balanced work delivered two days late eats the deadline penalty only.
  let late = step(newStudio(9), {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  const lateId = activeProject(late)!.id;
  late = step(late, { type: "advance_day" });
  late = step(late, { type: "advance_day" });
  late = step(late, { type: "advance_day" });
  late = step(late, { type: "advance_day" });
  assert.equal(late.day, 5);
  assert.equal(activeProject(late)?.status, "review");
  const lateFixture = reviewFixture(lateId, "balanced");
  late = step(late, lateFixture.action);
  late = step(late, { type: "approve_review", projectId: lateId });
  late = step(late, {
    type: "deliver",
    projectId: lateId,
    versionId: lateFixture.version.id,
  });
  settlements = late.ledger.filter((e) => e.type === "settlement");
  assert.equal(settlements.length, 1);
  assert.equal(settlements[0].cents, 68000 - 8500);
  assert.equal(cashCents(late), 250000 + 17000 + 59500);
  assert.equal(
    late.ledger.reduce((sum, entry) => sum + entry.cents, 0),
    cashCents(late) - late.openingCents,
  );

  // Craft work takes four days (two late), earning the quality bonus that
  // offsets the deadline penalty.
  let crafted = step(newStudio(3), {
    type: "accept_contract",
    briefId: "base.cafe",
    allocation: "craft",
  });
  const craftId = activeProject(crafted)!.id;
  for (let i = 0; i < 4; i++) crafted = step(crafted, { type: "advance_day" });
  assert.equal(crafted.day, 5);
  assert.equal(activeProject(crafted)?.status, "review");
  assert.equal(activeProject(crafted)?.qualityBps, 10000);
  assert.equal(activeProject(crafted)?.work.spent, 20);
  const craftFixture = reviewFixture(craftId, "craft");
  crafted = step(crafted, craftFixture.action);
  crafted = step(crafted, { type: "approve_review", projectId: craftId });
  crafted = step(crafted, {
    type: "deliver",
    projectId: craftId,
    versionId: craftFixture.version.id,
  });
  settlements = crafted.ledger.filter((e) => e.type === "settlement");
  assert.equal(settlements.length, 1);
  assert.equal(settlements[0].cents, 68000 + 8500 - 8500);
  assert.equal(cashCents(crafted), 335000);
  assert.equal(
    crafted.ledger.reduce((sum, entry) => sum + entry.cents, 0),
    cashCents(crafted) - crafted.openingCents,
  );
});

test("old studio schema v1 saves migrate cleanly and malformed states fail", () => {
  let current = step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  current = step(current, { type: "advance_day" });
  const legacyProject = { ...current.projects[0] } as Record<string, unknown>;
  delete legacyProject.allocation;
  delete legacyProject.qualityBps;
  const { ownedRoomProps: _roomProps, ...base } = current;
  const legacy = {
    ...base,
    schemaVersion: 1,
    projects: [legacyProject],
    ledger: current.ledger.map((entry) => ({ ...entry, schemaVersion: 1 })),
  };

  const migrated = migrateStudioState(legacy);
  assert.equal(STUDIO_SCHEMA_VERSION, 3);
  assert.equal(migrated.schemaVersion, 3);
  assert.equal(migrated.day, 2);
  assert.equal(migrated.projects[0].allocation, "balanced");
  assert.equal(migrated.projects[0].qualityBps, 9000);
  assert.equal(migrated.projects[0].remainingWorkPoints, 10);
  assert.equal(migrated.ledger.length, 1);
  assert.equal(migrated.ledger[0].schemaVersion, 3);
  assert.deepEqual(migrated.ownedRoomProps, []);
  assert.equal(legacy.projects[0].hasOwnProperty("allocation"), false);
  assert.equal(studioSnapshot(migrated), JSON.stringify(migrated));
  assert.deepEqual(migrateStudioState(migrated), migrated);

  assert.throws(
    () => migrateStudioState({ ...legacy, schemaVersion: 4 }),
    /unsupported studio state schemaVersion/,
  );
  assert.throws(
    () => migrateStudioState({ ...legacy, schemaVersion: 1.5 }),
    /unsupported studio state schemaVersion/,
  );
  assert.throws(
    () =>
      migrateStudioState({
        ...legacy,
        projects: [{ ...legacyProject, allocation: "rush" }],
      }),
    /already has v2 allocation/,
  );
  assert.throws(
    () => migrateStudioState({ ...migrated, projects: [legacyProject] }),
    /allocation must be balanced, rush or craft/,
  );
  assert.throws(
    () =>
      migrateStudioState({
        ...migrated,
        projects: [{ ...migrated.projects[0], allocation: "turbo" }],
      }),
    /allocation must be balanced, rush or craft/,
  );
  assert.throws(
    () =>
      migrateStudioState({
        ...migrated,
        projects: [{ ...migrated.projects[0], qualityBps: 10001 }],
      }),
    /qualityBps/,
  );
  assert.throws(
    () =>
      migrateStudioState({
        ...migrated,
        projects: [{ ...migrated.projects[0], qualityBps: 9000.5 }],
      }),
    /qualityBps/,
  );
});

test("studio repository migrates old saves on reload and keeps the allocation decision", async () => {
  const name = `hardly-allocation-test-${process.pid}`;
  let db = new HardlyDatabase(name);
  await db.open();
  try {
    let repo = new StudioRepository(db);
    await repo.createSave({ id: "save_legacy", seed: 42 });
    await repo.applyAction(
      "save_legacy",
      { type: "accept_contract", briefId: "base.cafe" },
      offers,
    );
    await repo.applyAction("save_legacy", { type: "advance_day" }, offers);

    const row = await db.studioSaves.get("save_legacy");
    assert.ok(row);
    const legacyProject = { ...row.studio.projects[0] } as Record<
      string,
      unknown
    >;
    delete legacyProject.allocation;
    delete legacyProject.qualityBps;
    const { ownedRoomProps: _roomProps, ...legacyStudio } = row.studio;
    await db.studioSaves.put({
      ...row,
      studio: {
        ...legacyStudio,
        schemaVersion: 1,
        projects: [legacyProject],
        ledger: row.studio.ledger.map((entry) => ({
          ...entry,
          schemaVersion: 1,
        })),
      },
    } as never);

    db.close();
    db = new HardlyDatabase(name);
    await db.open();
    repo = new StudioRepository(db);

    const migrated = await repo.getSave("save_legacy");
    assert.ok(migrated);
    assert.equal(migrated.studio.schemaVersion, 3);
    assert.equal(migrated.studio.day, 2);
    assert.equal(migrated.studio.projects[0].allocation, "balanced");
    assert.equal(migrated.studio.projects[0].qualityBps, 9000);
    assert.equal(migrated.studio.projects[0].remainingWorkPoints, 10);
    assert.deepEqual(migrated.studio.ownedRoomProps, []);
    assert.equal(migrated.revision, 2);
    assert.equal(migrated.actions.length, 2);

    const persisted = await db.studioSaves.get("save_legacy");
    assert.ok(persisted);
    assert.equal(
      (persisted.studio as { schemaVersion: number }).schemaVersion,
      3,
    );
    assert.equal(persisted.studio.projects[0].allocation, "balanced");

    const reallocated = await repo.applyAction(
      "save_legacy",
      {
        type: "set_allocation",
        projectId: "prj_base-cafe-1",
        allocation: "rush",
      },
      offers,
    );
    assert.equal(reallocated.revision, 3);
    assert.equal(reallocated.studio.projects[0].allocation, "rush");
    assert.equal(reallocated.studio.projects[0].qualityBps, 9000);
    assert.equal(reallocated.actions.at(-1)?.type, "set_allocation");

    db.close();
    db = new HardlyDatabase(name);
    await db.open();
    repo = new StudioRepository(db);
    const reloaded = await repo.getSave("save_legacy");
    assert.ok(reloaded);
    assert.equal(reloaded.studio.projects[0].allocation, "rush");
    assert.equal(reloaded.studio.projects[0].qualityBps, 9000);
    assert.equal(reloaded.actions.at(-1)?.type, "set_allocation");

    const next = await repo.applyAction(
      "save_legacy",
      { type: "advance_day" },
      offers,
    );
    assert.equal(next.studio.day, 3);
    assert.equal(next.studio.projects[0].status, "review");
    assert.equal(next.studio.projects[0].work.spent, 20);
    assert.equal(next.studio.projects[0].qualityBps, 8500);

    const beforeFailure = await repo.getSave("save_legacy");
    await assert.rejects(
      () =>
        repo.applyAction(
          "save_legacy",
          {
            type: "set_allocation",
            projectId: "prj_base-cafe-1",
            allocation: "craft",
          },
          offers,
        ),
      /only change while a project is developing/i,
    );
    const afterFailure = await repo.getSave("save_legacy");
    assert.equal(afterFailure?.revision, beforeFailure?.revision);
    assert.equal(afterFailure?.studio.projects[0].allocation, "rush");
    assert.deepEqual(afterFailure?.actions, beforeFailure?.actions);
  } finally {
    db.close();
    await db.delete();
  }
});
