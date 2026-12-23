import type { Scene } from "./scene.ts";

/** Integer cents to a stable display string; renderers share this formatter. */
export function formatCash(cents: number): string {
  if (!Number.isSafeInteger(cents))
    throw Error("Cash must be a whole number of cents");
  const whole = Math.abs(cents) / 100;
  return (
    (cents < 0 ? "-$" : "$") +
    whole.toLocaleString("en-US", {
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })
  );
}

export function formatDayLine(scene: Scene): string {
  return `Day ${scene.day} · ${scene.room}`;
}

export function formatStaffLine(scene: Scene): string {
  if (!scene.visibleStaff.length) return "Nobody on the floor";
  const count = scene.visibleStaff.length;
  const names = scene.visibleStaff.map((person) => person.name).join(", ");
  return `${count} on floor · ${names}`;
}

export function formatAllocationLine(scene: Scene): string {
  const allocation = scene.allocation;
  if (!allocation) return "No active allocation";
  return `${allocation.label} · ${allocation.workPointsPerDay} pts/day · quality ${allocation.qualityPercent}% · deadline risk ${allocation.deadlineRiskLabel}`;
}

export type ReadoutParts = Readonly<{
  dayLine: string;
  cash: string;
  staffLine: string;
  activity: string;
  ambient: string;
  allocation: string;
}>;

/** The canonical readout every renderer displays, so palettes cannot drift. */
export function readoutParts(scene: Scene): ReadoutParts {
  return Object.freeze({
    dayLine: formatDayLine(scene),
    cash: formatCash(scene.cashCents),
    staffLine: formatStaffLine(scene),
    activity: scene.activityLabel,
    ambient: scene.ambient,
    allocation: formatAllocationLine(scene),
  });
}
