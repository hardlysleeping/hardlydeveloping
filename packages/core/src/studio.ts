import {
  research,
  disciplines,
  tierCosts,
  type Discipline,
  type Research,
} from "./research.ts";
import {
  includedRevisions,
  sameDesign,
  validDraft,
  type CreativeState,
  type DesignDraft,
} from "./design.ts";
import {
  arcadeOffer,
  returningFans,
  validTitle,
  genres,
  validOriginal,
  boxOffice,
  tournamentCost,
  tournamentDays,
  salesWeeks,
  type Original,
} from "./arcade.ts";
import {
  buildingKey,
  properties,
  sectors,
  lots,
  parseBlueprint,
  quote,
  ownership,
  type Blueprint,
} from "./city.ts";
import {
  changeRequest,
  branchProfile,
  officeId,
  specialists,
  seasonal,
  marketOpen,
  marketOffers,
  season,
  seasonLength,
  team,
  type SpecialistId,
} from "./career.ts";
import { nextRng, normalizeSeed, UINT32_MAX } from "./rng.ts";
import {
  applyMidbuildChoice,
  isMidbuildOptionId,
  MIDBUILD_OPTION_LABELS,
  MIDBUILD_OPTION_IDS,
  MIDBUILD_POLISH_EXTRA_DAYS,
  MIDBUILD_POLISH_WORK_POINTS,
  MIDBUILD_RECEPTION_SWING,
  MIDBUILD_UNDECIDED_PENALTY,
  midbuildFeeBonusCents,
  midbuildRecord,
  midbuildTrimPoints,
  type MidbuildOptionId,
  type MidbuildRecord,
} from "./midbuild.ts";
import {
  HIT_RECEPTION_SCORE,
  POOR_RECEPTION_SCORE,
  type ReceptionOutcome,
} from "./reception.ts";
import type { Category } from "./game.ts";

/** One founder produces ten work points per day. */
export const FOUNDER_WORK_POINTS_PER_DAY = 10;
/** Weekly bedroom operating cost in integer cents. */
export const WEEKLY_BEDROOM_COST_CENTS = 7500;
/** Deposit taken at acceptance, in basis points (20%). */
export const CONTRACT_DEPOSIT_BASIS_POINTS = 2000;
export const OPENING_BALANCE_CENTS = 250000;
export const STUDIO_SCHEMA_VERSION = 3 as const;

/** Baseline quality in basis points (9000 = 90%) and allowed range. */
export const DEFAULT_STUDIO_QUALITY_BPS = 9000;
export const MAX_STUDIO_QUALITY_BPS = 10000;
/** Per late day, the client withholds 5% of the fee from settlement. */
export const LATE_DELIVERY_PENALTY_BPS_PER_DAY = 500;

/**
 * Production allocation profiles. Each one makes a real, integer-deterministic
 * trade: daily work points versus work quality (contract settlement modifier)
 * and projected deadline risk.
 */
export const PRODUCTION_ALLOCATIONS = [
  {
    id: "balanced",
    label: "Balanced",
    description:
      "Steady pace: 10 work points a day, baseline quality and baseline pay.",
    workPointsPerDay: 10,
    qualityModifierBps: 0,
  },
  {
    id: "rush",
    label: "Rush",
    description:
      "Crunch at 20 work points a day to beat the deadline; quality drops and settlement pays 10% less.",
    workPointsPerDay: 20,
    qualityModifierBps: -1000,
  },
  {
    id: "craft",
    label: "Craft",
    description:
      "Polish at 6 work points a day for 100% quality and a 10% settlement bump; deadline risk rises.",
    workPointsPerDay: 6,
    qualityModifierBps: 1000,
  },
] as const;

export type StudioAllocationId = (typeof PRODUCTION_ALLOCATIONS)[number]["id"];

export type StudioAllocationProfile = Readonly<{
  id: StudioAllocationId;
  label: string;
  description: string;
  workPointsPerDay: number;
  qualityModifierBps: number;
  qualityBps: number;
}>;

export const DEFAULT_STUDIO_ALLOCATION: StudioAllocationId = "balanced";
export const STUDIO_ALLOCATION_IDS: readonly StudioAllocationId[] =
  PRODUCTION_ALLOCATIONS.map((profile) => profile.id);

/**
 * One purchasable room growth prop. Buying it updates the room state
 * automatically; there is no placement step. Costs are integer cents.
 */
export const STUDIO_ROOM_PROPS = [
  {
    id: "plant",
    label: "Potted plant",
    description: "A leafy potted plant that softens the studio corner.",
    costCents: 2500,
  },
] as const;

export type StudioRoomPropId = (typeof STUDIO_ROOM_PROPS)[number]["id"];

export type StudioRoomPropDefinition = Readonly<{
  id: StudioRoomPropId;
  label: string;
  description: string;
  costCents: number;
}>;

export const STUDIO_ROOM_PROP_IDS: readonly StudioRoomPropId[] =
  STUDIO_ROOM_PROPS.map((prop) => prop.id);

export type StudioRoomPropStatus = "owned" | "available" | "unaffordable";

export type StudioRoomPropView = Readonly<{
  id: StudioRoomPropId;
  label: string;
  description: string;
  costCents: number;
  owned: boolean;
  affordable: boolean;
  canBuy: boolean;
  status: StudioRoomPropStatus;
}>;

export type StudioRoomPropPreview = Readonly<{
  propId: StudioRoomPropId;
  label: string;
  description: string;
  costCents: number;
  cashBeforeCents: number;
  projectedCashCents: number;
  shortfallCents: number;
  owned: boolean;
  affordable: boolean;
  canBuy: boolean;
  status: StudioRoomPropStatus;
}>;

export type StudioSpeed = 1 | 4;
export type StudioProjectStatus =
  "developing" | "review" | "accepted" | "delivered" | "cancelled";

export type StudioFeature = {
  id: string;
  title: string;
  requirement: string;
  testId: string;
  workPoints: number;
};

export type StudioOffer = {
  briefId: string;
  categoryId: string;
  kind: Category;
  title: string;
  client: string;
  clientPriority: string;
  audience: string;
  need: string;
  constraints: string[];
  days: number;
  feeCents: number;
  baseWorkPoints: number;
  baseRequirements: string[];
  requiredFeatures: StudioFeature[];
  optionalFeatures: StudioFeature[];
  tests: string[];
};

export type StudioCheck = {
  id: string;
  label: string;
  result: "pass" | "fail";
  evidence: string;
};

export type StudioReview = {
  checks: StudioCheck[];
  approvedDay: number | null;
};

export const STUDIO_LEDGER_TYPES = [
  "deposit",
  "settlement",
  "wage",
  "rent",
  "product_sale",
  "template_sale",
  "operating",
  "refund",
  "adjustment",
] as const;

export type StudioLedgerType = (typeof STUDIO_LEDGER_TYPES)[number];

export type StudioLedgerEntry = {
  schemaVersion: typeof STUDIO_SCHEMA_VERSION;
  id: string;
  companyId: string;
  day: number;
  week: number;
  type: StudioLedgerType;
  cents: number;
  sourceKey: string;
  memo: string;
  blueprint?: Blueprint;
};

export type StudioProject = {
  /** Present until the branch hands its finished build back to the founder. */
  specialist?: SpecialistId;
  catches?: number[];
  creative?: CreativeState;
  id: string;
  contractId: string;
  briefId: string;
  categoryId: string;
  kind: Category;
  title: string;
  clientName: string;
  clientPriority: string;
  audience: string;
  need: string;
  constraints: string[];
  path: "contract" | "original";
  original?: Original;
  status: StudioProjectStatus;
  briefRevision: number;
  recipeId: string;
  work: { gross: number; credited: number; spent: number };
  workPoints: number;
  remainingWorkPoints: number;
  /** Current production allocation chosen for this in-work project. */
  allocation: StudioAllocationId;
  /** Weighted quality of completed work in basis points (0..10000). */
  qualityBps: number;
  requiredFeatures: StudioFeature[];
  optionalFeatures: StudioFeature[];
  promisedActionIds: string[];
  requiredTestIds: string[];
  baseRequirements: string[];
  feeCents: number;
  depositCents: number;
  acceptedDay: number;
  deadlineDay: number;
  /** Mid-build client call offered once per accepted client project. */
  midbuild?: MidbuildRecord;
  artifactId: string | null;
  candidateVersionId: string | null;
  approvedVersionId: string | null;
  artifactDigest: string | null;
  settlementKey: string | null;
  contractStatus: "active" | "settled" | "waived" | "cancelled";
  review: StudioReview | null;
  reviewGenerated: boolean;
};

export type StudioState = {
  research?: Research;
  schemaVersion: typeof STUDIO_SCHEMA_VERSION;
  companyId: string;
  seed: number;
  rngState: number;
  day: number;
  week: number;
  openingCents: number;
  paused: boolean;
  speed: StudioSpeed;
  nextId: number;
  lastWeeklyTickWeek: number;
  projects: StudioProject[];
  ledger: StudioLedgerEntry[];
  /** Room growth props bought in this save, shown automatically in the room. */
  ownedRoomProps: StudioRoomPropId[];
};

export type StudioAction =
  | {
      type: "accept_contract";
      briefId: string;
      originalTitle?: string;
      optionalFeatureIds?: string[];
      allocation?: StudioAllocationId;
      specialist?: SpecialistId;
    }
  | {
      type: "set_allocation";
      projectId: string;
      allocation: StudioAllocationId;
    }
  | { type: "research"; discipline: Discipline; level: number }
  | { type: "host_tournament"; projectId: string }
  | {
      type: "save_design";
      projectId: string;
      serial: number;
      draft: DesignDraft | null;
      revision: boolean;
    }
  | { type: "squash_bug"; projectId: string; day: number }
  | { type: "take_review"; projectId: string }
  | { type: "acquire"; building: string; blueprint?: Blueprint }
  | { type: "recruit"; specialist: SpecialistId; level: number }
  | { type: "accept_change"; projectId: string }
  | {
      type: "decide_midbuild";
      projectId: string;
      option: MidbuildOptionId;
    }
  | { type: "buy_room_prop"; propId: StudioRoomPropId }
  | { type: "set_paused"; paused: boolean }
  | { type: "set_speed"; speed: StudioSpeed }
  | { type: "advance_day" }
  | { type: "advance_week" }
  | {
      type: "attach_artifact";
      designSerial?: number;
      arcadeDirection?: "A" | "B";
      projectId: string;
      artifactId: string;
      versionId: string;
      digest: string;
      checks: StudioCheck[];
    }
  | { type: "approve_review"; projectId: string }
  | { type: "deliver"; projectId: string; versionId: string }
  | { type: "cancel_contract"; projectId: string }
  | {
      type: "mark_review_generated";
      projectId: string;
    };

export type StudioActionErrorCode =
  | "invalid_state"
  | "malformed_action"
  | "unknown_brief"
  | "active_project_exists"
  | "invalid_scope"
  | "invalid_allocation"
  | "unknown_room_prop"
  | "already_owned"
  | "insufficient_cash"
  | "project_not_found"
  | "wrong_project_state"
  | "invalid_artifact"
  | "missing_review"
  | "failed_review"
  | "settlement_exists"
  | "duplicate_settlement";

export type StudioActionError = Readonly<{
  code: StudioActionErrorCode;
  message: string;
}>;

export type StudioReduceResult =
  | Readonly<{ ok: true; state: StudioState }>
  | Readonly<{ ok: false; state: StudioState; error: StudioActionError }>;

/**
 * Forecast for one allocation choice on a project, without mutating state.
 * Positive `projectedSlackDays` means early, negative means late; risk is
 * measured in basis points (0 = none, 10000 = certain late).
 */
export type StudioAllocationPreview = Readonly<{
  projectId: string;
  allocation: StudioAllocationId;
  label: string;
  description: string;
  workPointsPerDay: number;
  qualityModifierBps: number;
  profileQualityBps: number;
  remainingWorkPoints: number;
  projectedFinishDay: number;
  projectedSlackDays: number;
  projectedLateDays: number;
  deadlineRiskBps: number;
  deadlineRiskLabel: "none" | "low" | "moderate" | "high";
  projectedQualityBps: number;
  qualityAdjustmentCents: number;
  projectedLatePenaltyCents: number;
  projectedSettlementCents: number;
  isCurrent: boolean;
}>;

export type MidbuildOptionPreview = Readonly<{
  id: MidbuildOptionId;
  label: string;
  feeDeltaCents: number;
  feeCents: number;
  workDelta: number;
  remainingWorkPoints: number;
  finishDay: number;
  deadlineDay: number;
  lateDays: number;
  score: number | null;
  outcome: ReceptionOutcome;
  settlementCents: number;
  detail: string;
}>;

export type MidbuildDecisionView = Readonly<{
  projectId: string;
  offeredDay: number;
  chosen: MidbuildOptionId | null;
  chosenLabel: string | null;
  decidedDay: number | null;
  options: readonly MidbuildOptionPreview[];
  undecided: Readonly<{
    penalty: number;
    score: number | null;
    outcome: ReceptionOutcome;
    detail: string;
  }>;
}>;

function reject(
  state: StudioState,
  code: StudioActionErrorCode,
  message: string,
): StudioReduceResult {
  return {
    ok: false,
    state,
    error: Object.freeze({ code, message }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(obj: Record<string, unknown>, keys: string[]): boolean {
  const own = Object.keys(obj);
  return (
    own.length === keys.length && keys.every((key) => Object.hasOwn(obj, key))
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSafeInt(value: unknown, min = 0): value is number {
  return Number.isSafeInteger(value) && (value as number) >= min;
}

const COMPANY_PATTERN = /^cmp_[a-z0-9][a-z0-9_-]{0,76}$/;
const PREFIXED_ID = /^[a-z]+_[a-z0-9][a-z0-9_-]{0,70}$/;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

export function isStudioAllocationId(
  value: unknown,
): value is StudioAllocationId {
  return (
    typeof value === "string" &&
    PRODUCTION_ALLOCATIONS.some((profile) => profile.id === value)
  );
}

/** Resolve one allocation profile, including its computed quality percentage. */
export function allocationProfile(
  id: StudioAllocationId,
): StudioAllocationProfile {
  const profile = PRODUCTION_ALLOCATIONS.find((item) => item.id === id);
  if (!profile) throw Error(`Unknown studio allocation ${JSON.stringify(id)}`);
  return Object.freeze({
    ...profile,
    qualityBps: DEFAULT_STUDIO_QUALITY_BPS + profile.qualityModifierBps,
  });
}

export function teamProfile(
  state: StudioState,
  id: StudioAllocationId,
): StudioAllocationProfile {
  const base = allocationProfile(id);
  const staff = team(state);
  if (!staff.quality && !staff.work) return base;
  const qualityBps = Math.min(
    MAX_STUDIO_QUALITY_BPS,
    base.qualityBps + staff.quality,
  );
  return {
    ...base,
    qualityBps,
    qualityModifierBps: qualityBps - DEFAULT_STUDIO_QUALITY_BPS,
    workPointsPerDay: base.workPointsPerDay + staff.work,
    description:
      id === "rush"
        ? "Push for speed with less polish."
        : id === "craft"
          ? "Spend more time refining the product."
          : "Keep a steady production pace.",
  };
}

export function allocationLabel(id: StudioAllocationId): string {
  return allocationProfile(id).label;
}

/** All allocation profiles in display order, with computed quality values. */
export function studioAllocationProfiles(): StudioAllocationProfile[] {
  return PRODUCTION_ALLOCATIONS.map((profile) => allocationProfile(profile.id));
}

export function isStudioRoomPropId(value: unknown): value is StudioRoomPropId {
  return (
    typeof value === "string" &&
    STUDIO_ROOM_PROPS.some((prop) => prop.id === value)
  );
}

/** Resolve one room prop definition; throws on an unknown prop ID. */
export function roomPropDefinition(
  id: StudioRoomPropId,
): StudioRoomPropDefinition {
  const prop = STUDIO_ROOM_PROPS.find((item) => item.id === id);
  if (!prop) throw Error(`Unknown studio room prop ${JSON.stringify(id)}`);
  return Object.freeze({
    id: prop.id,
    label: prop.label,
    description: prop.description,
    costCents: prop.costCents,
  });
}

export function stateProblem(state: unknown): string | null {
  if (!isRecord(state)) return "state must be an object";
  if (state.schemaVersion !== STUDIO_SCHEMA_VERSION)
    return `state.schemaVersion must be ${STUDIO_SCHEMA_VERSION}`;
  if (
    typeof state.companyId !== "string" ||
    !COMPANY_PATTERN.test(state.companyId)
  )
    return "state.companyId must be a company ID";
  if (!isSafeInt(state.seed, 0) || (state.seed as number) > UINT32_MAX)
    return "state.seed must be an unsigned 32-bit integer";
  if (!isSafeInt(state.rngState, 0) || (state.rngState as number) > UINT32_MAX)
    return "state.rngState must be an unsigned 32-bit integer";
  if (!isSafeInt(state.day, 1)) return "state.day must be a positive integer";
  if (
    !isSafeInt(state.week, 1) ||
    state.week !== Math.ceil((state.day as number) / 7)
  )
    return "state.week must equal ceil(day / 7)";
  if (!isSafeInt(state.openingCents, 0))
    return "state.openingCents must be non-negative integer cents";
  if (typeof state.paused !== "boolean") return "state.paused must be boolean";
  if (state.speed !== 1 && state.speed !== 4)
    return "state.speed must be 1 or 4";
  if (!isSafeInt(state.nextId, 1)) return "state.nextId must be positive";
  if (!isSafeInt(state.lastWeeklyTickWeek, 1))
    return "state.lastWeeklyTickWeek must be positive";
  if (!Array.isArray(state.ownedRoomProps))
    return "state.ownedRoomProps must be a list";
  const ownedProps = new Set<string>();
  for (const propId of state.ownedRoomProps) {
    if (!isStudioRoomPropId(propId))
      return "state.ownedRoomProps must contain known room prop IDs";
    if (ownedProps.has(propId))
      return "state.ownedRoomProps contains duplicate props";
    ownedProps.add(propId);
  }
  if (!Array.isArray(state.projects)) return "state.projects must be a list";
  if (!Array.isArray(state.ledger)) return "state.ledger must be a list";
  const dispatched = new Set<string>();
  const busyOffices = new Set<string>();
  for (const project of state.projects) {
    if (!isRecord(project) || typeof project.id !== "string")
      return "state.projects contain malformed projects";
    if (project.creative !== undefined) {
      const c = project.creative;
      if (
        !isRecord(c) ||
        !hasOnlyKeys(c, ["serial", "edits", "draft"]) ||
        !isSafeInt(c.serial, 1) ||
        !isSafeInt(c.edits) ||
        Number(c.edits) > Number(c.serial) ||
        (c.draft !== null && !validDraft(c.draft, project.kind as Category))
      )
        return "Invalid project design";
    }
    if (!validOriginal(project, Number(state.day)))
      return "Invalid arcade game";
    if (
      project.catches !== undefined &&
      (!Array.isArray(project.catches) ||
        project.catches.length > 3 ||
        new Set(project.catches).size !== project.catches.length ||
        project.catches.some((d) => !isSafeInt(d, 1) || d > Number(state.day)))
    )
      return "Invalid debug history";
    if (project.specialist !== undefined) {
      const id = project.specialist;
      const office =
        typeof project.briefId === "string" && officeId(project.briefId);
      if (
        typeof id !== "string" ||
        !specialists.some((h) => h.id === id) ||
        dispatched.has(id) ||
        !office ||
        busyOffices.has(office) ||
        project.contractStatus !== "active" ||
        !["developing", "review"].includes(String(project.status))
      )
        return "Invalid specialist assignment";
      dispatched.add(id);
      busyOffices.add(office);
    }
    if (!isStudioAllocationId(project.allocation))
      return "state.projects allocation must be balanced, rush or craft";
    if (
      !isSafeInt(project.qualityBps, 0) ||
      (project.qualityBps as number) > MAX_STUDIO_QUALITY_BPS
    )
      return "state.projects qualityBps must be an integer between 0 and 10000";
    if (project.midbuild !== undefined) {
      const record = project.midbuild;
      if (
        !isRecord(record) ||
        !hasOnlyKeys(record, ["offeredDay", "option", "decidedDay"]) ||
        !isSafeInt(record.offeredDay, 1) ||
        record.offeredDay > Number(state.day)
      )
        return "Invalid mid-build decision";
      if (record.option === null) {
        if (record.decidedDay !== null) return "Invalid mid-build decision";
      } else if (
        !isMidbuildOptionId(record.option) ||
        !isSafeInt(record.decidedDay, record.offeredDay) ||
        record.decidedDay > Number(state.day)
      )
        return "Invalid mid-build decision";
    }
  }
  if (state.research !== undefined) {
    if (
      !isRecord(state.research) ||
      Object.entries(state.research).some(
        ([key, n]) =>
          !disciplines.some((d) => d.id === key) ||
          !isSafeInt(n, 1) ||
          Number(n) > tierCosts.length,
      ) ||
      research(state as unknown as StudioState).available < 0
    )
      return "Invalid research investment";
  }
  const ledgerTypes = new Set<string>(STUDIO_LEDGER_TYPES);
  if (
    !state.ledger.every(
      (e) =>
        isRecord(e) &&
        e.schemaVersion === STUDIO_SCHEMA_VERSION &&
        typeof e.id === "string" &&
        typeof e.sourceKey === "string" &&
        typeof e.type === "string" &&
        ledgerTypes.has(e.type) &&
        Number.isSafeInteger(e.cents) &&
        e.cents !== 0,
    )
  )
    return "state.ledger contains malformed entries";
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const entry of state.ledger as StudioLedgerEntry[]) {
    if (entry.blueprint !== undefined) {
      try {
        parseBlueprint(entry.blueprint);
      } catch {
        return "Invalid saved building design";
      }
    }
    if (ids.has(entry.id) || keys.has(entry.sourceKey))
      return "state.ledger contains duplicate IDs or source keys";
    ids.add(entry.id);
    keys.add(entry.sourceKey);
  }
  return null;
}

export function newStudio(
  seed = 42,
  companyId = "cmp_northlight",
): StudioState {
  if (typeof companyId !== "string" || !COMPANY_PATTERN.test(companyId))
    throw Error("companyId must look like cmp_<name>");
  const normalized = normalizeSeed(seed);
  return {
    schemaVersion: STUDIO_SCHEMA_VERSION,
    companyId,
    seed: normalized,
    rngState: normalized,
    day: 1,
    week: 1,
    openingCents: OPENING_BALANCE_CENTS,
    paused: true,
    speed: 1,
    nextId: 1,
    lastWeeklyTickWeek: 1,
    projects: [],
    ledger: [],
    ownedRoomProps: [],
  };
}

export function cashCents(state: StudioState): number {
  return (
    state.openingCents +
    state.ledger.reduce((sum, entry) => sum + entry.cents, 0)
  );
}

/** Owned room growth prop IDs in purchase order. */
export function ownedRoomPropIds(state: StudioState): StudioRoomPropId[] {
  return [...state.ownedRoomProps];
}

export function roomPropOwned(
  state: StudioState,
  propId: StudioRoomPropId,
): boolean {
  return state.ownedRoomProps.includes(propId);
}

export function roomPropStatus(
  state: StudioState,
  propId: StudioRoomPropId,
): StudioRoomPropStatus {
  const definition = roomPropDefinition(propId);
  if (roomPropOwned(state, propId)) return "owned";
  return cashCents(state) >= definition.costCents
    ? "available"
    : "unaffordable";
}

export function roomPropView(
  state: StudioState,
  propId: StudioRoomPropId,
): StudioRoomPropView {
  const definition = roomPropDefinition(propId);
  const owned = roomPropOwned(state, propId);
  const affordable = cashCents(state) >= definition.costCents;
  return Object.freeze({
    ...definition,
    owned,
    affordable,
    canBuy: !owned && affordable,
    status: owned ? "owned" : affordable ? "available" : "unaffordable",
  });
}

/** Every catalog prop with its ownership and affordability for this state. */
export function roomPropViews(state: StudioState): StudioRoomPropView[] {
  return STUDIO_ROOM_PROPS.map((prop) => roomPropView(state, prop.id));
}

export function roomPropPreview(
  state: StudioState,
  propId: StudioRoomPropId,
): StudioRoomPropPreview {
  const problem = stateProblem(state);
  if (problem) throw Error(problem);
  const view = roomPropView(state, propId);
  const cashBeforeCents = cashCents(state);
  return Object.freeze({
    propId: view.id,
    label: view.label,
    description: view.description,
    costCents: view.costCents,
    cashBeforeCents,
    projectedCashCents: Math.max(0, cashBeforeCents - view.costCents),
    shortfallCents: Math.max(0, view.costCents - cashBeforeCents),
    owned: view.owned,
    affordable: view.affordable,
    canBuy: view.canBuy,
    status: view.status,
  });
}

export function weeklyNetCents(state: StudioState): number {
  return state.ledger
    .filter((entry) => entry.week === state.week)
    .reduce((sum, entry) => sum + entry.cents, 0);
}

export function activeProject(state: StudioState): StudioProject | null {
  return (
    state.projects.find(
      (project) =>
        !project.specialist &&
        ["developing", "review", "accepted"].includes(project.status),
    ) ?? null
  );
}

export function currentProject(state: StudioState): StudioProject | null {
  return (
    activeProject(state) ??
    state.projects.findLast((project) => project.status === "delivered") ??
    state.projects.findLast((p) => !p.specialist) ??
    null
  );
}

export function findProject(
  state: StudioState,
  projectId: string,
): StudioProject | null {
  return state.projects.find((project) => project.id === projectId) ?? null;
}

/** Settlement modifier in integer cents from the project's quality basis points. */
export function qualityAdjustmentCents(
  feeCents: number,
  qualityBps: number,
): number {
  return Math.floor(
    (feeCents * (qualityBps - DEFAULT_STUDIO_QUALITY_BPS)) / 10000,
  );
}

/** Deadline withholding in integer cents for each day past the deadline. */
export function lateDeliveryPenaltyCents(
  feeCents: number,
  lateDays: number,
): number {
  if (lateDays <= 0) return 0;
  return Math.floor(
    (feeCents * LATE_DELIVERY_PENALTY_BPS_PER_DAY * lateDays) / 10000,
  );
}

function deadlineRiskFromSlack(slackDays: number): {
  bps: number;
  label: StudioAllocationPreview["deadlineRiskLabel"];
} {
  if (slackDays >= 1) return { bps: 0, label: "none" };
  if (slackDays === 0) return { bps: 2500, label: "low" };
  const lateDays = -slackDays;
  const bps = Math.min(10000, 2500 + lateDays * 2500);
  return { bps, label: bps <= 5000 ? "moderate" : "high" };
}

export function canDebug(state: StudioState, p: StudioProject) {
  return (
    p.status === "developing" &&
    !p.specialist &&
    (p.catches?.length ?? 0) < 3 &&
    !p.catches?.includes(state.day) &&
    allocationPreview(state, p.id).projectedQualityBps < 10000
  );
}
function polished(p: StudioProject, quality: number) {
  return Math.min(10000, quality + (p.catches?.length ?? 0) * 200);
}
function productionProfile(
  state: StudioState,
  project: StudioProject,
  id: StudioAllocationId,
) {
  if (!project.specialist) return teamProfile(state, id);
  const hire = team(state).roster.find((h) => h.id === project.specialist)!;
  const profile = branchProfile(hire.id, hire.level);
  return {
    ...allocationProfile("balanced"),
    ...profile,
    qualityModifierBps: profile.qualityBps - DEFAULT_STUDIO_QUALITY_BPS,
    label: hire.name,
  };
}

/**
 * Preview an allocation for a project without changing the state. Pass a
 * candidate allocation to forecast a potential reallocation, or omit it to
 * inspect the current choice. Throws on invalid state, project or allocation.
 */
export function allocationPreview(
  state: StudioState,
  projectId: string,
  allocationId?: StudioAllocationId,
): StudioAllocationPreview {
  const problem = stateProblem(state);
  if (problem) throw Error(problem);
  const project = findProject(state, projectId);
  if (!project) throw Error(`Project ${JSON.stringify(projectId)} not found`);
  const candidateId = allocationId ?? project.allocation;
  if (!isStudioAllocationId(candidateId))
    throw Error(`Unknown studio allocation ${JSON.stringify(candidateId)}`);
  const profile = productionProfile(state, project, candidateId);
  const remaining =
    project.status === "developing" ? project.remainingWorkPoints : 0;
  const daysToFinish =
    remaining > 0 ? Math.ceil(remaining / profile.workPointsPerDay) : 0;
  const projectedFinishDay = state.day + daysToFinish;
  const projectedSlackDays = project.deadlineDay - projectedFinishDay;
  const projectedLateDays = Math.max(0, -projectedSlackDays);
  const risk = deadlineRiskFromSlack(projectedSlackDays);
  const spent = project.work.spent;
  const weightedQuality =
    remaining > 0
      ? spent <= 0
        ? profile.qualityBps
        : Math.floor(
            (project.qualityBps * spent + profile.qualityBps * remaining) /
              (spent + remaining),
          )
      : project.qualityBps;
  const projectedQualityBps =
    remaining > 0 ? polished(project, weightedQuality) : weightedQuality;
  const adjustment = qualityAdjustmentCents(
    project.feeCents,
    projectedQualityBps,
  );
  const penalty = lateDeliveryPenaltyCents(project.feeCents, projectedLateDays);
  const projectedSettlementCents = Math.max(
    0,
    project.feeCents - project.depositCents + adjustment - penalty,
  );
  return Object.freeze({
    projectId: project.id,
    allocation: profile.id,
    label: profile.label,
    description: profile.description,
    workPointsPerDay: profile.workPointsPerDay,
    qualityModifierBps: profile.qualityModifierBps,
    profileQualityBps: profile.qualityBps,
    remainingWorkPoints: remaining,
    projectedFinishDay,
    projectedSlackDays,
    projectedLateDays,
    deadlineRiskBps: risk.bps,
    deadlineRiskLabel: risk.label,
    projectedQualityBps,
    qualityAdjustmentCents: adjustment,
    projectedLatePenaltyCents: penalty,
    projectedSettlementCents,
    isCurrent: project.allocation === candidateId,
  });
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function midbuildOutcome(
  score: number | null,
  lateDays: number,
  settlementCents: number,
): ReceptionOutcome {
  if (lateDays > 0 || settlementCents <= 0) return "miss";
  if (score === null) return "solid";
  if (score < POOR_RECEPTION_SCORE) return "miss";
  return score >= HIT_RECEPTION_SCORE ? "hit" : "solid";
}

/**
 * Preview the offered mid-build decision for a project without changing state.
 * Returns null when the project has no offered call (original games, branch
 * builds and legacy saves without one).
 */
export function midbuildDecision(
  state: StudioState,
  projectId: string,
): MidbuildDecisionView | null {
  const project = findProject(state, projectId);
  if (!project?.midbuild) return null;
  const forecast = allocationPreview(state, projectId);
  const rawScore = Math.round(forecast.projectedQualityBps / 100);
  const baseLateDays = Math.max(
    0,
    forecast.projectedFinishDay - project.deadlineDay,
  );
  const baseSettlement = Math.max(
    0,
    project.feeCents -
      project.depositCents +
      qualityAdjustmentCents(project.feeCents, forecast.projectedQualityBps) -
      lateDeliveryPenaltyCents(project.feeCents, baseLateDays),
  );
  const options =
    project.midbuild.option === null
      ? MIDBUILD_OPTION_IDS.map((id): MidbuildOptionPreview => {
          const feeCents =
            id === "polish"
              ? project.feeCents + midbuildFeeBonusCents(project.feeCents)
              : project.feeCents;
          const deadlineDay =
            project.deadlineDay +
            (id === "polish" ? MIDBUILD_POLISH_EXTRA_DAYS : 0);
          const workDelta =
            id === "polish"
              ? MIDBUILD_POLISH_WORK_POINTS
              : -midbuildTrimPoints(
                  project.remainingWorkPoints,
                  forecast.workPointsPerDay,
                );
          const remaining = project.remainingWorkPoints + workDelta;
          const finishDay =
            state.day +
            (remaining > 0
              ? Math.ceil(remaining / forecast.workPointsPerDay)
              : 0);
          const lateDays = Math.max(0, finishDay - deadlineDay);
          const score = clampScore(
            rawScore +
              (id === "polish"
                ? MIDBUILD_RECEPTION_SWING
                : -MIDBUILD_RECEPTION_SWING),
          );
          const settlementCents = Math.max(
            0,
            feeCents -
              project.depositCents +
              qualityAdjustmentCents(feeCents, forecast.projectedQualityBps) -
              lateDeliveryPenaltyCents(feeCents, lateDays),
          );
          const outcome = midbuildOutcome(score, lateDays, settlementCents);
          return Object.freeze({
            id,
            label: MIDBUILD_OPTION_LABELS[id],
            feeDeltaCents: feeCents - project.feeCents,
            feeCents,
            workDelta,
            remainingWorkPoints: remaining,
            finishDay,
            deadlineDay,
            lateDays,
            score,
            outcome,
            settlementCents,
            detail: `${workDelta >= 0 ? "+" : ""}${workDelta} work points · finish day ${finishDay} (due day ${deadlineDay}) · reception ${score} (${outcome})`,
          });
        })
      : [];
  const undecidedScore = clampScore(rawScore - MIDBUILD_UNDECIDED_PENALTY);
  const undecidedOutcome = midbuildOutcome(
    undecidedScore,
    baseLateDays,
    baseSettlement,
  );
  return Object.freeze({
    projectId: project.id,
    offeredDay: project.midbuild.offeredDay,
    chosen: project.midbuild.option,
    chosenLabel: project.midbuild.option
      ? MIDBUILD_OPTION_LABELS[project.midbuild.option]
      : null,
    decidedDay: project.midbuild.decidedDay,
    options: Object.freeze(options),
    undecided: Object.freeze({
      penalty: MIDBUILD_UNDECIDED_PENALTY,
      score: undecidedScore,
      outcome: undecidedOutcome,
      detail: `No answer before the build finishes: it ships as planned and the client docks ${MIDBUILD_UNDECIDED_PENALTY} reception points (${undecidedScore} → ${undecidedOutcome}).`,
    }),
  });
}

/**
 * Bring a stored studio state forward to the current schema. Version 1 saves
 * predate production allocation, so every project gets the balanced default
 * (10 work points/day, 90% quality); version 2 saves keep their allocation.
 * Both older versions predate room growth props, so they start with none.
 * Future or malformed versions fail loudly instead of being guessed or dropped.
 */
export function migrateStudioState(raw: unknown): StudioState {
  if (!isRecord(raw)) throw Error("state must be an object");
  if (raw.schemaVersion === STUDIO_SCHEMA_VERSION) {
    const problem = stateProblem(raw);
    if (problem) throw Error(problem);
    return raw as unknown as StudioState;
  }
  if (raw.schemaVersion !== 1 && raw.schemaVersion !== 2)
    throw Error(
      `unsupported studio state schemaVersion ${JSON.stringify(raw.schemaVersion)}`,
    );
  if (!Array.isArray(raw.projects))
    throw Error("state.projects must be a list");
  if (!Array.isArray(raw.ledger)) throw Error("state.ledger must be a list");
  if (Object.hasOwn(raw, "ownedRoomProps"))
    throw Error("state already has v3 room fields");
  const projects = raw.projects.map((project, index) => {
    if (!isRecord(project) || typeof project.id !== "string")
      throw Error(`state.projects[${index}] is malformed`);
    if (raw.schemaVersion === 1) {
      if (
        Object.hasOwn(project, "allocation") ||
        Object.hasOwn(project, "qualityBps")
      )
        throw Error(
          `state.projects[${index}] already has v2 allocation fields`,
        );
      return {
        ...project,
        allocation: DEFAULT_STUDIO_ALLOCATION,
        qualityBps: DEFAULT_STUDIO_QUALITY_BPS,
      };
    }
    return project;
  });
  const ledger = raw.ledger.map((entry, index) => {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.sourceKey !== "string" ||
      !Number.isSafeInteger(entry.cents) ||
      entry.cents === 0
    )
      throw Error(`state.ledger[${index}] is malformed`);
    return { ...entry, schemaVersion: STUDIO_SCHEMA_VERSION };
  });
  const migrated = {
    ...raw,
    schemaVersion: STUDIO_SCHEMA_VERSION,
    projects,
    ledger,
    ownedRoomProps: [],
  };
  const problem = stateProblem(migrated);
  if (problem) throw Error(problem);
  return migrated as unknown as StudioState;
}

export function contractForProject(project: StudioProject) {
  return {
    schemaVersion: STUDIO_SCHEMA_VERSION,
    id: project.contractId,
    projectId: project.id,
    clientName: project.clientName,
    clientPriority: project.clientPriority,
    audience: project.audience,
    promisedActionIds: [...project.promisedActionIds],
    requiredTestIds: [...project.requiredTestIds],
    feeCents: project.feeCents,
    depositCents: project.depositCents,
    acceptedDay: project.acceptedDay,
    deadlineDay: project.deadlineDay,
    status: project.contractStatus,
    settlementKey: project.settlementKey,
  };
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function makeLedgerEntry(
  state: StudioState,
  id: string,
  type: StudioLedgerEntry["type"],
  cents: number,
  sourceKey: string,
  memo: string,
): StudioLedgerEntry {
  return {
    schemaVersion: STUDIO_SCHEMA_VERSION,
    id,
    companyId: state.companyId,
    day: state.day,
    week: state.week,
    type,
    cents,
    sourceKey,
    memo,
  };
}

function postSales(
  state: StudioState,
  project: StudioProject,
  ledger: StudioLedgerEntry[],
) {
  const cents = boxOffice(state.seed, project, state.day);
  if (!cents) return;
  const key = "arcade:" + project.id + ":" + state.day;
  ledger.push(
    makeLedgerEntry(
      state,
      "led_sales_" + project.id + "_" + state.day,
      "product_sale",
      cents,
      key,
      project.title + " · arcade sales",
    ),
  );
}

function tickDays(state: StudioState, days: number): StudioState {
  let next = state;
  for (let step = 0; step < days; step++) {
    const nextDay = next.day + 1;
    const nextWeek = Math.ceil(nextDay / 7);
    const projects = next.projects.map((project) => {
      // A finished branch build can wait for the founder without a late penalty.
      if (project.specialist && project.status === "review")
        return { ...project, deadlineDay: project.deadlineDay + 1 };
      if (project.status !== "developing" || project.remainingWorkPoints <= 0)
        return project;
      const profile = productionProfile(next, project, project.allocation);
      const applied = Math.min(
        profile.workPointsPerDay,
        project.remainingWorkPoints,
      );
      const remaining = project.remainingWorkPoints - applied;
      const spentBefore = project.work.spent;
      const spentAfter = spentBefore + applied;
      const qualityBps =
        spentBefore === 0
          ? profile.qualityBps
          : Math.floor(
              (project.qualityBps * spentBefore +
                profile.qualityBps * applied) /
                spentAfter,
            );
      return {
        ...project,
        remainingWorkPoints: remaining,
        qualityBps:
          remaining === 0 ? polished(project, qualityBps) : qualityBps,
        work: { ...project.work, spent: spentAfter },
        status: remaining === 0 ? ("review" as const) : project.status,
      };
    });
    const ledger = [...next.ledger];
    for (const p of projects)
      if (p.original?.launchDay)
        postSales({ ...next, day: nextDay, week: nextWeek }, p, ledger);
    let lastWeeklyTickWeek = next.lastWeeklyTickWeek;
    if (nextWeek > lastWeeklyTickWeek) {
      for (let week = lastWeeklyTickWeek + 1; week <= nextWeek; week++) {
        for (const prop of properties(next)) {
          ledger.push(
            makeLedgerEntry(
              { ...next, day: nextDay, week },
              "led_upkeep_" + prop.id + "_" + week,
              "operating",
              -prop.weekly,
              "company:" + next.companyId + ":week:" + week + ":" + prop.id,
              prop.name + " upkeep",
            ),
          );
        }
        const wages = team(next).payroll;
        if (wages > 0)
          ledger.push(
            makeLedgerEntry(
              { ...next, day: nextDay, week },
              `led_payroll_${week}`,
              "wage",
              -wages,
              `company:${next.companyId}:week:${week}:payroll`,
              `Team payroll for week ${week}`,
            ),
          );
        const sourceKey = `company:${next.companyId}:week:${week}:rent`;
        if (!ledger.some((entry) => entry.sourceKey === sourceKey)) {
          ledger.push({
            schemaVersion: STUDIO_SCHEMA_VERSION,
            id: `led_rent_${week}`,
            companyId: next.companyId,
            day: nextDay,
            week: nextWeek,
            type: "rent",
            cents: -WEEKLY_BEDROOM_COST_CENTS,
            sourceKey,
            memo: `Bedroom studio costs for week ${week}`,
          });
        }
      }
      lastWeeklyTickWeek = nextWeek;
    }
    next = {
      ...next,
      day: nextDay,
      week: nextWeek,
      rngState: nextRng(next.rngState),
      projects,
      ledger,
      lastWeeklyTickWeek,
    };
  }
  return next;
}

function advanceRng(state: StudioState): StudioState {
  return { ...state, rngState: nextRng(state.rngState) };
}

function updateProject(
  state: StudioState,
  projectId: string,
  update: (project: StudioProject) => StudioProject,
): StudioState {
  return {
    ...state,
    projects: state.projects.map((project) =>
      project.id === projectId ? update(project) : project,
    ),
  };
}

function validChecks(
  checks: unknown,
  project: StudioProject,
): checks is StudioCheck[] {
  if (!Array.isArray(checks) || checks.length === 0) return false;
  const seen = new Set<string>();
  const allowed = new Set([
    ...project.requiredTestIds,
    ...project.optionalFeatures.map((feature) => feature.testId),
  ]);
  for (const raw of checks) {
    if (!isRecord(raw)) return false;
    if (
      typeof raw.id !== "string" ||
      !allowed.has(raw.id) ||
      seen.has(raw.id) ||
      typeof raw.label !== "string" ||
      raw.label.trim().length === 0 ||
      (raw.result !== "pass" && raw.result !== "fail") ||
      typeof raw.evidence !== "string" ||
      raw.evidence.trim().length === 0
    )
      return false;
    seen.add(raw.id);
  }
  return project.requiredTestIds.every((id) => seen.has(id));
}

/**
 * Pure, validated studio reducer. Rejected actions return the original state
 * object and consume no RNG. Time never advances implicitly here.
 */
export function reduceStudio(
  state: StudioState,
  action: StudioAction,
  offers: readonly StudioOffer[],
): StudioReduceResult {
  const problem = stateProblem(state);
  if (problem) return reject(state, "invalid_state", problem);
  if (!isRecord(action))
    return reject(state, "malformed_action", "action must be an object");

  if (action.type === "set_paused") {
    if (!hasOnlyKeys(action, ["type", "paused"]))
      return reject(state, "malformed_action", "set_paused takes only paused");
    if (typeof action.paused !== "boolean")
      return reject(state, "malformed_action", "paused must be boolean");
    return { ok: true, state: { ...state, paused: action.paused } };
  }

  if (action.type === "set_speed") {
    if (!hasOnlyKeys(action, ["type", "speed"]))
      return reject(state, "malformed_action", "set_speed takes only speed");
    if (action.speed !== 1 && action.speed !== 4)
      return reject(state, "malformed_action", "speed must be 1 or 4");
    return { ok: true, state: { ...state, speed: action.speed } };
  }

  if (action.type === "research") {
    if (
      !hasOnlyKeys(action, ["type", "discipline", "level"]) ||
      !isSafeInt(action.level, 1)
    )
      return reject(state, "malformed_action", "Choose a research level");
    const lab = research(state);
    const track = lab.tracks.find((t) => t.id === action.discipline);
    if (
      !track ||
      action.level !== track.level + 1 ||
      !track.cost ||
      lab.available < track.cost
    )
      return reject(
        state,
        "wrong_project_state",
        "That research level is unavailable",
      );
    return {
      ok: true,
      state: {
        ...state,
        research: { ...state.research, [track.id]: action.level },
      },
    };
  }

  if (action.type === "save_design") {
    const p = activeProject(state);
    if (
      !hasOnlyKeys(action, [
        "type",
        "projectId",
        "serial",
        "draft",
        "revision",
      ]) ||
      typeof action.revision !== "boolean" ||
      !isSafeInt(action.serial)
    )
      return reject(state, "malformed_action", "Invalid design request");
    if (
      !p ||
      p.id !== action.projectId ||
      p.status !== "review" ||
      p.artifactId ||
      action.serial !== (p.creative?.serial ?? 0)
    )
      return reject(
        state,
        "wrong_project_state",
        "The design changed. Reload before trying again.",
      );
    const old = p.creative?.draft;
    const draft = action.draft;
    if (draft === null) {
      if (action.revision || (p.creative && !old))
        return reject(state, "wrong_project_state", "Nothing to discard");
    } else {
      if (!validDraft(draft, p.kind) || (p.creative && !action.revision))
        return reject(state, "malformed_action", "Invalid design");
      if (
        old &&
        (old.id === draft.id ||
          (old.direction === draft.direction &&
            sameDesign(old.design, draft.design)))
      )
        return reject(
          state,
          "wrong_project_state",
          "The design did not change",
        );
    }
    const edits = (p.creative?.edits ?? 0) + Number(action.revision);
    const updated = updateProject(state, p.id, (item) => ({
      ...item,
      creative: {
        serial: action.serial + 1,
        edits,
        draft: structuredClone(draft),
      },
    }));
    const costsDay = action.revision && edits > includedRevisions;
    return { ok: true, state: costsDay ? tickDays(updated, 1) : updated };
  }

  if (action.type === "squash_bug") {
    const target = activeProject(state);
    if (
      !hasOnlyKeys(action, ["type", "projectId", "day"]) ||
      !target ||
      target.id !== action.projectId ||
      action.day !== state.day ||
      !canDebug(state, target)
    )
      return reject(state, "wrong_project_state", "No bug to catch right now");
    return {
      ok: true,
      state: updateProject(state, target.id, (p) => ({
        ...p,
        catches: [...(p.catches ?? []), state.day],
      })),
    };
  }
  if (action.type === "take_review") {
    const job = findProject(state, action.projectId);
    if (
      !hasOnlyKeys(action, ["type", "projectId"]) ||
      !job?.specialist ||
      job.status !== "review" ||
      activeProject(state)
    )
      return reject(
        state,
        "wrong_project_state",
        "Finish your studio job before reviewing a completed branch build",
      );
    const { specialist, ...ready } = job;
    // Delivery order determines the three jobs in each season.
    return {
      ok: true,
      state: {
        ...state,
        projects: [...state.projects.filter((p) => p.id !== job.id), ready],
        paused: true,
      },
    };
  }
  if ("projectId" in action && findProject(state, action.projectId)?.specialist)
    return reject(
      state,
      "wrong_project_state",
      "Bring the finished branch build into review first",
    );
  if (action.type === "set_allocation") {
    if (!hasOnlyKeys(action, ["type", "projectId", "allocation"]))
      return reject(
        state,
        "malformed_action",
        "set_allocation takes projectId and allocation",
      );
    if (
      !isNonEmptyString(action.projectId) ||
      typeof action.allocation !== "string" ||
      action.allocation.trim().length === 0
    )
      return reject(
        state,
        "malformed_action",
        "set_allocation needs projectId and allocation",
      );
    const project = findProject(state, action.projectId);
    if (!project)
      return reject(state, "project_not_found", "Project not found");
    if (project.status !== "developing")
      return reject(
        state,
        "wrong_project_state",
        "Allocation can only change while a project is developing",
      );
    if (!isStudioAllocationId(action.allocation))
      return reject(
        state,
        "invalid_allocation",
        `Unknown studio allocation ${JSON.stringify(action.allocation)}`,
      );
    if (project.allocation === action.allocation)
      return reject(
        state,
        "invalid_allocation",
        `Project is already allocated to ${action.allocation}`,
      );
    const profile = teamProfile(state, action.allocation);
    const next = updateProject(state, project.id, (item) => ({
      ...item,
      allocation: profile.id,
      qualityBps: item.work.spent === 0 ? profile.qualityBps : item.qualityBps,
    }));
    return { ok: true, state: advanceRng(next) };
  }

  if (action.type === "acquire") {
    const id = action.building;
    const fixed = sectors.find((s) => s.id === id);
    const lot = lots.some((l) => l === id);
    if (
      !hasOnlyKeys(
        action,
        lot ? ["type", "building", "blueprint"] : ["type", "building"],
      ) ||
      (!fixed && !lot)
    )
      return reject(state, "malformed_action", "Unknown property");
    if (
      !marketOpen(state, offers) ||
      activeProject(state) ||
      ownership(state, id)
    )
      return reject(
        state,
        "wrong_project_state",
        "Finish the first portfolio and buy an available property between jobs",
      );
    let blueprint: Blueprint | undefined;
    if (lot) {
      try {
        blueprint = parseBlueprint(action.blueprint);
      } catch {
        return reject(state, "malformed_action", "Invalid building plan");
      }
    }
    const price = blueprint ? quote(blueprint).price : fixed!.price;
    if (cashCents(state) < price)
      return reject(
        state,
        "insufficient_cash",
        "Not enough cash to acquire this property",
      );
    const entry = makeLedgerEntry(
      state,
      "led_building_" + id,
      "operating",
      -price,
      buildingKey(state, id),
      "Opened " + (blueprint?.name ?? fixed!.name),
    );
    if (blueprint) entry.blueprint = blueprint;
    return { ok: true, state: { ...state, ledger: [...state.ledger, entry] } };
  }
  if (action.type === "recruit") {
    if (!hasOnlyKeys(action, ["type", "specialist", "level"]))
      return reject(state, "malformed_action", "Unexpected hire details");
    const hire = team(state).roster.find((r) => r.id === action.specialist);
    if (
      !hire ||
      !hire.available ||
      hire.assignment ||
      hire.level + 1 !== action.level ||
      activeProject(state)
    )
      return reject(
        state,
        "wrong_project_state",
        "Choose an unlocked team upgrade between contracts",
      );
    if (cashCents(state) < hire.price)
      return reject(
        state,
        "insufficient_cash",
        "Not enough cash for this hire",
      );
    const entry = makeLedgerEntry(
      state,
      `led_team_${hire.id}_${action.level}`,
      "operating",
      -hire.price,
      hire.sourceKey,
      `${hire.level ? "Promoted" : "Hired"} ${hire.name}`,
    );
    return { ok: true, state: { ...state, ledger: [...state.ledger, entry] } };
  }
  if (action.type === "accept_change") {
    const target = activeProject(state);
    const change = target && changeRequest(target);
    if (
      !hasOnlyKeys(action, ["type", "projectId"]) ||
      !target ||
      target.id !== action.projectId ||
      !change
    )
      return reject(state, "wrong_project_state", "No open client request");
    const { feature, fee } = change;
    return {
      ok: true,
      state: updateProject(state, target.id, (p) => ({
        ...p,
        briefRevision: p.briefRevision + 1,
        requiredFeatures: [...p.requiredFeatures, feature],
        requiredTestIds: [...p.requiredTestIds, feature.testId],
        promisedActionIds: [...p.promisedActionIds, feature.testId],
        feeCents: p.feeCents + fee,
        workPoints: p.workPoints + feature.workPoints,
        remainingWorkPoints: p.remainingWorkPoints + feature.workPoints,
        work: { ...p.work, gross: p.work.gross + feature.workPoints },
      })),
    };
  }
  if (action.type === "decide_midbuild") {
    if (
      !hasOnlyKeys(action, ["type", "projectId", "option"]) ||
      !isNonEmptyString(action.projectId) ||
      !isMidbuildOptionId(action.option)
    )
      return reject(
        state,
        "malformed_action",
        "decide_midbuild needs projectId and polish or trim",
      );
    const target = findProject(state, action.projectId);
    if (!target?.midbuild || target.status !== "developing")
      return reject(state, "wrong_project_state", "No open mid-build call");
    if (target.midbuild.option !== null)
      return reject(
        state,
        "wrong_project_state",
        "Mid-build call already answered",
      );
    return {
      ok: true,
      state: updateProject(state, target.id, (p) =>
        applyMidbuildChoice(
          p,
          action.option,
          state.day,
          productionProfile(state, p, p.allocation).workPointsPerDay,
        ),
      ),
    };
  }
  if (action.type === "buy_room_prop") {
    if (!hasOnlyKeys(action, ["type", "propId"]))
      return reject(
        state,
        "malformed_action",
        "buy_room_prop takes only propId",
      );
    if (!isNonEmptyString(action.propId))
      return reject(state, "malformed_action", "propId is required");
    if (!isStudioRoomPropId(action.propId))
      return reject(
        state,
        "unknown_room_prop",
        `Unknown studio room prop ${JSON.stringify(action.propId)}`,
      );
    const definition = roomPropDefinition(action.propId);
    if (!isSafeInt(definition.costCents, 1))
      return reject(
        state,
        "invalid_state",
        "Room prop cost must be positive integer cents",
      );
    if (roomPropOwned(state, definition.id))
      return reject(
        state,
        "already_owned",
        `${definition.label} is already in the studio`,
      );
    const ledgerId = `led_roomprop-${definition.id}`;
    const sourceKey = `company:${state.companyId}:room:${definition.id}:purchase`;
    if (
      state.ledger.some(
        (entry) => entry.id === ledgerId || entry.sourceKey === sourceKey,
      )
    )
      return reject(
        state,
        "already_owned",
        `${definition.label} purchase is already posted`,
      );
    if (cashCents(state) < definition.costCents)
      return reject(
        state,
        "insufficient_cash",
        `Not enough cash for ${definition.label}`,
      );
    const ledgerEntry = makeLedgerEntry(
      state,
      ledgerId,
      "operating",
      -definition.costCents,
      sourceKey,
      `Bought ${definition.label} for the studio`,
    );
    return {
      ok: true,
      state: {
        ...state,
        ownedRoomProps: [...state.ownedRoomProps, definition.id],
        ledger: [...state.ledger, ledgerEntry],
      },
    };
  }

  if (action.type === "advance_day" || action.type === "advance_week") {
    if (!hasOnlyKeys(action, ["type"]))
      return reject(
        state,
        "malformed_action",
        `${action.type} takes no fields`,
      );
    const days = action.type === "advance_day" ? 1 : 7;
    const next = tickDays(state, days);
    const job = activeProject(next);
    const previous = activeProject(state);
    if (
      !state.paused &&
      job &&
      changeRequest(job) &&
      previous?.work.spent === 0
    )
      return { ok: true, state: { ...next, paused: true } };
    return { ok: true, state: next };
  }

  if (action.type === "host_tournament") {
    if (
      !hasOnlyKeys(action, ["type", "projectId"]) ||
      !isNonEmptyString(action.projectId)
    )
      return reject(state, "malformed_action", "Choose a game");
    const p = findProject(state, action.projectId);
    const o = p?.original;
    if (
      !p ||
      !o?.launchDay ||
      o.tournamentDay ||
      activeProject(state) ||
      state.day + tournamentDays > o.launchDay + salesWeeks * 7
    )
      return reject(
        state,
        "wrong_project_state",
        "Use a free desk to host one tournament before the final payout",
      );
    if (cashCents(state) < tournamentCost)
      return reject(
        state,
        "insufficient_cash",
        "Not enough for tournament prizes",
      );
    const expense = makeLedgerEntry(
      state,
      "led_event_" + p.id,
      "operating",
      -tournamentCost,
      "event:" + p.id,
      p.title + " · tournament prizes",
    );
    const advanced = tickDays(
      {
        ...state,
        ledger: [...state.ledger, expense],
        projects: state.projects.map((item) =>
          item.id === p.id
            ? {
                ...p,
                original: { ...o, tournamentDay: state.day + tournamentDays },
              }
            : item,
        ),
      },
      tournamentDays,
    );
    return { ok: true, state: { ...advanced, paused: true } };
  }

  if (action.type === "accept_contract") {
    if (
      !hasOnlyKeys(action, [
        "type",
        "briefId",
        ...(Object.hasOwn(action, "originalTitle") ? ["originalTitle"] : []),
        ...(Object.hasOwn(action, "optionalFeatureIds")
          ? ["optionalFeatureIds"]
          : []),
        ...(Object.hasOwn(action, "allocation") ? ["allocation"] : []),
        ...(Object.hasOwn(action, "specialist") ? ["specialist"] : []),
      ])
    )
      return reject(
        state,
        "malformed_action",
        "accept_contract has unexpected fields",
      );
    if (!isNonEmptyString(action.briefId))
      return reject(state, "malformed_action", "briefId is required");
    const optionalIds = action.optionalFeatureIds ?? [];
    if (
      !Array.isArray(optionalIds) ||
      optionalIds.some((id) => typeof id !== "string")
    )
      return reject(
        state,
        "malformed_action",
        "optionalFeatureIds must be strings",
      );
    if (new Set(optionalIds).size !== optionalIds.length)
      return reject(
        state,
        "invalid_scope",
        "Duplicate optional feature selected",
      );
    let selectedAllocationId: StudioAllocationId = DEFAULT_STUDIO_ALLOCATION;
    if (
      Object.hasOwn(action, "allocation") &&
      action.allocation !== undefined
    ) {
      if (
        typeof action.allocation !== "string" ||
        action.allocation.trim().length === 0
      )
        return reject(
          state,
          "malformed_action",
          "allocation must be a studio allocation id",
        );
      if (!isStudioAllocationId(action.allocation))
        return reject(
          state,
          "invalid_allocation",
          `Unknown studio allocation ${JSON.stringify(action.allocation)}`,
        );
      selectedAllocationId = action.allocation;
    }
    const allocation = teamProfile(state, selectedAllocationId);
    const hire = team(state).roster.find((h) => h.id === action.specialist);
    if (
      Object.hasOwn(action, "specialist") &&
      (!hire ||
        !hire.level ||
        hire.assignment ||
        !officeId(action.briefId) ||
        selectedAllocationId !== "balanced" ||
        optionalIds.length)
    )
      return reject(
        state,
        "wrong_project_state",
        "Assign an available hire to a city contract",
      );
    const branch = hire && branchProfile(hire.id, hire.level);
    if (!branch && activeProject(state))
      return reject(
        state,
        "active_project_exists",
        "Finish or cancel the current project before accepting another contract",
      );
    // Replay resolves rotating briefs from the original catalog at the same checkpoint.
    const original = action.briefId.startsWith("arcade.");
    const genre: Original["genre"] = action.briefId.startsWith("arcade.puzzle-")
      ? "puzzle"
      : "games";
    if (original) {
      if (
        !marketOpen(state, offers) ||
        !offers.some((o) => o.kind === "game") ||
        !validTitle(action.originalTitle) ||
        optionalIds.length ||
        hire
      )
        return reject(
          state,
          "invalid_scope",
          "Complete your first portfolio and choose a game title",
        );
      if (cashCents(state) < genres[genre].budget)
        return reject(
          state,
          "insufficient_cash",
          "Not enough to fund this game",
        );
    } else if (Object.hasOwn(action, "originalTitle"))
      return reject(state, "invalid_scope", "Only original games can be named");
    const pool = original
      ? [arcadeOffer(state, offers, genre)]
      : seasonal(action.briefId)
        ? marketOffers(state, offers)
        : offers;
    const offer = pool.find((item) => item.briefId === action.briefId);
    if (!offer) return reject(state, "unknown_brief", "Unknown brief");
    const optionalFeatures: StudioFeature[] = [];
    for (const id of optionalIds) {
      const feature = offer.optionalFeatures.find((item) => item.id === id);
      if (!feature)
        return reject(
          state,
          "invalid_scope",
          `Feature ${JSON.stringify(id)} is not optional for this brief`,
        );
      optionalFeatures.push(feature);
    }
    if (optionalFeatures.length > 1)
      return reject(
        state,
        "invalid_scope",
        "Early projects allow at most one optional feature",
      );
    const selectedOptional = optionalFeatures;
    const workPoints =
      offer.baseWorkPoints +
      offer.requiredFeatures.reduce(
        (sum, feature) => sum + feature.workPoints,
        0,
      ) +
      selectedOptional.reduce((sum, feature) => sum + feature.workPoints, 0);
    if (
      !isSafeInt(workPoints, 1) ||
      !isSafeInt(offer.feeCents, original ? 0 : 1)
    )
      return reject(state, "invalid_scope", "Offer costs are invalid");
    const seq = state.nextId;
    const briefSlug = slug(offer.briefId) || "brief";
    const projectId = `prj_${briefSlug}-${seq}`;
    const contractId = `ctr_${briefSlug}-${seq}`;
    const depositCents = Math.floor(
      (offer.feeCents * CONTRACT_DEPOSIT_BASIS_POINTS) / 10000,
    );
    const ledger = [...state.ledger];
    if (original)
      ledger.push(
        makeLedgerEntry(
          state,
          "led_fund_" + seq,
          "operating",
          -genres[genre].budget,
          "fund:" + projectId,
          action.originalTitle + " · production budget",
        ),
      );
    if (depositCents > 0) {
      const sourceKey = `company:${state.companyId}:contract:${contractId}:deposit`;
      if (ledger.some((entry) => entry.sourceKey === sourceKey))
        return reject(state, "duplicate_settlement", "Deposit already posted");
      ledger.push(
        makeLedgerEntry(
          state,
          `led_deposit-${seq}`,
          "deposit",
          depositCents,
          sourceKey,
          `20% deposit at acceptance for ${offer.title}`,
        ),
      );
    }
    const project: StudioProject = {
      id: projectId,
      ...(hire ? { specialist: hire.id } : {}),
      contractId,
      briefId: offer.briefId,
      categoryId: offer.categoryId,
      kind: offer.kind,
      title: original ? action.originalTitle! : offer.title,
      clientName: offer.client,
      clientPriority: offer.clientPriority,
      audience: offer.audience,
      need: offer.need,
      constraints: [...offer.constraints],
      path: original ? "original" : "contract",
      ...(original
        ? {
            original: {
              genre,
              returning: returningFans(state, genre),
            } satisfies Original,
          }
        : {}),
      status: "developing",
      briefRevision: 1,
      recipeId: offer.briefId,
      work: { gross: workPoints, credited: 0, spent: 0 },
      workPoints,
      remainingWorkPoints: workPoints,
      allocation: allocation.id,
      qualityBps: branch?.qualityBps ?? allocation.qualityBps,
      requiredFeatures: structuredClone(offer.requiredFeatures),
      optionalFeatures: structuredClone(selectedOptional),
      promisedActionIds: [...offer.tests],
      requiredTestIds: [...offer.tests],
      baseRequirements: [...offer.baseRequirements],
      feeCents: offer.feeCents,
      depositCents,
      acceptedDay: state.day,
      deadlineDay:
        state.day +
        offer.days +
        (branch ? branch.extraDays - team(state).days : 0),
      ...(!original ? { midbuild: midbuildRecord(state.day) } : {}),
      artifactId: null,
      candidateVersionId: null,
      approvedVersionId: null,
      artifactDigest: null,
      settlementKey: null,
      contractStatus: "active",
      review: null,
      reviewGenerated: false,
    };
    const next: StudioState = advanceRng({
      ...state,
      nextId: seq + 1,
      projects: [...state.projects, project],
      ledger,
    });
    return { ok: true, state: next };
  }

  if (action.type === "mark_review_generated") {
    if (!hasOnlyKeys(action, ["type", "projectId"]))
      return reject(
        state,
        "malformed_action",
        "mark_review_generated takes projectId",
      );
    if (!isNonEmptyString(action.projectId))
      return reject(state, "malformed_action", "projectId is required");
    const project = findProject(state, action.projectId);
    if (!project)
      return reject(state, "project_not_found", "Project not found");
    if (project.status !== "review" || project.reviewGenerated)
      return reject(
        state,
        "wrong_project_state",
        "Only a completed build awaiting a starter can mark review generated",
      );
    return {
      ok: true,
      state: updateProject(state, project.id, (p) => ({
        ...p,
        reviewGenerated: true,
      })),
    };
  }

  if (action.type === "attach_artifact") {
    if (
      !hasOnlyKeys(action, [
        "type",
        "projectId",
        "artifactId",
        "versionId",
        "digest",
        "checks",
        ...(Object.hasOwn(action, "arcadeDirection")
          ? ["arcadeDirection"]
          : []),
        ...(Object.hasOwn(action, "designSerial") ? ["designSerial"] : []),
      ])
    )
      return reject(
        state,
        "malformed_action",
        "attach_artifact has unexpected fields",
      );
    if (
      !isNonEmptyString(action.projectId) ||
      !isNonEmptyString(action.artifactId) ||
      !isNonEmptyString(action.versionId) ||
      typeof action.digest !== "string" ||
      !DIGEST_PATTERN.test(action.digest)
    )
      return reject(
        state,
        "malformed_action",
        "attach_artifact needs project, IDs and digest",
      );
    if (
      !PREFIXED_ID.test(action.artifactId) ||
      !action.artifactId.startsWith("art_") ||
      !PREFIXED_ID.test(action.versionId) ||
      !action.versionId.startsWith("ver_")
    )
      return reject(
        state,
        "invalid_artifact",
        "Invalid artifact or version ID",
      );
    const project = findProject(state, action.projectId);
    if (!project)
      return reject(state, "project_not_found", "Project not found");
    if (project.status !== "review")
      return reject(
        state,
        "wrong_project_state",
        "Artifact can only attach in review",
      );
    if (project.artifactId)
      return reject(
        state,
        "invalid_artifact",
        "This project already has an artifact version",
      );
    if (
      Object.hasOwn(action, "arcadeDirection") &&
      (!project.original ||
        (action.arcadeDirection !== "A" && action.arcadeDirection !== "B") ||
        !action.versionId.endsWith(
          action.arcadeDirection === "A" ? "-1" : "-2",
        ))
    )
      return reject(
        state,
        "invalid_artifact",
        "Launch the checked arcade design",
      );
    if (action.designSerial !== project.creative?.serial)
      return reject(
        state,
        "invalid_artifact",
        "The design changed. Reload before checking it.",
      );
    if (!validChecks(action.checks, project))
      return reject(
        state,
        "invalid_artifact",
        "Checks must cover every required test with pass/fail evidence",
      );
    const next = updateProject(state, project.id, (p) => ({
      ...p,
      ...(p.original && action.arcadeDirection
        ? { original: { ...p.original, direction: action.arcadeDirection } }
        : {}),
      artifactId: action.artifactId,
      candidateVersionId: action.versionId,
      artifactDigest: action.digest,
      review: {
        checks: structuredClone(action.checks),
        approvedDay: null,
      },
      reviewGenerated: true,
    }));
    return { ok: true, state: advanceRng(next) };
  }

  if (action.type === "approve_review") {
    if (!hasOnlyKeys(action, ["type", "projectId"]))
      return reject(
        state,
        "malformed_action",
        "approve_review takes projectId",
      );
    if (!isNonEmptyString(action.projectId))
      return reject(state, "malformed_action", "projectId is required");
    const project = findProject(state, action.projectId);
    if (!project)
      return reject(state, "project_not_found", "Project not found");
    if (project.status !== "review")
      return reject(state, "wrong_project_state", "Project is not in review");
    if (
      !project.artifactId ||
      !project.candidateVersionId ||
      !project.review ||
      project.review.approvedDay !== null
    )
      return reject(
        state,
        "missing_review",
        "Generate and inspect the artifact first",
      );
    const failed = project.review.checks.some(
      (check) =>
        project.requiredTestIds.includes(check.id) && check.result !== "pass",
    );
    if (failed)
      return reject(
        state,
        "failed_review",
        "Required checks must pass before the artifact can be accepted",
      );
    const next = updateProject(state, project.id, (p) => ({
      ...p,
      status: "accepted",
      approvedVersionId: p.candidateVersionId,
      review: p.review ? { ...p.review, approvedDay: state.day } : p.review,
    }));
    return { ok: true, state: advanceRng(next) };
  }

  if (action.type === "deliver") {
    if (!hasOnlyKeys(action, ["type", "projectId", "versionId"]))
      return reject(
        state,
        "malformed_action",
        "deliver takes projectId and versionId",
      );
    if (
      !isNonEmptyString(action.projectId) ||
      !isNonEmptyString(action.versionId)
    )
      return reject(
        state,
        "malformed_action",
        "deliver needs projectId and versionId",
      );
    const project = findProject(state, action.projectId);
    if (!project)
      return reject(state, "project_not_found", "Project not found");
    if (project.status !== "accepted")
      return reject(
        state,
        "wrong_project_state",
        "Approve the reviewed artifact before delivery",
      );
    if (project.approvedVersionId !== action.versionId)
      return reject(
        state,
        "invalid_artifact",
        "Delivery must pin the approved artifact version",
      );
    if (
      project.contractStatus !== "active" ||
      project.settlementKey !== null ||
      state.ledger.some(
        (entry) =>
          entry.sourceKey ===
          `company:${state.companyId}:contract:${project.contractId}:settlement`,
      )
    )
      return reject(
        state,
        "duplicate_settlement",
        "Contract is already settled",
      );
    const settlementKey = `contract:${project.contractId}:settlement`;
    const baseBalance = project.feeCents - project.depositCents;
    if (baseBalance < 0)
      return reject(state, "invalid_state", "Deposit exceeds contract fee");
    const lateDays = Math.max(0, state.day - project.deadlineDay);
    const balance = Math.max(
      0,
      baseBalance +
        qualityAdjustmentCents(project.feeCents, project.qualityBps) -
        lateDeliveryPenaltyCents(project.feeCents, lateDays),
    );
    const sourceKey = `company:${state.companyId}:contract:${project.contractId}:settlement`;
    const ledger = [...state.ledger];
    if (balance > 0)
      ledger.push(
        makeLedgerEntry(
          state,
          `led_settlement-${project.id.slice(4)}`,
          "settlement",
          balance,
          sourceKey,
          `Balance on delivery for ${project.title}`,
        ),
      );
    const nextProjects = state.projects.map((item) =>
      item.id === project.id
        ? {
            ...item,
            ...(project.original
              ? { original: { ...project.original, launchDay: state.day } }
              : {}),
            status: "delivered" as const,
            contractStatus: "settled" as const,
            settlementKey,
          }
        : item,
    );
    if (project.original)
      postSales(
        state,
        nextProjects.find((p) => p.id === project.id)!,
        ledger,
      );
    if (seasonal(project.briefId)) {
      const after = { ...state, projects: nextProjects, ledger };
      const count = season(after).total;
      if (count % seasonLength === 0) {
        const result = season(after, true);
        if (result.achieved)
          ledger.push(
            makeLedgerEntry(
              state,
              `led_season_${result.number}`,
              "adjustment",
              result.bonus,
              `company:${state.companyId}:season:${result.number}`,
              `Season ${result.number} · ${result.objective.title} bonus`,
            ),
          );
      }
    }
    return {
      ok: true,
      state: advanceRng({ ...state, projects: nextProjects, ledger }),
    };
  }

  if (action.type === "cancel_contract") {
    if (!hasOnlyKeys(action, ["type", "projectId"]))
      return reject(
        state,
        "malformed_action",
        "cancel_contract takes projectId",
      );
    if (!isNonEmptyString(action.projectId))
      return reject(state, "malformed_action", "projectId is required");
    const project = findProject(state, action.projectId);
    if (!project)
      return reject(state, "project_not_found", "Project not found");
    if (project.status === "delivered")
      return reject(
        state,
        "wrong_project_state",
        "Delivered contracts cannot be cancelled",
      );
    if (project.status === "cancelled")
      return reject(
        state,
        "wrong_project_state",
        "Contract is already cancelled",
      );
    const ledger = [...state.ledger];
    if (project.depositCents > 0) {
      const sourceKey = `company:${state.companyId}:contract:${project.contractId}:refund`;
      if (!ledger.some((entry) => entry.sourceKey === sourceKey))
        ledger.push(
          makeLedgerEntry(
            state,
            `led_refund-${project.id.slice(4)}`,
            "refund",
            -project.depositCents,
            sourceKey,
            `Deposit refund after cancelling ${project.title}`,
          ),
        );
    }
    const nextProjects = state.projects.map((item) =>
      item.id === project.id
        ? {
            ...item,
            status: "cancelled" as const,
            contractStatus: "cancelled" as const,
          }
        : item,
    );
    return {
      ok: true,
      state: advanceRng({ ...state, projects: nextProjects, ledger }),
    };
  }

  const type = (action as { type?: unknown }).type;
  return reject(
    state,
    "malformed_action",
    `Unknown action type ${JSON.stringify(type)}`,
  );
}

export function reduceStudioSafe(
  state: StudioState,
  action: StudioAction,
  offers: readonly StudioOffer[],
): StudioReduceResult {
  return reduceStudio(state, action, offers);
}

export function studioStep(
  state: StudioState,
  action: StudioAction,
  offers: readonly StudioOffer[],
): StudioState {
  const result = reduceStudio(state, action, offers);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
}

export function studioSnapshot(state: StudioState): string {
  const problem = stateProblem(state);
  if (problem) throw Error(problem);
  return JSON.stringify(state);
}

export function replayStudio(
  seed: number,
  actions: readonly StudioAction[],
  offers: readonly StudioOffer[],
  companyId = "cmp_northlight",
): StudioState {
  let state = newStudio(seed, companyId);
  for (const action of actions) state = studioStep(state, action, offers);
  return state;
}
