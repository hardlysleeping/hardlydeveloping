import { studioMoment } from "../apps/game/src/lib/moment.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  FOUNDER_WORK_POINTS_PER_DAY,
  PRODUCTION_ALLOCATIONS,
  allocationPreview,
  newStudio,
  reduceStudio,
  type StudioAction,
  type StudioState,
} from "../packages/core/src/studio.ts";
import {
  artifactInput,
  artifactVersionInput,
} from "../packages/artifacts/src/manifest.ts";
import {
  checkStarterFiles,
  starterForOffer,
} from "../packages/artifacts/src/starter.ts";
import {
  buildAllocationPopup,
  buildBriefPopup,
  buildOfferCards,
  buildStageModel,
  buildTimeControls,
  buildWorkPopup,
  type StageOfferCard,
} from "../apps/game/src/lib/popups.ts";

const offers = studioOffers();
const cafe = offers.find((offer) => offer.briefId === "base.cafe")!;
const tasks = offers.find((offer) => offer.briefId === "base.tasks")!;

function step(state: StudioState, action: StudioAction): StudioState {
  const result = reduceStudio(state, action, offers);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
}

function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function attachAction(projectId: string, failing = false): StudioAction {
  const files = starterForOffer(cafe);
  const checks = checkStarterFiles(files, cafe.tests).map((check, index) =>
    failing && index === 0 ? { ...check, result: "fail" as const } : check,
  );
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
  return {
    type: "attach_artifact",
    projectId,
    artifactId,
    versionId,
    digest: version.digest,
    checks,
  };
}

function acceptedCafe(allocation?: "balanced" | "rush" | "craft"): StudioState {
  return step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: [],
    ...(allocation ? { allocation } : {}),
  });
}

function workCompleteCafe(failing = false): StudioState {
  let state = acceptedCafe();
  state = step(state, { type: "advance_day" });
  state = step(state, { type: "advance_day" });
  const project = state.projects[0];
  return step(state, attachAction(project.id, failing));
}

function reviewCafe(): StudioState {
  const state = workCompleteCafe();
  return step(state, {
    type: "approve_review",
    projectId: state.projects[0].id,
  });
}

function deliveredCafe(): StudioState {
  const state = reviewCafe();
  const project = state.projects[0];
  return step(state, {
    type: "deliver",
    projectId: project.id,
    versionId: project.approvedVersionId!,
  });
}

test("offer cards and brief popup show real scope, deadline, fee and accept actions", () => {
  const fresh = newStudio(42);
  const before = plain(fresh);
  const cards = buildOfferCards(fresh, offers);
  assert.equal(cards.length, offers.length);
  const cafeCard = cards.find(
    (card) => card.briefId === "base.cafe",
  ) as StageOfferCard;
  assert.ok(cafeCard);
  assert.equal(cafeCard.title, "Early Bird");
  assert.equal(cafeCard.client, cafe.client);
  assert.equal(cafeCard.kindLabel, "Service site");
  assert.equal(cafeCard.feeLabel, "$850");
  assert.equal(cafeCard.deadlineLabel, "2 target days");
  const expectedWorkDays = Math.ceil(
    (cafe.baseWorkPoints +
      cafe.requiredFeatures.reduce(
        (sum, feature) => sum + feature.workPoints,
        0,
      )) /
      FOUNDER_WORK_POINTS_PER_DAY,
  );
  assert.equal(cafeCard.workDaysLabel, `${expectedWorkDays} work days`);
  assert.match(cafeCard.optionalLabel ?? "", /1 optional/);
  assert.equal(cafeCard.statusLabel, null);
  assert.equal(cafeCard.current, false);
  assert.equal(cafeCard.delivered, false);

  const brief = buildBriefPopup(fresh, offers, "base.cafe", {});
  assert.ok(brief);
  assert.equal(brief.title, "Early Bird");
  assert.equal(brief.kindLabel, "Service site");
  assert.equal(brief.audience, cafe.audience);
  assert.equal(brief.need, cafe.need);
  assert.deepEqual(brief.constraints, cafe.constraints);
  assert.equal(brief.targetDaysLabel, "2 target days");
  assert.equal(brief.deadlineLabel, "Day 3 · 2 target days");
  assert.equal(brief.feeLabel, "$850");
  assert.equal(brief.depositLabel, "$170");
  assert.equal(brief.balanceLabel, "$680");
  assert.equal(brief.feeDetailLabel, "Fee $850 · deposit $170 · balance $680");
  assert.equal(brief.workDaysLabel, `${expectedWorkDays} work days`);
  assert.equal(brief.requiredFeatures.length, 3);
  assert.equal(brief.requiredFeatures[0].title, "Visible opening hours");
  assert.equal(brief.optionalFeatures.length, 1);
  assert.equal(brief.optionalFeatures[0].selected, false);
  assert.equal(brief.currentProjectId, null);
  assert.equal(brief.canAccept, true);
  assert.equal(brief.acceptLabel, "Accept Early Bird");
  assert.deepEqual(brief.acceptAction, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: [],
  });
  assert.equal(brief.blockedReason, null);

  // Optional scope is normalized, deduped and dispatched through the reducer.
  const withOptional = buildBriefPopup(fresh, offers, "base.cafe", {
    "base.cafe": ["base.site-contact", "base.site-contact", "not-a-feature"],
  });
  assert.ok(withOptional);
  assert.deepEqual(withOptional.selectedOptionalIds, ["base.site-contact"]);
  assert.equal(withOptional.optionalFeatures[0].selected, true);
  assert.deepEqual(withOptional.acceptAction, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: ["base.site-contact"],
  });
  const accepted = reduceStudio(fresh, withOptional.acceptAction!, offers);
  assert.equal(accepted.ok, true);
  if (accepted.ok) assert.equal(accepted.state.projects[0].workPoints, 23);

  // Building models never mutates or advances the state.
  assert.deepEqual(plain(fresh), before);
  assert.equal(buildBriefPopup(fresh, offers, "missing.brief", {}), null);
});

test("brief popup blocks competing contracts and allows another delivered contract", () => {
  const developing = acceptedCafe();
  const currentBrief = buildBriefPopup(developing, offers, "base.cafe", {});
  assert.ok(currentBrief);
  assert.equal(currentBrief.canAccept, false);
  assert.equal(currentBrief.acceptLabel, null);
  assert.equal(currentBrief.acceptAction, null);
  assert.equal(currentBrief.currentProjectId, "prj_base-cafe-1");
  assert.equal(currentBrief.blockedReason, "Current contract");

  const otherBrief = buildBriefPopup(developing, offers, "base.tasks", {});
  assert.ok(otherBrief);
  assert.equal(otherBrief.canAccept, false);
  assert.equal(otherBrief.acceptLabel, null);
  assert.equal(otherBrief.acceptAction, null);
  assert.equal(otherBrief.currentProjectId, null);
  assert.match(otherBrief.blockedReason ?? "", /Finish or cancel Early Bird/);
  assert.equal(otherBrief.title, tasks.title);

  const developingCards = buildOfferCards(developing, offers);
  const currentCard = developingCards.find(
    (card) => card.briefId === "base.cafe",
  )!;
  assert.equal(currentCard.current, true);
  assert.equal(currentCard.statusLabel, "Current contract");
  assert.equal(
    developingCards.find((card) => card.briefId === "base.tasks")!.statusLabel,
    null,
  );

  const delivered = deliveredCafe();
  const again = buildBriefPopup(delivered, offers, "base.cafe", {});
  assert.ok(again);
  assert.equal(again.canAccept, true);
  assert.equal(again.acceptLabel, "Take another Early Bird contract");
  assert.deepEqual(again.acceptAction, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: [],
  });
  const deliveredCards = buildOfferCards(delivered, offers);
  const deliveredCard = deliveredCards.find(
    (card) => card.briefId === "base.cafe",
  )!;
  assert.equal(deliveredCard.delivered, true);
  assert.equal(deliveredCard.statusLabel, "Delivered");
  assert.equal(deliveredCard.current, false);

  const next = reduceStudio(delivered, again.acceptAction!, offers);
  assert.equal(next.ok, true);
  if (next.ok) assert.equal(next.state.projects.length, 2);
});

test("allocation popup previews cost and risk with allocationPreview and dispatches set_allocation", () => {
  const state = acceptedCafe();
  const before = plain(state);
  const projectId = state.projects[0].id;
  const popup = buildAllocationPopup(state, projectId);
  assert.ok(popup);
  assert.equal(popup.projectId, projectId);
  assert.equal(popup.projectTitle, "Early Bird");
  assert.equal(popup.statusLabel, "In development");
  assert.equal(popup.currentId, "balanced");
  assert.equal(popup.currentLabel, "Balanced");
  assert.equal(popup.canChoose, true);
  assert.match(popup.summaryLabel, /Balanced · 10 pts\/day · quality 90%/);
  assert.deepEqual(
    popup.options.map((option) => option.id),
    PRODUCTION_ALLOCATIONS.map((profile) => profile.id),
  );

  for (const option of popup.options) {
    const preview = allocationPreview(state, projectId, option.id);
    assert.equal(option.label, preview.label);
    assert.equal(option.description, preview.description);
    assert.equal(option.workPointsPerDay, preview.workPointsPerDay);
    assert.equal(
      option.qualityPercent,
      Math.round(preview.projectedQualityBps / 100),
    );
    assert.equal(option.deadlineRiskLabel, preview.deadlineRiskLabel);
    assert.equal(option.projectedFinishDay, preview.projectedFinishDay);
    assert.equal(option.projectedLateDays, preview.projectedLateDays);
    assert.equal(
      option.projectedSettlementLabel,
      `$${(preview.projectedSettlementCents / 100).toLocaleString("en-US")}`,
    );
    assert.equal(
      option.projectedSettlementCents,
      preview.projectedSettlementCents,
    );
    assert.equal(option.current, preview.isCurrent);
  }
  const balanced = popup.options.find((option) => option.id === "balanced")!;
  const rush = popup.options.find((option) => option.id === "rush")!;
  const craft = popup.options.find((option) => option.id === "craft")!;
  assert.equal(balanced.current, true);
  assert.equal(balanced.action, null);
  assert.equal(rush.workPointsPerDay, 20);
  assert.equal(rush.qualityPercent, 80);
  assert.equal(rush.deadlineRiskLabel, "none");
  assert.equal(rush.projectedFinishDay, 2);
  assert.equal(rush.projectedSettlementLabel, "$595");
  assert.deepEqual(rush.action, {
    type: "set_allocation",
    projectId,
    allocation: "rush",
  });
  assert.equal(craft.workPointsPerDay, 6);
  assert.equal(craft.qualityPercent, 100);
  assert.equal(craft.deadlineRiskLabel, "high");
  assert.equal(craft.projectedFinishDay, 5);
  assert.equal(craft.projectedLateDays, 2);
  assert.equal(craft.projectedSettlementLabel, "$680");
  assert.deepEqual(craft.action, {
    type: "set_allocation",
    projectId,
    allocation: "craft",
  });
  assert.deepEqual(plain(state), before);

  const rushed = reduceStudio(state, rush.action!, offers);
  assert.equal(rushed.ok, true);
  if (!rushed.ok) return;
  assert.equal(rushed.state.projects[0].allocation, "rush");
  const afterRush = buildAllocationPopup(rushed.state, projectId)!;
  assert.equal(afterRush.currentId, "rush");
  assert.equal(
    afterRush.options.find((option) => option.id === "rush")!.action,
    null,
  );
  assert.deepEqual(
    afterRush.options.find((option) => option.id === "balanced")!.action,
    { type: "set_allocation", projectId, allocation: "balanced" },
  );

  const reviewing = step(step(state, { type: "advance_day" }), {
    type: "advance_day",
  });
  const locked = buildAllocationPopup(reviewing, projectId)!;
  assert.equal(locked.canChoose, false);
  assert.equal(
    locked.options.every((option) => option.action === null),
    true,
  );
  assert.equal(buildAllocationPopup(state, "prj_missing-9"), null);
});

test("work popup exposes status actions through the pure reducer", () => {
  const fresh = buildWorkPopup(newStudio(42));
  assert.equal(fresh.project, null);
  assert.equal(fresh.title, null);
  assert.equal(fresh.statusLabel, "No brief pinned yet");
  assert.equal(fresh.starterProjectId, null);
  assert.equal(fresh.approveAction, null);
  assert.equal(fresh.deliverAction, null);
  assert.equal(fresh.cancelAction, null);
  assert.equal(fresh.hasPreview, false);

  const developingState = acceptedCafe();
  const developing = buildWorkPopup(developingState);
  assert.ok(developing.project);
  assert.equal(developing.title, "Early Bird");
  assert.equal(developing.statusLabel, "In development");
  assert.equal(developing.feeLabel, "$850");
  assert.equal(developing.balanceLabel, "$680");
  assert.equal(developing.workLabel, "0 / 20 work points");
  assert.equal(developing.remainingLabel, "20 work points left");
  assert.match(developing.allocationSummaryLabel ?? "", /Balanced/);
  assert.match(developing.deadlineLabel, /Due day 3/);
  assert.equal(developing.failedChecks, 0);
  assert.equal(developing.starterProjectId, null);
  assert.equal(developing.approveAction, null);
  assert.equal(developing.deliverAction, null);
  assert.deepEqual(developing.cancelAction, {
    type: "cancel_contract",
    projectId: "prj_base-cafe-1",
  });
  assert.equal(developing.hasPreview, false);
  const cancelled = reduceStudio(
    developingState,
    developing.cancelAction!,
    offers,
  );
  assert.equal(cancelled.ok, true);
  if (cancelled.ok)
    assert.equal(cancelled.state.projects[0].status, "cancelled");

  const waitingState = step(step(developingState, { type: "advance_day" }), {
    type: "advance_day",
  });
  const waiting = buildWorkPopup(waitingState);
  assert.ok(waiting.project);
  assert.equal(waiting.statusLabel, "In review");
  assert.equal(waiting.starterProjectId, "prj_base-cafe-1");
  assert.equal(waiting.approveAction, null);
  assert.equal(waiting.cancelAction, null);
  assert.match(waiting.starterNote ?? "", /Build the original local starter/);

  const failedState = workCompleteCafe(true);
  const failed = buildWorkPopup(failedState);
  assert.equal(failed.failedChecks, 1);
  assert.equal(failed.starterProjectId, null);
  assert.equal(failed.approveAction, null);
  assert.equal(failed.hasPreview, true);
  assert.equal(failed.versionId, "ver_cafe-1-1");
  assert.match(
    failed.failedChecksMessage ?? "",
    /1 required check\(s\) failed/,
  );

  const readyState = workCompleteCafe();
  const ready = buildWorkPopup(readyState);
  assert.equal(ready.failedChecks, 0);
  assert.equal(ready.versionId, "ver_cafe-1-1");
  assert.equal(ready.hasPreview, true);
  assert.deepEqual(ready.approveAction, {
    type: "approve_review",
    projectId: "prj_base-cafe-1",
  });
  const approved = reduceStudio(readyState, ready.approveAction!, offers);
  assert.equal(approved.ok, true);

  const approvedState = reviewCafe();
  const approvedPopup = buildWorkPopup(approvedState);
  assert.equal(approvedPopup.statusLabel, "Approved");
  assert.equal(approvedPopup.versionId, "ver_cafe-1-1");
  assert.deepEqual(approvedPopup.deliverAction, {
    type: "deliver",
    projectId: "prj_base-cafe-1",
    versionId: "ver_cafe-1-1",
  });
  const delivered = reduceStudio(
    approvedState,
    approvedPopup.deliverAction!,
    offers,
  );
  assert.equal(delivered.ok, true);

  const deliveredPopup = buildWorkPopup(deliveredCafe());
  assert.equal(deliveredPopup.statusLabel, "Delivered");
  assert.equal(deliveredPopup.deliverAction, null);
  assert.equal(deliveredPopup.approveAction, null);
  assert.equal(deliveredPopup.cancelAction, null);
  assert.equal(deliveredPopup.hasPreview, true);
  assert.match(deliveredPopup.deliveredSettledLabel ?? "", /Settled \$850/);
  assert.match(deliveredPopup.deliveredSettledLabel ?? "", /ctr_base-cafe-1/);
  assert.match(deliveredPopup.deliveredSettledLabel ?? "", /ver_cafe-1-1/);
});

test("time controls expose pause, 1x, 4x and day tick reducer actions with aria state", () => {
  const fresh = newStudio(42);
  const before = plain(fresh);
  const controls = buildTimeControls(fresh);
  assert.equal(controls.paused, true);
  assert.equal(controls.pausePressed, true);
  assert.equal(controls.statusLabel, "Paused");
  assert.equal(controls.pauseLabel, "Resume");
  assert.deepEqual(controls.pauseAction, { type: "set_paused", paused: false });
  assert.equal(controls.speed, 1);
  assert.deepEqual(
    controls.speeds.map((speed) => [speed.speed, speed.label, speed.pressed]),
    [
      [1, "1×", true],
      [4, "4×", false],
    ],
  );
  assert.deepEqual(controls.speeds[0].action, { type: "set_speed", speed: 1 });
  assert.deepEqual(controls.speeds[1].action, { type: "set_speed", speed: 4 });
  assert.deepEqual(controls.nextDayAction, { type: "advance_day" });
  assert.deepEqual(controls.advanceWeekAction, { type: "advance_week" });
  assert.deepEqual(plain(fresh), before);

  const playing = reduceStudio(fresh, controls.pauseAction, offers);
  assert.equal(playing.ok, true);
  if (playing.ok) {
    const resumed = buildTimeControls(playing.state);
    assert.equal(resumed.paused, false);
    assert.equal(resumed.pausePressed, false);
    assert.equal(resumed.pauseLabel, "Pause");
    assert.equal(resumed.statusLabel, "Playing 1×");
    assert.deepEqual(resumed.pauseAction, {
      type: "set_paused",
      paused: true,
    });
  }

  const fast = reduceStudio(playing.state, controls.speeds[1].action, offers);
  assert.equal(fast.ok, true);
  if (fast.ok) {
    const fastControls = buildTimeControls(fast.state);
    assert.equal(fastControls.speed, 4);
    assert.equal(fastControls.speeds[0].pressed, false);
    assert.equal(fastControls.speeds[1].pressed, true);
    assert.equal(fastControls.statusLabel, "Playing 4×");
  }
  const nextDay = reduceStudio(fresh, controls.nextDayAction, offers);
  assert.equal(nextDay.ok, true);
  if (nextDay.ok) assert.equal(nextDay.state.day, 2);
  const nextWeek = reduceStudio(fresh, controls.advanceWeekAction, offers);
  assert.equal(nextWeek.ok, true);
  if (nextWeek.ok) assert.equal(nextWeek.state.day, 8);
});

test("stage model describes phone, pinboard and the next step from real state", () => {
  const fresh = newStudio(42);
  const before = plain(fresh);
  const freshStage = buildStageModel(fresh, offers);
  assert.match(
    freshStage.phone.sublabel,
    new RegExp(`${offers.length} briefs ready`),
  );
  assert.equal(freshStage.phone.count, offers.length);
  assert.equal(freshStage.pinboard.hasProject, false);
  assert.equal(freshStage.pinboard.sublabel, "No brief pinned yet");
  assert.equal(freshStage.guide.actionTarget, "offers");
  assert.equal(freshStage.guide.actionLabel, "Open phone");
  assert.match(freshStage.guide.headline, /phone/i);
  assert.match(
    freshStage.guide.detail,
    new RegExp(`${offers.length} local briefs`),
  );
  assert.deepEqual(plain(fresh), before);

  const developing = acceptedCafe();
  const developingStage = buildStageModel(developing, offers);
  assert.equal(developingStage.pinboard.hasProject, true);
  assert.equal(developingStage.pinboard.projectTitle, "Early Bird");
  assert.match(
    developingStage.pinboard.sublabel,
    /In development · Early Bird/,
  );
  assert.equal(developingStage.guide.actionTarget, "work");
  assert.equal(developingStage.guide.actionLabel, "Open pinboard");
  assert.equal(developingStage.guide.headline, "Early Bird");
  assert.match(developingStage.guide.detail, /20 work points left/);
  assert.match(developingStage.guide.detail, /Balanced pace/);

  const waiting = step(step(developing, { type: "advance_day" }), {
    type: "advance_day",
  });
  const waitingStage = buildStageModel(waiting, offers);
  assert.match(waitingStage.guide.detail, /starter/i);

  const ready = workCompleteCafe();
  const readyStage = buildStageModel(ready, offers);
  assert.match(readyStage.guide.detail, /ver_cafe-1-1/);

  const approved = reviewCafe();
  const approvedStage = buildStageModel(approved, offers);
  assert.match(approvedStage.guide.detail, /Deliver and settle \$680/);

  const delivered = deliveredCafe();
  const deliveredStage = buildStageModel(delivered, offers);
  assert.match(deliveredStage.guide.detail, /Settled \$850/);
  assert.match(deliveredStage.guide.detail, /Menu → Settings/);

  const cancelled = step(acceptedCafe(), {
    type: "cancel_contract",
    projectId: "prj_base-cafe-1",
  });
  const cancelledStage = buildStageModel(cancelled, offers);
  assert.match(cancelledStage.guide.detail, /refund/i);
});

test("stage popups are keyboard dialogs driven only by the existing reducer", async () => {
  const popupsSource = await readFile(
    new URL("../apps/game/src/lib/popups.ts", import.meta.url),
    "utf8",
  );
  assert.match(popupsSource, /allocationPreview\(/);
  assert.match(popupsSource, /type: "set_allocation"/);
  assert.match(popupsSource, /type: "accept_contract"/);
  assert.match(popupsSource, /type: "set_paused"/);
  assert.match(popupsSource, /type: "set_speed"/);
  assert.match(popupsSource, /type: "advance_day"/);
  assert.match(popupsSource, /type: "advance_week"/);
  assert.match(popupsSource, /type: "approve_review"/);
  assert.match(popupsSource, /type: "deliver"/);
  assert.match(popupsSource, /type: "cancel_contract"/);
  assert.equal(popupsSource.includes("reduceStudio"), false);
  assert.equal(popupsSource.includes("applyAction"), false);
  assert.equal(popupsSource.includes("setInterval"), false);
  assert.equal(popupsSource.includes("setTimeout"), false);

  const studioSource = await readFile(
    new URL("../apps/game/src/lib/Studio.svelte", import.meta.url),
    "utf8",
  );
  assert.match(studioSource, /bind:this=\{sceneEl\}/);
  assert.match(studioSource, /createStageRenderer\(\{\s*reducedMotion/);
  assert.match(studioSource, /data-testid="stage-phone"/);
  assert.match(studioSource, /data-testid="stage-pinboard"/);
  assert.match(studioSource, /data-testid="stage-popup"/);
  assert.match(studioSource, /class="stage-time"/);
  assert.match(studioSource, /role="dialog"/);
  assert.match(studioSource, /aria-modal="true"/);
  assert.match(studioSource, /aria-labelledby="stage-popup-title"/);
  assert.match(studioSource, /Escape/);
  assert.match(studioSource, /popupTrigger\?\.focus\(\)|trigger\?\.focus\(\)/);
  assert.match(studioSource, /aria-pressed=\{option\.pressed\}/);
  assert.match(studioSource, /aria-pressed=\{option\.current\}/);
  assert.match(studioSource, /aria-pressed=\{timeControls\?\.pausePressed\}/);
  assert.match(studioSource, /runAction\(timeControls\.pauseAction\)/);
  assert.match(studioSource, /runAction\(timeControls\.nextDayAction\)/);
  assert.match(studioSource, /runAction\(timeControls\.advanceWeekAction\)/);
  assert.match(studioSource, /data-reduced-motion=\{settings\.reducedMotion\}/);
  assert.match(studioSource, /aria-haspopup="dialog"/);
  assert.match(studioSource, /aria-expanded=/);
  // Ledger and settings live behind the drawer; raw lists are not the default screen.
  assert.equal(studioSource.includes("ledger-card"), false);
  assert.equal(studioSource.includes('class="offers"'), false);
  assert.equal(studioSource.includes("Cash ledger"), false);
  assert.match(
    studioSource,
    /exportLabel=\{project\?\.status === "delivered" \? "Download ZIP again" : "Export ZIP"\}/,
  );

  const drawerSource = await readFile(
    new URL("../apps/game/src/lib/ManagementDrawer.svelte", import.meta.url),
    "utf8",
  );
  assert.match(drawerSource, /exportLabel/);
  assert.match(drawerSource, /\{exportLabel\}/);
  assert.match(drawerSource, /data-testid="drawer-ledger"/);
  assert.match(drawerSource, /Cash ledger/);
  assert.match(drawerSource, /Day theme/);
  assert.match(drawerSource, /Night theme/);
  assert.match(drawerSource, /Reduced motion/);
  assert.match(drawerSource, /Mute sound/);
  assert.match(drawerSource, /Packs/);
  assert.match(drawerSource, /Model status/);
  assert.equal(drawerSource.includes("advance_day"), false);
  assert.equal(drawerSource.includes("advance_week"), false);
});

test("rush work, quoted balance and the actual receipt all reflect committed outcomes", () => {
  const start = acceptedCafe("rush");
  const day = { type: "advance_day" } as const;
  const finished = step(start, day);
  const work = studioMoment(start, finished, day);
  assert.equal(work.points, 20);
  assert.match(work.label, /Ready for review/);
  const projectId = finished.projects[0].id;
  const reviewed = step(finished, attachAction(projectId));
  const approved = step(reviewed, { type: "approve_review", projectId });
  const popup = buildWorkPopup(approved);
  assert.equal(popup.balanceLabel, "$595");
  assert.match(buildStageModel(approved, offers).guide.detail, /\$595/);
  const action = popup.deliverAction!;
  const delivered = step(approved, action);
  assert.equal(studioMoment(approved, delivered, action).cash, 59500);
  const later = step(delivered, { type: "advance_week" });
  assert.equal(
    studioMoment(delivered, later, { type: "advance_week" }).cash,
    -7500,
  );
  assert.match(buildWorkPopup(later).deliveredSettledLabel!, /Settled \$765/);
});
