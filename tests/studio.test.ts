import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  activeProject,
  currentProject,
  cashCents,
  newStudio,
  reduceStudio,
  replayStudio,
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

function reviewFixture(projectId: string) {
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
  return { artifact, version, action };
}

test("accepting a contract posts a 20% deposit and rejects a second active job", () => {
  const fresh = newStudio(42);
  assert.equal(fresh.day, 1);
  assert.equal(cashCents(fresh), 250000);
  assert.equal(fresh.paused, true);
  assert.equal(fresh.speed, 1);

  const accepted = step(fresh, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: [],
  });
  const project = activeProject(accepted);
  assert.ok(project);
  assert.equal(project.id, "prj_base-cafe-1");
  assert.equal(project.contractId, "ctr_base-cafe-1");
  assert.equal(project.status, "developing");
  assert.equal(project.workPoints, 20);
  assert.equal(project.remainingWorkPoints, 20);
  assert.equal(project.acceptedDay, 1);
  assert.equal(project.deadlineDay, 3);
  assert.equal(project.depositCents, 17000);
  assert.equal(accepted.ledger.length, 1);
  assert.equal(accepted.ledger[0].type, "deposit");
  assert.equal(accepted.ledger[0].cents, 17000);
  assert.equal(
    accepted.ledger[0].sourceKey,
    "company:cmp_northlight:contract:ctr_base-cafe-1:deposit",
  );
  assert.equal(cashCents(accepted), 267000);
  assert.notEqual(accepted.rngState, fresh.rngState);

  failed(accepted, { type: "accept_contract", briefId: "base.tasks" });
  failed(fresh, { type: "accept_contract", briefId: "base.missing" });
  failed(fresh, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: ["base.site-contact", "base.site-contact"],
  });
  failed(fresh, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: ["not.an-optional"],
  });

  const withOptional = step(fresh, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: ["base.site-contact"],
  });
  assert.equal(activeProject(withOptional)?.workPoints, 23);
  assert.deepEqual(
    activeProject(withOptional)?.optionalFeatures.map(
      (feature) => feature.testId,
    ),
    ["contact"],
  );
});

test("day ticks apply capped founder work, weekly rent once and pause/speed without time passing", () => {
  let state = step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  const accepted = state;
  assert.equal(state.day, 1);
  assert.equal(activeProject(state)?.remainingWorkPoints, 20);

  state = step(state, { type: "set_paused", paused: false });
  state = step(state, { type: "set_speed", speed: 4 });
  assert.equal(state.day, 1);
  assert.equal(state.rngState, accepted.rngState);
  assert.equal(state.paused, false);
  assert.equal(state.speed, 4);

  state = step(state, { type: "advance_day" });
  assert.equal(state.day, 2);
  assert.equal(activeProject(state)?.remainingWorkPoints, 10);
  assert.equal(activeProject(state)?.work.spent, 10);
  assert.equal(activeProject(state)?.status, "developing");
  assert.equal(state.ledger.length, 1);

  state = step(state, { type: "advance_day" });
  assert.equal(state.day, 3);
  assert.equal(activeProject(state)?.remainingWorkPoints, 0);
  assert.equal(activeProject(state)?.work.spent, 20);
  assert.equal(activeProject(state)?.status, "review");

  state = step(state, { type: "advance_day" });
  assert.equal(state.day, 4);
  assert.equal(activeProject(state)?.work.spent, 20);
  assert.equal(state.ledger.length, 1);

  state = step(state, { type: "advance_week" });
  assert.equal(state.day, 11);
  assert.equal(state.week, 2);
  const rent = state.ledger.filter((entry) => entry.type === "rent");
  assert.equal(rent.length, 1);
  assert.equal(rent[0].cents, -7500);
  assert.equal(rent[0].sourceKey, "company:cmp_northlight:week:2:rent");
  assert.equal(cashCents(state), 250000 + 17000 - 7500);

  const later = step(state, { type: "advance_day" });
  assert.equal(later.day, 12);
  assert.equal(later.ledger.filter((entry) => entry.type === "rent").length, 1);

  state = step(state, { type: "advance_week" });
  assert.equal(state.day, 18);
  assert.equal(state.week, 3);
  assert.equal(state.ledger.filter((entry) => entry.type === "rent").length, 2);
  assert.equal(
    new Set(state.ledger.map((entry) => entry.sourceKey)).size,
    state.ledger.length,
  );
  assert.equal(
    cashCents(state),
    state.openingCents +
      state.ledger.reduce((sum, entry) => sum + entry.cents, 0),
  );
  studioSnapshot(state);
});

test("review, approval and delivery pin the exact starter version and settle once", () => {
  let state = step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  state = step(state, { type: "advance_day" });
  state = step(state, { type: "advance_day" });
  const project = activeProject(state);
  assert.ok(project);
  assert.equal(project.status, "review");

  failed(state, { type: "approve_review", projectId: project.id });
  const fixture = reviewFixture(project.id);
  failed(state, {
    type: "attach_artifact",
    projectId: project.id,
    artifactId: "art_cafe-1",
    versionId: "ver_cafe-1-1",
    digest: fixture.version.digest,
    checks: [{ id: "hours", label: "Hours", result: "pass", evidence: "ok" }],
  });

  state = step(state, fixture.action);
  let reviewed = activeProject(state);
  assert.ok(reviewed);
  assert.equal(reviewed.candidateVersionId, "ver_cafe-1-1");
  assert.equal(reviewed.artifactId, "art_cafe-1");
  assert.equal(reviewed.artifactDigest, fixture.version.digest);
  assert.equal(reviewed.review?.approvedDay, null);
  assert.equal(
    reviewed.review?.checks.every((check) => check.result === "pass"),
    true,
  );
  assert.equal(state.ledger.length, 1);

  failed(state, {
    type: "attach_artifact",
    projectId: project.id,
    artifactId: "art_cafe-1",
    versionId: "ver_cafe-1-2",
    digest: fixture.version.digest,
    checks:
      fixture.action.type === "attach_artifact" ? fixture.action.checks : [],
  });

  state = step(state, { type: "approve_review", projectId: project.id });
  reviewed = activeProject(state);
  assert.ok(reviewed);
  assert.equal(reviewed.status, "accepted");
  assert.equal(reviewed.approvedVersionId, "ver_cafe-1-1");
  assert.equal(reviewed.review?.approvedDay, 3);
  assert.equal(cashCents(state), 267000);

  failed(state, {
    type: "deliver",
    projectId: project.id,
    versionId: "ver_wrong-1",
  });
  state = step(state, {
    type: "deliver",
    projectId: project.id,
    versionId: "ver_cafe-1-1",
  });
  const delivered = state.projects[0];
  assert.equal(delivered.status, "delivered");
  assert.equal(delivered.contractStatus, "settled");
  assert.equal(delivered.settlementKey, "contract:ctr_base-cafe-1:settlement");
  const settlement = state.ledger.filter(
    (entry) => entry.type === "settlement",
  );
  assert.equal(settlement.length, 1);
  assert.equal(settlement[0].cents, 68000);
  assert.equal(cashCents(state), 335000);
  assert.equal(
    state.ledger.reduce((sum, entry) => sum + entry.cents, 0),
    cashCents(state) - state.openingCents,
  );
  const balance = cashCents(state);
  const duplicate = failed(state, {
    type: "deliver",
    projectId: project.id,
    versionId: "ver_cafe-1-1",
  });
  assert.equal(duplicate.code, "wrong_project_state");
  assert.equal(cashCents(state), balance);
  assert.equal(
    state.ledger.filter((entry) => entry.type === "settlement").length,
    1,
  );

  // A settled project frees the founder to accept the next contract.
  const next = step(state, { type: "accept_contract", briefId: "base.tasks" });
  assert.equal(currentProject(next)?.briefId, "base.tasks");
  const latest = {
    ...delivered,
    id: "prj_second",
    approvedVersionId: "ver_second",
  };
  assert.equal(
    currentProject({ ...state, projects: [delivered, latest] }),
    latest,
  );
});

test("cancelling refunds the deposit once and keeps replay deterministic", () => {
  let state = step(newStudio(7), {
    type: "accept_contract",
    briefId: "base.tasks",
  });
  assert.equal(cashCents(state), 250000 + 25000);
  state = step(state, { type: "advance_day" });
  state = step(state, {
    type: "cancel_contract",
    projectId: "prj_base-tasks-1",
  });
  assert.equal(state.projects[0].status, "cancelled");
  assert.equal(state.projects[0].contractStatus, "cancelled");
  assert.equal(cashCents(state), 250000);
  const refunds = state.ledger.filter((entry) => entry.type === "refund");
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].cents, -25000);
  failed(state, { type: "cancel_contract", projectId: "prj_base-tasks-1" });
  failed(state, {
    type: "deliver",
    projectId: "prj_base-tasks-1",
    versionId: "ver_base-tasks-1-1",
  });
  assert.equal(activeProject(state), null);

  const actions: StudioAction[] = [
    { type: "accept_contract", briefId: "base.cafe" },
    { type: "set_speed", speed: 4 },
    { type: "advance_day" },
    { type: "advance_day" },
  ];
  assert.equal(
    studioSnapshot(replayStudio(42, actions, offers)),
    studioSnapshot(replayStudio(42, actions, offers)),
  );
  assert.notEqual(
    studioSnapshot(replayStudio(42, actions, offers)),
    studioSnapshot(replayStudio(43, actions, offers)),
  );
  failed(state, {
    type: "advance_day",
    extra: true,
  } as unknown as StudioAction);
  failed({ ...state, day: 8 } as StudioState, { type: "advance_day" });
});

test("studio repository persists actions, reload, artifact link and no duplicate weekly tick", async () => {
  const name = `hardly-studio-test-${process.pid}`;
  let db = new HardlyDatabase(name);
  await db.open();
  try {
    let repo = new StudioRepository(db);
    const created = await repo.createSave({ id: "save_main", seed: 42 });
    assert.equal(created.revision, 0);
    assert.equal(created.studio.day, 1);
    assert.equal(cashCents(created.studio), 250000);
    await assert.rejects(
      () => repo.createSave({ id: "save_main", seed: 42 }),
      /already exists/,
    );

    await repo.applyAction(
      "save_main",
      { type: "set_paused", paused: false },
      offers,
    );
    await repo.applyAction(
      "save_main",
      { type: "accept_contract", briefId: "base.cafe" },
      offers,
    );
    await repo.applyAction("save_main", { type: "advance_day" }, offers);
    await repo.applyAction("save_main", { type: "advance_day" }, offers);
    const waiting = await repo.getSave("save_main");
    assert.ok(waiting);
    assert.equal(waiting.revision, 4);
    assert.equal(waiting.studio.day, 3);
    assert.equal(waiting.actions.length, 4);
    assert.equal(waiting.studio.projects[0].status, "review");
    assert.equal(activeProject(waiting.studio)?.candidateVersionId, null);

    const projectId = waiting.studio.projects[0].id;
    const fixture = reviewFixture(projectId);
    const bad = { ...fixture.action, digest: "0".repeat(64) };
    await assert.rejects(
      () =>
        repo.attachArtifact(
          "save_main",
          fixture.artifact,
          fixture.version,
          bad as StudioAction,
          offers,
        ),
      /pin the exact artifact version/,
    );
    assert.equal(await db.artifacts.count(), 0);
    assert.equal(await db.versions.count(), 0);
    assert.equal((await repo.getSave("save_main"))?.revision, 4);

    const other = artifactVersionInput({
      id: "ver_cafe-1-2",
      artifactId: fixture.artifact.id,
      provenance: fixture.version.provenance,
      files: starterForOffer(cafe, "B"),
    });
    await assert.rejects(
      () =>
        repo.attachArtifact(
          "save_main",
          fixture.artifact,
          fixture.version,
          fixture.action,
          offers,
          fixture.version,
        ),
      /distinct alternative/,
    );
    assert.equal(await db.versions.count(), 0);
    const attached = await repo.attachArtifact(
      "save_main",
      fixture.artifact,
      fixture.version,
      fixture.action,
      offers,
      other,
    );
    assert.equal(attached.revision, 5);
    assert.equal(
      attached.studio.projects[0].candidateVersionId,
      fixture.version.id,
    );
    const storedArtifact = await db.artifacts.get(fixture.artifact.id);
    assert.equal(storedArtifact?.latestVersionId, fixture.version.id);
    assert.equal(
      (await db.versions.get(fixture.version.id))?.digest,
      fixture.version.digest,
    );

    db.close();
    db = new HardlyDatabase(name);
    await db.open();
    repo = new StudioRepository(db);
    const reloaded = await repo.getSave("save_main");
    assert.ok(reloaded);
    assert.equal(reloaded.studio.day, 3);
    assert.equal(
      reloaded.studio.projects[0].candidateVersionId,
      fixture.version.id,
    );
    assert.equal(reloaded.actions.length, 5);
    assert.equal((await db.versions.get(other.id))?.digest, other.digest);
    assert.equal(
      studioSnapshot(replayStudio(42, reloaded.actions, offers)),
      studioSnapshot(reloaded.studio),
    );

    await repo.applyAction(
      "save_main",
      { type: "approve_review", projectId },
      offers,
    );
    await assert.rejects(() =>
      repo.applyAction(
        "save_main",
        { type: "deliver", projectId, versionId: other.id },
        offers,
      ),
    );
    await repo.applyAction(
      "save_main",
      { type: "deliver", projectId, versionId: fixture.version.id },
      offers,
    );
    let delivered = await repo.getSave("save_main");
    assert.ok(delivered);
    assert.equal(delivered.studio.projects[0].status, "delivered");
    assert.equal(
      delivered.studio.projects[0].approvedVersionId,
      fixture.version.id,
    );
    assert.equal(cashCents(delivered.studio), 335000);
    assert.equal(
      delivered.studio.ledger.filter((entry) => entry.type === "settlement")
        .length,
      1,
    );

    // Walk to the first weekly boundary, reload, and ensure the tick is durable.
    let state = delivered.studio;
    while (state.day < 8) state = step(state, { type: "advance_day" });
    // Persist via repository so reload checks stored state; advance_week from 3 to 10 covered one boundary.
    let current = delivered;
    for (let i = 0; i < state.day - delivered.studio.day; i++)
      current = await repo.applyAction(
        "save_main",
        { type: "advance_day" },
        offers,
      );
    assert.equal(current.studio.day, 8);
    assert.equal(current.studio.week, 2);
    assert.equal(
      current.studio.ledger.filter((entry) => entry.type === "rent").length,
      1,
    );

    db.close();
    db = new HardlyDatabase(name);
    await db.open();
    repo = new StudioRepository(db);
    const afterReload = await repo.getSave("save_main");
    assert.ok(afterReload);
    const next = await repo.applyAction(
      "save_main",
      { type: "advance_day" },
      offers,
    );
    assert.equal(next.studio.day, 9);
    assert.equal(
      next.studio.ledger.filter((entry) => entry.type === "rent").length,
      1,
    );
    assert.equal(cashCents(next.studio), 335000 - 7500);

    await assert.rejects(
      () =>
        repo.applyAction(
          "save_main",
          { type: "approve_review", projectId },
          offers,
        ),
      /Project is not in review|not found|no.*review/i,
    );
    const afterFailure = await repo.getSave("save_main");
    assert.equal(afterFailure?.revision, next.revision);
    assert.equal(
      cashCents(afterFailure?.studio as StudioState),
      cashCents(next.studio),
    );
  } finally {
    db.close();
    await db.delete();
  }
});

test("a project has two revisions, later edits spend a day, and stale or invalid designs never commit", () => {
  const actions: StudioAction[] = [
    { type: "accept_contract", briefId: cafe.briefId },
    { type: "advance_day" },
    { type: "advance_day" },
  ];
  let state = replayStudio(42, actions, offers);
  const projectId = activeProject(state)!.id;
  const save = (serial: number, headline: string) =>
    ({
      type: "save_design",
      projectId,
      serial,
      revision: serial > 0,
      draft: {
        direction: "A",
        model: "auto",
        id: "job_00000000-0000-4000-8000-" + String(serial).padStart(12, "0"),
        design: { headline, palette: "ocean", feature: "search" },
      },
    }) as const;
  function apply(a: StudioAction) {
    actions.push(a);
    state = step(state, a);
  }
  apply(save(0, "First draft"));
  failed(state, save(0, "Late reply"));
  failed(state, save(1, "First draft"));
  failed(state, save(1, "<b>Unsafe</b>"));
  failed(state, { ...save(1, "New copy"), revision: false });
  apply(save(1, "Fresh bread"));
  apply(save(2, "Fresh coffee"));
  assert.equal(state.day, 3);
  assert.equal(activeProject(state)!.creative?.edits, 2);
  apply({
    type: "save_design",
    projectId,
    serial: 3,
    draft: null,
    revision: false,
  });
  assert.equal(activeProject(state)!.creative?.edits, 2);
  failed(state, { ...save(4, "Morning rush"), revision: false });
  apply(save(4, "Morning rush"));
  assert.equal(state.day, 4);
  assert.equal(activeProject(state)!.deadlineDay, 3);
  failed(state, save(4, "Repeat"));
  const fixture = reviewFixture(projectId);
  failed(state, fixture.action);
  apply({ ...fixture.action, designSerial: 5 });
  failed(state, save(5, "Too late"));
  assert.deepEqual(replayStudio(42, actions, offers), state);
});
