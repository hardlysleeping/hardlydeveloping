import { research } from "../packages/core/src/research.ts";
import {
  arcadeOffer,
  arcadeWeek,
  launchForecast,
  weeklyChart,
  results,
  boxOffice,
  tournamentCost,
} from "../packages/core/src/arcade.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  marketOffers,
  team,
  season,
  changeRequest,
} from "../packages/core/src/career.ts";
import {
  demand,
  properties,
  quote,
  parseBlueprint,
  sectors,
  puzzle,
  companyOffer,
  type Blueprint,
} from "../packages/core/src/city.ts";
import {
  studioStep,
  newStudio,
  activeProject,
  cashCents,
  reduceStudio,
  replayStudio,
  allocationPreview,
  midbuildDecision,
  studioSnapshot,
  type StudioAction,
  type StudioOffer,
} from "../packages/core/src/studio.ts";
import {
  checkStarterFiles,
  starterForOffer,
} from "../packages/artifacts/src/starter.ts";
const catalog = studioOffers();
const blueprint: Blueprint = {
  name: "River Labs",
  color: "mint",
  sector: "games",
  roof: "spire",
  floors: 2,
};
function career() {
  let state = newStudio(42);
  const actions: StudioAction[] = [];
  function act(a: StudioAction) {
    state = studioStep(state, a, catalog);
    actions.push(a);
  }
  function reject(a: StudioAction) {
    const result = reduceStudio(state, a, catalog);
    assert.equal(result.ok, false);
    assert.equal(state, result.state);
  }
  function ship(
    offer: StudioOffer,
    amend = false,
    craft = false,
    arcadeDirection?: "A" | "B",
  ) {
    act({
      type: "accept_contract",
      briefId: offer.briefId,
      ...(offer.briefId.startsWith("arcade.")
        ? { originalTitle: offer.title }
        : {}),
      allocation: craft ? "craft" : "balanced",
    });
    const projectId = activeProject(state)!.id;
    act({ type: "advance_day" });
    if (amend) {
      const p = activeProject(state)!;
      const request = changeRequest(p)!;
      assert.ok(request);
      act({ type: "accept_change", projectId });
      reject({ type: "accept_change", projectId });
      assert.equal(activeProject(state)!.feeCents, p.feeCents + request.fee);
      assert.equal(activeProject(state)!.deadlineDay, p.deadlineDay);
    }
    while (activeProject(state)?.status === "developing")
      act({ type: "advance_day" });
    const p = activeProject(state)!;
    const files = starterForOffer(
      {
        ...offer,
        requiredFeatures: p.requiredFeatures,
        optionalFeatures: [],
      },
      arcadeDirection,
    );
    const checks = checkStarterFiles(files, p.requiredTestIds);
    assert.ok(
      checks.every((c) => c.result === "pass"),
      JSON.stringify(checks),
    );
    const versionId =
      "ver_job" +
      state.nextId +
      (arcadeDirection ? (arcadeDirection === "A" ? "-1" : "-2") : "");
    act({
      type: "attach_artifact",
      artifactId: "art_job" + state.nextId,
      ...(arcadeDirection ? { arcadeDirection } : {}),
      versionId,
      projectId,
      digest: "a".repeat(64),
      checks,
    });
    act({ type: "approve_review", projectId });
    act({ type: "deliver", projectId, versionId });
    reject({ type: "deliver", projectId, versionId });
  }
  return {
    act,
    ship,
    reject,
    actions,
    get state() {
      return state;
    },
    get offers() {
      return marketOffers(state, catalog);
    },
  };
}
test("four short jobs open renewable seasons with scoped extras, score and exact replay", () => {
  const c = career();
  c.reject({ type: "acquire", building: "social" });
  for (const o of catalog) c.ship(o);
  assert.ok(c.offers.every((o) => o.briefId.startsWith("circuit.")));
  for (let i = 0; i < 12; i++) {
    const previous = c.offers;
    c.ship(previous[i % 3], true, i >= 3 && i < 6);
    assert.notEqual(c.offers[0].briefId, previous[0].briefId);
  }
  assert.equal(season(c.state).number, 5);
  assert.ok(season(c.state).won >= 3);
  assert.equal(
    c.state.ledger.filter((e) => e.type === "adjustment").length,
    season(c.state).won,
  );
  assert.equal(
    studioSnapshot(replayStudio(42, c.actions, catalog)),
    studioSnapshot(c.state),
  );
});
test("building prices are local, unlock their sectors and survive replay with payroll", () => {
  const c = career();
  for (const o of catalog) c.ship(o);
  const cash = cashCents(c.state);
  const buy: StudioAction = { type: "acquire", building: "north", blueprint };
  c.reject({ ...buy, blueprint: { ...blueprint, price: 1 } } as StudioAction);
  c.reject({ type: "acquire", building: "missing" });
  assert.throws(() => parseBlueprint({ ...blueprint, name: "<script>" }));
  assert.throws(() => parseBlueprint({ ...blueprint, floors: 9 }));
  c.act(buy);
  c.reject(buy);
  c.reject({ type: "acquire", building: "health" });
  const cost = quote(blueprint);
  assert.equal(cashCents(c.state), cash - cost.price);
  assert.deepEqual(properties(c.state)[0].blueprint, blueprint);
  const old = c.offers.find((o) => o.briefId.startsWith("city.games-"))!;
  c.act({ type: "advance_week" });
  assert.equal(cashCents(c.state), cash - cost.price - 7500 - cost.weekly);
  c.reject({ type: "accept_contract", briefId: old.briefId });
  c.ship(
    c.offers.find((o) => o.briefId.startsWith("city.puzzle-"))!,
    true,
  );
  const hire: StudioAction = { type: "recruit", specialist: "dev", level: 1 };
  c.act(hire);
  c.reject(hire);
  assert.equal(team(c.state).work, 4);
  const o = c.offers[0];
  c.act({ type: "accept_contract", briefId: o.briefId });
  const p = activeProject(c.state)!;
  assert.equal(allocationPreview(c.state, p.id).workPointsPerDay, 14);
  c.act({ type: "advance_day" });
  assert.equal(activeProject(c.state)!.work.spent, 14);
  c.act({ type: "advance_week" });
  assert.equal(activeProject(c.state)!.feeCents, o.feeCents);
  assert.equal(
    c.state.ledger.filter((e) => e.type === "wage").at(-1)?.cents,
    -team(c.state).payroll,
  );
  assert.deepEqual(replayStudio(42, c.actions, catalog), c.state);
});
test("evergreen demand stays strong, arcade swings, and scoped products differ in cost and time", () => {
  const state = newStudio(42);
  const values = (s: Parameters<typeof demand>[2]) =>
    Array.from({ length: 12 }, (_, i) => demand(42, i + 1, s));
  const games = values(sectors[1]);
  assert.ok(Math.min(...games) < 60 && Math.max(...games) > 150);
  assert.ok(Math.min(...values(puzzle)) > 100);
  assert.ok(Math.min(...values(sectors[2])) > 110);
  const jobs = [...sectors, puzzle].map((s) =>
    companyOffer(state, catalog, s, 0, 0),
  );
  assert.ok(jobs[2].days > jobs[0].days && jobs[1].days > jobs.at(-1)!.days);
  for (const job of jobs)
    for (const direction of ["A", "B"] as const) {
      const files = starterForOffer(job, direction);
      assert.ok(
        checkStarterFiles(files, job.tests).every((c) => c.result === "pass"),
        job.title,
      );
    }
});

test("a running studio stops on a new request and rejects a forged property quote", () => {
  const c = career();
  for (const o of catalog) c.ship(o);
  c.reject({ type: "acquire", building: "games", price: 0 } as StudioAction);
  c.act({ type: "acquire", building: "social" });
  c.reject({ type: "acquire", building: "social" });
  c.act({ type: "accept_contract", briefId: c.offers[0].briefId });
  c.act({ type: "set_paused", paused: false });
  c.act({ type: "advance_day" });
  assert.equal(c.state.paused, true);
  c.act({ type: "set_paused", paused: false });
  c.act({ type: "advance_day" });
  assert.equal(c.state.paused, false);
});

test("delegated and founder builds progress independently, then hand off in shipment order", () => {
  const c = career();
  for (const job of catalog) c.ship(job);
  c.act({ type: "acquire", building: "social" });
  const offer = c.offers.find((o) => o.briefId.startsWith("city.social-"))!;
  const delegate: StudioAction = {
    type: "accept_contract",
    briefId: offer.briefId,
    specialist: "dev",
  };
  c.reject(delegate);
  c.act({ type: "recruit", specialist: "dev", level: 1 });
  c.reject({ ...delegate, briefId: c.offers[0].briefId });
  c.act(delegate);
  c.reject(delegate);
  const office = c.state.projects.at(-1)!;
  assert.equal(office.midbuild?.option, null);
  assert.deepEqual(
    midbuildDecision(c.state, office.id)?.options.map((option) => option.id),
    ["polish", "trim"],
  );
  assert.equal(activeProject(c.state), null);
  assert.equal(team(c.state).work, 0);
  assert.equal(team(c.state).payroll, 32000);
  assert.ok(!c.offers.some((o) => o.briefId.startsWith("city.social-")));
  const handoff: StudioAction = { type: "take_review", projectId: office.id };
  c.reject(handoff);
  c.act({ type: "accept_contract", briefId: c.offers[0].briefId });
  const founder = activeProject(c.state)!;
  c.act({ type: "advance_day" });
  assert.equal(activeProject(c.state)!.work.spent, 10);
  assert.equal(
    c.state.projects.find((p) => p.id === office.id)!.work.spent,
    14,
  );
  c.act({ type: "advance_week" });
  c.reject(handoff);
  c.reject({ type: "cancel_contract", projectId: office.id });
  c.act({ type: "cancel_contract", projectId: founder.id });
  c.act(handoff);
  c.reject(handoff);
  assert.equal(activeProject(c.state)!.id, office.id);
  assert.equal(activeProject(c.state)!.status, "review");
  assert.ok(activeProject(c.state)!.deadlineDay >= c.state.day);
  assert.equal(team(c.state).work, 4);
  assert.deepEqual(replayStudio(42, c.actions, catalog), c.state);
});
test("a caught bug raises forecast and final quality once per day, capped at three", () => {
  const c = career();
  c.act({ type: "accept_contract", briefId: catalog[0].briefId });
  const projectId = activeProject(c.state)!.id;
  const fix: StudioAction = { type: "squash_bug", day: c.state.day, projectId };
  c.reject({ ...fix, day: 3 });
  c.act(fix);
  c.reject(fix);
  assert.equal(allocationPreview(c.state, projectId).projectedQualityBps, 9200);
  c.act({ type: "advance_day" });
  c.reject(fix);
  c.act({ ...fix, day: c.state.day });
  c.act({ type: "advance_day" });
  assert.equal(activeProject(c.state)!.qualityBps, 9400);
  assert.equal(
    allocationPreview(c.state, projectId).projectedSettlementCents,
    71400,
  );
  c.reject({ ...fix, day: c.state.day });
  assert.deepEqual(replayStudio(42, c.actions, catalog), c.state);
});

test("long builds stop awarding boosts after three distinct days", () => {
  const c = career();
  for (const job of catalog) c.ship(job);
  const job = c.offers.reduce((a, b) =>
    a.baseWorkPoints > b.baseWorkPoints ? a : b,
  );
  c.act({ type: "accept_contract", briefId: job.briefId });
  const projectId = activeProject(c.state)!.id;
  for (let i = 0; i < 3; i++) {
    c.act({ type: "squash_bug", day: c.state.day, projectId });
    c.act({ type: "advance_day" });
  }
  assert.equal(activeProject(c.state)!.status, "developing");
  assert.equal(allocationPreview(c.state, projectId).projectedQualityBps, 9600);
  c.reject({ type: "squash_bug", day: c.state.day, projectId });
  assert.deepEqual(replayStudio(42, c.actions, catalog), c.state);
});

test("owned arcade releases pay on opening and six anniversaries, once each", () => {
  const c = career();
  const fund: StudioAction = {
    type: "accept_contract",
    briefId: arcadeOffer(c.state, catalog, "games").briefId,
    originalTitle: "Catch Me",
  };
  c.reject(fund);
  for (const job of catalog) c.ship(job);
  c.reject(fund);
  const offer = arcadeOffer(c.state, catalog, "games");
  c.reject({ ...fund, briefId: offer.briefId, originalTitle: "<script>" });
  c.reject({ ...fund, briefId: offer.briefId, originalTitle: "" });
  c.reject({ ...fund, briefId: offer.briefId, specialist: "qa" });
  c.reject({ ...fund, briefId: catalog[0].briefId });
  const before = c.state.ledger.length;
  c.ship({ ...offer, title: "Pier Chase" });
  const p = c.state.projects.at(-1)!;
  assert.equal(p.path, "original");
  assert.equal(p.feeCents, 0);
  const entries = c.state.ledger.slice(before);
  assert.equal(entries[0].cents, -125000);
  assert.ok(!entries.some((e) => ["deposit", "settlement"].includes(e.type)));
  const opening = results(c.state, p);
  assert.equal(opening.sales.length, 1);
  assert.ok(opening.fans > 0);
  assert.equal(opening.next, c.state.day + 7);
  const event: StudioAction = { type: "host_tournament", projectId: p.id };
  c.act({ type: "accept_contract", briefId: c.offers[0].briefId });
  c.reject(event);
  c.act({ type: "cancel_contract", projectId: activeProject(c.state)!.id });
  c.act(event);
  c.reject(event);
  const current = c.state.projects.find((j) => j.id === p.id)!;
  assert.equal(c.state.day, p.original!.launchDay! + 2);
  assert.equal(
    results(c.state, current).profit,
    opening.profit - tournamentCost,
  );
  for (let i = 0; i < 8; i++) c.act({ type: "advance_week" });
  const final = results(c.state, current);
  assert.equal(final.sales.length, 7);
  assert.equal(final.next, null);
  assert.ok(
    final.sales[1].cents > boxOffice(c.state.seed, p, final.sales[1].day),
  );
  assert.equal(
    final.sales[3].cents,
    boxOffice(c.state.seed, p, final.sales[3].day),
  );
  assert.equal(season(c.state).total, 0);
  assert.deepEqual(replayStudio(42, c.actions, catalog), c.state);
});
test("a cancelled original forfeits its budget and never generates royalties", () => {
  const c = career();
  for (const job of catalog) c.ship(job);
  const offer = arcadeOffer(c.state, catalog, "puzzle");
  const action: StudioAction = {
    type: "accept_contract",
    briefId: offer.briefId,
    originalTitle: "Logic Pond",
  };
  const poor = { ...c.state, openingCents: 0, ledger: [] };
  assert.equal(reduceStudio(poor, action, catalog).ok, false);
  c.act(action);
  c.act({ type: "cancel_contract", projectId: activeProject(c.state)!.id });
  c.reject(action);
  c.act({ type: "advance_week" });
  assert.equal(
    c.state.ledger.filter(
      (e) => e.type === "product_sale" || e.type === "refund",
    ).length,
    0,
  );
  assert.equal(
    c.state.ledger.find((e) => e.sourceKey.startsWith("fund:"))!.cents,
    -75000,
  );
});

test("past fans carry over to a new launch while earlier sales remain unchanged", () => {
  const c = career();
  for (const job of catalog) c.ship(job);
  c.ship(arcadeOffer(c.state, catalog, "puzzle"));
  const first = c.state.projects.at(-1)!;
  const initial = results(c.state, first);
  const base = boxOffice(c.state.seed, first, first.original!.launchDay!);
  assert.equal(first.original!.returning, 0);
  c.ship(arcadeOffer(c.state, catalog, "games"));
  const second = c.state.projects.at(-1)!;
  assert.equal(second.original!.returning, Math.floor(initial.fans / 10));
  assert.ok(second.original!.returning > 0);
  assert.equal(results(c.state, first).sales[0].cents, base);
  assert.deepEqual(replayStudio(42, c.actions, catalog), c.state);
});

test("shipping earns permanent research choices, premium work earns an extra point", () => {
  const c = career();
  const buy: StudioAction = { type: "research", discipline: "tools", level: 1 };
  c.reject(buy);
  c.ship(catalog[0]);
  assert.equal(research(c.state).available, 1);
  c.reject({ ...buy, level: 2 });
  c.act(buy);
  c.reject(buy);
  assert.equal(team(c.state).work, 1);
  assert.equal(research(c.state).available, 0);
  c.ship(catalog[1], false, true);
  assert.equal(research(c.state).available, 2);
  c.act({ ...buy, discipline: "craft" });
  assert.equal(team(c.state).quality, 100);
  for (const job of catalog.slice(2)) c.ship(job);
  const fees = c.offers.map((o) => o.feeCents);
  const city = companyOffer(c.state, catalog, puzzle, 0, 0);
  c.act({ ...buy, discipline: "sales" });
  assert.deepEqual(
    c.offers.map((o) => o.feeCents),
    fees.map((fee) => Math.round((fee * 106) / 100)),
  );
  assert.equal(
    companyOffer(c.state, catalog, puzzle, 0, 0).feeCents,
    Math.round((city.feeCents * 106) / 100),
  );
  assert.deepEqual(replayStudio(42, c.actions, catalog), c.state);
});
test("arcade direction trades opening reach against loyalty and the weekly chart tracks actual sales", () => {
  for (const direction of ["A", "B"] as const) {
    const c = career();
    for (const job of catalog) c.ship(job);
    c.ship(arcadeOffer(c.state, catalog, "puzzle"), false, false, direction);
    const p = c.state.projects.at(-1)!;
    assert.equal(p.original?.direction, direction);
    const launch = launchForecast(
      42,
      c.state.week,
      "puzzle",
      direction,
      p.qualityBps,
      0,
    );
    const opened = results(c.state, p);
    assert.equal(opened.gross, launch.gross);
    assert.equal(opened.beatRival, launch.beatsRival);
    assert.equal(
      opened.fans,
      Math.floor(
        (launch.copies * p.qualityBps) / (direction === "B" ? 24000 : 30000),
      ) + (launch.beatsRival ? 25 : 0),
    );
    const chart = weeklyChart(c.state, c.state.week);
    assert.equal(chart.length, 4);
    assert.equal(
      chart.find((row) => row.projectId === p.id)?.copies,
      launch.copies,
    );
    assert.deepEqual(
      chart.map((row) => row.copies),
      chart.map((row) => row.copies).sort((a, b) => b - a),
    );
    c.act({ type: "advance_week" });
    assert.equal(
      weeklyChart(c.state, c.state.week).find((row) => row.projectId === p.id)
        ?.copies,
      results(c.state, p).sales[1].cents / 300,
    );
    assert.deepEqual(replayStudio(42, c.actions, catalog), c.state);
  }
  const week = [1, 2].find((n) => arcadeWeek(42, n).favorite === "A")!;
  assert.ok(
    launchForecast(42, week, "games", "A", 9000, 0).gross >
      launchForecast(42, week, "games", "B", 9000, 0).gross,
  );
  assert.ok(
    launchForecast(42, week + 1, "games", "B", 9000, 0).gross >
      launchForecast(42, week + 1, "games", "A", 9000, 0).gross,
  );
});
