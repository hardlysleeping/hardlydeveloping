import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  activeProject,
  newStudio,
  reduceStudio,
  STUDIO_SCHEMA_VERSION,
  type StudioAction,
  type StudioOffer,
  type StudioState,
} from "../packages/core/src/studio.ts";
import {
  FICTIONAL_CRITICS,
  HIT_RECEPTION_SCORE,
  POOR_RECEPTION_SCORE,
  REPUTATION_FEE_BPS,
  latestReception,
  receptionEffects,
  receptionSummary,
  receptions,
} from "../packages/core/src/reception.ts";
import { companyOffer, puzzle } from "../packages/core/src/city.ts";
import { marketOffers, team } from "../packages/core/src/career.ts";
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

function attachAction(
  offer: StudioOffer,
  projectId: string,
  failing = false,
): StudioAction {
  const files = starterForOffer(offer);
  const checks = checkStarterFiles(files, offer.tests).map((check, index) =>
    failing && index === 0 ? { ...check, result: "fail" as const } : check,
  );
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
  options: { lateDays?: number } = {},
): StudioState {
  let next = step(state, {
    type: "accept_contract",
    briefId: offer.briefId,
    optionalFeatureIds: [],
  });
  let project = activeProject(next)!;
  let guard = 0;
  while (project.status === "developing" && guard++ < 60) {
    next = step(next, { type: "advance_day" });
    project = activeProject(next)!;
  }
  assert.equal(project.status, "review", offer.briefId + " reached review");
  next = step(next, attachAction(offer, project.id));
  next = step(next, { type: "approve_review", projectId: project.id });
  project = activeProject(next)!;
  if (options.lateDays) {
    while (next.day <= project.deadlineDay + options.lateDays) {
      next = step(next, { type: "advance_day" });
      project = activeProject(next)!;
    }
  }
  return step(next, {
    type: "deliver",
    projectId: project.id,
    versionId: project.approvedVersionId!,
  });
}

function deliveredCafe(): StudioState {
  return deliver(newStudio(42), cafe);
}

function assertDeepFrozen(value: unknown, seen = new Set<unknown>()): void {
  if (typeof value !== "object" || value === null || seen.has(value)) return;
  seen.add(value);
  assert.equal(Object.isFrozen(value), true, "expected frozen value");
  for (const key of Object.keys(value as Record<string, unknown>))
    assertDeepFrozen((value as Record<string, unknown>)[key], seen);
}

test("a fresh studio has no reception and no offer adjustments", () => {
  const state = newStudio(42);
  assert.deepEqual(receptions(state), []);
  assert.equal(latestReception(state), null);
  const summary = receptionSummary(state);
  assert.equal(summary.releases, 0);
  assert.equal(summary.hits, 0);
  assert.equal(summary.solids, 0);
  assert.equal(summary.misses, 0);
  assert.equal(summary.fans, 0);
  assert.equal(summary.reputation, 0);
  assert.equal(summary.feeBps, 10000);
  assert.equal(summary.demandBoost, 0);
  assert.equal(summary.label, "New in town");
  assert.equal(summary.recent, null);
  assert.deepEqual(receptionEffects(state), {
    feeBps: 10000,
    demandBoost: 0,
  });
  assertDeepFrozen(summary);
});

test("a clean on-time client delivery becomes an evidence-backed hit with critics, client reply and staff reactions", () => {
  const state = deliveredCafe();
  const before = JSON.stringify(state);
  const list = receptions(state);
  assert.equal(list.length, 1);
  const reception = list[0];
  const project = state.projects[0];
  assert.equal(reception.projectId, project.id);
  assert.equal(reception.title, project.title);
  assert.equal(reception.clientName, project.clientName);
  assert.equal(reception.outcome, "hit");
  assert.equal(reception.lateDays, 0);
  assert.ok(reception.score !== null && reception.score >= HIT_RECEPTION_SCORE);
  assert.equal(reception.checksPassed, reception.checksTotal);
  assert.equal(reception.checksTotal, cafe.tests.length);
  assert.deepEqual(reception.failedChecks, []);
  assert.match(reception.clientReply, /landed exactly as briefed/);
  assert.equal(reception.fanGain, 12);
  assert.equal(reception.reputationGain, 2);

  // Three fictional critics; the check line quotes a real check label.
  assert.equal(reception.critics.length, 3);
  for (const line of reception.critics) {
    assert.ok(FICTIONAL_CRITICS.includes(line.critic));
  }
  const firstCheckLabel = project.review!.checks[0].label;
  assert.match(reception.critics[0].line, new RegExp(firstCheckLabel));
  assert.equal(reception.critics[0].tone, "praise");
  assert.match(reception.critics[2].line, /inside the window/);

  // Founder reaction is present before any hire.
  assert.deepEqual(
    reception.staffReactions.map((r) => r.id),
    ["stf_founder"],
  );
  assert.equal(reception.staffReactions[0].name, "Avery Chen");
  assert.equal(reception.staffReactions[0].tone, "praise");

  const summary = receptionSummary(state);
  assert.equal(summary.releases, 1);
  assert.equal(summary.hits, 1);
  assert.equal(summary.fans, 12);
  assert.equal(summary.reputation, 2);
  assert.equal(summary.feeBps, 10000 + 2 * REPUTATION_FEE_BPS);
  assert.equal(summary.demandBoost, 3);
  assert.equal(summary.label, "Known locally");
  assert.deepEqual(summary.recent, reception);
  assert.deepEqual(latestReception(state), reception);

  // Deterministic, frozen and state-preserving.
  assert.deepEqual(receptions(state), list);
  assert.equal(JSON.stringify(state), before);
  assertDeepFrozen(reception);
  assertDeepFrozen(list);
});

test("late deliveries and weak polish turn into misses that cost reputation and future fees", () => {
  const lateState = deliver(newStudio(42), cafe, { lateDays: 2 });
  const late = latestReception(lateState)!;
  assert.equal(late.outcome, "miss");
  assert.ok(late.lateDays >= 2);
  assert.match(late.clientReply, /late/i);
  assert.match(
    late.critics.map((c) => c.line).join(" "),
    new RegExp(`${late.lateDays} day\\(s\\) past the handover`),
  );
  assert.equal(late.fanGain, 0);
  assert.equal(late.reputationGain, -1);
  assert.equal(late.staffReactions[0].tone, "critique");
  const lateSummary = receptionSummary(lateState);
  assert.equal(lateSummary.misses, 1);
  assert.equal(lateSummary.reputation, -1);
  assert.equal(lateSummary.feeBps, 10000 - REPUTATION_FEE_BPS);
  assert.equal(lateSummary.demandBoost, -1);
  assert.equal(lateSummary.label, "Mixed word of mouth");

  // Weak polish on a delivered save (constructed directly, as an old save
  // could hold) misses on score, while a failed required check names the check.
  const hitState = deliveredCafe();
  const weak = structuredClone(hitState);
  weak.projects[0].qualityBps = 5000;
  // Older saves predate the mid-build call, so the score is quality alone.
  delete weak.projects[0].midbuild;
  const weakReception = latestReception(weak)!;
  assert.equal(weakReception.outcome, "miss");
  assert.ok(
    weakReception.score !== null && weakReception.score < POOR_RECEPTION_SCORE,
  );
  assert.match(weakReception.clientReply, /polish/i);
  assert.match(
    weakReception.critics.map((c) => c.line).join(" "),
    /Polish sat at 50\/100/,
  );

  const failed = structuredClone(hitState);
  const firstCheck = failed.projects[0].review!.checks[0];
  firstCheck.result = "fail";
  const failedReception = latestReception(failed)!;
  assert.equal(failedReception.outcome, "miss");
  assert.deepEqual(failedReception.failedChecks, [firstCheck.label]);
  assert.ok(
    failedReception.clientReply.includes(firstCheck.label),
    "client reply should name the failed check",
  );
  assert.ok(
    failedReception.critics[0].line.includes(firstCheck.label),
    "critic should name the failed check",
  );
});

test("reception moves demand and fees on future seasonal and city offers", () => {
  const hitState = deliveredCafe();
  // Same day, week, seed, rank, ledger and team; only reception differs.
  const missState = structuredClone(hitState);
  missState.projects[0].qualityBps = 5000;
  const hitEffects = receptionEffects(hitState);
  const missEffects = receptionEffects(missState);
  assert.ok(hitEffects.feeBps > missEffects.feeBps);
  assert.ok(hitEffects.demandBoost > missEffects.demandBoost);

  const hitOffers = marketOffers(hitState, [cafe]);
  const missOffers = marketOffers(missState, [cafe]);
  const seasonalHit = hitOffers.find(
    (o) => o.briefId.startsWith("circuit.") && o.kind === cafe.kind,
  )!;
  assert.ok(seasonalHit, "seasonal offer should exist");
  const seasonalMiss = missOffers.find(
    (o) => o.briefId === seasonalHit.briefId,
  )!;
  assert.ok(
    seasonalHit.feeCents > seasonalMiss.feeCents,
    `expected hit fee ${seasonalHit.feeCents} > miss fee ${seasonalMiss.feeCents}`,
  );
  const demand = (offer: StudioOffer) =>
    Number(/(\d+)% demand/.exec(offer.client)?.[1]);
  assert.ok(
    demand(seasonalHit) > demand(seasonalMiss),
    "hit demand should exceed miss demand",
  );

  const cityHit = companyOffer(hitState, offers, puzzle, 1, 0);
  const cityMiss = companyOffer(missState, offers, puzzle, 1, 0);
  assert.ok(
    cityHit.feeCents > cityMiss.feeCents,
    `expected city hit fee ${cityHit.feeCents} > miss fee ${cityMiss.feeCents}`,
  );
  assert.ok(demand(cityHit) > demand(cityMiss));

  // Older saves carry schema version 3; reception is derived, not persisted.
  assert.equal(hitState.schemaVersion, STUDIO_SCHEMA_VERSION);
  assert.equal(JSON.stringify(hitState), JSON.stringify(deliveredCafe()));
});

test("hired specialists join the reaction circle and the latest release drives the summary", () => {
  let state = deliveredCafe();
  const recruit: StudioAction = {
    type: "recruit",
    specialist: "dev",
    level: 1,
  };
  state = step(state, recruit);
  assert.equal(team(state).roster.find((r) => r.id === "dev")?.level, 1);

  state = deliver(
    state,
    offers.find((o) => o.briefId === "base.tasks")!,
  );
  const list = receptions(state);
  assert.equal(list.length, 2);
  assert.equal(receptionSummary(state).releases, 2);
  const latest = latestReception(state)!;
  assert.equal(latest.projectId, state.projects[1].id);
  assert.deepEqual(
    latest.staffReactions.map((r) => r.id),
    ["stf_founder", "dev"],
  );
  const dev = latest.staffReactions[1];
  assert.equal(dev.name, "Noor Vega");
  assert.equal(dev.role, "Developer");
  assert.notEqual(dev.line, latest.staffReactions[0].line);
  assertDeepFrozen(latest);
  // Old roster reactions stay attached to their own release.
  assert.deepEqual(
    list[0].staffReactions.map((r) => r.id),
    ["stf_founder"],
  );
});

test("reception module is pure: no DOM, clocks, randomness, network or external assets", async () => {
  const source = await readFile(
    new URL("../packages/core/src/reception.ts", import.meta.url),
    "utf8",
  );
  for (const banned of [
    "document",
    "localStorage",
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
      `reception.ts must not contain ${banned}`,
    );
  }
});
