import test from "node:test";
import assert from "node:assert/strict";
import {
  ContractError,
  PACK_API_VERSION,
  checkActivePacks,
  checkPackState,
  loadPacks,
  parsePackManifest,
  parseSave,
  resolvePackOrder,
  type PackManifest,
} from "../packages/contracts/src/index.ts";
import {
  artManifest,
  baseManifest,
  defaultManifests,
  loadDefaultPacks,
  weekendManifest,
} from "../extensions/registry.ts";
import { base } from "../extensions/base/index.ts";
import { market } from "../extensions/weekend-market/index.ts";
import {
  initial,
  register,
  step,
  type Action,
} from "../packages/core/src/game.ts";

function manifest(overrides: Record<string, unknown>): PackManifest {
  return parsePackManifest({
    id: "sample",
    version: "1.0.0",
    api: 1,
    requires: [],
    stateVersion: 1,
    ...overrides,
  });
}

function rejects(
  run: () => unknown,
  expected: { code: string; path: string; message: RegExp },
) {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof ContractError, "expected ContractError");
    assert.equal(error.code, expected.code, error.message);
    assert.equal(error.path, expected.path, error.message);
    assert.match(error.message, expected.message);
    return true;
  });
}

test("starter manifests load in fixed dependency order", () => {
  const loaded = loadDefaultPacks();
  assert.deepEqual(
    loaded.manifests.map((m) => m.id),
    ["base", "weekend", "starter-art"],
  );
  assert.deepEqual(Object.keys(loaded.contributions.ideas).sort(), [
    "base.arcade",
    "base.cafe",
    "base.tasks",
    "weekend.bakery",
  ]);
  assert.equal(loaded.contributions.ideas["base.cafe"].packId, "base");
  assert.equal(loaded.contributions.ideas["weekend.bakery"].packId, "weekend");
  assert.deepEqual(Object.keys(loaded.contributions.art).sort(), [
    "starter-art.portrait-fallback",
    "starter-art.room-css",
  ]);
  assert.deepEqual(loaded.hooks, []);
  assert.deepEqual(
    defaultManifests.map((m) => m.id),
    ["base", "weekend", "starter-art"],
  );
  assert.equal(weekendManifest.requires[0], "base");
  assert.equal(baseManifest.api, PACK_API_VERSION);
  assert.equal(baseManifest.stateVersion, 1);
  assert.equal(artManifest.priority, -10);
});

test("explicit dependencies win over priority, which breaks ties by pack ID", () => {
  const ordered = resolvePackOrder([
    manifest({ id: "zeta", version: "1.0.0", priority: 50 }),
    manifest({ id: "child", requires: ["low"] }),
    manifest({ id: "alpha", priority: 10 }),
    manifest({ id: "low", priority: -5 }),
    manifest({ id: "beta", priority: 10 }),
  ]);
  assert.deepEqual(
    ordered.map((m) => m.id),
    ["zeta", "alpha", "beta", "low", "child"],
  );
});

test("trusted rule handlers must be registered local code", () => {
  const runtimeEffect = (input: unknown) => input;
  const withHook = manifest({
    id: "remote-studio",
    requires: ["base"],
    contributes: { policies: ["remote.rent"], panels: ["studio.remote"] },
    hooks: { rent: "remoteRent" },
  });
  rejects(() => loadPacks([baseManifest, withHook]), {
    code: "missing_hook_handler",
    path: "packs.remote-studio.hooks.rent",
    message:
      /names handler "remoteRent" which is not registered as trusted code/,
  });
  const loaded = loadPacks([baseManifest, withHook], {
    remoteRent: runtimeEffect,
  });
  assert.deepEqual(loaded.hooks, [
    { packId: "remote-studio", hook: "rent", handler: "remoteRent" },
  ]);
  assert.equal(
    loaded.contributions.policies["remote.rent"].packId,
    "remote-studio",
  );

  const wrapped = loadPacks([
    {
      manifest: manifest({
        id: "local-rule",
        hooks: { "project-work": "boost" },
      }),
      hooks: { boost: runtimeEffect },
    },
  ]);
  assert.equal(wrapped.hooks[0].handler, "boost");
  rejects(
    () =>
      loadPacks([
        {
          manifest: manifest({ id: "bad-hook", hooks: { rent: "x" } }),
          hooks: { x: "not-a-function" },
        },
      ]),
    {
      code: "invalid_type",
      path: "packs[0].hooks.x",
      message: /trusted code registered as a function/,
    },
  );
});

test("duplicate pack IDs, cycles and missing dependencies produce named errors", () => {
  rejects(() => loadPacks([baseManifest, baseManifest]), {
    code: "duplicate_pack_id",
    path: "packs[1].id",
    message: /duplicate pack ID "base" \(first at index 0\)/,
  });
  const a = manifest({ id: "a", requires: ["b"] });
  const b = manifest({ id: "b", requires: ["a"] });
  rejects(() => loadPacks([a, b]), {
    code: "dependency_cycle",
    path: "packs",
    message: /dependency cycle among packs: b -> a -> b/,
  });
  rejects(
    () =>
      parsePackManifest({
        id: "selfish",
        version: "1.0.0",
        api: 1,
        requires: ["selfish"],
        stateVersion: 1,
      }),
    {
      code: "dependency_cycle",
      path: "pack.requires[0]",
      message: /cannot require itself/,
    },
  );
  rejects(
    () =>
      loadPacks([
        baseManifest,
        manifest({ id: "orphan", requires: ["ghost"] }),
      ]),
    {
      code: "missing_pack_dependency",
      path: "packs.orphan.requires",
      message: /requires missing pack "ghost"/,
    },
  );
});

test("incompatible API, pack version and state schema produce named errors", () => {
  // parsePackManifest accepts numeric API versions; the loader validates them.
  const future = parsePackManifest({
    id: "future",
    version: "1.0.0",
    api: 2,
    requires: [],
    stateVersion: 1,
  });
  rejects(() => loadPacks([future]), {
    code: "incompatible_pack_api",
    path: "packs[0].api",
    message: /pack "future" declares API 2; this build supports API 1/,
  });
  rejects(
    () =>
      parsePackManifest({
        id: "Bad_ID",
        version: "1.0.0",
        api: 1,
        requires: [],
        stateVersion: 1,
      }),
    {
      code: "invalid_value",
      path: "pack.id",
      message: /expected lowercase pack ID/,
    },
  );
  rejects(
    () =>
      parsePackManifest({
        id: "noversion",
        version: "latest",
        api: 1,
        requires: [],
        stateVersion: 1,
      }),
    {
      code: "invalid_value",
      path: "pack.version",
      message: /semantic version like 1\.0\.0/,
    },
  );
  rejects(
    () =>
      parsePackManifest({
        id: "nostate",
        version: "1.0.0",
        api: 1,
        requires: [],
        stateVersion: 0,
      }),
    {
      code: "invalid_value",
      path: "pack.stateVersion",
      message: /expected integer >= 1, got 0/,
    },
  );

  const saved = {
    id: "base",
    version: "0.9.0",
    stateVersion: 1,
    state: { seen: true },
  };
  rejects(() => checkPackState(baseManifest, saved), {
    code: "incompatible_pack_version",
    path: "activePack.version",
    message:
      /pack "base" is 1\.0\.0 but saved state came from 0\.9\.0; add a migration/,
  });
  rejects(
    () =>
      checkPackState(baseManifest, {
        ...saved,
        version: "1.0.0",
        stateVersion: 2,
      }),
    {
      code: "incompatible_state_version",
      path: "activePack.stateVersion",
      message: /state schema is v1 but saved state is v2; add a migration/,
    },
  );
  assert.deepEqual(
    checkPackState(baseManifest, { ...saved, version: "1.0.0" }),
    { id: "base", version: "1.0.0", stateVersion: 1, state: { seen: true } },
  );
});

test("unknown contributions and hooks and duplicate contributions are rejected", () => {
  rejects(
    () =>
      parsePackManifest({
        id: "mystery",
        version: "1.0.0",
        api: 1,
        requires: [],
        stateVersion: 1,
        contributes: { magic: ["mystery.spell"] },
      }),
    {
      code: "unknown_contribution",
      path: "pack.contributes.magic",
      message: /unknown contribution kind "magic"/,
    },
  );
  rejects(
    () =>
      parsePackManifest({
        id: "hooky",
        version: "1.0.0",
        api: 1,
        requires: [],
        stateVersion: 1,
        hooks: { teleport: "warp" },
      }),
    {
      code: "unknown_hook",
      path: "pack.hooks.teleport",
      message: /unknown hook "teleport"/,
    },
  );
  const one = manifest({
    id: "one",
    contributes: { tasks: ["one.shared"] },
  });
  const two = manifest({
    id: "two",
    contributes: { tasks: ["one.shared"] },
  });
  rejects(() => loadPacks([one, two]), {
    code: "duplicate_contribution",
    path: "packs.two.contributes.tasks",
    message: /is already provided by pack "one"/,
  });
  rejects(
    () => manifest({ id: "badid", contributes: { tasks: ["not-namespaced"] } }),
    {
      code: "invalid_value",
      path: "pack.contributes.tasks[0]",
      message: /allowed identifier/,
    },
  );
});

test("active save packs validate against loaded manifests", () => {
  const loaded = loadDefaultPacks();
  const save = parseSave({
    schemaVersion: 1,
    id: "save_main",
    seed: 42,
    rngState: 42,
    clock: { day: 3, week: 1 },
    companyId: "cmp_northlight",
    activePacks: [
      { id: "base", version: "1.0.0", stateVersion: 1, state: {} },
      { id: "weekend", version: "1.0.0", stateVersion: 1 },
    ],
  });
  checkActivePacks(save.activePacks, loaded);
  rejects(
    () =>
      checkActivePacks(
        save.activePacks,
        loadDefaultPacks({ includeWeekend: false }),
      ),
    {
      code: "missing_pack_dependency",
      path: "save.activePacks[1].id",
      message:
        /saved pack "weekend" is not installed; enable it or restore a compatible save/,
    },
  );
  rejects(
    () =>
      checkActivePacks(
        [{ id: "weekend", version: "1.0.0", stateVersion: 1 }],
        loaded,
      ),
    {
      code: "missing_pack_dependency",
      path: "save.activePacks",
      message: /requires "base" which is not active in the save/,
    },
  );
  const stale = save.activePacks.map((pack) =>
    pack.id === "base" ? { ...pack, version: "0.8.0" } : pack,
  );
  rejects(() => checkActivePacks(stale, loaded), {
    code: "incompatible_pack_version",
    path: "save.activePacks[0].version",
    message: /add a migration/,
  });
});

test("removing optional art keeps optional packs and replay intact", () => {
  const withArt = loadDefaultPacks({ includeOptionalArt: true });
  const withoutArt = loadDefaultPacks({ includeOptionalArt: false });
  assert.deepEqual(
    withArt.manifests.map((m) => m.id),
    ["base", "weekend", "starter-art"],
  );
  assert.deepEqual(
    withoutArt.manifests.map((m) => m.id),
    ["base", "weekend"],
  );
  assert.deepEqual(withArt.contributions.ideas, withoutArt.contributions.ideas);
  assert.deepEqual(withoutArt.contributions.art, {});
  assert.equal(withArt.hooks.length, 0);

  const actions: Action[] = [
    { type: "pick", id: "base.cafe" },
    { type: "day" },
    { type: "day" },
    { type: "deliver", id: "base.cafe", version: "ver_early_bird_1" },
    { type: "pick", id: "weekend.bakery" },
    { type: "day" },
    { type: "day" },
    { type: "deliver", id: "weekend.bakery", version: "ver_bread_club_1" },
  ];
  const replay = () => {
    const catalog = register(base, market);
    let state = initial(42);
    for (const action of actions) state = step(state, action, catalog);
    return JSON.stringify({ state, catalog: [...catalog.keys()].sort() });
  };
  const first = replay();
  assert.equal(replay(), first, "replay is deterministic");
  assert.equal(
    JSON.parse(first).state.cents,
    250000 + 85000 + 75000,
    "both briefs pay out once",
  );
  assert.deepEqual(JSON.parse(first).catalog, [
    "base.arcade",
    "base.cafe",
    "base.tasks",
    "weekend.bakery",
  ]);

  // With only the base pack (optional weekend and art removed) play still runs.
  const baseOnly = loadDefaultPacks({
    includeWeekend: false,
    includeOptionalArt: false,
  });
  assert.deepEqual(
    baseOnly.manifests.map((m) => m.id),
    ["base"],
  );
  const catalog = register(base);
  let state = initial(7);
  state = step(state, { type: "pick", id: "base.tasks" }, catalog);
  state = step(state, { type: "day" }, catalog);
  state = step(state, { type: "day" }, catalog);
  state = step(state, { type: "day" }, catalog);
  state = step(
    state,
    { type: "deliver", id: "base.tasks", version: "ver_shift_notes_1" },
    catalog,
  );
  assert.equal(state.cents, 250000 + 125000);
  assert.deepEqual(state.completed, ["base.tasks"]);

  // A required pack that is absent fails loudly rather than starting a broken game.
  rejects(() => loadPacks([weekendManifest, artManifest]), {
    code: "missing_pack_dependency",
    path: "packs.weekend.requires",
    message: /requires missing pack "base"/,
  });
});
