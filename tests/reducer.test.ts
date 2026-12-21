import test from "node:test";
import assert from "node:assert/strict";
import { base } from "../extensions/base/index.ts";
import { market } from "../extensions/weekend-market/index.ts";
import {
  advanceDay,
  initial,
  newGame,
  nextRandom,
  reduce,
  register,
  replay,
  snapshot,
  step,
  type Action,
  type State,
} from "../packages/core/src/game.ts";
import {
  nextRng,
  normalizeRngState,
  normalizeSeed,
} from "../packages/core/src/rng.ts";

const catalog = register(base, market);

test("newGame stores seed and RNG state with validated seeds", () => {
  const state = newGame(42);
  assert.deepEqual(state, {
    day: 1,
    cents: 250000,
    seed: 42,
    rngState: 42,
    completed: [],
    active: null,
  });
  assert.deepEqual(initial(42), state);
  assert.equal(initial().seed, 42);
  assert.equal(newGame(0).seed, 0);
  assert.equal(newGame(0xffffffff).rngState, 0xffffffff);
  assert.equal(normalizeSeed(0xffffffff), 0xffffffff);
  assert.throws(() => newGame(-1), /Seed must be an integer/);
  assert.throws(() => newGame(1.5), /Seed must be an integer/);
  assert.throws(() => newGame(0x100000000), /Seed must be an integer/);
  assert.throws(() => normalizeRngState(-1), /RNG state must be an integer/);

  const before = newGame(42);
  assert.equal(nextRng(42), 1083814273);
  assert.equal(nextRng(42), nextRng(42));
  assert.equal(normalizeRngState(nextRng(0xffffffff)), nextRng(0xffffffff));
  const drawn = nextRandom(before);
  assert.equal(before.rngState, 42, "drawing does not mutate the input state");
  assert.equal(drawn.state.rngState, nextRng(42));
  assert.equal(drawn.value, nextRng(42) / 0x100000000);
  assert.equal(drawn.state.seed, 42);
  assert.equal(drawn.state.day, 1);
});

test("same seed and action sequence yields byte-equivalent snapshots", () => {
  const actions: Action[] = [
    { type: "pick", id: "base.cafe" },
    { type: "day" },
    { type: "day" },
    { type: "deliver", id: "base.cafe", version: "starter-1" },
    { type: "pick", id: "weekend.bakery" },
    { type: "day" },
    { type: "day" },
    { type: "deliver", id: "weekend.bakery", version: "starter-1" },
  ];
  const first = replay(42, actions, catalog);
  const second = replay(42, actions, catalog);
  assert.deepEqual(first, second);
  assert.equal(snapshot(first), snapshot(second));
  assert.deepEqual(
    Buffer.from(snapshot(first), "utf8"),
    Buffer.from(snapshot(second), "utf8"),
  );
  assert.equal(first.day, 5);
  assert.equal(first.cents, 250000 + 85000 + 75000);
  assert.equal(first.seed, 42);
  assert.deepEqual(first.completed, ["base.cafe", "weekend.bakery"]);
  assert.deepEqual(first.active, null);

  let expectedRng = 42;
  for (let i = 0; i < actions.length; i++) expectedRng = nextRng(expectedRng);
  assert.equal(first.rngState, expectedRng);

  const manually = actions.reduce(
    (state, action) => step(state, action, catalog),
    newGame(42),
  );
  assert.equal(snapshot(manually), snapshot(first));

  const otherSeed = replay(43, actions, catalog);
  assert.notEqual(snapshot(otherSeed), snapshot(first));
  assert.notEqual(snapshot(newGame(42)), snapshot(first));
  assert.equal(
    snapshot(first),
    '{"day":5,"cents":410000,"seed":42,"rngState":' +
      first.rngState +
      ',"completed":["base.cafe","weekend.bakery"],"active":null}',
  );
});

test("invalid actions leave state unchanged and consume no RNG", () => {
  let state = newGame(7);
  state = step(state, { type: "pick", id: "base.tasks" }, catalog);
  const before = snapshot(state);
  const rngBefore = state.rngState;

  const invalid: Array<[unknown, string, RegExp]> = [
    [
      { type: "pick", id: "missing.brief" },
      "unavailable_project",
      /Unavailable project/,
    ],
    [
      { type: "pick", id: "base.tasks" },
      "unavailable_project",
      /Unavailable project/,
    ],
    [
      { type: "deliver", id: "base.tasks", version: "v1" },
      "no_completed_work",
      /No completed work/,
    ],
    [
      { type: "deliver", id: "base.cafe", version: "v1" },
      "no_completed_work",
      /No completed work/,
    ],
    [{ type: "pick" }, "malformed_action", /pick requires id/],
    [{ type: "day", extra: true }, "malformed_action", /day takes no fields/],
    [{ type: "explode" }, "malformed_action", /Unknown action/],
    [null, "malformed_action", /action must be an object/],
  ];

  for (const [action, code, message] of invalid) {
    const result = reduce(state, action as Action, catalog);
    assert.equal(result.ok, false, `expected ${String(code)} rejection`);
    if (!result.ok) {
      assert.equal(result.error.code, code);
      assert.match(result.error.message, message);
      assert.equal(result.state, state, "reducer returns the original state");
    }
    assert.equal(snapshot(state), before);
    assert.equal(state.rngState, rngBefore);
    assert.throws(() => step(state, action as Action, catalog), message);
    assert.equal(snapshot(state), before);
    assert.equal(state.rngState, rngBefore);
  }

  // Complete the project, then check duplicate delivery, blank version and
  // picking completed work all fail without changing the state.
  const ready = actionsReady(state);
  const readyBefore = snapshot(ready);
  const readyRng = ready.rngState;
  const rejected: Array<[unknown, string, RegExp]> = [
    [
      { type: "deliver", id: "base.tasks", version: "  " },
      "version_required",
      /version is required/i,
    ],
    [
      { type: "deliver", id: "base.tasks", version: 7 },
      "malformed_action",
      /deliver version/,
    ],
    [
      { type: "pick", id: "base.tasks", extra: 1 },
      "malformed_action",
      /pick takes only id/,
    ],
    [{ type: "pick", id: "" }, "malformed_action", /pick requires id/],
  ];
  for (const [action, code, message] of rejected) {
    const result = reduce(ready, action as Action, catalog);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error.code, code);
      assert.match(result.error.message, message);
    }
    assert.equal(snapshot(ready), readyBefore);
    assert.equal(ready.rngState, readyRng);
  }
  const missing = reduce(
    ready,
    { type: "deliver", id: "base.tasks", version: "v1" },
    new Map(),
  );
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.code, "missing_content_pack");
  assert.equal(snapshot(ready), readyBefore);

  const delivered = step(
    ready,
    { type: "deliver", id: "base.tasks", version: "v1" },
    catalog,
  );
  const deliveredBefore = snapshot(delivered);
  const deliveredRng = delivered.rngState;
  const completedPick = reduce(
    delivered,
    { type: "pick", id: "base.tasks" },
    catalog,
  );
  assert.equal(completedPick.ok, false);
  if (!completedPick.ok)
    assert.equal(completedPick.error.code, "unavailable_project");
  const duplicate = reduce(
    delivered,
    { type: "deliver", id: "base.tasks", version: "v1" },
    catalog,
  );
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.error.code, "no_completed_work");
  assert.equal(snapshot(delivered), deliveredBefore);
  assert.equal(delivered.rngState, deliveredRng);
});

test("advanceDay is pure, parity with the day action, and matching RNG step", () => {
  const picked = step(newGame(9), { type: "pick", id: "base.tasks" }, catalog);
  const pickedBefore = snapshot(picked);
  const direct = advanceDay(picked);
  assert.equal(
    snapshot(picked),
    pickedBefore,
    "advanceDay does not mutate input",
  );
  const viaAction = step(picked, { type: "day" }, catalog);
  assert.equal(snapshot(direct), snapshot(viaAction));
  assert.equal(direct.day, 2);
  assert.equal(direct.active?.left, 2);
  assert.equal(direct.rngState, nextRng(picked.rngState));

  const idle = advanceDay(newGame(9));
  assert.equal(idle.active, null);
  assert.equal(idle.day, 2);

  const accepted = reduce(newGame(9), { type: "day" }, catalog);
  assert.equal(accepted.ok, true);
  if (accepted.ok) assert.equal(accepted.state.rngState, nextRng(9));

  const unchanged = newGame(9) as State;
  const copy = snapshot(unchanged);
  assert.equal(advanceDay(unchanged).day, 2);
  assert.equal(snapshot(unchanged), copy);
});

function actionsReady(state: State): State {
  return step(
    step(step(state, { type: "day" }, catalog), { type: "day" }, catalog),
    { type: "day" },
    catalog,
  );
}
