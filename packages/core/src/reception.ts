/**
 * Durable release reception for delivered client work.
 *
 * Everything here is derived from real studio state: review checks, quality
 * basis points, the settlement ledger entry, scope revisions and the hired
 * roster. No schema changes are needed, so older saves gain reception for the
 * projects they already delivered. Pure and deterministic: no clocks, DOM,
 * randomness or network.
 */
import { staffRosterAt } from "./staff.ts";
import { midbuildReceptionModifier } from "./midbuild.ts";
import type { StudioProject, StudioState } from "./studio.ts";

export const FICTIONAL_CRITICS: readonly string[] = Object.freeze([
  "Mara Quill · Bedroom Review",
  "Ivo Glass · Pixel Ledger",
  "Noor Okafor · Night Shift Critics",
  "Anders Pike · Booth Weekly",
]);

export const POOR_RECEPTION_SCORE = 60;
export const HIT_RECEPTION_SCORE = 85;
export const REPUTATION_MIN = -6;
export const REPUTATION_MAX = 12;
export const REPUTATION_FEE_BPS = 250;
export const DEMAND_BOOST_MIN = -8;
export const DEMAND_BOOST_MAX = 12;

export type ReceptionOutcome = "hit" | "solid" | "miss";
export type ReceptionTone = "praise" | "critique";

export type ReceptionCriticLine = Readonly<{
  critic: string;
  line: string;
  tone: ReceptionTone;
}>;

export type StaffReaction = Readonly<{
  id: string;
  name: string;
  role: string;
  line: string;
  tone: ReceptionTone;
}>;

export type ReleaseReception = Readonly<{
  projectId: string;
  title: string;
  clientName: string;
  kind: StudioProject["kind"];
  releaseDay: number;
  deadlineDay: number;
  lateDays: number;
  score: number | null;
  outcome: ReceptionOutcome;
  checksPassed: number;
  checksTotal: number;
  failedChecks: readonly string[];
  clientReply: string;
  critics: readonly ReceptionCriticLine[];
  fanGain: number;
  reputationGain: number;
  staffReactions: readonly StaffReaction[];
}>;

export type ReceptionSummary = Readonly<{
  releases: number;
  hits: number;
  solids: number;
  misses: number;
  fans: number;
  reputation: number;
  feeBps: number;
  demandBoost: number;
  label: string;
  recent: ReleaseReception | null;
}>;

const FAN_GAIN: Record<ReceptionOutcome, number> = Object.freeze({
  hit: 12,
  solid: 4,
  miss: 0,
});

const REPUTATION_GAIN: Record<ReceptionOutcome, number> = Object.freeze({
  hit: 2,
  solid: 1,
  miss: -1,
});

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

type SettlementFacts = Readonly<{
  cents: number;
  day: number | null;
  index: number | null;
}>;

function settlementFor(
  state: StudioState,
  project: StudioProject,
): SettlementFacts {
  const sourceKey = `company:${state.companyId}:contract:${project.contractId}:settlement`;
  const index = state.ledger.findIndex(
    (item) => item.sourceKey === sourceKey && item.type === "settlement",
  );
  if (index < 0) return Object.freeze({ cents: 0, day: null, index: null });
  const entry = state.ledger[index];
  return Object.freeze({
    cents: Number.isSafeInteger(entry.cents) ? entry.cents : 0,
    day: Number.isSafeInteger(entry.day) ? entry.day : null,
    index,
  });
}

function reviewScore(project: StudioProject): number | null {
  const checks = project.review?.checks ?? [];
  if (checks.length === 0) return null;
  const passed = checks.filter((check) => check.result === "pass").length;
  const raw = Math.round(
    (passed / checks.length) * (project.qualityBps / 10000) * 100,
  );
  return clamp(raw + midbuildReceptionModifier(project), 0, 100);
}

function failedRequiredLabels(project: StudioProject): string[] {
  const checks = project.review?.checks ?? [];
  return checks
    .filter(
      (check) =>
        project.requiredTestIds.includes(check.id) && check.result !== "pass",
    )
    .map((check) => check.label);
}

function outcomeFor(
  project: StudioProject,
  score: number | null,
  failedRequired: number,
  lateDays: number,
  settlementCents: number,
): ReceptionOutcome {
  if (failedRequired > 0 || lateDays > 0 || settlementCents <= 0) return "miss";
  if (score === null) return "solid";
  if (score < POOR_RECEPTION_SCORE) return "miss";
  return score >= HIT_RECEPTION_SCORE ? "hit" : "solid";
}

function clientReplyFor(
  project: StudioProject,
  outcome: ReceptionOutcome,
  lateDays: number,
  score: number | null,
  failedLabels: readonly string[],
): string {
  if (outcome === "hit")
    return `“${project.title}” landed exactly as briefed — we'll recommend you to the neighbors.`;
  if (outcome === "miss") {
    if (failedLabels.length > 0)
      return `“${project.title}” still has ${failedLabels[0]} failing — we can't take this build.`;
    if (lateDays > 0)
      return `“${project.title}” arrived ${lateDays} day(s) late — that wait hurt us.`;
    if (score !== null && score < POOR_RECEPTION_SCORE)
      return `“${project.title}” is usable, but the polish isn't there yet.`;
    return `We can't make “${project.title}” work for us.`;
  }
  return `“${project.title}” does the job. A little more polish next time and we'd be thrilled.`;
}

function buildCritics(
  project: StudioProject,
  releaseIndex: number,
  outcome: ReceptionOutcome,
  lateDays: number,
  score: number | null,
  failedLabels: readonly string[],
): readonly ReceptionCriticLine[] {
  const checks = project.review?.checks ?? [];
  const passed = checks.filter((check) => check.result === "pass").length;
  const pick = (offset: number) =>
    FICTIONAL_CRITICS[(releaseIndex + offset) % FICTIONAL_CRITICS.length];

  let checkLine: string;
  let checkTone: ReceptionTone;
  if (checks.length === 0) {
    checkLine = "No review checks were recorded for this build.";
    checkTone = "critique";
  } else if (failedLabels.length > 0) {
    checkLine = `${failedLabels.slice(0, 2).join(" and ")} failed on inspection.`;
    checkTone = "critique";
  } else if (passed === checks.length) {
    checkLine = `Every check held, including ${checks[0].label}.`;
    checkTone = "praise";
  } else {
    checkLine = `${passed}/${checks.length} checks passed — ${checks[0].label} held.`;
    checkTone = "critique";
  }

  let craftLine: string;
  let craftTone: ReceptionTone;
  if (score === null) {
    craftLine = "The build shipped without a scored review.";
    craftTone = outcome === "miss" ? "critique" : "praise";
  } else if (score >= HIT_RECEPTION_SCORE) {
    craftLine = `The finish is a cut above: ${score}/100 polish.`;
    craftTone = "praise";
  } else if (score >= POOR_RECEPTION_SCORE) {
    craftLine = `Solid finish at ${score}/100 — playable, not spotless.`;
    craftTone = "praise";
  } else {
    craftLine = `Polish sat at ${score}/100; it showed.`;
    craftTone = "critique";
  }

  let dispatchLine: string;
  let dispatchTone: ReceptionTone;
  if (lateDays > 0) {
    dispatchLine = `${lateDays} day(s) past the handover window.`;
    dispatchTone = "critique";
  } else if (project.briefRevision > 1) {
    dispatchLine = "Even a late scope addition made it into the build.";
    dispatchTone = outcome === "miss" ? "critique" : "praise";
  } else {
    dispatchLine = "Handed over inside the window.";
    dispatchTone = "praise";
  }

  return Object.freeze([
    Object.freeze({
      critic: pick(0),
      line: checkLine,
      tone: checkTone,
    }),
    Object.freeze({
      critic: pick(1),
      line: craftLine,
      tone: craftTone,
    }),
    Object.freeze({
      critic: pick(2),
      line: dispatchLine,
      tone: dispatchTone,
    }),
  ]);
}

function staffReactionsFor(
  state: StudioState,
  releaseDay: number,
  releaseIndex: number | null,
  outcome: ReceptionOutcome,
  lateDays: number,
  failedLabels: readonly string[],
): readonly StaffReaction[] {
  const roster = staffRosterAt(
    state,
    releaseDay,
    releaseIndex ?? Number.POSITIVE_INFINITY,
  );
  return Object.freeze(
    roster.map((person) => {
      let line: string;
      let tone: ReceptionTone = outcome === "miss" ? "critique" : "praise";
      if (person.specialist === "dev") {
        line =
          outcome === "hit"
            ? "Clean build, no last-minute patches. I'm proud of that one."
            : outcome === "solid"
              ? "It works well. I'd love one more pass on the rough edges."
              : "The build wasn't ready. I'll own that.";
      } else if (person.specialist === "qa") {
        line =
          outcome === "hit"
            ? "All required checks green on the first review."
            : outcome === "solid"
              ? "Checks passed; polish was just short of spotless."
              : failedLabels.length > 0
                ? `Review caught ${failedLabels[0]} failing — we should have fixed that before ship.`
                : "Something slipped past review. We tighten the checks.";
      } else if (person.specialist === "lead") {
        line =
          outcome === "hit"
            ? "Timeline held and the client noticed."
            : outcome === "solid"
              ? "We made the handover. I'd like more margin next time."
              : lateDays > 0
                ? `We ran ${lateDays} day(s) over. That's on my schedule.`
                : "We missed the mark on scope and timing.";
      } else {
        line =
          outcome === "hit"
            ? "We hit the date and every check held. That's the standard."
            : outcome === "solid"
              ? "Shipped and settled. Next build, we sharpen the finish."
              : "That one stung. We need to fix what the client saw.";
      }
      return Object.freeze({
        id: person.id,
        name: person.name,
        role: person.role,
        line,
        tone,
      });
    }),
  );
}

function buildReception(
  state: StudioState,
  project: StudioProject,
  releaseIndex: number,
): ReleaseReception {
  const settlement = settlementFor(state, project);
  const releaseDay = settlement.day ?? project.review?.approvedDay ?? state.day;
  const lateDays = Math.max(0, releaseDay - project.deadlineDay);
  const score = reviewScore(project);
  const failedLabels = failedRequiredLabels(project);
  const checks = project.review?.checks ?? [];
  const checksPassed = checks.filter((check) => check.result === "pass").length;
  const outcome = outcomeFor(
    project,
    score,
    failedLabels.length,
    lateDays,
    settlement.cents,
  );
  const clientReply = clientReplyFor(
    project,
    outcome,
    lateDays,
    score,
    failedLabels,
  );
  return Object.freeze({
    projectId: project.id,
    title: project.title,
    clientName: project.clientName,
    kind: project.kind,
    releaseDay,
    deadlineDay: project.deadlineDay,
    lateDays,
    score,
    outcome,
    checksPassed,
    checksTotal: checks.length,
    failedChecks: Object.freeze(failedLabels),
    clientReply,
    critics: buildCritics(
      project,
      releaseIndex,
      outcome,
      lateDays,
      score,
      failedLabels,
    ),
    fanGain: FAN_GAIN[outcome],
    reputationGain: REPUTATION_GAIN[outcome],
    staffReactions: staffReactionsFor(
      state,
      releaseDay,
      settlement.index,
      outcome,
      lateDays,
      failedLabels,
    ),
  });
}

/** Deliveries that produced a client reception, oldest first. */
export function receptions(state: StudioState): readonly ReleaseReception[] {
  const delivered = state.projects.filter(
    (project) => project.status === "delivered" && !project.original,
  );
  return Object.freeze(
    delivered.map((project, index) => buildReception(state, project, index)),
  );
}

/** Most recent delivered client project's reception, or null. */
export function latestReception(state: StudioState): ReleaseReception | null {
  const list = receptions(state);
  return list.length > 0 ? list[list.length - 1] : null;
}

/**
 * Aggregate studio reception for future offers. Reputation adjusts fees
 * (2.5% per point, clamped) and both reputation and fans tap demand.
 */
export function receptionSummary(state: StudioState): ReceptionSummary {
  const list = receptions(state);
  let hits = 0;
  let solids = 0;
  let misses = 0;
  let fans = 0;
  let rawReputation = 0;
  for (const item of list) {
    if (item.outcome === "hit") hits += 1;
    else if (item.outcome === "solid") solids += 1;
    else misses += 1;
    fans += item.fanGain;
    rawReputation += item.reputationGain;
  }
  const reputation = clamp(rawReputation, REPUTATION_MIN, REPUTATION_MAX);
  const feeBps = 10000 + reputation * REPUTATION_FEE_BPS;
  const demandBoost = clamp(
    reputation + Math.floor(fans / 10),
    DEMAND_BOOST_MIN,
    DEMAND_BOOST_MAX,
  );
  const label =
    reputation >= 8
      ? "Headliner"
      : reputation >= 4
        ? "Rising"
        : reputation >= 1
          ? "Known locally"
          : reputation >= 0
            ? "New in town"
            : "Mixed word of mouth";
  return Object.freeze({
    releases: list.length,
    hits,
    solids,
    misses,
    fans,
    reputation,
    feeBps,
    demandBoost,
    label,
    recent: list.length > 0 ? list[list.length - 1] : null,
  });
}

/** Offer-demand price adjustments used by market and city briefs. */
export function receptionEffects(
  state: StudioState,
): Readonly<{ feeBps: number; demandBoost: number }> {
  const summary = receptionSummary(state);
  return Object.freeze({
    feeBps: summary.feeBps,
    demandBoost: summary.demandBoost,
  });
}
