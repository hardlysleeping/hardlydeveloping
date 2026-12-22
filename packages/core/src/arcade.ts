import type { StudioOffer, StudioProject, StudioState } from "./studio.ts";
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
export type Original = {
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
// A cabinet pays once on opening day and on each weekly anniversary.
// The player sees demand in advance. Reviews and the launch crowd depend on finished quality.
export function boxOffice(seed: number, p: StudioProject, day: number) {
  const o = p.original;
  if (!o?.launchDay) return 0;
  const age = (day - o.launchDay) / 7;
  if (!Number.isInteger(age) || age < 0 || age > salesWeeks) return 0;
  const g = genres[o.genre];
  const interest = demand(seed, Math.ceil(day / 7), g.market);
  const appeal = Math.max(10, Math.round(p.qualityBps / 100) * 4 - 260);
  const boost =
    o.tournamentDay && day >= o.tournamentDay && day < o.tournamentDay + 14
      ? 75
      : 0;
  const retention = [100, 90, 73, 56, 40, 25, 13][age] + boost;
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
  const fans = Math.floor(((gross / g.price) * p.qualityBps) / 30000);
  const end = launch + 7 * salesWeeks;
  const next = launch + 7 * sales.length;
  return {
    sales,
    gross,
    fans,
    end,
    next: next <= end ? next : null,
    profit: gross - g.budget - (o.tournamentDay ? tournamentCost : 0),
    review:
      p.qualityBps >= 9600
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
