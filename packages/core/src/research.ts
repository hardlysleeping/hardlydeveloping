import type { StudioState } from "./studio.ts";

export const disciplines = [
  {
    id: "tools",
    name: "Workshop",
    benefit: "+1 work point per day at your desk",
  },
  {
    id: "craft",
    name: "Art direction",
    benefit: "+1 quality point at your desk",
  },
  {
    id: "sales",
    name: "Pitch team",
    benefit: "+6% fees on new seasonal and City contracts",
  },
] as const;
export type Discipline = (typeof disciplines)[number]["id"];
export type Research = Partial<Record<Discipline, number>>;
export const tierCosts = [1, 3, 6, 10] as const;

export function research(state: StudioState) {
  const earned = state.projects.reduce(
    (total, p) =>
      p.status === "delivered" ? total + (p.qualityBps >= 9500 ? 2 : 1) : total,
    0,
  );
  let spent = 0;
  const tracks = disciplines.map((d) => {
    const level = state.research?.[d.id] ?? 0;
    spent += tierCosts.slice(0, level).reduce<number>((n, cost) => n + cost, 0);
    return { ...d, level, cost: tierCosts[level] ?? null };
  });
  return { tracks, earned, available: earned - spent };
}
export function pitchedFee(state: StudioState, cents: number) {
  return Math.round((cents * (100 + 6 * (state.research?.sales ?? 0))) / 100);
}
