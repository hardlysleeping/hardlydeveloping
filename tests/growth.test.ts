import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  OPENING_BALANCE_CENTS,
  STUDIO_ROOM_PROPS,
  STUDIO_SCHEMA_VERSION,
  cashCents,
  isStudioRoomPropId,
  migrateStudioState,
  newStudio,
  ownedRoomPropIds,
  reduceStudio,
  replayStudio,
  roomPropDefinition,
  roomPropOwned,
  roomPropPreview,
  roomPropStatus,
  roomPropView,
  roomPropViews,
  stateProblem,
  studioSnapshot,
  type StudioAction,
  type StudioState,
} from "../packages/core/src/studio.ts";
import {
  HardlyDatabase,
  StudioRepository,
} from "../packages/persistence/src/index.ts";

const offers = studioOffers();
const plant = STUDIO_ROOM_PROPS[0];
const PLANT_ID = "plant";
const PLANT_COST = plant.costCents;

function step(state: StudioState, action: StudioAction): StudioState {
  const result = reduceStudio(state, action, offers);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
}

function failed(state: StudioState, action: StudioAction) {
  const result = reduceStudio(state, action, offers);
  if (result.ok) throw Error("expected rejection");
  assert.equal(result.state, state);
  return result.error;
}

function legacyShape(
  state: StudioState,
  version: 1 | 2,
): Record<string, unknown> {
  const raw = structuredClone(state) as unknown as Record<string, unknown>;
  delete raw.ownedRoomProps;
  raw.schemaVersion = version;
  if (version === 1) {
    for (const project of raw.projects as Record<string, unknown>[]) {
      delete project.allocation;
      delete project.qualityBps;
    }
  }
  for (const entry of raw.ledger as Record<string, unknown>[])
    entry.schemaVersion = version;
  return raw;
}

test("room prop catalog exposes one deterministic plant at a positive integer cent cost", () => {
  assert.equal(STUDIO_ROOM_PROPS.length, 1);
  assert.equal(plant.id, PLANT_ID);
  assert.equal(plant.label, "Potted plant");
  assert.equal(Number.isSafeInteger(plant.costCents), true);
  assert.ok(plant.costCents > 0);
  assert.ok(plant.costCents < OPENING_BALANCE_CENTS);

  assert.equal(isStudioRoomPropId(PLANT_ID), true);
  assert.equal(isStudioRoomPropId("cat"), false);
  assert.equal(isStudioRoomPropId(5), false);

  const definition = roomPropDefinition(PLANT_ID);
  assert.deepEqual(definition, {
    id: PLANT_ID,
    label: "Potted plant",
    description: plant.description,
    costCents: PLANT_COST,
  });
  assert.deepEqual(Object.keys(definition).sort(), [
    "costCents",
    "description",
    "id",
    "label",
  ]);
  assert.equal(Object.isFrozen(definition), true);
  assert.throws(
    () => roomPropDefinition("cat" as never),
    /Unknown studio room prop/,
  );
});

test("buying the plant debits cash once, posts a reconciling ledger entry and appears automatically", () => {
  const fresh = newStudio(42);
  assert.deepEqual(ownedRoomPropIds(fresh), []);
  assert.equal(roomPropOwned(fresh, PLANT_ID), false);
  assert.equal(roomPropStatus(fresh, PLANT_ID), "available");
  assert.deepEqual(
    roomPropViews(fresh).map((view) => ({
      id: view.id,
      owned: view.owned,
      affordable: view.affordable,
      canBuy: view.canBuy,
      status: view.status,
      costCents: view.costCents,
    })),
    [
      {
        id: PLANT_ID,
        owned: false,
        affordable: true,
        canBuy: true,
        status: "available",
        costCents: PLANT_COST,
      },
    ],
  );
  const preview = roomPropPreview(fresh, PLANT_ID);
  assert.equal(preview.costCents, PLANT_COST);
  assert.equal(preview.cashBeforeCents, OPENING_BALANCE_CENTS);
  assert.equal(preview.projectedCashCents, OPENING_BALANCE_CENTS - PLANT_COST);
  assert.equal(preview.shortfallCents, 0);
  assert.equal(preview.canBuy, true);
  assert.equal(preview.owned, false);

  const beforeRng = fresh.rngState;
  const bought = step(fresh, { type: "buy_room_prop", propId: PLANT_ID });
  assert.deepEqual(bought.ownedRoomProps, [PLANT_ID]);
  assert.deepEqual(ownedRoomPropIds(bought), [PLANT_ID]);
  assert.equal(roomPropOwned(bought, PLANT_ID), true);
  assert.equal(roomPropStatus(bought, PLANT_ID), "owned");
  assert.equal(roomPropView(bought, PLANT_ID).canBuy, false);
  assert.equal(roomPropView(bought, PLANT_ID).owned, true);
  assert.equal(bought.ledger.length, 1);

  const entry = bought.ledger[0];
  assert.equal(entry.type, "operating");
  assert.equal(entry.cents, -PLANT_COST);
  assert.equal(entry.id, "led_roomprop-plant");
  assert.equal(entry.sourceKey, "company:cmp_northlight:room:plant:purchase");
  assert.equal(entry.schemaVersion, STUDIO_SCHEMA_VERSION);
  assert.equal(entry.companyId, bought.companyId);
  assert.equal(entry.day, 1);
  assert.equal(entry.week, 1);
  assert.match(entry.memo, /Potted plant/);
  assert.equal(cashCents(bought), OPENING_BALANCE_CENTS - PLANT_COST);
  assert.equal(
    cashCents(bought),
    bought.openingCents +
      bought.ledger.reduce((sum, item) => sum + item.cents, 0),
  );
  assert.equal(bought.rngState, beforeRng);
  assert.equal(fresh.ownedRoomProps.length, 0);
  assert.equal(fresh.ledger.length, 0);
  assert.equal(studioSnapshot(bought), JSON.stringify(bought));

  let mixed = step(newStudio(42), {
    type: "accept_contract",
    briefId: "base.cafe",
  });
  const cashBefore = cashCents(mixed);
  mixed = step(mixed, { type: "buy_room_prop", propId: PLANT_ID });
  assert.equal(cashCents(mixed), cashBefore - PLANT_COST);
  assert.equal(
    cashCents(mixed),
    mixed.openingCents +
      mixed.ledger.reduce((sum, item) => sum + item.cents, 0),
  );
  assert.equal(
    new Set(mixed.ledger.map((item) => item.id)).size,
    mixed.ledger.length,
  );
  assert.equal(
    new Set(mixed.ledger.map((item) => item.sourceKey)).size,
    mixed.ledger.length,
  );
});

test("a second purchase is rejected without mutation or RNG consumption", () => {
  const bought = step(newStudio(42), {
    type: "buy_room_prop",
    propId: PLANT_ID,
  });
  const snapshot = studioSnapshot(bought);
  const beforeRng = bought.rngState;
  const error = failed(bought, { type: "buy_room_prop", propId: PLANT_ID });
  assert.equal(error.code, "already_owned");
  assert.equal(bought.rngState, beforeRng);
  assert.equal(studioSnapshot(bought), snapshot);
  assert.equal(cashCents(bought), OPENING_BALANCE_CENTS - PLANT_COST);
  assert.equal(
    bought.ledger.filter((entry) => entry.id === "led_roomprop-plant").length,
    1,
  );
  assert.deepEqual(ownedRoomPropIds(bought), [PLANT_ID]);
});

test("insufficient cash, unknown props, malformed actions and invalid states are rejected without mutation", () => {
  const poor = { ...newStudio(42), openingCents: PLANT_COST - 1 };
  assert.equal(stateProblem(poor), null);
  assert.equal(roomPropStatus(poor, PLANT_ID), "unaffordable");
  assert.equal(roomPropView(poor, PLANT_ID).canBuy, false);
  assert.equal(roomPropView(poor, PLANT_ID).affordable, false);
  const preview = roomPropPreview(poor, PLANT_ID);
  assert.equal(preview.affordable, false);
  assert.equal(preview.canBuy, false);
  assert.equal(preview.shortfallCents, 1);
  assert.equal(
    failed(poor, { type: "buy_room_prop", propId: PLANT_ID }).code,
    "insufficient_cash",
  );
  assert.equal(poor.ownedRoomProps.length, 0);
  assert.equal(poor.ledger.length, 0);

  const exact = step(
    { ...newStudio(42), openingCents: PLANT_COST },
    { type: "buy_room_prop", propId: PLANT_ID },
  );
  assert.equal(cashCents(exact), 0);
  assert.deepEqual(exact.ownedRoomProps, [PLANT_ID]);

  assert.equal(
    failed(newStudio(42), {
      type: "buy_room_prop",
      propId: "fern",
    } as unknown as StudioAction).code,
    "unknown_room_prop",
  );

  const malformedActions: unknown[] = [
    { type: "buy_room_prop" },
    { type: "buy_room_prop", propId: "" },
    { type: "buy_room_prop", propId: "   " },
    { type: "buy_room_prop", propId: 5 },
    { type: "buy_room_prop", propId: PLANT_ID, extra: true },
    null,
    ["buy_room_prop"],
  ];
  for (const action of malformedActions) {
    assert.equal(
      failed(newStudio(42), action as StudioAction).code,
      "malformed_action",
    );
  }

  const malformedStates: unknown[] = [
    { ...newStudio(42), ownedRoomProps: "plant" },
    { ...newStudio(42), ownedRoomProps: ["fern"] },
    { ...newStudio(42), ownedRoomProps: [PLANT_ID, PLANT_ID] },
  ];
  for (const malformed of malformedStates) {
    const state = malformed as StudioState;
    const result = reduceStudio(
      state,
      { type: "buy_room_prop", propId: PLANT_ID },
      offers,
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error.code, "invalid_state");
      assert.equal(result.state, state);
    }
  }
});

test("stateProblem rejects malformed v3 room fields and ledger types", () => {
  const valid = newStudio(42);
  assert.equal(stateProblem(valid), null);
  assert.equal(
    stateProblem({ ...valid, schemaVersion: 2 }),
    "state.schemaVersion must be 3",
  );
  assert.equal(
    stateProblem({ ...valid, schemaVersion: 4 }),
    "state.schemaVersion must be 3",
  );

  const malformedRoomFields: unknown[] = [
    undefined,
    "plant",
    ["fern"],
    [5],
    [PLANT_ID, PLANT_ID],
  ];
  for (const value of malformedRoomFields) {
    assert.match(
      stateProblem({ ...valid, ownedRoomProps: value }) ?? "",
      /ownedRoomProps/,
    );
  }
  assert.equal(stateProblem({ ...valid, ownedRoomProps: [PLANT_ID] }), null);

  const badType = {
    ...valid,
    ledger: [
      {
        schemaVersion: STUDIO_SCHEMA_VERSION,
        id: "led_mystery",
        companyId: valid.companyId,
        day: 1,
        week: 1,
        type: "mystery",
        cents: -1,
        sourceKey: "company:cmp_northlight:mystery",
        memo: "Unknown ledger type",
      },
    ],
  };
  assert.equal(
    stateProblem(badType),
    "state.ledger contains malformed entries",
  );

  const validEntry = {
    schemaVersion: STUDIO_SCHEMA_VERSION,
    id: "led_operating-1",
    companyId: valid.companyId,
    day: 1,
    week: 1,
    type: "operating",
    cents: -1,
    sourceKey: "company:cmp_northlight:operating:1",
    memo: "Valid operating entry",
  };
  assert.equal(stateProblem({ ...valid, ledger: [validEntry] }), null);
});

test("schemaVersion 1 and 2 saves migrate to v3 with defaults, preserved allocation and no prop", () => {
  assert.equal(STUDIO_SCHEMA_VERSION, 3);

  const currentV1 = step(
    step(newStudio(42), { type: "accept_contract", briefId: "base.cafe" }),
    { type: "advance_day" },
  );
  const rawV1 = legacyShape(currentV1, 1);
  const migratedV1 = migrateStudioState(rawV1);
  assert.equal(migratedV1.schemaVersion, 3);
  assert.deepEqual(migratedV1.ownedRoomProps, []);
  assert.equal(migratedV1.day, 2);
  assert.equal(migratedV1.projects[0].allocation, "balanced");
  assert.equal(migratedV1.projects[0].qualityBps, 9000);
  assert.equal(migratedV1.projects[0].remainingWorkPoints, 10);
  assert.equal(migratedV1.ledger.length, 1);
  assert.equal(migratedV1.ledger[0].schemaVersion, 3);
  assert.equal(
    Object.hasOwn(
      (rawV1.projects as Record<string, unknown>[])[0],
      "allocation",
    ),
    false,
  );
  assert.equal(studioSnapshot(migratedV1), JSON.stringify(migratedV1));

  let currentV2 = step(newStudio(7), {
    type: "accept_contract",
    briefId: "base.cafe",
    allocation: "craft",
  });
  currentV2 = step(currentV2, { type: "advance_day" });
  const expectedQuality = currentV2.projects[0].qualityBps;
  const expectedRemaining = currentV2.projects[0].remainingWorkPoints;
  const rawV2 = legacyShape(currentV2, 2);
  const migratedV2 = migrateStudioState(rawV2);
  assert.equal(migratedV2.schemaVersion, 3);
  assert.deepEqual(migratedV2.ownedRoomProps, []);
  assert.equal(migratedV2.projects[0].allocation, "craft");
  assert.equal(migratedV2.projects[0].qualityBps, expectedQuality);
  assert.equal(migratedV2.projects[0].remainingWorkPoints, expectedRemaining);
  assert.equal(migratedV2.ledger[0].schemaVersion, 3);
  assert.deepEqual(migrateStudioState(migratedV2), migratedV2);
  assert.equal(migrateStudioState(migratedV2).schemaVersion, 3);

  assert.throws(
    () => migrateStudioState({ ...rawV2, schemaVersion: 4 }),
    /unsupported studio state schemaVersion/,
  );
  assert.throws(
    () => migrateStudioState({ ...rawV2, schemaVersion: 1.5 }),
    /unsupported studio state schemaVersion/,
  );
  assert.throws(
    () => migrateStudioState({ ...rawV2, schemaVersion: 0 }),
    /unsupported studio state schemaVersion/,
  );
  assert.throws(
    () => migrateStudioState({ ...rawV2, ownedRoomProps: [] }),
    /already has v3 room fields/,
  );
  assert.throws(
    () =>
      migrateStudioState({
        ...rawV1,
        projects: [
          {
            ...(rawV1.projects as Record<string, unknown>[])[0],
            allocation: "craft",
          },
        ],
      }),
    /already has v2 allocation/,
  );
  assert.throws(
    () => migrateStudioState({ ...migratedV2, ownedRoomProps: ["fern"] }),
    /ownedRoomProps/,
  );
});

test("same seed and actions replay byte-identical including a room prop purchase", () => {
  const actions: StudioAction[] = [
    { type: "accept_contract", briefId: "base.cafe", allocation: "balanced" },
    { type: "advance_day" },
    { type: "buy_room_prop", propId: PLANT_ID },
    { type: "advance_day" },
  ];
  const first = replayStudio(42, actions, offers);
  const second = replayStudio(42, actions, offers);
  assert.equal(studioSnapshot(first), studioSnapshot(second));
  assert.equal(first.rngState, second.rngState);
  assert.deepEqual(first.ownedRoomProps, [PLANT_ID]);
  assert.equal(
    first.ledger.filter((entry) => entry.type === "operating").length,
    1,
  );
  assert.equal(
    cashCents(first),
    first.openingCents +
      first.ledger.reduce((sum, entry) => sum + entry.cents, 0),
  );
  assert.notEqual(
    studioSnapshot(first),
    studioSnapshot(replayStudio(43, actions, offers)),
  );
  assert.notEqual(
    studioSnapshot(first),
    studioSnapshot(replayStudio(42, actions.slice(0, 3), offers)),
  );

  const before = studioSnapshot(first);
  const beforeRng = first.rngState;
  const error = failed(first, { type: "buy_room_prop", propId: PLANT_ID });
  assert.equal(error.code, "already_owned");
  assert.equal(first.rngState, beforeRng);
  assert.equal(studioSnapshot(first), before);
});

test("the prop is automatic with no placement or drag controls in simulation", () => {
  const definition = roomPropDefinition(PLANT_ID) as unknown as Record<
    string,
    unknown
  >;
  for (const forbidden of [
    "x",
    "y",
    "position",
    "placement",
    "slot",
    "anchor",
    "rotation",
    "scale",
    "draggable",
  ]) {
    assert.equal(
      Object.hasOwn(definition, forbidden),
      false,
      `definition must not include ${forbidden}`,
    );
  }

  const fresh = newStudio(42);
  for (const type of [
    "place_room_prop",
    "move_room_prop",
    "drag_room_prop",
    "set_room_prop_position",
  ]) {
    const action = {
      type,
      propId: PLANT_ID,
      x: 1,
      y: 2,
    } as unknown as StudioAction;
    const result = reduceStudio(fresh, action, offers);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error.code, "malformed_action");
      assert.equal(result.state, fresh);
    }
  }

  const bought = step(fresh, { type: "buy_room_prop", propId: PLANT_ID });
  assert.deepEqual(
    roomPropViews(bought)
      .filter((view) => view.owned)
      .map((view) => view.id),
    [PLANT_ID],
  );
  assert.deepEqual(ownedRoomPropIds(bought), [PLANT_ID]);
  assert.equal(roomPropStatus(bought, PLANT_ID), "owned");
});

test("studio repository reload restores a bought prop and migrates old saves", async () => {
  const name = `hardly-growth-test-${process.pid}`;
  let db = new HardlyDatabase(name);
  await db.open();
  try {
    let repo = new StudioRepository(db);
    await repo.createSave({ id: "save_growth", seed: 42 });
    const bought = await repo.applyAction(
      "save_growth",
      { type: "buy_room_prop", propId: PLANT_ID },
      offers,
    );
    assert.equal(bought.revision, 1);
    assert.deepEqual(bought.studio.ownedRoomProps, [PLANT_ID]);
    assert.equal(cashCents(bought.studio), OPENING_BALANCE_CENTS - PLANT_COST);

    db.close();
    db = new HardlyDatabase(name);
    await db.open();
    repo = new StudioRepository(db);
    const reloaded = await repo.getSave("save_growth");
    assert.ok(reloaded);
    assert.equal(reloaded.studio.schemaVersion, 3);
    assert.deepEqual(reloaded.studio.ownedRoomProps, [PLANT_ID]);
    assert.equal(roomPropOwned(reloaded.studio, PLANT_ID), true);
    assert.equal(
      cashCents(reloaded.studio),
      OPENING_BALANCE_CENTS - PLANT_COST,
    );
    assert.equal(
      reloaded.studio.ledger.filter(
        (entry) =>
          entry.type === "operating" &&
          entry.sourceKey === "company:cmp_northlight:room:plant:purchase",
      ).length,
      1,
    );
    assert.equal(reloaded.actions.length, 1);
    assert.equal(reloaded.actions[0].type, "buy_room_prop");

    await assert.rejects(
      () =>
        repo.applyAction(
          "save_growth",
          { type: "buy_room_prop", propId: PLANT_ID },
          offers,
        ),
      /already in the studio/,
    );
    const afterFailure = await repo.getSave("save_growth");
    assert.ok(afterFailure);
    assert.equal(afterFailure.revision, reloaded.revision);
    assert.deepEqual(afterFailure.studio.ownedRoomProps, [PLANT_ID]);
    assert.equal(cashCents(afterFailure.studio), cashCents(reloaded.studio));

    await repo.createSave({ id: "save_v2", seed: 7 });
    await repo.applyAction(
      "save_v2",
      { type: "accept_contract", briefId: "base.cafe", allocation: "craft" },
      offers,
    );
    await repo.applyAction("save_v2", { type: "advance_day" }, offers);
    const rowV2 = await db.studioSaves.get("save_v2");
    assert.ok(rowV2);
    const expectedV2Quality = rowV2.studio.projects[0].qualityBps;
    const legacyV2 = legacyShape(rowV2.studio, 2);
    await db.studioSaves.put({ ...rowV2, studio: legacyV2 } as never);

    await repo.createSave({ id: "save_v1", seed: 9 });
    await repo.applyAction(
      "save_v1",
      { type: "accept_contract", briefId: "base.cafe" },
      offers,
    );
    await repo.applyAction("save_v1", { type: "advance_day" }, offers);
    const rowV1 = await db.studioSaves.get("save_v1");
    assert.ok(rowV1);
    const legacyV1 = legacyShape(rowV1.studio, 1);
    await db.studioSaves.put({ ...rowV1, studio: legacyV1 } as never);

    db.close();
    db = new HardlyDatabase(name);
    await db.open();
    repo = new StudioRepository(db);

    const migratedV2 = await repo.getSave("save_v2");
    assert.ok(migratedV2);
    assert.equal(migratedV2.studio.schemaVersion, 3);
    assert.deepEqual(migratedV2.studio.ownedRoomProps, []);
    assert.equal(migratedV2.studio.projects[0].allocation, "craft");
    assert.equal(migratedV2.studio.projects[0].qualityBps, expectedV2Quality);
    assert.equal(migratedV2.studio.ledger[0].schemaVersion, 3);
    const persistedV2 = await db.studioSaves.get("save_v2");
    assert.ok(persistedV2);
    assert.equal(
      (persistedV2.studio as { schemaVersion: number }).schemaVersion,
      3,
    );
    assert.deepEqual(persistedV2.studio.ownedRoomProps, []);

    const migratedV1 = await repo.getSave("save_v1");
    assert.ok(migratedV1);
    assert.equal(migratedV1.studio.schemaVersion, 3);
    assert.deepEqual(migratedV1.studio.ownedRoomProps, []);
    assert.equal(migratedV1.studio.projects[0].allocation, "balanced");
    assert.equal(migratedV1.studio.projects[0].qualityBps, 9000);
    assert.equal(migratedV1.studio.ledger[0].schemaVersion, 3);
    const persistedV1 = await db.studioSaves.get("save_v1");
    assert.ok(persistedV1);
    assert.equal(
      (persistedV1.studio as { schemaVersion: number }).schemaVersion,
      3,
    );

    const boughtAfterMigration = await repo.applyAction(
      "save_v1",
      { type: "buy_room_prop", propId: PLANT_ID },
      offers,
    );
    assert.deepEqual(boughtAfterMigration.studio.ownedRoomProps, [PLANT_ID]);
    assert.equal(boughtAfterMigration.revision, (migratedV1.revision ?? 0) + 1);
    assert.equal(boughtAfterMigration.actions.at(-1)?.type, "buy_room_prop");

    db.close();
    db = new HardlyDatabase(name);
    await db.open();
    repo = new StudioRepository(db);
    const reloadedV1 = await repo.getSave("save_v1");
    assert.ok(reloadedV1);
    assert.deepEqual(reloadedV1.studio.ownedRoomProps, [PLANT_ID]);
    assert.equal(roomPropOwned(reloadedV1.studio, PLANT_ID), true);
    assert.equal(
      cashCents(reloadedV1.studio),
      OPENING_BALANCE_CENTS + 17000 - PLANT_COST,
    );
  } finally {
    db.close();
    await db.delete();
  }
});
