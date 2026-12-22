import { genres } from "../../../../packages/core/src/arcade.ts";
import { demand } from "../../../../packages/core/src/city.ts";
import {
  CONTRACT_DEPOSIT_BASIS_POINTS,
  teamProfile,
  PRODUCTION_ALLOCATIONS,
  activeProject,
  allocationPreview,
  currentProject,
  findProject,
  type StudioAction,
  type StudioAllocationId,
  type StudioOffer,
  type StudioProject,
  type StudioProjectStatus,
  type StudioSpeed,
  type StudioState,
} from "../../../../packages/core/src/studio.ts";
import type { Category } from "../../../../packages/core/src/game.ts";
import { formatCash } from "../renderers/readout.ts";
import { deliveryBalance, failedRequiredChecks } from "./drawer.ts";

/**
 * Pure view models for the contextual popups that live over the stage.
 * Every helper reads existing simulation state; none advances time, mutates
 * state or dispatches actions itself. Components route the returned actions
 * through the existing repository/reducer path.
 */

export const POPUP_FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export type StagePopupView =
  | Readonly<{ id: "offers" }>
  | Readonly<{ id: "brief"; briefId: string }>
  | Readonly<{ id: "allocation"; projectId: string }>
  | Readonly<{ id: "work" }>;

export type StagePopupId = StagePopupView["id"];

export function popupKey(view: StagePopupView | null): string {
  if (!view) return "";
  if (view.id === "brief") return `brief:${view.briefId}`;
  if (view.id === "allocation") return `allocation:${view.projectId}`;
  return view.id;
}

const KIND_LABELS: Readonly<Record<Category, string>> = {
  site: "Service site",
  app: "Local utility app",
  game: "Playable mini-game",
};

function kindLabel(kind: Category | string): string {
  return KIND_LABELS[kind as Category] ?? String(kind);
}

const STATUS_LABELS: Readonly<Record<StudioProjectStatus, string>> = {
  developing: "In development",
  review: "In review",
  accepted: "Approved",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

function statusLabel(status: StudioProjectStatus): string {
  return STATUS_LABELS[status] ?? status;
}

function offerWorkPoints(offer: StudioOffer): number {
  return (
    offer.baseWorkPoints +
    offer.requiredFeatures.reduce((sum, feature) => sum + feature.workPoints, 0)
  );
}

function workDaysLabel(state: StudioState, points: number): string {
  return `${Math.ceil(points / teamProfile(state, "balanced").workPointsPerDay)} work days`;
}

function feeParts(offer: StudioOffer): Readonly<{
  depositCents: number;
  balanceCents: number;
}> {
  const depositCents = Math.floor(
    (offer.feeCents * CONTRACT_DEPOSIT_BASIS_POINTS) / 10000,
  );
  return Object.freeze({
    depositCents,
    balanceCents: offer.feeCents - depositCents,
  });
}

/* ------------------------------------------------------------------ */
/* Phone: offer cards                                                 */
/* ------------------------------------------------------------------ */

export type StageOfferCard = Readonly<{
  briefId: string;
  title: string;
  client: string;
  kindLabel: string;
  feeLabel: string;
  deadlineLabel: string;
  workDaysLabel: string;
  optionalLabel: string | null;
  statusLabel: string | null;
  current: boolean;
  delivered: boolean;
}>;

export function buildOfferCards(
  state: StudioState,
  offers: readonly StudioOffer[],
): readonly StageOfferCard[] {
  const active = activeProject(state);
  const focus = currentProject(state);
  return Object.freeze(
    offers.map((offer) => {
      const current = active?.briefId === offer.briefId;
      const delivered =
        !current &&
        focus?.status === "delivered" &&
        focus.briefId === offer.briefId;
      const optionalCount = offer.optionalFeatures.length;
      return Object.freeze({
        briefId: offer.briefId,
        title: offer.title,
        client: offer.client,
        kindLabel: kindLabel(offer.kind),
        feeLabel: formatCash(offer.feeCents),
        deadlineLabel: `${offer.days} target days`,
        workDaysLabel: workDaysLabel(state, offerWorkPoints(offer)),
        optionalLabel:
          optionalCount > 0
            ? `${optionalCount} optional add-${optionalCount === 1 ? "on" : "ons"}`
            : null,
        statusLabel: current
          ? "Current contract"
          : delivered
            ? "Delivered"
            : null,
        current,
        delivered,
      });
    }),
  );
}

/* ------------------------------------------------------------------ */
/* Brief popup                                                        */
/* ------------------------------------------------------------------ */

export type StageBriefFeature = Readonly<{
  id: string;
  title: string;
  requirement: string;
  testId: string;
  workPoints: number;
}>;

export type StageBriefOptionalFeature = StageBriefFeature &
  Readonly<{ selected: boolean }>;

export type StageBriefPopup = Readonly<{
  briefId: string;
  title: string;
  client: string;
  clientPriority: string;
  kindLabel: string;
  audience: string;
  need: string;
  constraints: readonly string[];
  constraintsLabel: string;
  targetDaysLabel: string;
  deadlineLabel: string;
  feeLabel: string;
  depositLabel: string;
  balanceLabel: string;
  feeDetailLabel: string;
  workDaysLabel: string;
  requiredFeatures: readonly StageBriefFeature[];
  optionalFeatures: readonly StageBriefOptionalFeature[];
  selectedOptionalIds: readonly string[];
  currentProjectId: string | null;
  canAccept: boolean;
  acceptLabel: string | null;
  acceptAction: StudioAction | null;
  blockedReason: string | null;
}>;

function featureModel(feature: StudioOffer["requiredFeatures"][number]) {
  return Object.freeze({
    id: feature.id,
    title: feature.title,
    requirement: feature.requirement,
    testId: feature.testId,
    workPoints: feature.workPoints,
  });
}

function normalizeOptionalIds(
  offer: StudioOffer,
  selectedOptional: Record<string, readonly string[] | undefined> | undefined,
): string[] {
  const allowed = new Set(offer.optionalFeatures.map((feature) => feature.id));
  const ids: string[] = [];
  for (const id of selectedOptional?.[offer.briefId] ?? []) {
    if (allowed.has(id) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function briefAcceptAction(
  offer: StudioOffer,
  selectedOptional: Record<string, readonly string[] | undefined> = {},
): StudioAction {
  return {
    type: "accept_contract",
    briefId: offer.briefId,
    optionalFeatureIds: normalizeOptionalIds(offer, selectedOptional),
  };
}

export function buildBriefPopup(
  state: StudioState,
  offers: readonly StudioOffer[],
  briefId: string,
  selectedOptional: Record<string, readonly string[] | undefined> = {},
): StageBriefPopup | null {
  const offer = offers.find((item) => item.briefId === briefId);
  if (!offer) return null;
  const selectedIds = normalizeOptionalIds(offer, selectedOptional);
  const selectedSet = new Set(selectedIds);
  const active = activeProject(state);
  const focus = currentProject(state);
  const currentProjectId = active?.briefId === offer.briefId ? active.id : null;
  const parts = feeParts(offer);
  const selectedPoints = offer.optionalFeatures
    .filter((feature) => selectedSet.has(feature.id))
    .reduce((sum, feature) => sum + feature.workPoints, 0);
  const totalPoints = offerWorkPoints(offer) + selectedPoints;
  const feeLabel = formatCash(offer.feeCents);
  const depositLabel = formatCash(parts.depositCents);
  const balanceLabel = formatCash(parts.balanceCents);
  const targetDaysLabel = `${offer.days} target days`;

  let canAccept = false;
  let acceptLabel: string | null = null;
  let acceptAction: StudioAction | null = null;
  let blockedReason: string | null = null;
  if (currentProjectId) {
    blockedReason = "Current contract";
  } else if (active) {
    blockedReason = `Finish or cancel ${active.title} first.`;
  } else {
    canAccept = true;
    const another =
      focus?.status === "delivered" && focus.briefId === offer.briefId;
    acceptLabel = another
      ? `Take another ${offer.title} contract`
      : `Accept ${offer.title}`;
    acceptAction = briefAcceptAction(offer, selectedOptional);
  }

  return Object.freeze({
    briefId: offer.briefId,
    title: offer.title,
    client: offer.client,
    clientPriority: offer.clientPriority,
    kindLabel: kindLabel(offer.kind),
    audience: offer.audience,
    need: offer.need,
    constraints: Object.freeze([...offer.constraints]),
    constraintsLabel: offer.constraints.join(" · "),
    targetDaysLabel,
    deadlineLabel: `Day ${state.day + offer.days} · ${targetDaysLabel}`,
    feeLabel,
    depositLabel,
    balanceLabel,
    feeDetailLabel: `Fee ${feeLabel} · deposit ${depositLabel} · balance ${balanceLabel}`,
    workDaysLabel: workDaysLabel(state, totalPoints),
    requiredFeatures: Object.freeze(
      offer.requiredFeatures.map((feature) => featureModel(feature)),
    ),
    optionalFeatures: Object.freeze(
      offer.optionalFeatures.map((feature) =>
        Object.freeze({
          ...featureModel(feature),
          selected: selectedSet.has(feature.id),
        }),
      ),
    ),
    selectedOptionalIds: Object.freeze(selectedIds),
    currentProjectId,
    canAccept,
    acceptLabel,
    acceptAction,
    blockedReason,
  });
}

/* ------------------------------------------------------------------ */
/* Effort allocation popup                                            */
/* ------------------------------------------------------------------ */

export type StageAllocationOption = Readonly<{
  id: StudioAllocationId;
  label: string;
  description: string;
  workPointsPerDay: number;
  qualityPercent: number;
  deadlineRiskLabel: string;
  projectedFinishDay: number;
  projectedLateDays: number;
  projectedSettlementCents: number;
  projectedSettlementLabel: string;
  arcadeDemand?: number;
  current: boolean;
  action: StudioAction | null;
}>;

export type StageAllocationPopup = Readonly<{
  projectId: string;
  projectTitle: string;
  statusLabel: string;
  remainingWorkPoints: number;
  currentId: StudioAllocationId;
  currentLabel: string;
  summaryLabel: string;
  canChoose: boolean;
  options: readonly StageAllocationOption[];
}>;

export function buildAllocationPopup(
  state: StudioState,
  projectId: string,
): StageAllocationPopup | null {
  const project = findProject(state, projectId);
  if (!project) return null;
  const canChoose = project.status === "developing";
  const current = allocationPreview(state, project.id);
  const options = PRODUCTION_ALLOCATIONS.map((candidate) => {
    const preview = allocationPreview(state, project.id, candidate.id);
    return Object.freeze({
      id: preview.allocation,
      label: preview.label,
      description: preview.description,
      workPointsPerDay: preview.workPointsPerDay,
      qualityPercent: Math.round(preview.projectedQualityBps / 100),
      deadlineRiskLabel: preview.deadlineRiskLabel,
      projectedFinishDay: preview.projectedFinishDay,
      projectedLateDays: preview.projectedLateDays,
      projectedSettlementCents: preview.projectedSettlementCents,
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
        canChoose && !preview.isCurrent
          ? ({
              type: "set_allocation",
              projectId: project.id,
              allocation: candidate.id,
            } as const)
          : null,
    });
  });
  return Object.freeze({
    projectId: project.id,
    projectTitle: project.title,
    statusLabel: statusLabel(project.status),
    remainingWorkPoints: project.remainingWorkPoints,
    currentId: current.allocation,
    currentLabel: current.label,
    summaryLabel: project.original
      ? `Arcade · ${current.label} · quality ${Math.round(current.projectedQualityBps / 100)}%`
      : `${current.label} · ${current.workPointsPerDay} pts/day · quality ${Math.round(
          current.projectedQualityBps / 100,
        )}% · deadline risk ${current.deadlineRiskLabel}`,
    canChoose,
    options: Object.freeze(options),
  });
}

/* ------------------------------------------------------------------ */
/* Pinboard: current work popup                                       */
/* ------------------------------------------------------------------ */

export type StageWorkPopup = Readonly<{
  project: StudioProject | null;
  title: string | null;
  statusLabel: string;
  feeLabel: string;
  balanceLabel: string;
  workLabel: string;
  remainingLabel: string;
  deadlineLabel: string;
  allocationSummaryLabel: string | null;
  failedChecks: number;
  failedChecksMessage: string | null;
  starterProjectId: string | null;
  starterNote: string | null;
  approveAction: StudioAction | null;
  deliverAction: StudioAction | null;
  cancelAction: StudioAction | null;
  hasPreview: boolean;
  versionId: string | null;
  deliveredSettledLabel: string | null;
}>;

function projectDeadlineLabel(
  state: StudioState,
  project: StudioProject,
): string {
  const base = `Due day ${project.deadlineDay}`;
  const delta = project.deadlineDay - state.day;
  if (delta > 0) return `${base} · ${delta} day${delta === 1 ? "" : "s"} left`;
  if (delta === 0) return `${base} · due today`;
  const overdueBy = -delta;
  return `${base} · ${overdueBy} day${overdueBy === 1 ? "" : "s"} overdue`;
}

export function buildWorkPopup(state: StudioState): StageWorkPopup {
  const project = currentProject(state);
  if (!project) {
    return Object.freeze({
      project: null,
      title: null,
      statusLabel: "No brief pinned yet",
      feeLabel: "",
      balanceLabel: "",
      workLabel: "",
      remainingLabel: "",
      deadlineLabel: "",
      allocationSummaryLabel: null,
      failedChecks: 0,
      failedChecksMessage: null,
      starterProjectId: null,
      starterNote: null,
      approveAction: null,
      deliverAction: null,
      cancelAction: null,
      hasPreview: false,
      versionId: null,
      deliveredSettledLabel: null,
    });
  }
  const failedChecks = failedRequiredChecks(project);
  const failedChecksMessage =
    failedChecks > 0
      ? `${failedChecks} required check(s) failed; fix the starter before approving.`
      : null;
  const versionId =
    project.approvedVersionId ?? project.candidateVersionId ?? null;
  const allocation = buildAllocationPopup(state, project.id);
  const starterProjectId =
    project.status === "review" && !project.artifactId ? project.id : null;
  const starterNote = starterProjectId
    ? "Work is complete. Build the original local starter, run the review checks and commit an immutable version."
    : null;
  const approveAction: StudioAction | null =
    project.status === "review" &&
    project.artifactId &&
    project.candidateVersionId &&
    failedChecks === 0
      ? { type: "approve_review", projectId: project.id }
      : null;
  const deliverAction: StudioAction | null =
    project.status === "accepted" && project.approvedVersionId
      ? {
          type: "deliver",
          projectId: project.id,
          versionId: project.approvedVersionId,
        }
      : null;
  const cancelAction: StudioAction | null =
    project.status === "developing"
      ? { type: "cancel_contract", projectId: project.id }
      : null;
  const deliveredSettledLabel =
    project.status === "delivered"
      ? project.original
        ? formatCash(deliveryBalance(state, project)) + " in arcade sales."
        : `Settled ${formatCash(project.depositCents + deliveryBalance(state, project))} against ${project.contractId}. Pinned version ${project.approvedVersionId}.`
      : null;

  return Object.freeze({
    project,
    title: project.title,
    statusLabel: statusLabel(project.status),
    feeLabel: formatCash(project.feeCents),
    balanceLabel: formatCash(deliveryBalance(state, project)),
    workLabel: `${project.work.spent} / ${project.workPoints} work points`,
    remainingLabel: `${project.remainingWorkPoints} work points left`,
    deadlineLabel: projectDeadlineLabel(state, project),
    allocationSummaryLabel: allocation?.summaryLabel ?? null,
    failedChecks,
    failedChecksMessage,
    starterProjectId,
    starterNote,
    approveAction,
    deliverAction,
    cancelAction,
    hasPreview: Boolean(versionId),
    versionId: versionId,
    deliveredSettledLabel,
  });
}

/* ------------------------------------------------------------------ */
/* Stage shell: anchors, guide and time controls                      */
/* ------------------------------------------------------------------ */

export type StageGuide = Readonly<{
  headline: string;
  detail: string;
  actionLabel: string;
  actionTarget: "offers" | "work";
}>;

export type StageModel = Readonly<{
  phone: Readonly<{
    label: string;
    sublabel: string;
    count: number;
  }>;
  pinboard: Readonly<{
    label: string;
    sublabel: string;
    projectTitle: string | null;
    statusLabel: string | null;
    hasProject: boolean;
  }>;
  guide: StageGuide;
}>;

export function buildStageModel(
  state: StudioState,
  offers: readonly StudioOffer[],
): StageModel {
  const project = currentProject(state);
  const board = activeProject(state);
  const phoneCount = offers.length;
  const briefWord = phoneCount === 1 ? "brief" : "briefs";
  let guide: StageGuide;
  if (!project) {
    guide = Object.freeze({
      headline: "Pick up the phone",
      detail: `${phoneCount} local ${briefWord} are waiting. Open the phone, read one, then choose your pace.`,
      actionLabel: "Open phone",
      actionTarget: "offers" as const,
    });
  } else if (project.status === "developing") {
    const preview = allocationPreview(state, project.id);
    guide = Object.freeze({
      headline: project.title,
      detail: project.original
        ? project.remainingWorkPoints + " work points left · Juniper Arcade"
        : `${project.remainingWorkPoints} work points left · ${preview.label} pace · due day ${project.deadlineDay}.`,
      actionLabel: "Open pinboard",
      actionTarget: "work" as const,
    });
  } else if (project.status === "review") {
    const failed = failedRequiredChecks(project);
    guide = Object.freeze({
      headline: project.title,
      detail: !project.artifactId
        ? "Work complete. Build the starter and run the review checks on the pinboard."
        : failed > 0
          ? `${failed} required check(s) failed on ${project.candidateVersionId}; fix the starter before approving.`
          : `${project.candidateVersionId} passed its checks — approve it on the pinboard.`,
      actionLabel: "Open pinboard",
      actionTarget: "work" as const,
    });
  } else if (project.status === "accepted") {
    guide = Object.freeze({
      headline: project.title,
      detail: project.original
        ? "Launch the approved game from the pinboard."
        : `${project.approvedVersionId} is approved. Deliver and settle ${formatCash(
            deliveryBalance(state, project),
          )} from the pinboard.`,
      actionLabel: "Open pinboard",
      actionTarget: "work" as const,
    });
  } else if (project.status === "delivered") {
    guide = Object.freeze({
      headline: project.title,
      detail: project.original
        ? "Visit Juniper Arcade to play and track sales."
        : `Settled ${formatCash(project.depositCents + deliveryBalance(state, project))} including the deposit. Export the ZIP from Menu → Settings.`,
      actionLabel: "Open pinboard",
      actionTarget: "work" as const,
    });
  } else {
    guide = Object.freeze({
      headline: project.title,
      detail: project.original
        ? "Game cancelled. The production budget was spent."
        : `Contract cancelled; ${formatCash(project.depositCents)} deposit refunded. Open the phone for another brief.`,
      actionLabel: "Open phone",
      actionTarget: "offers" as const,
    });
  }
  const shown = board ?? project;
  return Object.freeze({
    phone: Object.freeze({
      label: "Phone",
      sublabel: `${phoneCount} ${briefWord} ready`,
      count: phoneCount,
    }),
    pinboard: Object.freeze({
      label: "Pinboard",
      sublabel: shown
        ? `${statusLabel(shown.status)} · ${shown.title}`
        : "No brief pinned yet",
      projectTitle: shown?.title ?? null,
      statusLabel: shown ? statusLabel(shown.status) : null,
      hasProject: Boolean(project),
    }),
    guide,
  });
}

export type StageSpeedControl = Readonly<{
  speed: StudioSpeed;
  label: string;
  pressed: boolean;
  action: StudioAction;
}>;

export type StageTimeControls = Readonly<{
  paused: boolean;
  pausePressed: boolean;
  pauseLabel: string;
  pauseAction: StudioAction;
  speed: StudioSpeed;
  speeds: readonly StageSpeedControl[];
  nextDayAction: StudioAction;
  advanceWeekAction: StudioAction;
  statusLabel: string;
}>;

export function buildTimeControls(state: StudioState): StageTimeControls {
  const pauseAction: StudioAction = {
    type: "set_paused",
    paused: !state.paused,
  };
  const nextDayAction: StudioAction = { type: "advance_day" };
  const advanceWeekAction: StudioAction = { type: "advance_week" };
  const speeds: readonly StageSpeedControl[] = Object.freeze([
    Object.freeze({
      speed: 1 as const,
      label: "1×",
      pressed: state.speed === 1,
      action: { type: "set_speed", speed: 1 } as const,
    }),
    Object.freeze({
      speed: 4 as const,
      label: "4×",
      pressed: state.speed === 4,
      action: { type: "set_speed", speed: 4 } as const,
    }),
  ]);
  return Object.freeze({
    paused: state.paused,
    pausePressed: state.paused,
    pauseLabel: state.paused ? "Resume" : "Pause",
    pauseAction,
    speed: state.speed,
    speeds,
    nextDayAction,
    advanceWeekAction,
    statusLabel: state.paused ? "Paused" : `Playing ${state.speed}×`,
  });
}
