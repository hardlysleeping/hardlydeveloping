import { pitchedFee } from "./research.ts";
import type {
  StudioOffer,
  StudioState,
  StudioProject,
  StudioFeature,
} from "./studio.ts";
import { properties, companyOffer, demand, sectors, puzzle } from "./city.ts";
import { nextRng } from "./rng.ts";

// The durable record of each hire and promotion is its unique operating entry.
// Old saves contain no such entries and retain their original production rates.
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
// Assignments use the accepted city brief as their durable office identity.
export function officeId(briefId: string) {
  return briefId.startsWith("city.") ? briefId.split("-")[1] : undefined;
}
export function branchJobs(state: StudioState) {
  return state.projects.filter(
    (p) => p.specialist !== undefined && p.contractStatus === "active",
  );
}
export function branchProfile(id: SpecialistId, level: number) {
  return {
    workPointsPerDay: id === "dev" ? 12 + level * 2 : 10,
    qualityBps: id === "qa" ? Math.min(10000, 9000 + level * 500) : 9000,
    extraDays: id === "lead" ? level : 0,
  };
}
export function team(state: StudioState) {
  const jobs = branchJobs(state);
  const delivered = state.projects.filter(
    (p) => p.status === "delivered",
  ).length;
  const roster = specialists.map((person) => {
    const prefix = `company:${state.companyId}:team:${person.id}:`;
    const level = state.ledger.filter(
      (e) => e.type === "operating" && e.sourceKey.startsWith(prefix),
    ).length;
    const max = person.id === "dev" ? 4 : 2;
    const nextAt = person.unlock + level * 6;
    return {
      ...person,
      assignment: jobs.find((p) => p.specialist === person.id),
      level,
      max,
      nextAt,
      available: delivered >= nextAt && level < max,
      price: person.cost * (level + 1),
      sourceKey: prefix + (level + 1),
    };
  });
  const [dev, qa, lead] = roster;
  return {
    roster,
    delivered,
    work: (dev.assignment ? 0 : dev.level * 4) + (state.research?.tools ?? 0),
    quality:
      (qa.assignment ? 0 : qa.level * 400) + (state.research?.craft ?? 0) * 100,
    days: lead.assignment ? 0 : lead.level,
    payroll: roster.reduce((n, item) => n + item.level * item.wage, 0),
  };
}

export const seasonLength = 3;
const objectives = [
  { title: "Full service", detail: "Ship a site, an app and a game.", goal: 3 },
  {
    title: "Gold standard",
    detail: "Ship two projects at 96% quality or higher.",
    goal: 2,
  },
  {
    title: "Going further",
    detail: "Complete two client change requests.",
    goal: 2,
  },
  {
    title: "Ahead of schedule",
    detail: "Ship two projects before their deadlines.",
    goal: 2,
  },
] as const;

export function seasonal(id: string) {
  return id.startsWith("circuit.") || id.startsWith("city.");
}
export function season(state: StudioState, previous = false) {
  const delivered = state.projects.filter(
    (p) => p.status === "delivered" && seasonal(p.briefId),
  );
  const index = Math.max(
    0,
    Math.floor(delivered.length / seasonLength) - (previous ? 1 : 0),
  );
  const jobs = delivered.slice(
    index * seasonLength,
    (index + 1) * seasonLength,
  );
  const mode = index % objectives.length;
  const objective = objectives[mode];
  const progress =
    mode === 0
      ? new Set(jobs.map((j) => j.kind)).size
      : jobs.filter((j) => {
          if (mode === 1) return j.qualityBps >= 9600;
          if (mode === 2) return j.briefRevision > 1;
          const payment = state.ledger.find(
            (e) =>
              e.sourceKey ===
              `company:${state.companyId}:contract:${j.contractId}:settlement`,
          );
          return payment && payment.day < j.deadlineDay;
        }).length;
  const won = state.ledger.filter(
    (e) =>
      e.type === "adjustment" &&
      e.sourceKey.startsWith(`company:${state.companyId}:season:`),
  ).length;
  const rank = Math.min(4, Math.floor((delivered.length + won * 3) / 6));
  return {
    number: index + 1,
    jobs,
    objective,
    progress,
    won,
    rank,
    rankName: ["Local", "Rising", "Established", "Regional", "Headliner"][rank],
    total: delivered.length,
    bonus: 90000 + Math.min(index, 15) * 15000,
    achieved: jobs.length === seasonLength && progress >= objective.goal,
  };
}

const names = [
  "Juniper",
  "North Pier",
  "Meadow",
  "Night Owl",
  "Cobalt",
  "Willow",
  "Sunrise",
  "Atlas",
  "Lantern",
  "Copper",
  "Orchard",
  "Ember",
];
const tails = {
  site: ["Kitchen", "Corner", "Café", "Diner"],
  app: ["Shift", "Crew", "Rounds", "Checklist"],
  game: ["Pulse", "Dash", "Signal", "Sprint"],
};
const clients = [
  "Mina",
  "Sol",
  "Jess",
  "Arun",
  "Tess",
  "Jules",
  "Imani",
  "Luca",
];
const pitches = [
  ["Launch rush", "The doors open soon. Speed matters most."],
  ["Flagship", "Give us a polished launch worth showing off."],
  ["Neighborhood", "A small job with a flexible delivery date."],
  ["Expansion", "We need a bigger build for our second location."],
];
export function marketOpen(state: StudioState, base: readonly StudioOffer[]) {
  const delivered = new Set(
    state.projects
      .filter((p) => p.status === "delivered")
      .map((p) => p.briefId),
  );
  return base.length > 0 && base.every((o) => delivered.has(o.briefId));
}
export function marketOffers(
  state: StudioState,
  base: readonly StudioOffer[],
): readonly StudioOffer[] {
  if (!marketOpen(state, base)) return base;
  const current = season(state);
  const round = current.total;
  const roll = nextRng((state.seed + round * 7919) >>> 0);
  const growth = Math.min(current.number - 1, 15);
  const extra = team(state).days;
  const offers = base.map((offer, i) => {
    const type = (i + round + state.seed) % pitches.length;
    const [pitch, reason] = pitches[type];
    const n = (roll >>> 8) + i * 37;
    const prefix = names[n % names.length];
    const tail = offer.briefId.includes("bakery")
      ? "Bakery"
      : tails[offer.kind][(n >>> 5) % 4];
    const work =
      offer.baseWorkPoints + [22, 34, 16, 44][type] + growth * 4 + (n % 5);
    const total =
      work + offer.requiredFeatures.reduce((a, f) => a + f.workPoints, 0);
    const days = Math.ceil(total / [18, 10, 8, 14][type]) + extra;
    const client = clients[(n >>> 3) % clients.length];
    const sector = sectors.find((s) =>
      offer.kind === "app" ? s.id === "it" : s.kind === offer.kind,
    )!;
    const index = demand(state.seed, state.week, sector);
    const feeCents =
      offer.feeCents +
      [102500, 117500, 47500, 165000][type] +
      growth * 14500 +
      current.rank * 17500 +
      (n % 9) * 2500;
    return {
      ...offer,
      briefId: `circuit.r${round}-w${state.week}-${i}-${offer.briefId.split(".").at(-1)}`,
      title: prefix + " " + tail,
      client: `${client} · ${pitch} · ${index}% demand`,
      clientPriority: reason + " " + offer.clientPriority,
      days,
      baseWorkPoints: work,
      feeCents: pitchedFee(state, Math.round((feeCents * index) / 100)),
      optionalFeatures: [],
      constraints: [
        ...offer.constraints,
        "A paid change request arrives after your first workday.",
      ],
    };
  });
  return [
    ...offers,
    ...properties(state)
      .filter(
        (p) =>
          !state.projects.some(
            (job) =>
              job.contractStatus === "active" && officeId(job.briefId) === p.id,
          ),
      )
      .flatMap((p) =>
        (p.sector.id === "games" ? [p.sector, puzzle] : [p.sector]).map((s) =>
          companyOffer(state, base, s, round, extra, p.id, p.blueprint?.floors),
        ),
      ),
  ];
}

const changes = {
  site: [
    "basket",
    "Pickup estimate",
    "Let visitors total a selection without placing an order.",
  ],
  app: ["undo", "Undo removal", "Restore the last removed item."],
  game: ["record", "Personal best", "Track the fastest win across rounds."],
} as const;
export function changeRequest(project: StudioProject) {
  if (
    !seasonal(project.briefId) ||
    project.status !== "developing" ||
    project.work.spent === 0 ||
    project.briefRevision !== 1
  )
    return null;
  const [testId, title, requirement] = changes[project.kind];
  const workPoints = 12 + (project.feeCents % 5_000 === 0 ? 4 : 0);
  const feature: StudioFeature = {
    id: "circuit." + testId,
    title,
    requirement,
    testId,
    workPoints,
  };
  return { feature, fee: Math.floor(project.feeCents / 5) };
}
