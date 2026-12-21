import { test } from "node:test";
import assert from "node:assert/strict";
import { planBuild, type Request } from "../packages/core/src/orchestration.ts";
const input: Request = {
  mode: "balanced",
  studioSize: 5,
  team: [
    { id: "a", role: "developer" },
    { id: "b", role: "designer" },
    { id: "c", role: "gameplay" },
    { id: "d", role: "qa" },
  ],
  changes: [
    { role: "developer", target: "levels.json", goal: "Three levels" },
    { role: "designer", target: "interface.css", goal: "Fix layout" },
    { role: "gameplay", target: "round.js", goal: "Time each round" },
  ],
  slotsAvailable: 5,
  callsRemaining: 5,
  outputTokensRemaining: 4500,
};
const future = { ...input, allowSpecialists: true };
test("MVP and Economy fold assigned expertise into one proposal", () => {
  for (const p of [
    planBuild(input),
    planBuild({ ...future, mode: "economy" }),
    planBuild({ ...future, studioSize: 4 }),
  ]) {
    assert.equal(p.jobs.length, 1);
    assert.equal(p.jobs[0].changes.length, 3);
    assert.equal(p.hints.length, 4);
    assert.equal(p.reservedOutput, 900);
  }
});
test("Balanced preview assigns only separate matching work", () => {
  const p = planBuild(future);
  assert.deepEqual(
    p.jobs.map((j) => j.worker),
    ["a", "b", "c"],
  );
  assert.equal(p.reservedOutput, 2700);
  assert.equal(
    planBuild({ ...future, team: future.team.slice(0, 2) }).jobs.length,
    1,
  );
  assert.equal(
    planBuild({
      ...future,
      changes: [
        input.changes[0],
        { ...input.changes[2], target: "levels.json" },
      ],
    }).jobs.length,
    1,
  );
});
test("queue and budget never create excess jobs", () => {
  assert.equal(planBuild({ ...future, callsRemaining: 0 }).jobs.length, 0);
  assert.equal(
    planBuild({ ...future, outputTokensRemaining: 899 }).state,
    "budget",
  );
  assert.equal(planBuild({ ...future, slotsAvailable: 0 }).state, "queued");
  assert.equal(
    planBuild({ ...future, outputTokensRemaining: 1800 }).jobs.length,
    1,
  );
  assert.throws(() => planBuild({ ...future, slotsAvailable: NaN }));
});
test("Maximum is bounded and larger teams never imply one call per employee", () => {
  const team = Array.from({ length: 8 }, (_, i) => ({
    id: "w" + i,
    role: "developer" as const,
  }));
  const big: Request = {
    ...future,
    mode: "maximum",
    studioSize: 1000,
    team,
    changes: team.map((w) => ({
      role: w.role,
      target: w.id + ".js",
      goal: "Build module",
    })),
    callsRemaining: 12,
    slotsAvailable: 12,
    outputTokensRemaining: 12000,
  };
  assert.equal(
    planBuild({ ...big, changes: big.changes.slice(0, 6) }).jobs.length,
    6,
  );
  assert.equal(
    planBuild({ ...big, mode: "balanced", changes: big.changes.slice(0, 4) })
      .jobs.length,
    1,
  );
  assert.equal(planBuild(big).jobs.length, 1);
  assert.throws(() => planBuild({ ...big, team: [team[0], team[0]] }));
});
