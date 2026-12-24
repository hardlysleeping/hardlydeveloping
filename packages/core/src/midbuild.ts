/**
 * One mid-build client trade-off per accepted client project.
 *
 * The choice is recorded on the project and changes later delivery (fee and
 * remaining work) and reception (a score swing). Leaving it unanswered when
 * the build finishes has an explicit, stated reception penalty. Pure and
 * deterministic: no clocks, DOM, randomness or network.
 */
import type { StudioProject } from "./studio.ts";

export const MIDBUILD_OPTION_IDS = ["polish", "trim"] as const;
export type MidbuildOptionId = (typeof MIDBUILD_OPTION_IDS)[number];

/** Extra work points, fee bonus and one-day handover extension for polish. */
export const MIDBUILD_POLISH_WORK_POINTS = 8;
export const MIDBUILD_POLISH_EXTRA_DAYS = 1;
export const MIDBUILD_FEE_BONUS_BPS = 1000;
/** Reception score swing for a chosen option; penalty for no answer. */
export const MIDBUILD_RECEPTION_SWING = 6;
export const MIDBUILD_UNDECIDED_PENALTY = 5;

export type MidbuildRecord = Readonly<{
  offeredDay: number;
  option: MidbuildOptionId | null;
  decidedDay: number | null;
}>;

export const MIDBUILD_OPTION_LABELS: Record<MidbuildOptionId, string> = {
  polish: "Add a signature polish pass",
  trim: "Trim scope to ship sooner",
};

export function isMidbuildOptionId(value: unknown): value is MidbuildOptionId {
  return (
    typeof value === "string" &&
    MIDBUILD_OPTION_IDS.includes(value as MidbuildOptionId)
  );
}

export function midbuildRecord(day: number): MidbuildRecord {
  return Object.freeze({ offeredDay: day, option: null, decidedDay: null });
}

/** Exact integer fee bonus for the polish pass. */
export function midbuildFeeBonusCents(feeCents: number): number {
  return Math.floor((feeCents * MIDBUILD_FEE_BONUS_BPS) / 10000);
}

/**
 * Work points trimmed to finish one day sooner. At the last day there is no
 * earlier day to save, so nothing is trimmed (and the preview shows that).
 */
export function midbuildTrimPoints(
  remainingWorkPoints: number,
  workPointsPerDay: number,
): number {
  if (remainingWorkPoints <= 0 || workPointsPerDay <= 0) return 0;
  const days = Math.ceil(remainingWorkPoints / workPointsPerDay);
  if (days <= 1) return 0;
  const target = (days - 1) * workPointsPerDay;
  return Math.max(0, remainingWorkPoints - target);
}

/** Reception score modifier for a decision recorded on the project. */
export function midbuildReceptionModifier(project: StudioProject): number {
  const record = project.midbuild;
  if (!record) return 0;
  if (record.option === "polish") return MIDBUILD_RECEPTION_SWING;
  if (record.option === "trim") return -MIDBUILD_RECEPTION_SWING;
  return -MIDBUILD_UNDECIDED_PENALTY;
}

/** Apply a chosen option to a developing project and record it in state. */
export function applyMidbuildChoice(
  project: StudioProject,
  option: MidbuildOptionId,
  day: number,
  workPointsPerDay: number,
): StudioProject {
  const record = project.midbuild;
  if (!record || record.option !== null || project.status !== "developing")
    return project;
  if (option === "polish") {
    const bonus = midbuildFeeBonusCents(project.feeCents);
    const points = MIDBUILD_POLISH_WORK_POINTS;
    return {
      ...project,
      feeCents: project.feeCents + bonus,
      deadlineDay: project.deadlineDay + MIDBUILD_POLISH_EXTRA_DAYS,
      workPoints: project.workPoints + points,
      remainingWorkPoints: project.remainingWorkPoints + points,
      work: { ...project.work, gross: project.work.gross + points },
      midbuild: { ...record, option, decidedDay: day },
    };
  }
  const points = midbuildTrimPoints(
    project.remainingWorkPoints,
    workPointsPerDay,
  );
  return {
    ...project,
    workPoints: project.workPoints - points,
    remainingWorkPoints: project.remainingWorkPoints - points,
    work: {
      ...project.work,
      gross: Math.max(0, project.work.gross - points),
    },
    midbuild: { ...record, option, decidedDay: day },
  };
}
