// Specialist roster shared by career accounting, studio offers and release reactions.
import type { StudioState } from "./studio.ts";

export const FOUNDER = Object.freeze({
  id: "stf_founder",
  name: "Avery Chen",
  role: "generalist",
});

export const specialists = [
  {
    id: "dev",
    name: "Noor Vega",
    role: "Developer",
    benefit: "+4 work per day",
    cost: 175000,
    wage: 32000,
    unlock: 1,
  },
  {
    id: "qa",
    name: "Kit Ellis",
    role: "Tester",
    benefit: "+4% quality",
    cost: 220000,
    wage: 24500,
    unlock: 3,
  },
  {
    id: "lead",
    name: "Rei Park",
    role: "Producer",
    benefit: "+1 day on new briefs",
    cost: 285000,
    wage: 27500,
    unlock: 6,
  },
] as const;
export type SpecialistId = (typeof specialists)[number]["id"];

/** Durable hire level recorded by operating ledger entries (0 = not hired). */
export function specialistLevel(
  state: Pick<StudioState, "companyId" | "ledger">,
  id: SpecialistId,
): number {
  const prefix = `company:${state.companyId}:team:${id}:`;
  return state.ledger.filter(
    (e) => e.type === "operating" && e.sourceKey.startsWith(prefix),
  ).length;
}

/** Founder plus every hired specialist, in a stable reaction order. */
export function staffRoster(state: Pick<StudioState, "companyId" | "ledger">) {
  return staffRosterAt(state, Number.POSITIVE_INFINITY);
}

/**
 * Roster as it stood at a point: hires after that day, or after that ledger
 * position when given, are excluded (so a later hire never rewrites history).
 */
export function staffRosterAt(
  state: Pick<StudioState, "companyId" | "ledger">,
  day: number,
  ledgerIndex = Number.POSITIVE_INFINITY,
) {
  const roster: Array<{
    id: string;
    name: string;
    role: string;
    specialist?: SpecialistId;
  }> = [{ ...FOUNDER }];
  for (const person of specialists) {
    const prefix = `company:${state.companyId}:team:${person.id}:`;
    const hiredByDay = state.ledger.some(
      (e, i) =>
        e.type === "operating" &&
        e.sourceKey.startsWith(prefix) &&
        e.day <= day &&
        i <= ledgerIndex,
    );
    if (hiredByDay)
      roster.push({
        id: person.id,
        name: person.name,
        role: person.role,
        specialist: person.id,
      });
  }
  return roster;
}
