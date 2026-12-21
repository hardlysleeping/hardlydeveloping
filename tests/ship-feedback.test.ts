import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  activeProject,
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
  COIN_CHUNK_CENTS,
  FEEDBACK_TIMINGS,
  FICTIONAL_CRITICS,
  MAX_COIN_CUES,
  POOR_SCORE_THRESHOLD,
  feedbackCueKey,
  shipFeedback,
  type ShipFeedbackView,
} from "../apps/game/src/renderers/feedback.ts";
import { formatCash } from "../apps/game/src/renderers/readout.ts";
import {
  SOUND_CUE_NAMES,
  createFeedbackSound,
  type AudioContextLike,
  type AudioNodeLike,
  type AudioParamLike,
  type GainLike,
  type OscillatorLike,
  type SoundCue,
} from "../apps/game/src/lib/sound.ts";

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
  artifactInput({
    id: artifactId,
    title: cafe.title,
    profile: cafe.kind,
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

function lateDeliveredCafe(): StudioState {
  let state = acceptedReviewedCafe();
  const project = state.projects[0];
  while (state.day <= project.deadlineDay + 1) {
    state = step(state, { type: "advance_day" });
  }
  return step(state, {
    type: "deliver",
    projectId: project.id,
    versionId: project.approvedVersionId!,
  });
}

function settledCents(state: StudioState): number {
  return state.ledger
    .filter((entry) => entry.type === "settlement")
    .reduce((sum, entry) => sum + entry.cents, 0);
}

function assertDeepFrozen(value: unknown, seen = new Set<unknown>()): void {
  if (typeof value !== "object" || value === null || seen.has(value)) return;
  seen.add(value);
  assert.equal(Object.isFrozen(value), true, "expected frozen value");
  for (const key of Object.keys(value as Record<string, unknown>)) {
    assertDeepFrozen((value as Record<string, unknown>)[key], seen);
  }
}

// --- fake WebAudio used only in tests (no real device audio) ---------------

class FakeParam implements AudioParamLike {
  value = 0;
  calls: Array<{ method: string; value: number; time: number }> = [];
  setValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: "set", value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: "linear", value, time });
    return this;
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: "exponential", value, time });
    return this;
  }
}

class FakeNode implements AudioNodeLike {
  connected: unknown[] = [];
  disconnected = 0;
  connect(destination: unknown) {
    this.connected.push(destination);
    return destination;
  }
  disconnect() {
    this.disconnected += 1;
  }
}

class FakeOscillator extends FakeNode implements OscillatorLike {
  type = "sine";
  frequency = new FakeParam();
  started: number[] = [];
  stopped: number[] = [];
  onended: (() => void) | null = null;
  start(when = 0) {
    this.started.push(when);
  }
  stop(when = 0) {
    this.stopped.push(when);
  }
}

class FakeGain extends FakeNode implements GainLike {
  gain = new FakeParam();
}

class FakeAudioContext implements AudioContextLike {
  currentTime = 0.5;
  state: string = "suspended";
  destination = { name: "destination" };
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  createOscillator() {
    const osc = new FakeOscillator();
    this.oscillators.push(osc);
    return osc;
  }
  createGain() {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  resume() {
    this.resumeCalls += 1;
    this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    this.suspendCalls += 1;
    this.state = "suspended";
    return Promise.resolve();
  }
  close() {
    this.closeCalls += 1;
    return Promise.resolve();
  }
}

// --- feedback view model ---------------------------------------------------

test("feedback is idle or pending before review, with no simulated effects", () => {
  const idle = shipFeedback(newStudio(42));
  assert.equal(idle.phase, "idle");
  assert.equal(idle.outcome, "idle");
  assert.equal(idle.projectId, null);
  assert.equal(idle.score, null);
  assert.deepEqual(idle.stamps, []);
  assert.deepEqual(idle.critics, []);
  assert.deepEqual(idle.coins, []);
  assert.equal(idle.coinTotalCents, 0);
  assert.equal(idle.delivery, null);
  assert.equal(idle.rainCloud, null);
  assert.deepEqual(idle.soundCues, []);
  assert.equal(idle.motion.reduced, false);
  assert.equal(idle.motion.animated, true);
  assert.equal(idle.motion.loops, false);
  assert.match(idle.summary, /No project/i);
  assertDeepFrozen(idle);

  const developing = shipFeedback(acceptedCafe());
  assert.equal(developing.projectId, "prj_base-cafe-1");
  assert.equal(developing.title, cafe.title);
  assert.equal(developing.clientName, cafe.client);
  assert.equal(developing.phase, "developing");
  assert.equal(developing.outcome, "pending");
  assert.equal(developing.score, null);
  assert.deepEqual(developing.stamps, []);
  assert.deepEqual(developing.coins, []);
  assert.equal(developing.delivery, null);
  assert.equal(developing.rainCloud, null);
  assert.deepEqual(developing.soundCues, []);
  assert.match(developing.summary, /Early Bird/);
  assert.match(developing.summary, /development/);
  assertDeepFrozen(developing);
});

test("passing review rolls and settles stamps from real checks with score and fictional critics", () => {
  const state = reviewCafe();
  const project = state.projects[0];
  const checks = project.review!.checks;
  assert.ok(checks.length > 0);
  const view = shipFeedback(state);

  assert.equal(view.phase, "review");
  assert.equal(view.outcome, "success");
  assert.equal(view.projectId, project.id);
  assert.equal(view.title, cafe.title);
  assert.equal(view.clientName, cafe.client);

  assert.ok(view.score);
  assert.equal(view.score.value, 90);
  assert.equal(view.score.max, 100);
  assert.equal(view.score.tone, "success");
  assert.equal(view.score.label, "Score 90 / 100");

  assert.equal(view.stamps.length, checks.length);
  view.stamps.forEach((stamp, index) => {
    const check = checks[index];
    assert.equal(stamp.id, check.id);
    assert.equal(stamp.label, check.label);
    assert.equal(stamp.result, "pass");
    assert.equal(stamp.animated, true);
    assert.equal(stamp.rollDurationMs, FEEDBACK_TIMINGS.stampRollMs);
    assert.equal(stamp.rollStartMs, index * FEEDBACK_TIMINGS.stampStaggerMs);
    assert.equal(
      stamp.settleAtMs,
      stamp.rollStartMs + FEEDBACK_TIMINGS.stampRollMs,
    );
    assert.equal(stamp.ariaLabel, `Pass stamp: ${check.label}`);
  });

  const checkCriticLines = Math.min(
    checks.length,
    FEEDBACK_TIMINGS.maxCritics - 1,
  );
  assert.equal(view.critics.length, checkCriticLines + 1);
  for (let index = 0; index < checkCriticLines; index++) {
    const line = view.critics[index];
    assert.ok(FICTIONAL_CRITICS.includes(line.critic));
    assert.equal(line.tone, "praise");
    assert.match(line.line, new RegExp(checks[index].label));
    assert.equal(
      line.atMs,
      (checks.length - 1) * FEEDBACK_TIMINGS.stampStaggerMs +
        FEEDBACK_TIMINGS.stampRollMs +
        (index + 1) * FEEDBACK_TIMINGS.criticStaggerMs,
    );
  }
  const overall = view.critics[checkCriticLines];
  assert.equal(overall.tone, "praise");
  assert.equal(
    overall.line,
    "A confident ship — the kind of polish clients frame on the wall.",
  );
  assert.ok(FICTIONAL_CRITICS.includes(overall.critic));
  assert.equal(
    overall.atMs,
    (checks.length - 1) * FEEDBACK_TIMINGS.stampStaggerMs +
      FEEDBACK_TIMINGS.stampRollMs +
      (checkCriticLines + 1) * FEEDBACK_TIMINGS.criticStaggerMs,
  );

  assert.deepEqual(view.coins, []);
  assert.equal(view.coinTotalCents, 0);
  assert.equal(view.delivery, null);
  assert.equal(view.rainCloud, null);
  assert.equal(view.motion.animated, true);
  assert.equal(view.motion.loops, false);

  // Stamps settle with sound cues, no coin or delivery cues yet.
  assert.equal(view.soundCues.length, checks.length);
  view.soundCues.forEach((cue, index) => {
    assert.equal(cue.cue, "stamp_tick");
    assert.equal(cue.atMs, view.stamps[index].settleAtMs);
    assert.ok(cue.volume > 0 && cue.volume <= 1);
  });

  assert.match(view.summary, /Review passed/);
  assert.match(view.summary, /Early Bird/);
  assert.match(view.summary, /90\/100/);
  assert.ok(view.lines.includes("Score 90 / 100"));
  for (const critic of view.critics) {
    assert.ok(view.lines.includes(`${critic.critic}: ${critic.line}`));
  }
  assertDeepFrozen(view);
});

test("failed review is a flop with failing stamps, rain cloud and flop tone", () => {
  const state = reviewCafe(true);
  const project = state.projects[0];
  const checks = project.review!.checks;
  const view = shipFeedback(state);

  assert.equal(view.phase, "review");
  assert.equal(view.outcome, "flop");
  assert.ok(view.score);
  const passed = checks.filter((check) => check.result === "pass").length;
  assert.equal(view.score.value, Math.round((passed / checks.length) * 90));
  assert.equal(view.score.tone, "flop");
  assert.ok(view.score.value < 90);
  assert.equal(view.score.label, `Score ${view.score.value} / 100`);

  const failing = view.stamps.find((stamp) => stamp.result === "fail");
  assert.ok(failing);
  assert.equal(failing.ariaLabel, `Fail stamp: ${failing.label}`);

  assert.deepEqual(view.coins, []);
  assert.equal(view.delivery, null);
  assert.ok(view.rainCloud);
  assert.equal(view.rainCloud.label, "Flop rain cloud");
  assert.equal(view.rainCloud.startAtMs, 0);
  assert.equal(view.rainCloud.durationMs, FEEDBACK_TIMINGS.rainCloudMs);
  assert.equal(view.rainCloud.endAtMs, FEEDBACK_TIMINGS.rainCloudMs);
  assert.equal(view.rainCloud.loop, true);
  assert.ok(view.rainCloud.dropCount > 0);
  assert.equal(view.rainCloud.static, false);
  assert.match(view.rainCloud.ariaLabel, /Early Bird/);
  assert.equal(view.motion.loops, true);

  const flopCues = view.soundCues.filter((cue) => cue.cue === "flop_tone");
  assert.equal(flopCues.length, 1);
  assert.equal(flopCues[0].atMs, 0);
  assert.equal(
    view.soundCues.filter((cue) => cue.cue === "stamp_tick").length,
    checks.length,
  );
  for (let index = 1; index < view.soundCues.length; index++) {
    assert.ok(
      view.soundCues[index].atMs >= view.soundCues[index - 1].atMs,
      "sound cues are chronological",
    );
  }

  assert.equal(
    view.critics.at(-1)?.line,
    "Required checks failed — this build is not ready to ship.",
  );
  assert.equal(view.critics.at(-1)?.tone, "critique");
  assert.ok(
    view.critics.some(
      (line) =>
        line.tone === "critique" &&
        line.line === `${failing.label} still fails under the lights.`,
    ),
  );
  assert.match(view.summary, /Review failed/);
  assert.match(view.lines.join("\n"), /Flop rain cloud/);
  assertDeepFrozen(view);
});

test("delivery emits parcel, client bubble and coins derived from the real settlement", () => {
  const state = deliveredCafe();
  const project = state.projects[0];
  const settlement = settledCents(state);
  assert.equal(settlement, 68000);
  const view = shipFeedback(state);

  assert.equal(view.phase, "delivered");
  assert.equal(view.outcome, "success");
  assert.equal(view.rainCloud, null);
  assert.ok(view.delivery);
  assert.equal(view.delivery.settlementCents, settlement);
  assert.equal(view.delivery.lateDays, 0);

  const parcel = view.delivery.parcel;
  assert.equal(parcel.label, `Parcel for ${cafe.client}`);
  assert.equal(parcel.from, "window");
  assert.equal(parcel.to, "client");
  assert.equal(parcel.animated, true);
  assert.equal(parcel.dropAtMs, 0);
  assert.equal(parcel.landAtMs, FEEDBACK_TIMINGS.parcelDropMs);
  assert.equal(parcel.durationMs, FEEDBACK_TIMINGS.parcelDropMs);

  const bubble = view.delivery.clientBubble;
  assert.equal(bubble.speaker, cafe.client);
  assert.match(bubble.text, /Early Bird/);
  assert.match(bubble.text, /thank you/i);
  assert.equal(bubble.showAtMs, FEEDBACK_TIMINGS.parcelDropMs);
  assert.equal(
    bubble.hideAtMs,
    FEEDBACK_TIMINGS.parcelDropMs + FEEDBACK_TIMINGS.clientBubbleMs,
  );

  const expectedCoins = Math.min(
    MAX_COIN_CUES,
    Math.ceil(settlement / COIN_CHUNK_CENTS),
  );
  assert.equal(view.coins.length, expectedCoins);
  assert.equal(
    view.coins.reduce((sum, coin) => sum + coin.amountCents, 0),
    settlement,
  );
  assert.equal(view.coinTotalCents, settlement);
  view.coins.forEach((coin, index) => {
    assert.equal(coin.index, index);
    assert.ok(Number.isSafeInteger(coin.amountCents));
    assert.ok(coin.amountCents > 0);
    assert.equal(coin.from, "parcel");
    assert.equal(coin.to, "cashJar");
    assert.equal(coin.animated, true);
    assert.equal(
      coin.launchAtMs,
      FEEDBACK_TIMINGS.parcelDropMs + index * FEEDBACK_TIMINGS.coinStaggerMs,
    );
    assert.equal(coin.landAtMs, coin.launchAtMs + FEEDBACK_TIMINGS.coinArcMs);
    assert.equal(coin.tickAtMs, coin.landAtMs);
    assert.ok(coin.arcHeight > 0);
    assert.match(
      coin.ariaLabel,
      new RegExp(formatCash(coin.amountCents).replace("$", "\\$")),
    );
  });

  const cueNames = view.soundCues.map((cue) => cue.cue);
  assert.equal(
    cueNames.filter((cue) => cue === "stamp_tick").length,
    project.review!.checks.length,
  );
  const deliveryCues = view.soundCues.filter(
    (cue) => cue.cue === "delivery_chime",
  );
  assert.equal(deliveryCues.length, 1);
  assert.equal(deliveryCues[0].atMs, parcel.landAtMs);
  const coinCues = view.soundCues.filter((cue) => cue.cue === "coin_tick");
  assert.equal(coinCues.length, view.coins.length);
  coinCues.forEach((cue, index) => {
    assert.equal(cue.atMs, view.coins[index].tickAtMs);
  });
  assert.equal(
    view.soundCues.filter((cue) => cue.cue === "flop_tone").length,
    0,
  );
  for (let index = 1; index < view.soundCues.length; index++) {
    assert.ok(view.soundCues[index].atMs >= view.soundCues[index - 1].atMs);
  }

  assert.equal(view.motion.loops, false);
  assert.match(view.summary, /delivered/);
  assert.match(view.summary, /Early Bird/);
  assert.match(
    view.summary,
    new RegExp(formatCash(settlement).replace("$", "\\$")),
  );
  assert.ok(view.lines.includes(`Parcel delivered to ${cafe.client}.`));
  assert.ok(
    view.lines.includes(
      `${view.coins.length} coins into the cash jar: ${formatCash(settlement)}.`,
    ),
  );
  assertDeepFrozen(view);
});

test("late delivery is a poor outcome with rain cloud but still settles real coins", () => {
  const state = lateDeliveredCafe();
  const project = state.projects[0];
  const settlementEntry = state.ledger.find(
    (entry) => entry.type === "settlement",
  );
  assert.ok(settlementEntry);
  const settlement = settledCents(state);
  assert.ok(settlement > 0 && settlement < 68000);
  const lateDays = settlementEntry.day - project.deadlineDay;
  assert.ok(lateDays > 0);

  const view = shipFeedback(state);
  assert.equal(view.phase, "delivered");
  assert.equal(view.outcome, "flop");
  assert.ok(view.rainCloud);
  assert.equal(view.rainCloud.loop, true);
  assert.equal(view.motion.loops, true);
  assert.ok(view.delivery);
  assert.equal(view.delivery.settlementCents, settlement);
  assert.equal(view.delivery.lateDays, lateDays);
  assert.match(view.delivery.clientBubble.text, /late/i);
  assert.equal(
    view.coins.reduce((sum, coin) => sum + coin.amountCents, 0),
    settlement,
  );
  assert.equal(view.coinTotalCents, settlement);
  assert.equal(
    view.critics.at(-1)?.line,
    "A late ship takes the shine off — the client noticed the delay.",
  );
  assert.equal(view.critics.at(-1)?.tone, "critique");
  assert.equal(
    view.soundCues.filter((cue) => cue.cue === "flop_tone").length,
    1,
  );
  assert.equal(
    view.soundCues.filter((cue) => cue.cue === "delivery_chime").length,
    1,
  );
  assert.match(view.summary, /late/);
  assert.match(view.lines.join("\n"), /Flop rain cloud/);
  assertDeepFrozen(view);
});

test("cancelled contracts show the flop rain cloud with no coins or parcel", () => {
  let state = acceptedCafe();
  state = step(state, { type: "advance_day" });
  state = step(state, {
    type: "cancel_contract",
    projectId: state.projects[0].id,
  });
  const view = shipFeedback(state);
  assert.equal(view.phase, "cancelled");
  assert.equal(view.outcome, "flop");
  assert.equal(view.score, null);
  assert.deepEqual(view.stamps, []);
  assert.deepEqual(view.coins, []);
  assert.equal(view.coinTotalCents, 0);
  assert.equal(view.delivery, null);
  assert.ok(view.rainCloud);
  assert.equal(view.rainCloud.loop, true);
  assert.equal(view.motion.loops, true);
  assert.deepEqual(
    view.soundCues.map((cue) => cue.cue),
    ["flop_tone"],
  );
  assert.match(view.summary, /cancelled/);
  assertDeepFrozen(view);
});

test("reduced motion swaps in static cues with zero roll, arc, drop and loop", () => {
  const delivered = deliveredCafe();
  const normal = shipFeedback(delivered, { reducedMotion: false });
  const reduced = shipFeedback(delivered, { reducedMotion: true });

  assert.equal(reduced.motion.reduced, true);
  assert.equal(reduced.motion.animated, false);
  assert.equal(reduced.motion.loops, false);

  assert.equal(reduced.stamps.length, normal.stamps.length);
  for (const stamp of reduced.stamps) {
    assert.equal(stamp.rollStartMs, 0);
    assert.equal(stamp.settleAtMs, 0);
    assert.equal(stamp.rollDurationMs, 0);
    assert.equal(stamp.animated, false);
  }
  assert.equal(reduced.critics.length, normal.critics.length);
  for (const line of reduced.critics) assert.equal(line.atMs, 0);

  assert.ok(reduced.delivery);
  assert.ok(normal.delivery);
  assert.equal(reduced.delivery.parcel.animated, false);
  assert.equal(reduced.delivery.parcel.dropAtMs, 0);
  assert.equal(reduced.delivery.parcel.landAtMs, 0);
  assert.equal(reduced.delivery.parcel.durationMs, 0);
  assert.equal(reduced.delivery.clientBubble.showAtMs, 0);
  assert.equal(
    reduced.delivery.clientBubble.hideAtMs,
    FEEDBACK_TIMINGS.clientBubbleMs,
  );
  assert.equal(
    reduced.delivery.clientBubble.text,
    normal.delivery.clientBubble.text,
  );

  assert.equal(reduced.coins.length, normal.coins.length);
  reduced.coins.forEach((coin, index) => {
    assert.equal(coin.amountCents, normal.coins[index].amountCents);
    assert.equal(coin.animated, false);
    assert.equal(coin.arcHeight, 0);
    assert.equal(coin.launchAtMs, 0);
    assert.equal(coin.landAtMs, 0);
    assert.equal(coin.tickAtMs, 0);
  });

  // Copies and accessible text are unchanged; only motion collapses.
  assert.equal(reduced.summary, normal.summary);
  assert.deepEqual(reduced.lines, normal.lines);
  const cueCounts = (view: ShipFeedbackView) => {
    const counts = new Map<SoundCue, number>();
    for (const cue of view.soundCues)
      counts.set(cue.cue, (counts.get(cue.cue) ?? 0) + 1);
    return counts;
  };
  assert.deepEqual(cueCounts(reduced), cueCounts(normal));
  for (const cue of reduced.soundCues) assert.equal(cue.atMs, 0);

  const flopState = reviewCafe(true);
  const flopNormal = shipFeedback(flopState, { reducedMotion: false });
  const flopReduced = shipFeedback(flopState, { reducedMotion: true });
  assert.ok(flopNormal.rainCloud);
  assert.ok(flopReduced.rainCloud);
  assert.equal(flopNormal.rainCloud.loop, true);
  assert.ok(flopNormal.rainCloud.dropCount > 0);
  assert.equal(flopNormal.motion.loops, true);
  assert.equal(flopReduced.rainCloud.loop, false);
  assert.equal(flopReduced.rainCloud.dropCount, 0);
  assert.equal(flopReduced.rainCloud.static, true);
  assert.equal(flopReduced.rainCloud.startAtMs, 0);
  assert.equal(flopReduced.rainCloud.endAtMs, 0);
  assert.equal(flopReduced.rainCloud.durationMs, 0);
  assert.equal(flopReduced.motion.loops, false);
  assert.equal(flopReduced.motion.animated, false);
  assertDeepFrozen(reduced);
  assertDeepFrozen(flopReduced);
});

test("feedback is deterministic, pure, and selectable by projectId", () => {
  const delivered = deliveredCafe();
  const before = JSON.stringify(delivered);
  const first = shipFeedback(delivered);
  const second = shipFeedback(delivered);
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(delivered), before);

  // A new active contract takes the default spotlight, but projectId can
  // still ask for the delivered project's feedback.
  const next = step(delivered, {
    type: "accept_contract",
    briefId: "base.tasks",
  });
  const spotlight = shipFeedback(next);
  assert.equal(spotlight.phase, "developing");
  assert.notEqual(spotlight.projectId, "prj_base-cafe-1");
  const pinned = shipFeedback(next, { projectId: "prj_base-cafe-1" });
  assert.equal(pinned.phase, "delivered");
  assert.equal(pinned.outcome, "success");
  assert.deepEqual(pinned, first);
  assert.notEqual(spotlight.projectId, pinned.projectId);
  assert.ok(activeProject(next));

  // Real state changes change the derived feedback.
  const failing = shipFeedback(reviewCafe(true));
  const passing = shipFeedback(reviewCafe(false));
  assert.notEqual(failing.outcome, passing.outcome);
  assert.notEqual(failing.rainCloud, null);
  assert.equal(passing.rainCloud, null);

  // Threshold remains a real number exported for the UI.
  assert.equal(typeof POOR_SCORE_THRESHOLD, "number");
});

test("feedback cue key is stable per feedback moment and changes when it does", () => {
  const delivered = deliveredCafe();
  const view = shipFeedback(delivered);
  assert.equal(feedbackCueKey(view), feedbackCueKey(shipFeedback(delivered)));
  const failing = shipFeedback(reviewCafe(true));
  const passing = shipFeedback(reviewCafe(false));
  assert.notEqual(feedbackCueKey(failing), feedbackCueKey(passing));
  assert.notEqual(feedbackCueKey(passing), feedbackCueKey(view));
  // Same feedback under reduced motion keeps the same key so opted-in sound
  // still fires once when the player prefers calmer visuals.
  const reduced = shipFeedback(delivered, { reducedMotion: true });
  assert.equal(feedbackCueKey(view), feedbackCueKey(reduced));
});

// --- sound engine ----------------------------------------------------------

test("sound is muted by default and never creates an AudioContext before opt-in", () => {
  let factories = 0;
  const engine = createFeedbackSound({
    contextFactory: () => {
      factories += 1;
      return new FakeAudioContext();
    },
  });
  assert.equal(engine.enabled, false);
  assert.equal(engine.disposed, false);
  assert.equal(engine.contextState, null);
  assert.equal(factories, 0);
  for (const cue of SOUND_CUE_NAMES) {
    assert.equal(engine.play(cue), false);
  }
  assert.equal(factories, 0);
  assert.equal(engine.enabled, false);
  assert.equal(engine.contextState, null);
});

test("explicit toggle opts in, synthesizes cues with oscillators and gains, and mutes again", async () => {
  const contexts: FakeAudioContext[] = [];
  const engine = createFeedbackSound({
    contextFactory: () => {
      const context = new FakeAudioContext();
      contexts.push(context);
      return context;
    },
  });

  assert.equal(engine.toggle(), true);
  assert.equal(engine.enabled, true);
  assert.equal(contexts.length, 1);
  const context = contexts[0];
  assert.equal(context.resumeCalls, 1);
  assert.equal(context.state, "running");
  assert.equal(engine.contextState, "running");
  assert.equal(context.oscillators.length, 0);
  // Master gain is created on opt-in and connected to the destination.
  assert.equal(context.gains.length, 1);
  assert.ok(context.gains[0].connected.includes(context.destination));

  assert.equal(engine.play("stamp_tick"), true);
  assert.equal(context.oscillators.length, 1);
  const stamp = context.oscillators[0];
  assert.equal(stamp.type, "square");
  assert.ok(stamp.frequency.calls.length >= 1);
  assert.equal(stamp.started.length, 1);
  assert.equal(stamp.stopped.length, 1);
  assert.ok(stamp.stopped[0] > stamp.started[0]);
  const stampGain = context.gains.at(-1)!;
  assert.ok(stampGain.connected.includes(context.gains[0]));
  assert.ok(stampGain.gain.calls.length >= 2);

  const expected: Record<SoundCue, string> = {
    stamp_tick: "square",
    coin_tick: "triangle",
    delivery_chime: "sine",
    flop_tone: "sawtooth",
  };
  for (const cue of SOUND_CUE_NAMES) {
    const before: number = context.oscillators.length;
    assert.equal(engine.play(cue, 0.5), true);
    assert.equal(context.oscillators.length, before + 1);
    const osc = context.oscillators.at(-1)!;
    assert.equal(osc.type, expected[cue]);
    assert.ok(osc.frequency.calls.length >= 1);
    assert.equal(osc.started.length, 1);
    assert.equal(osc.stopped.length, 1);
    assert.ok(osc.stopped[0] > osc.started[0]);
    const gain = context.gains.at(-1)!;
    assert.ok(gain.connected.includes(context.gains[0]));
    assert.ok(gain.gain.calls.length >= 2);
    const peak = Math.max(...gain.gain.calls.map((call) => call.value));
    assert.ok(peak > 0 && peak <= 1);
  }

  // Unknown cues and bad volumes are rejected without touching the graph.
  const oscCount = context.oscillators.length;
  assert.equal(engine.play("not_a_cue" as never), false);
  assert.equal(engine.play("stamp_tick", Number.NaN), false);
  assert.equal(context.oscillators.length, oscCount);

  const voices = context.oscillators.length;
  const activeGains = context.gains.length;
  assert.equal(engine.toggle(), false);
  assert.equal(engine.enabled, false);
  assert.equal(engine.contextState, "suspended");
  assert.equal(context.suspendCalls, 1);
  // Every voice was stopped and disconnected when muted.
  for (const osc of context.oscillators) {
    assert.ok(osc.stopped.length >= 1);
    assert.ok(osc.disconnected >= 1);
  }
  assert.equal(
    context.gains[0].gain.calls.at(-1)?.value,
    0,
    "master gain is muted on disable",
  );
  assert.equal(engine.play("coin_tick"), false);
  assert.equal(context.oscillators.length, voices);

  // Unmute reuses the same context instead of making another one.
  assert.equal(engine.toggle(), true);
  assert.equal(engine.enabled, true);
  assert.equal(contexts.length, 1);
  assert.equal(context.resumeCalls, 2);
  assert.equal(engine.play("coin_tick"), true);
  assert.equal(context.oscillators.length, voices + 1);
  await Promise.resolve();
});

test("sound engine degrades to a silent no-op without an AudioContext", () => {
  const missing = createFeedbackSound({ contextFactory: () => null });
  assert.equal(missing.toggle(), false);
  assert.equal(missing.enabled, false);
  assert.equal(missing.play("stamp_tick"), false);
  assert.equal(missing.contextState, null);
  missing.disable();
  assert.equal(missing.disposed, false);
  missing.dispose();
  assert.equal(missing.disposed, true);
  assert.equal(missing.toggle(), false);
  assert.equal(missing.play("coin_tick"), false);

  const throwing = createFeedbackSound({
    contextFactory: () => {
      throw Error("no audio device");
    },
  });
  assert.equal(throwing.toggle(), false);
  assert.equal(throwing.enabled, false);
  assert.equal(throwing.play("delivery_chime"), false);
  assert.doesNotThrow(() => throwing.dispose());

  // Default factory in Node has no AudioContext: stays muted and silent.
  const fallback = createFeedbackSound();
  assert.equal(fallback.enabled, false);
  assert.equal(fallback.toggle(), false);
  assert.equal(fallback.play("flop_tone"), false);
  assert.doesNotThrow(() => fallback.dispose());
});

test("dispose stops voices, closes the context and is idempotent", async () => {
  const contexts: FakeAudioContext[] = [];
  const engine = createFeedbackSound({
    contextFactory: () => {
      const context = new FakeAudioContext();
      contexts.push(context);
      return context;
    },
  });
  assert.equal(engine.toggle(), true);
  const context = contexts[0];
  assert.equal(engine.play("stamp_tick"), true);
  assert.equal(engine.play("delivery_chime"), true);
  const master = context.gains[0];
  const voices = context.oscillators.slice();

  engine.dispose();
  assert.equal(engine.enabled, false);
  assert.equal(engine.disposed, true);
  assert.equal(engine.contextState, null);
  assert.equal(context.closeCalls, 1);
  assert.ok(master.disconnected >= 1);
  for (const osc of voices) {
    assert.ok(osc.stopped.length >= 1);
    assert.ok(osc.disconnected >= 1);
  }
  const oscCount = context.oscillators.length;
  assert.equal(engine.enabled, false);
  assert.equal(engine.play("coin_tick"), false);
  assert.equal(engine.toggle(), false);
  assert.equal(engine.enable(), false);
  assert.equal(context.oscillators.length, oscCount);
  assert.doesNotThrow(() => engine.dispose());
  assert.equal(context.closeCalls, 1);
  await Promise.resolve();
});

test("default constructor has no side effects and can enable without injected factory", () => {
  // Sanity: constructing an engine alone must never touch device audio.
  const engine = createFeedbackSound();
  assert.equal(engine.enabled, false);
  engine.disable();
  engine.dispose();
});

// --- source guards: no external audio, network, DOM clocks or randomness ----

test("sound module uses synthesized WebAudio only with no files, network or provider calls", async () => {
  const source = await readFile(
    new URL("../apps/game/src/lib/sound.ts", import.meta.url),
    "utf8",
  );
  for (const banned of [
    "fetch(",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "sendBeacon",
    "new Audio",
    "<audio",
    "Audio(",
    "http://",
    "https://",
    "import(",
    "Math.random",
    "Date.now",
    "setTimeout",
    "setInterval",
  ]) {
    assert.equal(
      source.includes(banned),
      false,
      `sound.ts must not contain ${banned}`,
    );
  }
  assert.equal(/\.(mp3|wav|ogg|m4a)\b/i.test(source), false);
  assert.ok(source.includes("createOscillator"));
  assert.ok(source.includes("createGain"));
});

test("feedback module is pure: no DOM, clocks, randomness, network or external assets", async () => {
  const source = await readFile(
    new URL("../apps/game/src/renderers/feedback.ts", import.meta.url),
    "utf8",
  );
  for (const banned of [
    "document",
    "Math.random",
    "Date.now",
    "new Date",
    "performance.now",
    "setTimeout",
    "setInterval",
    "requestAnimationFrame",
    "fetch(",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "sendBeacon",
    "http://",
    "https://",
    "import(",
  ]) {
    assert.equal(
      source.includes(banned),
      false,
      `feedback.ts must not contain ${banned}`,
    );
  }
  assert.equal(/\.(mp3|wav|ogg|m4a)\b/i.test(source), false);
});
