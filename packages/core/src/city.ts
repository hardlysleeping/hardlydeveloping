import { pitchedFee } from "./research.ts";
import { receptionEffects } from "./reception.ts";
import type { StudioState, StudioOffer } from "./studio.ts";

export const sectors = [
  {
    id: "social",
    name: "Chirp House",
    label: "Social",
    product: "Post Planner",
    kind: "app",
    need: "Write short posts, choose a channel and track publication.",
    task: "Channel picker and post validation",
    points: 18,
    price: 185000,
    base: 95,
    swing: 42,
    phase: 2,
    color: "#ef8270",
  },
  {
    id: "games",
    name: "Pixel Pier",
    label: "Games",
    product: "Orbit Rush",
    kind: "game",
    need: "Hit five moving targets with a fresh layout every round.",
    task: "Random movement, hit testing and replay balance",
    points: 54,
    price: 460000,
    base: 100,
    swing: 58,
    phase: 6,
    color: "#af93ed",
  },
  {
    id: "health",
    name: "Clover Clinic",
    label: "Health",
    product: "Daily Rituals",
    kind: "app",
    need: "Schedule wellness breaks by time and track today's completed habits.",
    task: "Time validation and separate daily logs",
    points: 62,
    price: 620000,
    base: 119,
    swing: 7,
    phase: 0,
    color: "#48c69a",
  },
  {
    id: "retail",
    name: "Market Row",
    label: "Retail",
    product: "Corner Goods",
    kind: "site",
    need: "Browse a stationery store and save favorites during the visit.",
    task: "Product filters and a wishlist",
    points: 26,
    price: 270000,
    base: 105,
    swing: 28,
    phase: 4,
    color: "#ffb450",
  },
  {
    id: "it",
    name: "Stack Tower",
    label: "IT apps",
    product: "Desk Queue",
    kind: "app",
    need: "Prioritize support tickets and bring urgent issues to the top.",
    task: "Priority routing, sorting and queue state",
    points: 44,
    price: 510000,
    base: 116,
    swing: 6,
    phase: 5,
    color: "#6baee9",
  },
  {
    id: "education",
    name: "Study Hall",
    label: "Learning",
    product: "Flip Notes",
    kind: "app",
    need: "Write flashcards and reveal answers while studying.",
    task: "Two-sided cards and answer reveal",
    points: 34,
    price: 350000,
    base: 102,
    swing: 23,
    phase: 1,
    color: "#f1cd58",
  },
] as const;
export type Sector = (typeof sectors)[number];
export const puzzle = {
  ...sectors[1],
  id: "puzzle",
  label: "Puzzle",
  product: "Number Trail",
  task: "Number patterns, distractors and answer checks",
  need: "Find the missing number in five sequences. A wrong guess loses one step.",
  base: 113,
  swing: 9,
  phase: 1,
  points: 32,
} as const;
export type Market = Sector | typeof puzzle;
export type Blueprint = {
  name: string;
  sector: Sector["id"];
  roof: "spire" | "garden" | "dome";
  color: "berry" | "mint" | "gold" | "sky";
  floors: 2 | 3 | 4;
};
export const lots = ["north", "south"] as const;
export function parseBlueprint(value: unknown): Blueprint {
  const b = value as Blueprint;
  if (
    !b ||
    typeof b.name !== "string" ||
    !/^[A-Za-z][A-Za-z0-9 &'-]{1,21}$/.test(b.name) ||
    !sectors.some((s) => s.id === b.sector) ||
    !b.name.trim() ||
    !["spire", "garden", "dome"].includes(b.roof) ||
    !["berry", "mint", "gold", "sky"].includes(b.color) ||
    ![2, 3, 4].includes(b.floors) ||
    Object.keys(b).length !== 5
  )
    throw Error(
      "Choose a name of 2–22 letters, spaces or digits and a valid building design.",
    );
  return {
    name: b.name,
    sector: b.sector,
    roof: b.roof,
    color: b.color,
    floors: b.floors,
  };
}
export function quote(b: Blueprint) {
  const comparable = sectors.find((s) => s.id === b.sector)!;
  const price =
    Math.round((comparable.price * (100 + 10 * b.floors)) / 10000) * 100;
  return { comparable, price, weekly: Math.round(price / 4000) * 100 };
}
export function ownership(state: StudioState, id: string) {
  return state.ledger.find(
    (e) => e.type === "operating" && e.sourceKey === buildingKey(state, id),
  );
}
export function buildingKey(state: StudioState, id: string) {
  return "company:" + state.companyId + ":building:" + id;
}
export function properties(state: StudioState) {
  return [...sectors, ...lots.map((id) => ({ id }))].flatMap(({ id }) => {
    const entry = ownership(state, id);
    if (!entry) return [];
    const sector = sectors.find(
      (s) => s.id === (entry.blueprint?.sector ?? id),
    );
    if (!sector) return [];
    return [
      {
        id,
        name: entry.blueprint?.name ?? sector.name,
        sector,
        blueprint: entry.blueprint,
        weekly: Math.round(-entry.cents / 4000) * 100,
      },
    ];
  });
}
// A simulated 12-week cycle. Different peaks and amplitudes distinguish steady markets from hits.
export function demand(seed: number, week: number, s: Market) {
  const wave = [0, 50, 87, 100, 87, 50, 0, -50, -87, -100, -87, -50];
  return (
    s.base +
    Math.round(
      (wave[((seed % 12) + week + s.phase + 120) % 12] * s.swing) / 100,
    )
  );
}
export function companyOffer(
  state: StudioState,
  base: readonly StudioOffer[],
  s: Market,
  round: number,
  days: number,
  building: string = s.id,
  floors = 0,
) {
  const template = base.find((o) => o.kind === s.kind)!;
  const reception = receptionEffects(state);
  const index = Math.max(
    1,
    demand(state.seed, state.week, s) + reception.demandBoost,
  );
  const feature = {
    id: "city." + s.id,
    title: s.task,
    requirement: s.need,
    testId: s.id,
    workPoints: s.points,
  };
  const requiredFeatures = [
    ...template.requiredFeatures.map((f) =>
      s.id === "puzzle"
        ? {
            ...f,
            requirement:
              (
                {
                  input: "Choose a number with the keyboard or pointer.",
                  score: "Show the current number of correct answers.",
                  finish: "Finish at five correct answers.",
                  restart: "Restart with a new pattern.",
                } as Record<string, string>
              )[f.testId] ?? f.requirement,
          }
        : f,
    ),
    feature,
  ];
  const work =
    template.baseWorkPoints +
    requiredFeatures.reduce((n, f) => n + f.workPoints, 0);
  return {
    ...template,
    briefId: "city." + s.id + "-" + building + "-w" + state.week + "-r" + round,
    title: s.product + " " + (round + 1),
    client:
      (ownership(state, building)?.blueprint?.name ?? s.name) +
      " · " +
      index +
      "% demand",
    audience: s.label + " customers",
    baseRequirements: [s.need],
    need: s.need,
    clientPriority: s.task,
    constraints: [
      "Local browser product",
      "Fee locked on acceptance",
      "Optional paid change after one day",
    ],
    requiredFeatures,
    optionalFeatures: [],
    tests: [...template.tests, s.id],
    days: Math.ceil(work / 10) + days,
    feeCents: pitchedFee(
      state,
      Math.round(
        (Math.round(
          ((work * 39 + Math.round(s.price / 1000)) *
            index *
            (100 + floors * 5)) /
            10000,
        ) *
          100 *
          reception.feeBps) /
          10000,
      ),
    ),
  };
}
