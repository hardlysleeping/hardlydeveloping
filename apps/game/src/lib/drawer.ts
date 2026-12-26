import {
  genres,
  results as gameResults,
} from "../../../../packages/core/src/arcade.ts";
import { demand } from "../../../../packages/core/src/city.ts";
import {
  CONTRACT_DEPOSIT_BASIS_POINTS,
  PRODUCTION_ALLOCATIONS,
  activeProject,
  allocationPreview,
  teamProfile,
  cashCents,
  currentProject,
  roomPropViews,
  weeklyNetCents,
  type StudioAction,
  type StudioAllocationPreview,
  type StudioLedgerEntry,
  type StudioOffer,
  type StudioProject,
  type StudioProjectStatus,
  type StudioRoomPropId,
  type StudioState,
} from "../../../../packages/core/src/studio.ts";
import type { Category } from "../../../../packages/core/src/game.ts";
import { formatCash } from "../renderers/readout.ts";

/**
 * Pure view models for the management drawer. Every helper reads existing
 * simulation state and never advances time or mutates the state it is given.
 */

export const DRAWER_PANELS: readonly Readonly<{
  id: DrawerPanelId;
  label: string;
}>[] = Object.freeze([
  Object.freeze({ id: "board" as const, label: "Board" }),
  Object.freeze({ id: "decisions" as const, label: "Decisions" }),
  Object.freeze({ id: "work" as const, label: "Work" }),
  Object.freeze({ id: "settings" as const, label: "Settings" }),
  Object.freeze({ id: "data" as const, label: "Data" }),
]);

export type DrawerPanelId =
  "board" | "decisions" | "work" | "settings" | "data";

/** Roving-tab keyboard rules for the drawer's panel list. */
export function panelForKey(
  current: DrawerPanelId,
  key: string,
): DrawerPanelId {
  const index = DRAWER_PANELS.findIndex((panel) => panel.id === current);
  if (index < 0) return "board";
  const count = DRAWER_PANELS.length;
  if (key === "ArrowRight") return DRAWER_PANELS[(index + 1) % count].id;
  if (key === "ArrowLeft") return DRAWER_PANELS[(index - 1 + count) % count].id;
  if (key === "Home") return DRAWER_PANELS[0].id;
  if (key === "End") return DRAWER_PANELS[count - 1].id;
  return current;
}

export type StudioSummary = Readonly<{
  dayLabel: string;
  weekLabel: string;
  cashLabel: string;
  weeklyNetLabel: string;
}>;

function formatThisWeek(cents: number): string {
  return `${formatCash(cents)} this week`;
}

function buildSummary(state: StudioState): StudioSummary {
  return {
    dayLabel: `Day ${state.day}`,
    weekLabel: `Week ${state.week}`,
    cashLabel: formatCash(cashCents(state)),
    weeklyNetLabel: formatThisWeek(weeklyNetCents(state)),
  };
}

const KIND_LABELS: Readonly<Record<Category, string>> = {
  site: "Service site",
  app: "Local utility app",
  game: "Playable mini-game",
};

function kindLabel(kind: Category | string): string {
  return KIND_LABELS[kind as Category] ?? String(kind);
}

function statusLabel(status: StudioProjectStatus): string {
  switch (status) {
    case "developing":
      return "In development";
    case "review":
      return "In review";
    case "accepted":
      return "Approved";
    case "delivered":
      return "Delivered";
    case "cancelled":
      return "Cancelled";
  }
}

/* ------------------------------------------------------------------ */
/* Board                                                              */
/* ------------------------------------------------------------------ */

export type BoardStageId =
  "ideas" | "developing" | "review" | "accepted" | "delivered";

export type BoardPipelineStage = Readonly<{
  id: BoardStageId;
  count: number;
}>;

export type BoardOfferRow = Readonly<{
  id: string;
  briefId: string;
  title: string;
  kindLabel: string;
  client: string;
  feeLabel: string;
  daysLabel: string;
  workDaysLabel: string;
}>;

export type BoardProjectStage =
  "build" | "review" | "ship" | "delivered" | "cancelled";

export type BoardProjectCard = Readonly<{
  id: string;
  title: string;
  client: string;
  stage: BoardProjectStage;
  stageLabel: string;
  statusLabel: string;
  workLabel: string;
  feeLabel: string;
  deadlineLabel: string;
  detail: string;
}>;

export type BoardModel = Readonly<{
  summary: StudioSummary &
    Readonly<{
      activeLabel: string;
      deliveredCount: number;
      cancelledCount: number;
      pipeline: readonly BoardPipelineStage[];
    }>;
  offers: readonly BoardOfferRow[];
  projects: readonly BoardProjectCard[];
  emptyProjects: boolean;
}>;

function offerWorkPoints(offer: StudioOffer): number {
  return (
    offer.baseWorkPoints +
    offer.requiredFeatures.reduce((sum, feature) => sum + feature.workPoints, 0)
  );
}

export function failedRequiredChecks(project: StudioProject): number {
  if (!project.review) return 0;
  return project.review.checks.filter(
    (check) =>
      project.requiredTestIds.includes(check.id) && check.result !== "pass",
  ).length;
}

function projectStage(status: StudioProjectStatus): Readonly<{
  stage: BoardProjectStage;
  stageLabel: string;
}> {
  switch (status) {
    case "developing":
      return { stage: "build", stageLabel: "Plan & build" };
    case "review":
      return { stage: "review", stageLabel: "Test & review" };
    case "accepted":
      return { stage: "ship", stageLabel: "Ready to ship" };
    case "delivered":
      return { stage: "delivered", stageLabel: "Delivered" };
    case "cancelled":
      return { stage: "cancelled", stageLabel: "Cancelled" };
  }
}

export function deliveryBalance(
  state: StudioState,
  project: StudioProject,
): number {
  if (project.status !== "delivered")
    return allocationPreview(state, project.id).projectedSettlementCents;
  if (project.original) return gameResults(state, project).gross;
  const key = `company:${state.companyId}:contract:${project.contractId}:settlement`;
  return (
    state.ledger.find(
      (entry) => entry.type === "settlement" && entry.sourceKey === key,
    )?.cents ?? 0
  );
}

function projectDetail(state: StudioState, project: StudioProject): string {
  if (project.original) {
    if (project.status === "developing")
      return project.remainingWorkPoints + " work points left · Self-funded";
    if (project.status === "accepted")
      return "Ready to launch at Juniper Arcade.";
    if (project.status === "cancelled")
      return "Cancelled. The production budget was spent.";
    if (project.status === "delivered")
      return formatCash(gameResults(state, project).gross) + " in arcade sales";
  }
  if (project.status === "developing") {
    return `${project.remainingWorkPoints} of ${project.workPoints} work points left · due day ${project.deadlineDay}.`;
  }
  if (project.status === "review") {
    if (!project.artifactId) {
      return "Work complete; starter review not built yet.";
    }
    const failing = failedRequiredChecks(project);
    if (failing > 0) {
      return `${failing} required check(s) failing on ${project.candidateVersionId}; fix the starter before approval.`;
    }
    return `${project.candidateVersionId} awaits approval; all required checks passed.`;
  }
  if (project.status === "accepted") {
    const balance = deliveryBalance(state, project);
    return `${project.approvedVersionId} approved; ready to deliver ${formatCash(balance)}.`;
  }
  if (project.status === "delivered") {
    return `Settled ${formatCash(project.depositCents + deliveryBalance(state, project))} against ${project.contractId}.`;
  }
  return `Contract cancelled; ${formatCash(project.depositCents)} deposit refunded.`;
}

export function buildBoardModel(
  state: StudioState,
  offers: readonly StudioOffer[],
): BoardModel {
  const active = activeProject(state);
  const counts = (status: StudioProjectStatus) =>
    state.projects.filter((project) => project.status === status).length;
  const summary: BoardModel["summary"] = {
    ...buildSummary(state),
    activeLabel: active ? active.title : "No active contract",
    deliveredCount: counts("delivered"),
    cancelledCount: counts("cancelled"),
    pipeline: [
      { id: "ideas", count: offers.length },
      { id: "developing", count: counts("developing") },
      { id: "review", count: counts("review") },
      { id: "accepted", count: counts("accepted") },
      { id: "delivered", count: counts("delivered") },
    ],
  };
  const offerRows: BoardOfferRow[] = offers.map((offer) => ({
    id: offer.briefId,
    briefId: offer.briefId,
    title: offer.title,
    kindLabel: kindLabel(offer.kind),
    client: offer.client,
    feeLabel: formatCash(offer.feeCents),
    daysLabel: `${offer.days} target days`,
    workDaysLabel: `${Math.ceil(offerWorkPoints(offer) / teamProfile(state, "balanced").workPointsPerDay)} work days`,
  }));
  const projectCards: BoardProjectCard[] = state.projects.map((project) => {
    const stage = projectStage(project.status);
    return {
      id: project.id,
      title: project.title,
      client: project.clientName,
      stage: stage.stage,
      stageLabel: stage.stageLabel,
      statusLabel: statusLabel(project.status),
      workLabel: `${project.work.spent} / ${project.workPoints} pts`,
      feeLabel: project.original ? "Self-funded" : formatCash(project.feeCents),
      deadlineLabel: project.original
        ? "No deadline"
        : `Day ${project.deadlineDay}`,
      detail: projectDetail(state, project),
    };
  });
  return {
    summary,
    offers: offerRows,
    projects: projectCards,
    emptyProjects: projectCards.length === 0,
  };
}

/* ------------------------------------------------------------------ */
/* Work                                                               */
/* ------------------------------------------------------------------ */

export type WorkJob = Readonly<{
  id: string;
  title: string;
  client: string;
  statusLabel: string;
  progressPercent: number;
  pointsLabel: string;
  remainingPoints: number;
  estimatedDays: number;
  remainingLabel: string;
  deadlineLabel: string;
  overdue: boolean;
}>;

export type WorkLedgerRow = Readonly<{
  id: string;
  dayLabel: string;
  typeLabel: string;
  amountLabel: string;
  memo: string;
}>;

export type WorkAllocationOption = Readonly<{
  id: string;
  label: string;
  description: string;
  workPointsPerDay: number;
  qualityPercent: number;
  deadlineRiskLabel: StudioAllocationPreview["deadlineRiskLabel"];
  projectedFinishDay: number;
  projectedLateDays: number;
  projectedSettlementLabel: string;
  arcadeDemand?: number;
  current: boolean;
  action: StudioAction | null;
}>;

export type WorkAllocationModel = Readonly<{
  currentId: string;
  currentLabel: string;
  canReallocate: boolean;
  summaryLabel: string;
  options: readonly WorkAllocationOption[];
}>;

export type WorkRoomProp = Readonly<{
  id: StudioRoomPropId;
  label: string;
  description: string;
  costLabel: string;
  statusLabel: string;
  owned: boolean;
  affordable: boolean;
  canBuy: boolean;
  action: StudioAction | null;
}>;

export type WorkModel = Readonly<{
  empty: boolean;
  active: WorkJob | null;
  jobs: readonly WorkJob[];
  ledger: readonly WorkLedgerRow[];
  summary: StudioSummary;
  allocation: WorkAllocationModel | null;
  roomProps: readonly WorkRoomProp[];
}>;

const LEDGER_TYPE_LABELS: Readonly<Record<StudioLedgerEntry["type"], string>> =
  {
    deposit: "Deposit",
    settlement: "Settlement",
    wage: "Wage",
    rent: "Rent",
    product_sale: "Product sale",
    template_sale: "Template sale",
    operating: "Operating",
    refund: "Refund",
    adjustment: "Adjustment",
  };

function ledgerTypeLabel(type: StudioLedgerEntry["type"] | string): string {
  return (
    LEDGER_TYPE_LABELS[type as StudioLedgerEntry["type"]] ??
    String(type).replace(/_/g, " ")
  );
}

function deadlineLabel(state: StudioState, project: StudioProject): string {
  const base = `Due day ${project.deadlineDay}`;
  const delta = project.deadlineDay - state.day;
  if (delta > 0) return `${base} · ${delta} day${delta === 1 ? "" : "s"} left`;
  if (delta === 0) return `${base} · due today`;
  const overdueBy = -delta;
  return `${base} · ${overdueBy} day${overdueBy === 1 ? "" : "s"} overdue`;
}

function buildWorkJob(state: StudioState, project: StudioProject): WorkJob {
  const remainingPoints = project.remainingWorkPoints;
  const profile = teamProfile(state, project.allocation);
  const estimatedDays = Math.ceil(remainingPoints / profile.workPointsPerDay);
  const paceLabel =
    project.allocation === "balanced" ? "" : ` · ${profile.label} pace`;
  const progressPercent =
    project.workPoints > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round((project.work.spent / project.workPoints) * 100),
          ),
        )
      : 0;
  const remainingLabel =
    remainingPoints <= 0
      ? "Work complete — ready for review"
      : `${remainingPoints} work points left · about ${estimatedDays} founder ${estimatedDays === 1 ? "day" : "days"}${paceLabel}`;
  return {
    id: project.id,
    title: project.title,
    client: project.clientName,
    statusLabel: statusLabel(project.status),
    progressPercent,
    pointsLabel: `${project.work.spent} / ${project.workPoints} work points`,
    remainingPoints,
    estimatedDays,
    remainingLabel,
    deadlineLabel: project.original
      ? "No deadline"
      : deadlineLabel(state, project),
    overdue: !project.original && state.day > project.deadlineDay,
  };
}

function qualityPercentFromBps(bps: number): number {
  return Math.round(bps / 100);
}

function buildAllocationModel(
  state: StudioState,
  project: StudioProject,
): WorkAllocationModel {
  const canReallocate = project.status === "developing";
  const currentPreview = allocationPreview(state, project.id);
  const profile = teamProfile(state, project.allocation);
  const options: WorkAllocationOption[] = PRODUCTION_ALLOCATIONS.map(
    (candidate) => {
      const preview = allocationPreview(state, project.id, candidate.id);
      return Object.freeze({
        id: preview.allocation,
        label: preview.label,
        description: preview.description,
        workPointsPerDay: preview.workPointsPerDay,
        qualityPercent: qualityPercentFromBps(preview.projectedQualityBps),
        deadlineRiskLabel: preview.deadlineRiskLabel,
        projectedFinishDay: preview.projectedFinishDay,
        projectedLateDays: preview.projectedLateDays,
        projectedSettlementLabel: formatCash(preview.projectedSettlementCents),
        ...(project.original
          ? {
              arcadeDemand: demand(
                state.seed,
                Math.ceil(preview.projectedFinishDay / 7),
                genres[project.original.genre].market,
              ),
            }
          : {}),
        current: preview.isCurrent,
        action:
          canReallocate && !preview.isCurrent
            ? ({
                type: "set_allocation",
                projectId: project.id,
                allocation: candidate.id,
              } as const)
            : null,
      });
    },
  );
  const qualityPercent = qualityPercentFromBps(
    currentPreview.projectedQualityBps,
  );
  return Object.freeze({
    currentId: profile.id,
    currentLabel: profile.label,
    canReallocate,
    summaryLabel: project.original
      ? `Arcade · ${profile.label} · quality ${qualityPercent}%`
      : `${profile.label} · ${profile.workPointsPerDay} pts/day · quality ${qualityPercent}% · deadline risk ${currentPreview.deadlineRiskLabel}`,
    options: Object.freeze(options),
  });
}

export function buildWorkModel(state: StudioState): WorkModel {
  const running = activeProject(state);
  const active = running ? buildWorkJob(state, running) : null;
  const focus = currentProject(state);
  const allocation = focus ? buildAllocationModel(state, focus) : null;
  const ledger: WorkLedgerRow[] = [...state.ledger].reverse().map((entry) => ({
    id: entry.id,
    dayLabel: `Day ${entry.day}`,
    typeLabel: ledgerTypeLabel(entry.type),
    amountLabel: formatCash(entry.cents),
    memo: entry.memo,
  }));
  const roomProps: WorkRoomProp[] = roomPropViews(state).map((view) =>
    Object.freeze({
      id: view.id,
      label: view.label,
      description: view.description,
      costLabel: formatCash(view.costCents),
      statusLabel: view.owned
        ? "Owned"
        : view.affordable
          ? "Available"
          : "Unaffordable",
      owned: view.owned,
      affordable: view.affordable,
      canBuy: view.canBuy,
      action: view.canBuy
        ? ({ type: "buy_room_prop", propId: view.id } as const)
        : null,
    }),
  );
  return {
    empty: active === null,
    active,
    jobs: active ? [active] : [],
    ledger,
    summary: buildSummary(state),
    allocation,
    roomProps: Object.freeze(roomProps),
  };
}

/* ------------------------------------------------------------------ */
/* Decisions                                                          */
/* ------------------------------------------------------------------ */

export type DecisionKind =
  | "accept_offer"
  | "create_starter"
  | "approve_review"
  | "deliver"
  | "cancel_contract";

export type DecisionItem = Readonly<{
  key: string;
  kind: DecisionKind;
  kindLabel: string;
  title: string;
  primaryLabel: string;
  confirmLabel: string | null;
  reason: string;
  consequence: string;
  briefId: string | null;
  projectId: string | null;
  action: StudioAction | null;
}>;

export type DecisionQueueOptions = Readonly<{
  selectedOptional?: Record<string, readonly string[] | undefined>;
}>;

function cancelDecision(project: StudioProject): DecisionItem {
  const deposit = formatCash(project.depositCents);
  return {
    key: `cancel:${project.id}`,
    kind: "cancel_contract",
    kindLabel: "Cancel",
    title: project.title,
    primaryLabel: "Cancel contract",
    confirmLabel: project.original
      ? "Confirm cancel · budget lost"
      : `Confirm cancel · refund ${deposit}`,
    reason: project.original
      ? "Stop work on " + project.title + "."
      : `Refund the ${deposit} deposit and end ${project.title}.`,
    consequence: project.original
      ? "You lose the production budget."
      : `Returns the ${deposit} deposit in the ledger and closes this contract.`,
    briefId: project.briefId,
    projectId: project.id,
    action: { type: "cancel_contract", projectId: project.id },
  };
}

function acceptDecision(
  offer: StudioOffer,
  selectedOptional: Record<string, readonly string[] | undefined>,
): DecisionItem {
  const allowed = new Set(offer.optionalFeatures.map((feature) => feature.id));
  const optionalFeatureIds: string[] = [];
  for (const id of selectedOptional[offer.briefId] ?? []) {
    if (allowed.has(id) && !optionalFeatureIds.includes(id))
      optionalFeatureIds.push(id);
  }
  const depositCents = Math.floor(
    (offer.feeCents * CONTRACT_DEPOSIT_BASIS_POINTS) / 10000,
  );
  const balanceCents = offer.feeCents - depositCents;
  return {
    key: `accept:${offer.briefId}`,
    kind: "accept_offer",
    kindLabel: "New brief",
    title: offer.title,
    primaryLabel: `Accept ${offer.title}`,
    confirmLabel: null,
    reason: `${offer.client} · ${kindLabel(offer.kind)} · fee ${formatCash(offer.feeCents)} · ${offer.days} target days.`,
    consequence: `Books ${formatCash(depositCents)} deposit now; ${formatCash(balanceCents)} settles on delivery.`,
    briefId: offer.briefId,
    projectId: null,
    action: {
      type: "accept_contract",
      briefId: offer.briefId,
      optionalFeatureIds,
    },
  };
}

export function buildDecisionQueue(
  state: StudioState,
  offers: readonly StudioOffer[],
  options: DecisionQueueOptions = {},
): DecisionItem[] {
  const selectedOptional = options.selectedOptional ?? {};
  const active = activeProject(state);
  if (!active) {
    return offers.map((offer) => acceptDecision(offer, selectedOptional));
  }

  const items: DecisionItem[] = [];
  if (active.status === "review") {
    if (!active.artifactId) {
      items.push({
        key: `starter:${active.id}`,
        kind: "create_starter",
        kindLabel: "Starter review",
        title: active.title,
        primaryLabel: "Create starter & review",
        confirmLabel: null,
        reason: `Work is complete (${active.work.spent} / ${active.workPoints} pts); build the local starter and run the review checks.`,
        consequence:
          "Commits one immutable starter version for approval; nothing is delivered yet.",
        briefId: active.briefId,
        projectId: active.id,
        action: null,
      });
    } else if (
      failedRequiredChecks(active) === 0 &&
      active.candidateVersionId
    ) {
      items.push({
        key: `approve:${active.id}`,
        kind: "approve_review",
        kindLabel: "Approval",
        title: active.title,
        primaryLabel: `Approve ${active.candidateVersionId}`,
        confirmLabel: null,
        reason: `All required checks passed for ${active.candidateVersionId}.`,
        consequence: `Locks ${active.candidateVersionId} as approved and moves ${active.title} to ready to ship.`,
        briefId: active.briefId,
        projectId: active.id,
        action: { type: "approve_review", projectId: active.id },
      });
    }
  } else if (active.status === "accepted" && active.approvedVersionId) {
    const balanceCents = deliveryBalance(state, active);
    items.push({
      key: `deliver:${active.id}`,
      kind: "deliver",
      kindLabel: "Delivery",
      title: active.title,
      primaryLabel: active.original
        ? "Launch in arcade"
        : `Deliver & settle ${formatCash(balanceCents)}`,
      confirmLabel: null,
      reason: `${active.approvedVersionId} is approved and pinned for ${active.clientName}.`,
      consequence: active.original
        ? "Start selling copies for six weeks."
        : `Posts the remaining ${formatCash(balanceCents)} balance and settles ${active.title} once.`,
      briefId: active.briefId,
      projectId: active.id,
      action: {
        type: "deliver",
        projectId: active.id,
        versionId: active.approvedVersionId,
      },
    });
  }
  items.push(cancelDecision(active));
  return items;
}

/* ------------------------------------------------------------------ */
/* Packs and model status                                             */
/* ------------------------------------------------------------------ */

export type PackInput = Readonly<{
  id: string;
  version?: string;
  stateVersion?: number;
}>;

export type PackRow = Readonly<{
  id: string;
  name: string;
  versionLabel: string;
  statusLabel: string;
  detail: string;
}>;

const PACK_NAMES: Readonly<Record<string, string>> = {
  base: "Base studio pack",
  weekend: "Weekend market pack",
};

export function packName(id: string): string {
  const known = PACK_NAMES[id];
  if (known) return known;
  const spaced = id.replace(/[_-]+/g, " ").trim();
  if (!spaced) return "Pack";
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function packVersionLabel(pack: PackInput): string {
  const version = pack.version ? `Version ${pack.version}` : "Version unknown";
  return pack.stateVersion === undefined
    ? version
    : `${version} · state v${pack.stateVersion}`;
}

export function buildPackList(
  activePacks: readonly PackInput[],
  availablePacks: readonly PackInput[],
): PackRow[] {
  const rows: PackRow[] = [];
  const seen = new Set<string>();
  for (const pack of activePacks) {
    if (seen.has(pack.id)) continue;
    seen.add(pack.id);
    rows.push({
      id: pack.id,
      name: packName(pack.id),
      versionLabel: packVersionLabel(pack),
      statusLabel: "Loaded",
      detail:
        "Attached to this save; its briefs and starter recipes are ready to use.",
    });
  }
  for (const pack of availablePacks) {
    if (seen.has(pack.id)) continue;
    seen.add(pack.id);
    rows.push({
      id: pack.id,
      name: packName(pack.id),
      versionLabel: packVersionLabel(pack),
      statusLabel: "Data loaded",
      detail:
        "Readable pack data provides briefs and starter recipes; not attached to this save.",
    });
  }
  return rows;
}

export type ModelStatus = Readonly<{
  modeLabel: string;
  connected: boolean;
  providerLabel: string;
  detail: string;
  costLabel: string;
}>;

export function buildModelStatus(offerCount: number): ModelStatus {
  const count =
    Number.isFinite(offerCount) && offerCount > 0 ? Math.floor(offerCount) : 0;
  return {
    modeLabel: "Local starter mode",
    connected: false,
    providerLabel: "No model provider connected",
    detail: `${count} local ${count === 1 ? "brief" : "briefs"} from bundled packs; starter review builds locally with no network calls.`,
    costLabel: "$0 real AI spend",
  };
}
