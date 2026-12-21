import { nextRng, normalizeSeed, UINT32_MAX } from "./rng.ts";
import type { Category } from "./game.ts";

/** One founder produces ten work points per day. */
export const FOUNDER_WORK_POINTS_PER_DAY = 10;
/** Weekly bedroom operating cost in integer cents. */
export const WEEKLY_BEDROOM_COST_CENTS = 7500;
/** Deposit taken at acceptance, in basis points (20%). */
export const CONTRACT_DEPOSIT_BASIS_POINTS = 2000;
export const OPENING_BALANCE_CENTS = 250000;
export const STUDIO_SCHEMA_VERSION = 1 as const;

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

export type StudioLedgerEntry = {
  schemaVersion: typeof STUDIO_SCHEMA_VERSION;
  id: string;
  companyId: string;
  day: number;
  week: number;
  type:
    | "deposit"
    | "settlement"
    | "wage"
    | "rent"
    | "product_sale"
    | "template_sale"
    | "operating"
    | "refund"
    | "adjustment";
  cents: number;
  sourceKey: string;
  memo: string;
};

export type StudioProject = {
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
  path: "contract";
  status: StudioProjectStatus;
  briefRevision: number;
  recipeId: string;
  work: { gross: number; credited: number; spent: number };
  workPoints: number;
  remainingWorkPoints: number;
  requiredFeatures: StudioFeature[];
  optionalFeatures: StudioFeature[];
  promisedActionIds: string[];
  requiredTestIds: string[];
  baseRequirements: string[];
  feeCents: number;
  depositCents: number;
  acceptedDay: number;
  deadlineDay: number;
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
};

export type StudioAction =
  | {
      type: "accept_contract";
      briefId: string;
      optionalFeatureIds?: string[];
    }
  | { type: "set_paused"; paused: boolean }
  | { type: "set_speed"; speed: StudioSpeed }
  | { type: "advance_day" }
  | { type: "advance_week" }
  | {
      type: "attach_artifact";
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

function stateProblem(state: unknown): string | null {
  if (!isRecord(state)) return "state must be an object";
  if (state.schemaVersion !== STUDIO_SCHEMA_VERSION)
    return "state.schemaVersion must be 1";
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
  if (!Array.isArray(state.projects)) return "state.projects must be a list";
  if (!Array.isArray(state.ledger)) return "state.ledger must be a list";
  if (!state.projects.every((p) => isRecord(p) && typeof p.id === "string"))
    return "state.projects contain malformed projects";
  if (
    !state.ledger.every(
      (e) =>
        isRecord(e) &&
        typeof e.id === "string" &&
        typeof e.sourceKey === "string" &&
        Number.isSafeInteger(e.cents) &&
        e.cents !== 0,
    )
  )
    return "state.ledger contains malformed entries";
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const entry of state.ledger as StudioLedgerEntry[]) {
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
  };
}

export function cashCents(state: StudioState): number {
  return (
    state.openingCents +
    state.ledger.reduce((sum, entry) => sum + entry.cents, 0)
  );
}

export function weeklyNetCents(state: StudioState): number {
  return state.ledger
    .filter((entry) => entry.week === state.week)
    .reduce((sum, entry) => sum + entry.cents, 0);
}

export function activeProject(state: StudioState): StudioProject | null {
  return (
    state.projects.find((project) =>
      ["developing", "review", "accepted"].includes(project.status),
    ) ?? null
  );
}

export function currentProject(state: StudioState): StudioProject | null {
  return (
    activeProject(state) ??
    state.projects.find((project) => project.status === "delivered") ??
    state.projects[state.projects.length - 1] ??
    null
  );
}

export function findProject(
  state: StudioState,
  projectId: string,
): StudioProject | null {
  return state.projects.find((project) => project.id === projectId) ?? null;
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

function tickDays(state: StudioState, days: number): StudioState {
  let next = state;
  for (let step = 0; step < days; step++) {
    const nextDay = next.day + 1;
    const nextWeek = Math.ceil(nextDay / 7);
    const projects = next.projects.map((project) => {
      if (project.status !== "developing" || project.remainingWorkPoints <= 0)
        return project;
      const applied = Math.min(
        FOUNDER_WORK_POINTS_PER_DAY,
        project.remainingWorkPoints,
      );
      const remaining = project.remainingWorkPoints - applied;
      return {
        ...project,
        remainingWorkPoints: remaining,
        work: { ...project.work, spent: project.work.spent + applied },
        status: remaining === 0 ? ("review" as const) : project.status,
      };
    });
    const ledger = [...next.ledger];
    let lastWeeklyTickWeek = next.lastWeeklyTickWeek;
    if (nextWeek > lastWeeklyTickWeek) {
      for (let week = lastWeeklyTickWeek + 1; week <= nextWeek; week++) {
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

  if (action.type === "advance_day" || action.type === "advance_week") {
    if (!hasOnlyKeys(action, ["type"]))
      return reject(
        state,
        "malformed_action",
        `${action.type} takes no fields`,
      );
    const days = action.type === "advance_day" ? 1 : 7;
    return { ok: true, state: tickDays(state, days) };
  }

  if (action.type === "accept_contract") {
    if (
      !hasOnlyKeys(action, [
        "type",
        "briefId",
        ...(Object.hasOwn(action, "optionalFeatureIds")
          ? ["optionalFeatureIds"]
          : []),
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
    if (activeProject(state))
      return reject(
        state,
        "active_project_exists",
        "Finish or cancel the current project before accepting another contract",
      );
    const offer = offers.find((item) => item.briefId === action.briefId);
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
    if (!isSafeInt(workPoints, 1) || !isSafeInt(offer.feeCents, 1))
      return reject(state, "invalid_scope", "Offer costs are invalid");
    const seq = state.nextId;
    const briefSlug = slug(offer.briefId) || "brief";
    const projectId = `prj_${briefSlug}-${seq}`;
    const contractId = `ctr_${briefSlug}-${seq}`;
    const depositCents = Math.floor(
      (offer.feeCents * CONTRACT_DEPOSIT_BASIS_POINTS) / 10000,
    );
    const ledger = [...state.ledger];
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
      contractId,
      briefId: offer.briefId,
      categoryId: offer.categoryId,
      kind: offer.kind,
      title: offer.title,
      clientName: offer.client,
      clientPriority: offer.clientPriority,
      audience: offer.audience,
      need: offer.need,
      constraints: [...offer.constraints],
      path: "contract",
      status: "developing",
      briefRevision: 1,
      recipeId: offer.briefId,
      work: { gross: workPoints, credited: 0, spent: 0 },
      workPoints,
      remainingWorkPoints: workPoints,
      requiredFeatures: structuredClone(offer.requiredFeatures),
      optionalFeatures: structuredClone(selectedOptional),
      promisedActionIds: [...offer.tests],
      requiredTestIds: [...offer.tests],
      baseRequirements: [...offer.baseRequirements],
      feeCents: offer.feeCents,
      depositCents,
      acceptedDay: state.day,
      deadlineDay: state.day + offer.days,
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
    if (!validChecks(action.checks, project))
      return reject(
        state,
        "invalid_artifact",
        "Checks must cover every required test with pass/fail evidence",
      );
    const next = updateProject(state, project.id, (p) => ({
      ...p,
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
    const balance = project.feeCents - project.depositCents;
    if (balance < 0)
      return reject(state, "invalid_state", "Deposit exceeds contract fee");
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
            status: "delivered" as const,
            contractStatus: "settled" as const,
            settlementKey,
          }
        : item,
    );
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
