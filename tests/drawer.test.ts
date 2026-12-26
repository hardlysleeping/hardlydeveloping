import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  FOUNDER_WORK_POINTS_PER_DAY,
  cashCents,
  newStudio,
  reduceStudio,
  weeklyNetCents,
  type StudioAction,
  type StudioProject,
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
  DRAWER_PANELS,
  buildBoardModel,
  buildDecisionQueue,
  buildModelStatus,
  buildPackList,
  buildWorkModel,
  failedRequiredChecks,
  panelForKey,
  type DrawerPanelId,
} from "../apps/game/src/lib/drawer.ts";
import {
  SETTINGS_STORAGE_KEY,
  defaultSettings,
  loadSettings,
  normalizeSettings,
  saveSettings,
  type DisplaySettings,
  type SettingsStorage,
} from "../apps/game/src/lib/settings.ts";

const offers = studioOffers();
const cafe = offers.find((offer) => offer.briefId === "base.cafe")!;

function step(state: StudioState, action: StudioAction): StudioState {
  const result = reduceStudio(state, action, offers);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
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
  const versionCheck = artifactVersionInput;
  void versionCheck;
  return {
    type: "attach_artifact",
    projectId,
    artifactId,
    versionId,
    digest: version.digest,
    checks,
  };
}

function acceptedCafe(): StudioState {
  return step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: [],
  });
}

function reviewCafe(failing = false): StudioState {
  let state = acceptedCafe();
  state = step(state, { type: "advance_day" });
  state = step(state, { type: "advance_day" });
  const project = state.projects[0];
  return step(state, attachAction(project.id, failing));
}

function acceptedReviewedCafe(): StudioState {
  const state = reviewCafe();
  return step(state, {
    type: "approve_review",
    projectId: state.projects[0].id,
  });
}

function deliveredCafe(): StudioState {
  const state = acceptedReviewedCafe();
  const project = state.projects[0];
  return step(state, {
    type: "deliver",
    projectId: project.id,
    versionId: project.approvedVersionId!,
  });
}

function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function memoryStorage(options: { failWrites?: boolean } = {}) {
  const map = new Map<string, string>();
  const storage: SettingsStorage & { map: Map<string, string> } = {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (options.failWrites) throw Error("quota exceeded");
      map.set(key, value);
    },
  };
  return storage;
}

test("management drawer exposes five panels with Data last and keyboard cycling wraps", () => {
  assert.deepEqual(
    DRAWER_PANELS.map((panel) => panel.id),
    ["board", "decisions", "work", "settings", "data"],
  );
  assert.deepEqual(
    DRAWER_PANELS.map((panel) => panel.label),
    ["Board", "Decisions", "Work", "Settings", "Data"],
  );
  assert.equal(panelForKey("board", "ArrowRight"), "decisions");
  assert.equal(panelForKey("settings", "ArrowRight"), "data");
  assert.equal(panelForKey("data", "ArrowRight"), "board");
  assert.equal(panelForKey("board", "ArrowLeft"), "data");
  assert.equal(panelForKey("work", "Home"), "board");
  assert.equal(panelForKey("board", "End"), "data");
  assert.equal(panelForKey("data", "Home"), "board");
  assert.equal(panelForKey("work", "Enter"), "work");
  assert.equal(panelForKey("decisions", "Tab"), "decisions");
});

test("settings default, normalize and persist accessibility choices across reloads", () => {
  const basic = defaultSettings(false);
  assert.equal(basic.theme, "mint");
  assert.equal(basic.reducedMotion, false);
  assert.equal(basic.muted, true);
  assert.equal(Object.isFrozen(basic), true);
  assert.equal(defaultSettings(true).reducedMotion, true);

  const storage = memoryStorage();
  assert.deepEqual(loadSettings(storage, basic), basic);
  assert.equal(storage.map.size, 0);

  const chosen: DisplaySettings = {
    theme: "night",
    reducedMotion: true,
    muted: false,
  };
  assert.deepEqual(saveSettings(chosen, storage), chosen);
  assert.equal(storage.map.has(SETTINGS_STORAGE_KEY), true);
  // A fresh load (simulating reload) reads the same persisted preferences.
  assert.deepEqual(loadSettings(storage, basic), chosen);

  const nightSaved = loadSettings(storage, defaultSettings(false));
  assert.equal(nightSaved.theme, "night");
  assert.equal(nightSaved.reducedMotion, true);
  assert.equal(nightSaved.muted, false);

  // Invalid or missing fields fall back individually without throwing.
  storage.map.set(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({ theme: "neon", reducedMotion: true, muted: "no" }),
  );
  assert.deepEqual(loadSettings(storage, basic), {
    theme: "mint",
    reducedMotion: true,
    muted: true,
  });
  assert.deepEqual(normalizeSettings(null, basic), basic);

  storage.map.set(SETTINGS_STORAGE_KEY, "{not json");
  assert.deepEqual(loadSettings(storage, basic), basic);

  const broken = memoryStorage({ failWrites: true });
  assert.deepEqual(saveSettings(chosen, broken), chosen);
  assert.equal(loadSettings(null, basic).theme, "mint");
});

test("board model reports the real pipeline, offers and project stage", () => {
  const fresh = newStudio(42);
  const freshBoard = buildBoardModel(fresh, offers);
  assert.equal(freshBoard.summary.dayLabel, "Day 1");
  assert.equal(freshBoard.summary.weekLabel, "Week 1");
  assert.equal(freshBoard.summary.cashLabel, "$2,500");
  assert.equal(freshBoard.summary.weeklyNetLabel, "$0 this week");
  assert.equal(freshBoard.summary.activeLabel, "No active contract");
  assert.equal(freshBoard.summary.deliveredCount, 0);
  assert.equal(freshBoard.summary.cancelledCount, 0);
  assert.deepEqual(
    freshBoard.summary.pipeline.map((stage) => [stage.id, stage.count]),
    [
      ["ideas", offers.length],
      ["developing", 0],
      ["review", 0],
      ["accepted", 0],
      ["delivered", 0],
    ],
  );
  assert.equal(freshBoard.offers.length, offers.length);
  const cafeRow = freshBoard.offers.find((offer) => offer.id === "base.cafe");
  assert.ok(cafeRow);
  assert.equal(cafeRow.title, "Early Bird");
  assert.equal(cafeRow.kindLabel, "Service site");
  assert.equal(cafeRow.feeLabel, "$850");
  assert.equal(cafeRow.daysLabel, "2 target days");
  const expectedWorkDays = Math.ceil(
    (cafe.baseWorkPoints +
      cafe.requiredFeatures.reduce(
        (sum, feature) => sum + feature.workPoints,
        0,
      )) /
      FOUNDER_WORK_POINTS_PER_DAY,
  );
  assert.equal(cafeRow.workDaysLabel, `${expectedWorkDays} work days`);
  assert.equal(freshBoard.projects.length, 0);
  assert.equal(freshBoard.emptyProjects, true);

  const developing = buildBoardModel(acceptedCafe(), offers);
  assert.equal(developing.summary.activeLabel, "Early Bird");
  assert.equal(developing.summary.cashLabel, "$2,670");
  assert.equal(developing.summary.weeklyNetLabel, "$170 this week");
  assert.equal(
    developing.summary.pipeline.find((stage) => stage.id === "developing")
      ?.count,
    1,
  );
  const developingCard = developing.projects[0];
  assert.equal(developingCard.title, "Early Bird");
  assert.equal(developingCard.client, cafe.client);
  assert.equal(developingCard.stage, "build");
  assert.equal(developingCard.stageLabel, "Plan & build");
  assert.equal(developingCard.statusLabel, "In development");
  assert.equal(developingCard.workLabel, "0 / 20 pts");
  assert.equal(developingCard.feeLabel, "$850");
  assert.equal(developingCard.deadlineLabel, "Day 3");
  assert.match(developingCard.detail, /20 of 20 work points left/);

  const review = buildBoardModel(
    step(step(acceptedCafe(), { type: "advance_day" }), {
      type: "advance_day",
    }),
    offers,
  );
  assert.equal(review.projects[0].stage, "review");
  assert.equal(review.projects[0].stageLabel, "Test & review");
  assert.equal(review.projects[0].statusLabel, "In review");
  assert.match(review.projects[0].detail, /starter review not built yet/);

  const ready = buildBoardModel(reviewCafe(), offers);
  assert.equal(ready.projects[0].stage, "review");
  assert.match(ready.projects[0].detail, /ver_cafe-1-1 awaits approval/);

  const failed = buildBoardModel(reviewCafe(true), offers);
  assert.match(failed.projects[0].detail, /1 required check\(s\) failing/);

  const accepted = buildBoardModel(acceptedReviewedCafe(), offers);
  assert.equal(accepted.projects[0].stage, "ship");
  assert.equal(accepted.projects[0].stageLabel, "Ready to ship");
  assert.equal(accepted.projects[0].statusLabel, "Approved");
  assert.match(accepted.projects[0].detail, /ver_cafe-1-1 approved/);

  const delivered = buildBoardModel(deliveredCafe(), offers);
  assert.equal(delivered.projects[0].stage, "delivered");
  assert.equal(delivered.projects[0].statusLabel, "Delivered");
  assert.match(delivered.projects[0].detail, /Settled \$850/);
  assert.equal(delivered.summary.deliveredCount, 1);

  const cancelled = buildBoardModel(
    step(acceptedCafe(), {
      type: "cancel_contract",
      projectId: "prj_base-cafe-1",
    }),
    offers,
  );
  assert.equal(cancelled.projects[0].stage, "cancelled");
  assert.equal(cancelled.projects[0].statusLabel, "Cancelled");
  assert.equal(cancelled.summary.cancelledCount, 1);
  assert.equal(cancelled.summary.activeLabel, "No active contract");

  const shown = [
    ...Object.values(freshBoard.summary).flatMap((value) =>
      Array.isArray(value)
        ? value.map((stage) => `${stage.id} ${stage.count}`)
        : [String(value)],
    ),
    ...freshBoard.offers.flatMap((row) => Object.values(row).map(String)),
    ...delivered.projects.flatMap((row) => Object.values(row).map(String)),
  ].join(" | ");
  assert.equal(shown.includes('{"'), false);
  assert.equal(shown.includes('"type":'), false);
});

test("work model shows active job progress, deadline, founder pace and ledger", () => {
  const fresh = buildWorkModel(newStudio(42));
  assert.equal(fresh.empty, true);
  assert.equal(fresh.active, null);
  assert.equal(fresh.jobs.length, 0);
  assert.equal(fresh.ledger.length, 0);
  assert.equal(fresh.summary.dayLabel, "Day 1");

  const state = acceptedCafe();
  const work = buildWorkModel(state);
  assert.equal(work.empty, false);
  assert.ok(work.active);
  assert.equal(work.active.title, "Early Bird");
  assert.equal(work.active.client, cafe.client);
  assert.equal(work.active.statusLabel, "In development");
  assert.equal(work.active.progressPercent, 0);
  assert.equal(work.active.pointsLabel, "0 / 20 work points");
  assert.equal(work.active.remainingPoints, 20);
  assert.equal(work.active.estimatedDays, 2);
  assert.match(
    work.active.remainingLabel,
    /20 work points left · about 2 founder days/,
  );
  assert.equal(work.active.deadlineLabel, "Due day 3 · 2 days left");
  assert.equal(work.active.overdue, false);
  assert.equal(work.summary.cashLabel, "$2,670");
  assert.equal(work.summary.weeklyNetLabel, "$170 this week");
  assert.equal(work.ledger.length, 1);
  assert.equal(work.ledger[0].dayLabel, "Day 1");
  assert.equal(work.ledger[0].typeLabel, "Deposit");
  assert.equal(work.ledger[0].amountLabel, "$170");
  assert.match(work.ledger[0].memo, /20% deposit at acceptance for Early Bird/);

  const halfway = buildWorkModel(step(state, { type: "advance_day" }));
  assert.equal(halfway.active?.progressPercent, 50);
  assert.equal(halfway.active?.remainingPoints, 10);
  assert.equal(halfway.active?.estimatedDays, 1);
  assert.match(
    halfway.active?.remainingLabel ?? "",
    /10 work points left · about 1 founder day/,
  );

  const reviewState = step(step(state, { type: "advance_day" }), {
    type: "advance_day",
  });
  const reviewWork = buildWorkModel(reviewState);
  assert.equal(reviewWork.active?.progressPercent, 100);
  assert.equal(reviewWork.active?.remainingPoints, 0);
  assert.equal(
    reviewWork.active?.remainingLabel,
    "Work complete — ready for review",
  );
  assert.equal(reviewWork.active?.deadlineLabel, "Due day 3 · due today");
  assert.equal(reviewWork.active?.overdue, false);

  const overdueState = step(reviewState, { type: "advance_day" });
  const overdueWork = buildWorkModel(overdueState);
  assert.equal(overdueWork.active?.overdue, true);
  assert.equal(overdueWork.active?.deadlineLabel, "Due day 3 · 1 day overdue");

  const delivered = buildWorkModel(deliveredCafe());
  assert.equal(delivered.empty, true);
  assert.equal(delivered.ledger.length, 2);
  assert.equal(delivered.ledger[0].typeLabel, "Settlement");
  assert.equal(delivered.ledger[0].amountLabel, "$680");

  const weekPassed = buildWorkModel(
    step(newStudio(42), { type: "advance_week" }),
  );
  assert.equal(weekPassed.summary.weekLabel, "Week 2");
  assert.equal(weekPassed.summary.cashLabel, "$2,425");
  assert.equal(weekPassed.summary.weeklyNetLabel, "-$75 this week");
  const rents = weekPassed.ledger.filter((entry) => entry.typeLabel === "Rent");
  assert.equal(rents.length, 1);
  assert.equal(rents[0].amountLabel, "-$75");
  assert.equal(weeklyNetCents(newStudio(42)), 0);
  assert.equal(cashCents(newStudio(42)), 250000);
});

test("decision queue lists real pending calls and routes only reducer actions", () => {
  const fresh = newStudio(42);
  const before = plain(fresh);
  const freshQueue = buildDecisionQueue(fresh, offers);
  assert.deepEqual(plain(fresh), before);
  assert.equal(freshQueue.length, offers.length);
  assert.equal(
    freshQueue.every((item) => item.kind === "accept_offer"),
    true,
  );
  const acceptCafe = freshQueue.find((item) => item.briefId === "base.cafe");
  assert.ok(acceptCafe);
  assert.equal(acceptCafe.kindLabel, "New brief");
  assert.equal(acceptCafe.primaryLabel, "Accept Early Bird");
  assert.equal(acceptCafe.action?.type, "accept_contract");
  assert.deepEqual(acceptCafe.action, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: [],
  });
  const acceptedViaQueue = reduceStudio(fresh, acceptCafe.action!, offers);
  assert.equal(acceptedViaQueue.ok, true);

  const withOptional = buildDecisionQueue(fresh, offers, {
    selectedOptional: {
      "base.cafe": ["base.site-contact", "base.site-contact"],
    },
  });
  const optionalItem = withOptional.find(
    (item) => item.briefId === "base.cafe",
  );
  assert.deepEqual(optionalItem?.action, {
    type: "accept_contract",
    briefId: "base.cafe",
    optionalFeatureIds: ["base.site-contact"],
  });
  const optionalAccepted = reduceStudio(fresh, optionalItem!.action!, offers);
  assert.equal(optionalAccepted.ok, true);
  if (optionalAccepted.ok)
    assert.equal(optionalAccepted.state.projects[0].workPoints, 23);

  const developing = acceptedCafe();
  const developingQueue = buildDecisionQueue(developing, offers);
  assert.equal(developingQueue.length, 1);
  const cancelItem = developingQueue[0];
  assert.equal(cancelItem.kind, "cancel_contract");
  assert.equal(cancelItem.kindLabel, "Cancel");
  assert.equal(cancelItem.primaryLabel, "Cancel contract");
  assert.equal(cancelItem.confirmLabel, "Confirm cancel · refund $170");
  assert.match(cancelItem.consequence, /\$170 deposit/);
  assert.equal(cancelItem.action?.type, "cancel_contract");
  const cancelledResult = reduceStudio(developing, cancelItem.action!, offers);
  assert.equal(cancelledResult.ok, true);

  const reviewWaiting = step(step(developing, { type: "advance_day" }), {
    type: "advance_day",
  });
  const reviewQueue = buildDecisionQueue(reviewWaiting, offers);
  assert.deepEqual(
    reviewQueue.map((item) => item.kind),
    ["create_starter", "cancel_contract"],
  );
  const starterItem = reviewQueue[0];
  assert.equal(starterItem.kindLabel, "Starter review");
  assert.equal(starterItem.primaryLabel, "Create starter & review");
  assert.equal(starterItem.action, null);
  assert.equal(starterItem.projectId, reviewWaiting.projects[0].id);
  assert.match(starterItem.reason, /Work is complete \(20 \/ 20 pts\)/);

  const reviewReady = reviewCafe();
  const readyQueue = buildDecisionQueue(reviewReady, offers);
  assert.deepEqual(
    readyQueue.map((item) => item.kind),
    ["approve_review", "cancel_contract"],
  );
  const approveItem = readyQueue[0];
  assert.equal(approveItem.kindLabel, "Approval");
  assert.equal(approveItem.primaryLabel, "Approve ver_cafe-1-1");
  assert.deepEqual(approveItem.action, {
    type: "approve_review",
    projectId: "prj_base-cafe-1",
  });
  const approvedResult = reduceStudio(reviewReady, approveItem.action!, offers);
  assert.equal(approvedResult.ok, true);
  if (approvedResult.ok)
    assert.equal(approvedResult.state.projects[0].status, "accepted");

  const reviewFailed = reviewCafe(true);
  assert.equal(failedRequiredChecks(reviewFailed.projects[0]), 1);
  const failedQueue = buildDecisionQueue(reviewFailed, offers);
  assert.equal(
    failedQueue.some((item) => item.kind === "approve_review"),
    false,
  );
  assert.equal(
    failedQueue.some((item) => item.kind === "cancel_contract"),
    true,
  );

  const accepted = acceptedReviewedCafe();
  const acceptedQueue = buildDecisionQueue(accepted, offers);
  assert.deepEqual(
    acceptedQueue.map((item) => item.kind),
    ["deliver", "cancel_contract"],
  );
  const deliverItem = acceptedQueue[0];
  assert.equal(deliverItem.kindLabel, "Delivery");
  assert.equal(deliverItem.primaryLabel, "Deliver & settle $680");
  assert.deepEqual(deliverItem.action, {
    type: "deliver",
    projectId: "prj_base-cafe-1",
    versionId: "ver_cafe-1-1",
  });
  const deliveredResult = reduceStudio(accepted, deliverItem.action!, offers);
  assert.equal(deliveredResult.ok, true);

  const delivered = deliveredCafe();
  const deliveredQueue = buildDecisionQueue(delivered, offers);
  assert.equal(deliveredQueue.length, offers.length);
  assert.equal(
    deliveredQueue.every((item) => item.kind === "accept_offer"),
    true,
  );
  const nextResult = reduceStudio(
    delivered,
    deliveredQueue.find((item) => item.briefId === "base.cafe")?.action ??
      deliveredQueue[0].action!,
    offers,
  );
  assert.equal(nextResult.ok, true);

  const allQueues = [
    freshQueue,
    withOptional,
    developingQueue,
    reviewQueue,
    readyQueue,
    failedQueue,
    acceptedQueue,
    deliveredQueue,
  ];
  for (const item of allQueues.flat()) {
    if (item.action)
      assert.equal(
        ["advance_day", "advance_week"].includes(item.action.type),
        false,
      );
    assert.equal(item.title.includes('{"'), false);
    assert.equal(item.reason.includes('"type":'), false);
    assert.equal(item.consequence.includes('{"'), false);
  }
  // Building a queue never advances time or mutates state.
  const acceptedBefore = plain(accepted);
  void buildDecisionQueue(accepted, offers);
  assert.deepEqual(plain(accepted), acceptedBefore);
  assert.equal(accepted.day, 3);
});

test("packs and model status describe real local state without raw dumps", () => {
  const basePacks = [{ id: "base", version: "1.0.0", stateVersion: 1 }];
  const weekend = { id: "weekend", version: "1.0.0", stateVersion: 1 };
  const rows = buildPackList(basePacks, [weekend]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, "Base studio pack");
  assert.equal(rows[0].versionLabel, "Version 1.0.0 · state v1");
  assert.equal(rows[0].statusLabel, "Loaded");
  assert.equal(rows[1].name, "Weekend market pack");
  assert.equal(rows[1].statusLabel, "Data loaded");
  assert.match(rows[1].detail, /briefs and starter recipes/);

  const deduped = buildPackList([...basePacks, weekend], [weekend]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[1].statusLabel, "Loaded");

  const unknown = buildPackList([{ id: "art_pack", version: "2.1.0" }], []);
  assert.equal(unknown[0].name, "Art pack");
  assert.equal(unknown[0].versionLabel, "Version 2.1.0");

  const status = buildModelStatus(offers.length);
  assert.equal(status.modeLabel, "Local starter mode");
  assert.equal(status.connected, false);
  assert.equal(status.providerLabel, "No model provider connected");
  assert.match(status.detail, new RegExp(`${offers.length} local briefs`));
  assert.match(status.detail, /no network calls/);
  assert.match(status.costLabel, /\$0 real AI spend/);
  assert.equal(
    Object.values(status).some((value) => String(value).includes('{"')),
    false,
  );
  assert.equal(buildModelStatus(0).detail.includes("0 local briefs"), true);
});

test("work model exposes real production allocation forecasts and reducer actions", () => {
  const state = acceptedCafe();
  const work = buildWorkModel(state);
  assert.ok(work.allocation);
  assert.equal(work.allocation.currentId, "balanced");
  assert.equal(work.allocation.currentLabel, "Balanced");
  assert.equal(work.allocation.canReallocate, true);
  assert.match(work.allocation.summaryLabel, /Balanced · 10 pts\/day/);
  assert.deepEqual(
    work.allocation.options.map((option) => option.id),
    ["balanced", "rush", "craft"],
  );

  const balanced = work.allocation.options.find(
    (option) => option.id === "balanced",
  );
  const rush = work.allocation.options.find((option) => option.id === "rush");
  const craft = work.allocation.options.find((option) => option.id === "craft");
  assert.ok(balanced && rush && craft);
  assert.equal(balanced.current, true);
  assert.equal(balanced.action, null);
  assert.equal(balanced.qualityPercent, 90);
  assert.equal(balanced.deadlineRiskLabel, "low");
  assert.equal(balanced.projectedSettlementLabel, "$680");
  assert.equal(rush.current, false);
  assert.equal(rush.workPointsPerDay, 20);
  assert.equal(rush.qualityPercent, 80);
  assert.equal(rush.deadlineRiskLabel, "none");
  assert.equal(rush.projectedFinishDay, 2);
  assert.equal(rush.projectedSettlementLabel, "$595");
  assert.deepEqual(rush.action, {
    type: "set_allocation",
    projectId: "prj_base-cafe-1",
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
    projectId: "prj_base-cafe-1",
    allocation: "craft",
  });

  const rushed = step(state, rush.action);
  const rushedWork = buildWorkModel(rushed);
  assert.equal(rushedWork.allocation?.currentId, "rush");
  assert.equal(rushedWork.active?.estimatedDays, 1);
  assert.match(rushedWork.active?.remainingLabel ?? "", /Rush pace/);
  assert.deepEqual(
    rushedWork.allocation?.options.find((option) => option.id === "rush")
      ?.action,
    null,
  );
  assert.deepEqual(
    rushedWork.allocation?.options.find((option) => option.id === "balanced")
      ?.action,
    {
      type: "set_allocation",
      projectId: "prj_base-cafe-1",
      allocation: "balanced",
    },
  );

  const reviewing = step(step(state, { type: "advance_day" }), {
    type: "advance_day",
  });
  const reviewWork = buildWorkModel(reviewing);
  assert.equal(reviewWork.allocation?.canReallocate, false);
  assert.ok(
    reviewWork.allocation?.options.every((option) => option.action === null),
  );

  const fresh = buildWorkModel(newStudio(42));
  assert.equal(fresh.allocation, null);
  assert.equal(fresh.empty, true);
});

test("drawer shell wires allocation controls and Studio passes allocation into the stage scene", async () => {
  const drawerSource = await readFile(
    new URL("../apps/game/src/lib/ManagementDrawer.svelte", import.meta.url),
    "utf8",
  );
  assert.match(drawerSource, /Production allocation/);
  assert.match(drawerSource, /work\.allocation/);
  assert.match(drawerSource, /onaction\(option\.action\)/);
  assert.match(drawerSource, /deadline risk/i);

  const studioSource = await readFile(
    new URL("../apps/game/src/lib/Studio.svelte", import.meta.url),
    "utf8",
  );
  assert.match(studioSource, /allocationPreview\(/);
  assert.match(studioSource, /projectScene\([\s\S]{0,200}?sceneAllocation/);
  assert.match(studioSource, /sceneAllocation/);
});

test("drawer shell source keeps keyboard, panels, no JSON dumps and M1 parity", async () => {
  const drawerSource = await readFile(
    new URL("../apps/game/src/lib/ManagementDrawer.svelte", import.meta.url),
    "utf8",
  );
  assert.match(drawerSource, /role="dialog"/);
  assert.match(drawerSource, /aria-modal="true"/);
  assert.match(drawerSource, /aria-labelledby/);
  assert.match(drawerSource, /Escape/);
  assert.match(drawerSource, /tablist/);
  assert.match(drawerSource, /tabpanel/);
  for (const label of ["Board", "Decisions", "Work", "Settings"]) {
    assert.match(drawerSource, new RegExp(label));
  }
  assert.equal(drawerSource.includes("JSON.stringify"), false);
  assert.equal(drawerSource.includes("<pre"), false);
  assert.equal(drawerSource.includes("advance_day"), false);
  assert.equal(drawerSource.includes("advance_week"), false);
  assert.equal(drawerSource.includes("Inbox"), false);
  assert.equal(drawerSource.includes("Voice"), false);

  const studioSource = await readFile(
    new URL("../apps/game/src/lib/Studio.svelte", import.meta.url),
    "utf8",
  );
  assert.match(studioSource, /<ManagementDrawer/);
  assert.match(studioSource, /aria-expanded/);
  assert.match(studioSource, /aria-controls="management-drawer"/);
  assert.match(studioSource, /createStageRenderer\(\{\s*reducedMotion/);
  assert.match(studioSource, /loadSettings\(\)/);
  assert.match(studioSource, /saveSettings\(/);
  for (const label of [
    "New save",
    "Next day",
    "Advance week",
    "Create starter &amp; review",
    "Deliver &amp; settle",
    "Launch in arcade",
    "Export ZIP",
    "Download ZIP again",
  ]) {
    assert.match(studioSource.replace(/\s+/g, " "), new RegExp(label));
  }
  for (const selector of [
    'data-testid="cash"',
    'data-testid="project"',
    'data-testid="preview"',
    'class="layout"',
  ]) {
    assert.match(studioSource, new RegExp(selector));
  }
  const projectShape: StudioProject | null = null;
  assert.equal(projectShape, null);
});

test("work model exposes room growth purchase actions without placing props", () => {
  const fresh = buildWorkModel(newStudio(42));
  assert.equal(fresh.roomProps.length, 1);
  const prop = fresh.roomProps[0];
  assert.equal(prop.id, "plant");
  assert.equal(prop.label, "Potted plant");
  assert.equal(prop.costLabel, "$25");
  assert.equal(prop.statusLabel, "Available");
  assert.equal(prop.owned, false);
  assert.equal(prop.affordable, true);
  assert.equal(prop.canBuy, true);
  assert.deepEqual(prop.action, { type: "buy_room_prop", propId: "plant" });

  const bought = reduceStudio(
    newStudio(42),
    { type: "buy_room_prop", propId: "plant" },
    offers,
  );
  assert.equal(bought.ok, true);
  if (!bought.ok) return;
  const owned = buildWorkModel(bought.state).roomProps[0];
  assert.equal(owned.owned, true);
  assert.equal(owned.canBuy, false);
  assert.equal(owned.statusLabel, "Owned");
  assert.equal(owned.action, null);

  const poorState: StudioState = {
    ...newStudio(42),
    openingCents: 1000,
    ledger: [],
  };
  const poor = buildWorkModel(poorState).roomProps[0];
  assert.equal(poor.owned, false);
  assert.equal(poor.affordable, false);
  assert.equal(poor.canBuy, false);
  assert.equal(poor.statusLabel, "Unaffordable");
  assert.equal(poor.action, null);
});

test("drawer and stage wire room growth and ship feedback with opt-in sound", async () => {
  const drawerSource = await readFile(
    new URL("../apps/game/src/lib/ManagementDrawer.svelte", import.meta.url),
    "utf8",
  );
  assert.match(drawerSource, /Room growth/);
  assert.match(drawerSource, /work\.roomProps/);
  assert.match(drawerSource, /data-testid="room-growth"/);
  assert.match(drawerSource, /onaction\(item\.action\)/);

  const studioSource = await readFile(
    new URL("../apps/game/src/lib/Studio.svelte", import.meta.url),
    "utf8",
  );
  assert.match(studioSource, /shipFeedback\(/);
  assert.match(studioSource, /createFeedbackSound\(\)/);
  assert.match(studioSource, /data-testid="ship-feedback"/);
  assert.match(studioSource, /data-stamp=/);
  assert.match(studioSource, /feedback\.critics/);
  assert.match(studioSource, /feedback\.coins/);
  assert.match(studioSource, /feedback\.rainCloud/);
  assert.match(studioSource, /feedback\.delivery/);
  assert.match(studioSource, /feedback\.motion\.reduced/);
  assert.match(studioSource, /feedbackSound\.enable\(\)/);
  assert.match(studioSource, /feedbackSound\.disable\(\)/);
  assert.match(studioSource, /feedbackSound\.play\(/);
  assert.match(studioSource, /feedbackSound\.dispose\(\)/);
  assert.match(studioSource, /sceneProps\(/);
  assert.match(studioSource, /projectScene\([\s\S]{0,300}?sceneProps/);
  assert.match(studioSource, /STUDIO_ROOM_PROPS/);
  assert.match(studioSource, /ROOM_PROPS/);
  assert.equal(studioSource.includes("new Audio("), false);
  assert.doesNotMatch(studioSource, /\.(mp3|wav|ogg|m4a)\b/i);
});

test("Data panel exposes profile, saves, backup, install hint and autosave labels", async () => {
  const dataSource = await readFile(
    new URL("../apps/game/src/lib/DataPanel.svelte", import.meta.url),
    "utf8",
  );
  const drawerSource = await readFile(
    new URL("../apps/game/src/lib/ManagementDrawer.svelte", import.meta.url),
    "utf8",
  );
  const studioSource = await readFile(
    new URL("../apps/game/src/lib/Studio.svelte", import.meta.url),
    "utf8",
  );
  for (const label of [
    "New profile",
    "Rename profile",
    "Delete profile",
    "Switch to ",
    "Active",
    "New save",
    "Rename",
    "Delete",
    "Switch",
    "Export .hdsave",
    "Import .hdsave",
    "Export .hdprofile",
    "Import .hdprofile",
    "Install this app from your browser's Install option. On iPhone: Share → Add to Home Screen.",
    "Saved locally · ",
    "Nothing saved yet.",
  ]) {
    assert.ok(
      dataSource.includes(label) ||
        dataSource.replace(/\s+/g, " ").includes(label),
      `DataPanel missing ${label}`,
    );
  }
  assert.match(dataSource, /accept="\.hdsave"/);
  assert.match(dataSource, /accept="\.hdprofile"/);
  assert.match(dataSource, /formatBytes/);
  assert.match(dataSource, /DataTransferRepository/);
  assert.match(dataSource, /importSave\(/);
  assert.match(dataSource, /importProfile\(/);
  assert.match(dataSource, /error\?: string/);
  assert.match(dataSource, /notice\?: string/);
  assert.match(dataSource, /role="alert"[^>]*>\{error\}/);
  assert.match(dataSource, /role="status"[^>]*>\{notice\}/);
  assert.match(
    studioSource,
    /data=\{\{[\s\S]*?\n\s*error,\n\s*notice,/,
  );
  assert.match(drawerSource, /DataPanel/);
  assert.match(drawerSource, /onpanelchange/);
  assert.match(drawerSource, /"data"/);
  assert.match(studioSource, /openWorkspace\(/);
  assert.match(studioSource, /readActiveProfileId\(/);
  assert.match(studioSource, /openProfileSaves\(/);
  assert.match(studioSource, /lastSavedAt/);
});
