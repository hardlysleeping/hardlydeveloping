import type { StudioOffer, StudioProject, StudioState } from "./studio.ts";
import { nextRng } from "./rng.ts";
import { companyOffer, demand, puzzle, sectors } from "./city.ts";

export const genres = {
  puzzle: {
    market: puzzle,
    label: "Puzzle",
    budget: 75000,
    price: 300,
    audience: 146,
  },
  games: {
    market: sectors[1],
    label: "Action",
    budget: 125000,
    price: 500,
    audience: 183,
  },
} as const;
export type Genre = keyof typeof genres;
export type Direction = "A" | "B";
export type Original = {
  direction?: Direction;
  genre: Genre;
  returning: number;
  launchDay?: number;
  tournamentDay?: number;
};
export const tournamentCost = 25000;
export const tournamentDays = 2;
export const salesWeeks = 6;
export const validTitle = (name: unknown): name is string =>
  typeof name === "string" &&
  name === name.trim() &&
  /^[\p{L}\p{N}][\p{L}\p{N} .!?:-]{0,29}$/u.test(name);
export function arcadeOffer(
  state: StudioState,
  base: readonly StudioOffer[],
  genre: Genre,
) {
  const g = genres[genre];
  const job = companyOffer(state, base, g.market, 0, 0);
  return {
    ...job,
    briefId: "arcade." + genre + "-" + state.nextId,
    client: "Juniper Arcade",
    title: g.market.product,
    feeCents: 0,
    constraints: [
      "Self-funded game",
      "Sales depend on launch demand and quality",
      "Six weeks of royalties",
    ],
  };
}
export function validOriginal(p: Record<string, unknown>, day: number) {
  const o = p.original as Original | undefined;
  if (o === undefined) return p.path !== "original";
  if (
    !o ||
    (o.direction !== undefined && o.direction !== "A" && o.direction !== "B") ||
    typeof o.genre !== "string" ||
    !Object.hasOwn(genres, o.genre) ||
    !Number.isSafeInteger(o.returning) ||
    o.returning < 0 ||
    o.returning > 80 ||
    p.kind !== "game" ||
    p.path !== "original" ||
    p.feeCents !== 0 ||
    p.depositCents !== 0 ||
    !validTitle(p.title) ||
    p.specialist !== undefined
  )
    return false;
  if (o.launchDay === undefined)
    return p.status !== "delivered" && o.tournamentDay === undefined;
  return (
    p.status === "delivered" &&
    Number.isSafeInteger(o.launchDay) &&
    o.launchDay >= Number(p.acceptedDay) &&
    o.launchDay <= day &&
    (o.tournamentDay === undefined ||
      (Number.isSafeInteger(o.tournamentDay) &&
        o.tournamentDay >= o.launchDay + tournamentDays &&
        o.tournamentDay <= day &&
        o.tournamentDay <= o.launchDay + 7 * salesWeeks))
  );
}
// Crowd events and rival releases are a forecast of the same seeded week.
// Reading a chart never consumes simulation RNG.
const crowds = [
  {
    name: "Pier carnival",
    favorite: "A",
    tip: "Families want something everyone can play.",
  },
  {
    name: "League finals",
    favorite: "B",
    tip: "The league wants a real challenge.",
  },
  {
    name: "Ferry festival",
    favorite: "A",
    tip: "Visitors have time for one quick round.",
  },
  {
    name: "Midnight marathon",
    favorite: "B",
    tip: "Regulars are hunting for a new high score.",
  },
] as const;
const rivals = [
  ["Tiny Comet", "Meteor Mice", "Pocket Nebula", "Lunar Laundry"],
  ["Drift Labs", "Ferry Frenzy", "Neon Oars", "Drift Derby"],
  ["Jam Jar", "Jam Session", "Bee Line", "Toast Patrol"],
] as const;
export function arcadeWeek(seed: number, week: number) {
  const crowd = crowds[(seed + week) % crowds.length];
  let roll = nextRng((seed + week * 997) >>> 0);
  const chart = rivals
    .map(([studio, ...titles], i) => {
      roll = nextRng(roll);
      return {
        studio,
        title: titles[(roll >>> 16) % titles.length],
        copies: 65 + i * 28 + ((roll >>> 8) % 105),
      };
    })
    .sort((a, b) => b.copies - a.copies);
  return { ...crowd, chart };
}
export function launchForecast(
  seed: number,
  week: number,
  genre: Genre,
  direction: Direction,
  qualityBps: number,
  returning: number,
) {
  const event = arcadeWeek(seed, week);
  const g = genres[genre];
  const index = demand(seed, week, g.market);
  const appeal = Math.max(10, Math.round(qualityBps / 100) * 4 - 260);
  const reach =
    (direction === "A" ? 130 : 83) + (direction === event.favorite ? 55 : 0);
  const copies =
    Math.round((g.audience * index * appeal * reach) / 1000000) + returning;
  return {
    event,
    copies,
    index,
    gross: copies * g.price,
    beatsRival: copies > event.chart[0].copies,
  };
}

export function weeklyChart(state: StudioState, week: number) {
  const chart: {
    studio: string;
    title: string;
    copies: number;
    projectId: string;
  }[] = arcadeWeek(state.seed, week).chart.map((row) => ({
    ...row,
    projectId: "",
  }));
  const entries = state.ledger.filter(
    (row) => row.week === week && row.type === "product_sale",
  );
  for (const p of state.projects) {
    if (!p.original?.launchDay) continue;
    const entry = entries.find(
      (e) => e.sourceKey === "arcade:" + p.id + ":" + e.day,
    );
    if (entry)
      chart.push({
        studio: "Your studio",
        title: p.title,
        projectId: p.id,
        copies: entry.cents / genres[p.original.genre].price,
      });
  }
  return chart.sort((a, b) => b.copies - a.copies);
}
// A cabinet pays once on opening day and on each weekly anniversary.
// The player sees demand in advance. Reviews and the launch crowd depend on finished quality.
export function boxOffice(seed: number, p: StudioProject, day: number) {
  const o = p.original;
  if (!o?.launchDay) return 0;
  const age = (day - o.launchDay) / 7;
  if (!Number.isInteger(age) || age < 0 || age > salesWeeks) return 0;
  const g = genres[o.genre];
  const week = Math.ceil(day / 7);
  if (o.direction && age === 0)
    return launchForecast(
      seed,
      week,
      o.genre,
      o.direction,
      p.qualityBps,
      o.returning,
    ).gross;
  const interest = demand(seed, week, g.market);
  const appeal = Math.max(10, Math.round(p.qualityBps / 100) * 4 - 260);
  const boost =
    o.tournamentDay && day >= o.tournamentDay && day < o.tournamentDay + 14
      ? 75
      : 0;
  // Friendly games open strong. Challenge games reward repeat play.
  const retention =
    (o.direction === "A"
      ? [100, 92, 70, 53, 35, 23, 11]
      : o.direction === "B"
        ? [100, 94, 80, 62, 48, 34, 18]
        : [100, 90, 73, 56, 40, 25, 13])[age] + boost;
  const buyers = Math.round(
    (g.audience * interest * appeal * retention) / 1000000,
  );
  return (buyers + (age === 0 ? o.returning : 0)) * g.price;
}
export function results(state: StudioState, p: StudioProject) {
  const o = p.original!;
  const launch = o.launchDay!;
  const g = genres[o.genre];
  const sales = state.ledger.filter(
    (e) =>
      e.type === "product_sale" &&
      e.sourceKey.startsWith("arcade:" + p.id + ":"),
  );
  const gross = sales.reduce((n, e) => n + e.cents, 0);
  const event = arcadeWeek(state.seed, Math.ceil(launch / 7));
  const beatRival =
    !!o.direction && (sales[0]?.cents ?? 0) / g.price > event.chart[0].copies;
  const fans =
    Math.floor(
      ((gross / g.price) * p.qualityBps) /
        (o.direction === "B" ? 24000 : 30000),
    ) + (beatRival ? 25 : 0);
  const end = launch + 7 * salesWeeks;
  const next = launch + 7 * sales.length;
  return {
    sales,
    event,
    beatRival,
    gross,
    fans,
    end,
    next: next <= end ? next : null,
    profit: gross - g.budget - (o.tournamentDay ? tournamentCost : 0),
    review:
      o.direction && p.qualityBps >= 8800
        ? o.direction === "A"
          ? event.favorite === "A"
            ? "My little brother beat me on his first try. Rematch!"
            : "Easy to pick up. I ran out of things to master."
          : event.favorite === "B"
            ? "The whole league is chasing my score."
            : "Brutal first round. The regulars love it, though."
        : p.qualityBps >= 9600
          ? "I missed the last ferry playing this. Worth it."
          : p.qualityBps >= 9000
            ? "One more round turned into ten."
            : "Fun idea, but it feels rushed.",
    demand: demand(state.seed, Math.ceil(launch / 7), g.market),
  };
}

// A studio can pre-sell up to 80 copies. Genre fans return twice as often.
// Lock the number when funding so later sales cannot rewrite an earlier launch.
export function returningFans(state: StudioState, genre: Genre) {
  let weighted = 0;
  for (const p of state.projects) {
    if (!p.original?.launchDay) continue;
    weighted += results(state, p).fans * (p.original.genre === genre ? 2 : 1);
    if (weighted >= 800) return 80;
  }
  return Math.floor(weighted / 10);
}
