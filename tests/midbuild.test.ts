import test from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  activeProject,
  allocationPreview,
  midbuildDecision,
  migrateStudioState,
  newStudio,
  qualityAdjustmentCents,
  reduceStudio,
  stateProblem,
  type StudioAction,
  type StudioOffer,
  type StudioState,
} from "../packages/core/src/studio.ts";
import {
  MIDBUILD_FEE_BONUS_BPS,
  MIDBUILD_POLISH_EXTRA_DAYS,
  MIDBUILD_POLISH_WORK_POINTS,
  MIDBUILD_RECEPTION_SWING,
  MIDBUILD_UNDECIDED_PENALTY,
  midbuildTrimPoints,
} from "../packages/core/src/midbuild.ts";
import { latestReception } from "../packages/core/src/reception.ts";
import {
  artifactInput,
  artifactVersionInput,
  checkStarterFiles,
  starterForOffer,
} from "../packages/artifacts/src/index.ts";

const offers = studioOffers();
const cafe = offers.find((offer) => offer.briefId === "base.cafe")!;

function step(state: StudioState, action: StudioAction): StudioState {
  const result = reduceStudio(state, action, offers);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
}

function attachAction(offer: StudioOffer, projectId: string): StudioAction {
  const files = starterForOffer(offer);
  const checks = checkStarterFiles(files, offer.tests);
  const safeId = offer.briefId.replace(/[^a-zA-Z0-9]+/g, "-");
  const artifactId = "art_" + safeId;
  const versionId = "ver_" + safeId + "-1";
  const version = artifactVersionInput({
    id: versionId,
    artifactId,
    files,
    provenance: {
      source: "starter",
      recipeId: offer.briefId,
      recipeVersion: "1.0.0",
      packVersions: { base: "1.0.0" },
      model: null,
      jobId: null,
    },
    evidenceRefs: offer.tests,
  });
  artifactInput({
    id: artifactId,
    title: offer.title,
    profile: offer.kind,
    createdAtDay: 1,
    ownerSaveId: "save_main",
  });
  return {
    type: "attach_artifact",
    projectId,
    artifactId,
    versionId,
    digest: version.digest,
    checks,
  };
}

function deliver(
  state: StudioState,
  offer: StudioOffer,
  option?: "polish" | "trim",
): StudioState {
  let next = step(state, {
    type: "accept_contract",
    briefId: offer.briefId,
    optionalFeatureIds: [],
  });
  if (option) {
    const projectId = activeProject(next)!.id;
    next = step(next, { type: "decide_midbuild", projectId, option });
  }
  return finish(next, offer);
}

function finish(state: StudioState, offer: StudioOffer): StudioState {
  let next = state;
  let guard = 0;
  while (activeProject(next)?.status === "developing" && guard++ < 80)
    next = step(next, { type: "advance_day" });
  const project = activeProject(next)!;
  assert.equal(project.status, "review");
  next = step(next, attachAction(offer, project.id));
  next = step(next, { type: "approve_review", projectId: project.id });
  const approved = activeProject(next)!;
  return step(next, {
    type: "deliver",
    projectId: approved.id,
    versionId: approved.approvedVersionId!,
  });
}

test("every accepted client project surfaces one mid-build call with both option previews", () => {
  for (const offer of offers.filter(
    (item) => !item.briefId.startsWith("arcade."),
  )) {
    const state = step(newStudio(42), {
      type: "accept_contract",
      briefId: offer.briefId,
      optionalFeatureIds: [],
    });
    const project = activeProject(state)!;
    assert.ok(project.midbuild, offer.briefId + " offered a mid-build call");
    assert.equal(project.midbuild.offeredDay, state.day);
    assert.equal(project.midbuild.option, null);
    const view = midbuildDecision(state, project.id);
    assert.ok(view);
    assert.equal(view.chosen, null);
    assert.equal(view.options.length, 2);
    assert.deepEqual(
      view.options.map((option) => option.id),
      ["polish", "trim"],
    );
  }

  const state = step(newStudio(42), {
    type: "accept_contract",
    briefId: cafe.briefId,
    optionalFeatureIds: [],
  });
  const before = JSON.stringify(state);
  const project = activeProject(state)!;
  const forecast = allocationPreview(state, project.id);
  const rawScore = Math.round(forecast.projectedQualityBps / 100);
  const view = midbuildDecision(state, project.id)!;
  const polish = view.options.find((option) => option.id === "polish")!;
  const trim = view.options.find((option) => option.id === "trim")!;

  const feeBonus = Math.floor(
    (project.feeCents * MIDBUILD_FEE_BONUS_BPS) / 10000,
  );
  assert.equal(polish.label, "Add a signature polish pass");
  assert.equal(polish.feeDeltaCents, feeBonus);
  assert.equal(polish.feeCents, project.feeCents + feeBonus);
  assert.equal(polish.workDelta, MIDBUILD_POLISH_WORK_POINTS);
  assert.equal(
    polish.remainingWorkPoints,
    project.remainingWorkPoints + MIDBUILD_POLISH_WORK_POINTS,
  );
  assert.equal(
    polish.finishDay,
    state.day +
      Math.ceil(polish.remainingWorkPoints / forecast.workPointsPerDay),
  );
  assert.equal(
    polish.deadlineDay,
    project.deadlineDay + MIDBUILD_POLISH_EXTRA_DAYS,
  );
  assert.equal(polish.lateDays, 0);
  assert.equal(
    polish.score,
    Math.min(100, rawScore + MIDBUILD_RECEPTION_SWING),
  );
  assert.equal(polish.outcome, "hit");
  assert.match(polish.detail, /finish day/);
  assert.match(polish.detail, /reception/);

  assert.equal(trim.label, "Trim scope to ship sooner");
  assert.equal(trim.feeDeltaCents, 0);
  assert.equal(trim.feeCents, project.feeCents);
  assert.equal(
    trim.workDelta,
    -midbuildTrimPoints(project.remainingWorkPoints, forecast.workPointsPerDay),
  );
  assert.equal(trim.finishDay, forecast.projectedFinishDay - 1);
  assert.equal(trim.deadlineDay, project.deadlineDay);
  assert.equal(trim.lateDays, 0);
  assert.equal(trim.score, Math.max(0, rawScore - MIDBUILD_RECEPTION_SWING));
  assert.equal(trim.outcome, "solid");
  assert.match(trim.detail, /reception/);

  assert.equal(view.undecided.penalty, MIDBUILD_UNDECIDED_PENALTY);
  assert.equal(
    view.undecided.score,
    Math.max(0, rawScore - MIDBUILD_UNDECIDED_PENALTY),
  );
  assert.match(view.undecided.detail, /No answer before the build finishes/);
  assert.match(view.undecided.detail, /ships as planned/);
  assert.match(view.undecided.detail, /docks 5 reception points/);

  // Previewing is pure and deterministic.
  assert.equal(JSON.stringify(state), before);
  assert.equal(stateProblem(state), null);
  assert.deepEqual(midbuildDecision(state, project.id), view);
});

test("signature polish records the choice, raises fee and work, and lifts reception", () => {
  let state = step(newStudio(42), {
    type: "accept_contract",
    briefId: cafe.briefId,
    optionalFeatureIds: [],
  });
  const project = activeProject(state)!;
  const forecast = allocationPreview(state, project.id);
  const rawScore = Math.round(forecast.projectedQualityBps / 100);
  const view = midbuildDecision(state, project.id)!;
  const polish = view.options.find((option) => option.id === "polish")!;
  state = step(state, {
    type: "decide_midbuild",
    projectId: project.id,
    option: "polish",
  });
  const chosen = activeProject(state)!;
  assert.equal(chosen.midbuild!.option, "polish");
  assert.equal(chosen.midbuild!.decidedDay, state.day);
  assert.equal(chosen.feeCents, polish.feeCents);
  assert.equal(
    chosen.deadlineDay,
    project.deadlineDay + MIDBUILD_POLISH_EXTRA_DAYS,
  );
  assert.equal(
    chosen.workPoints,
    project.workPoints + MIDBUILD_POLISH_WORK_POINTS,
  );
  assert.equal(
    chosen.remainingWorkPoints,
    project.remainingWorkPoints + MIDBUILD_POLISH_WORK_POINTS,
  );
  assert.equal(
    chosen.work.gross,
    project.work.gross + MIDBUILD_POLISH_WORK_POINTS,
  );
  assert.equal(stateProblem(state), null);
  assert.equal(midbuildDecision(state, project.id)!.chosen, "polish");
  assert.equal(
    midbuildDecision(state, project.id)!.chosenLabel,
    "Add a signature polish pass",
  );

  const rejected = reduceStudio(
    state,
    { type: "decide_midbuild", projectId: project.id, option: "trim" },
    offers,
  );
  assert.equal(rejected.ok, false);
  assert.equal(rejected.state, state);

  const shipped = finish(state, cafe);
  const reception = latestReception(shipped)!;
  assert.equal(reception.lateDays, 0);
  assert.equal(
    reception.score,
    Math.min(100, rawScore + MIDBUILD_RECEPTION_SWING),
  );
  assert.equal(reception.outcome, "hit");
  const delivered = shipped.projects.find((p) => p.id === project.id)!;
  assert.equal(delivered.settlementKey !== null, true);
  const settlement = shipped.ledger.find(
    (entry) =>
      entry.sourceKey ===
      `company:${shipped.companyId}:contract:${delivered.contractId}:settlement`,
  )!;
  assert.equal(
    settlement.cents,
    delivered.feeCents -
      delivered.depositCents +
      qualityAdjustmentCents(delivered.feeCents, delivered.qualityBps),
  );
});

test("trim scope records the choice, ships with less work, and lowers reception", () => {
  let state = step(newStudio(42), {
    type: "accept_contract",
    briefId: cafe.briefId,
    optionalFeatureIds: [],
  });
  const project = activeProject(state)!;
  const forecast = allocationPreview(state, project.id);
  const rawScore = Math.round(forecast.projectedQualityBps / 100);
  const view = midbuildDecision(state, project.id)!;
  const trim = view.options.find((option) => option.id === "trim")!;
  const trimmedPoints = -trim.workDelta;
  assert.ok(trimmedPoints > 0);
  assert.ok(trim.finishDay < forecast.projectedFinishDay);
  state = step(state, {
    type: "decide_midbuild",
    projectId: project.id,
    option: "trim",
  });
  const chosen = activeProject(state)!;
  assert.equal(chosen.midbuild!.option, "trim");
  assert.equal(chosen.midbuild!.decidedDay, state.day);
  assert.equal(chosen.feeCents, project.feeCents);
  assert.equal(chosen.workPoints, project.workPoints - trimmedPoints);
  assert.equal(
    chosen.remainingWorkPoints,
    project.remainingWorkPoints - trimmedPoints,
  );
  assert.equal(chosen.work.gross, project.work.gross - trimmedPoints);
  assert.ok(chosen.remainingWorkPoints >= 1);
  assert.equal(stateProblem(state), null);

  const shipped = finish(state, cafe);
  const reception = latestReception(shipped)!;
  assert.equal(reception.lateDays, 0);
  assert.equal(
    reception.score,
    Math.max(0, rawScore - MIDBUILD_RECEPTION_SWING),
  );
  assert.equal(reception.outcome, "solid");
  assert.match(reception.clientReply, /does the job/);
  assert.equal(reception.fanGain, 4);
});

test("ignoring the call docks reception and legacy saves without a call keep their score", () => {
  const shipped = deliver(newStudio(42), cafe);
  const reception = latestReception(shipped)!;
  const project = shipped.projects[0];
  assert.equal(project.midbuild!.option, null);
  assert.equal(project.midbuild!.decidedDay, null);
  assert.equal(
    reception.score,
    Math.round((project.qualityBps / 10000) * 100) - MIDBUILD_UNDECIDED_PENALTY,
  );
  const view = midbuildDecision(shipped, project.id)!;
  assert.equal(view.chosen, null);
  assert.equal(view.undecided.score, reception.score);

  const lateAction = reduceStudio(
    shipped,
    { type: "decide_midbuild", projectId: project.id, option: "polish" },
    offers,
  );
  assert.equal(lateAction.ok, false);
  assert.equal(lateAction.state, shipped);

  const legacy = structuredClone(shipped);
  delete legacy.projects[0].midbuild;
  assert.equal(stateProblem(legacy), null);
  assert.equal(migrateStudioState(legacy), legacy);
  assert.equal(
    latestReception(legacy)!.score,
    Math.round((project.qualityBps / 10000) * 100),
  );
  assert.equal(midbuildDecision(legacy, project.id), null);
});

test("malformed mid-build records and choices are rejected without changing state", () => {
  const state = step(newStudio(42), {
    type: "accept_contract",
    briefId: cafe.briefId,
    optionalFeatureIds: [],
  });
  const project = activeProject(state)!;
  const before = JSON.stringify(state);
  for (const action of [
    {
      type: "decide_midbuild",
      projectId: project.id,
      option: "polish",
      extra: true,
    },
    { type: "decide_midbuild", projectId: project.id, option: "rush" },
    { type: "decide_midbuild", projectId: "prj_missing", option: "polish" },
  ]) {
    const result = reduceStudio(state, action as StudioAction, offers);
    assert.equal(result.ok, false);
    assert.equal(result.state, state);
  }
  assert.equal(JSON.stringify(state), before);

  for (const bad of [
    { offeredDay: 0, option: null, decidedDay: null },
    { offeredDay: 1, option: null, decidedDay: 1 },
    { offeredDay: 1, option: "polish", decidedDay: null },
    { offeredDay: 1, option: "polish", decidedDay: 99 },
    { offeredDay: 1, option: "trim", decidedDay: 1, extra: true },
  ]) {
    const broken = structuredClone(state);
    broken.projects[0].midbuild = bad as never;
    assert.equal(stateProblem(broken), "Invalid mid-build decision");
    assert.throws(
      () => migrateStudioState(broken),
      /Invalid mid-build decision/,
    );
  }
});
