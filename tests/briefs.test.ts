import test from "node:test";
import assert from "node:assert/strict";
import {
  base,
  BRIEF_AUDIENCES,
  BRIEF_CONSTRAINTS,
  BRIEF_DELIVERY_PACKS,
  BRIEF_FIELDS,
  BRIEF_NEEDS,
  briefToOffer,
  createBriefSession,
  drawBrief,
  freeBrief,
  generateBrief,
  generateBriefs,
  rerollBrief,
  DEFAULT_BRIEF_COOLDOWN,
  type BriefChoice,
  type BriefLocks,
} from "../extensions/base/index.ts";
import {
  BASE_CATEGORIES,
  BASE_STARTER_BRIEFS,
  CatalogError,
  FOUNDER_WORK_POINTS_PER_DAY,
  briefScope,
  generateEarlyOpportunities,
  validateCatalog,
} from "../extensions/base/catalog.ts";
import { register } from "../packages/core/src/game.ts";
import { newStudio, reduceStudio } from "../packages/core/src/studio.ts";
import {
  checkStarterFiles,
  starterForOffer,
} from "../packages/artifacts/src/starter.ts";
import { isNamespacedContentId } from "../packages/contracts/src/ids.ts";

test("authored brief catalogs are namespaced, compatible and varied", () => {
  assert.deepEqual([...BRIEF_FIELDS].sort(), [
    "audience",
    "categoryId",
    "constraints",
    "deliveryPack",
    "need",
  ]);
  assert.ok(DEFAULT_BRIEF_COOLDOWN >= 1);

  const categoryIds = new Set(BASE_CATEGORIES.map((category) => category.id));
  const categoryById = new Map(BASE_CATEGORIES.map((c) => [c.id, c]));
  const packById = new Map(BRIEF_DELIVERY_PACKS.map((pack) => [pack.id, pack]));
  assert.equal(packById.size, BRIEF_DELIVERY_PACKS.length);
  assert.equal(
    new Set(BRIEF_AUDIENCES.map((audience) => audience.id)).size,
    BRIEF_AUDIENCES.length,
  );
  assert.equal(
    new Set(BRIEF_NEEDS.map((need) => need.id)).size,
    BRIEF_NEEDS.length,
  );
  assert.equal(
    new Set(BRIEF_CONSTRAINTS.map((constraint) => constraint.id)).size,
    BRIEF_CONSTRAINTS.length,
  );

  for (const categoryId of categoryIds) {
    assert.ok(
      BRIEF_AUDIENCES.filter((audience) => audience.categoryId === categoryId)
        .length >= 4,
    );
    assert.ok(
      BRIEF_NEEDS.filter((need) => need.categoryId === categoryId).length >= 4,
    );
    assert.ok(
      BRIEF_DELIVERY_PACKS.filter((pack) => pack.categoryId === categoryId)
        .length >= 2,
    );
    assert.ok(
      BRIEF_CONSTRAINTS.filter(
        (constraint) => constraint.categoryId === categoryId,
      ).length >= 4,
    );
  }

  for (const pack of BRIEF_DELIVERY_PACKS) {
    const category = categoryById.get(pack.categoryId);
    assert.ok(category);
    const requiredIds = new Set(
      category.requiredFeatures.map((feature) => feature.id),
    );
    const optionalIds = new Set(
      category.optionalFeatures.map((feature) => feature.id),
    );
    assert.ok(pack.requiredFeatureIds.length >= 1);
    for (const id of pack.requiredFeatureIds) assert.ok(requiredIds.has(id));
    assert.ok(pack.optionalFeatureIds.length <= 1);
    for (const id of pack.optionalFeatureIds) assert.ok(optionalIds.has(id));
    assert.ok(pack.feeVariants >= 1);
    assert.ok(pack.feeBaseCents >= 1);
    assert.ok(pack.feeStepCents >= 1);
  }

  for (const need of BRIEF_NEEDS) {
    assert.ok(need.audienceIds.length >= 1);
    for (const audienceId of need.audienceIds) {
      const audience = BRIEF_AUDIENCES.find(
        (item) => item.id === audienceId && item.categoryId === need.categoryId,
      );
      assert.ok(audience, `${need.id} pairs with ${audienceId}`);
    }
  }
  for (const audience of BRIEF_AUDIENCES) {
    const compatibleNeeds = BRIEF_NEEDS.filter(
      (need) =>
        need.categoryId === audience.categoryId &&
        need.audienceIds.includes(audience.id),
    );
    assert.ok(
      compatibleNeeds.length >= 2,
      `${audience.id} needs compatible choices`,
    );
  }
  for (const constraint of BRIEF_CONSTRAINTS) {
    for (const packId of constraint.packIds ?? []) {
      assert.ok(packById.has(packId), `${constraint.id} pack ${packId}`);
    }
  }
});

test("100 seeds yield valid, reachable, diverse choices with measurable tasks", () => {
  const all: BriefChoice[] = [];
  for (let seed = 0; seed < 100; seed++) {
    const choices = generateBriefs(seed, 3);
    assert.equal(choices.length, 3, `seed ${seed} yields a three-card deck`);
    all.push(...choices);
  }
  assert.equal(all.length, 300);

  const dealIds = new Set(all.map((choice) => choice.dealId));
  assert.equal(dealIds.size, all.length, "deal IDs are unique");
  const shuffled = [...all].sort((a, b) => a.dealId.localeCompare(b.dealId));
  shuffled.forEach((choice, index) => {
    assert.equal(choice.dealId, shuffled[index].dealId);
    if (index > 0) assert.notEqual(choice.dealId, shuffled[index - 1].dealId);
  });

  const briefs = all.map((choice) => choice.brief);
  const withStarters = [...BASE_STARTER_BRIEFS, ...briefs];
  assert.doesNotThrow(() => validateCatalog(BASE_CATEGORIES, withStarters));
  const opportunities = generateEarlyOpportunities(
    BASE_CATEGORIES,
    withStarters,
  );
  const opportunityIds = new Set(
    opportunities.map((opportunity) => opportunity.brief.id),
  );
  const categoryById = new Map(BASE_CATEGORIES.map((c) => [c.id, c]));

  for (const choice of all) {
    const { brief, offer, idea } = choice;
    assert.equal(choice.source, "generated");
    assert.equal(choice.dealId, brief.id);
    assert.equal(choice.categoryId, brief.categoryId);
    assert.ok(isNamespacedContentId(brief.id, "base"));
    assert.ok(opportunityIds.has(brief.id), `${brief.id} is reachable`);
    const category = categoryById.get(brief.categoryId);
    assert.ok(category);
    const scope = briefScope(category, brief);
    assert.ok(
      scope.workPoints <= brief.days * FOUNDER_WORK_POINTS_PER_DAY,
      `${brief.id} fits its days`,
    );
    assert.ok(scope.workPoints > 0);
    assert.ok(brief.tests.length >= 1);
    assert.deepEqual(brief.tests, scope.requiredTests);
    assert.deepEqual(brief.tests, offer.tests);
    assert.deepEqual(
      offer.requiredFeatures.map((feature) => feature.id),
      brief.requiredFeatureIds,
    );
    assert.deepEqual(
      offer.optionalFeatures.map((feature) => feature.id),
      brief.optionalFeatureIds,
    );
    assert.ok(offer.optionalFeatures.length <= 1);
    assert.equal(offer.briefId, brief.id);
    assert.equal(offer.categoryId, brief.categoryId);
    assert.equal(offer.kind, category.kind);
    assert.equal(offer.title, brief.title);
    assert.equal(offer.client, brief.client);
    assert.equal(offer.clientPriority, brief.clientPriority);
    assert.equal(offer.audience, brief.audience);
    assert.equal(offer.need, brief.need);
    assert.equal(offer.days, brief.days);
    assert.equal(offer.feeCents, brief.feeCents);
    assert.equal(offer.baseWorkPoints, category.baseWorkPoints);
    assert.deepEqual(offer.baseRequirements, category.baseRequirements);
    assert.deepEqual(offer.constraints, brief.constraints);
    assert.equal(
      offer.requiredFeatures.length,
      brief.requiredFeatureIds.length,
    );
    assert.ok(
      offer.requiredFeatures.every((feature) => feature.workPoints > 0),
    );
    assert.equal(idea.id, brief.id);
    assert.equal(idea.kind, category.kind);
    assert.equal(idea.title, brief.title);
    assert.equal(idea.client, brief.client);
    assert.equal(idea.audience, brief.audience);
    assert.equal(idea.goal, brief.need);
    assert.deepEqual(idea.tests, brief.tests);
    assert.equal(idea.days, brief.days);
    assert.equal(idea.fee, brief.feeCents);
    assert.ok(choice.key.includes(choice.categoryId));
    assert.ok(choice.key.includes(choice.needId));
    assert.ok(choice.key.includes(choice.audienceId));
    assert.ok(choice.constraintIds.length >= 1);
  }

  // Compatibility is real: the chosen need names the chosen audience.
  for (const choice of all) {
    const need = BRIEF_NEEDS.find((item) => item.id === choice.needId);
    const audience = BRIEF_AUDIENCES.find(
      (item) => item.id === choice.audienceId,
    );
    const pack = BRIEF_DELIVERY_PACKS.find((item) => item.id === choice.packId);
    assert.ok(need && audience && pack);
    assert.equal(need.categoryId, choice.categoryId);
    assert.equal(audience.categoryId, choice.categoryId);
    assert.equal(pack.categoryId, choice.categoryId);
    assert.ok(need.audienceIds.includes(audience.id));
    assert.equal(choice.brief.audience, audience.label);
    assert.equal(choice.brief.client, audience.client);
    assert.equal(choice.brief.clientPriority, audience.clientPriority);
    assert.equal(choice.brief.need, need.label);
    assert.equal(choice.brief.title, need.title);
    for (const constraintId of choice.constraintIds) {
      const constraint = BRIEF_CONSTRAINTS.find(
        (item) => item.id === constraintId,
      );
      assert.ok(constraint);
      assert.equal(constraint.categoryId, choice.categoryId);
      assert.ok(
        constraint.packIds === null || constraint.packIds.includes(pack.id),
        `${constraint.id} fits ${pack.id}`,
      );
      assert.ok(choice.brief.constraints.includes(constraint.text));
    }
  }

  assert.equal(new Set(all.map((choice) => choice.categoryId)).size, 3);
  assert.ok(new Set(all.map((choice) => choice.audienceId)).size >= 8);
  assert.ok(new Set(all.map((choice) => choice.needId)).size >= 8);
  assert.ok(new Set(all.map((choice) => choice.packId)).size >= 4);
  assert.ok(
    new Set(all.map((choice) => choice.brief.feeCents)).size >= 20,
    "fees vary by seed and pack",
  );
  assert.ok(
    new Set(
      all.map((choice) => choice.brief.constraints.slice().sort().join(" | ")),
    ).size >= 10,
    "constraint combinations vary",
  );
});

test("generation is deterministic, local and rejects bad seeds and counts", () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    throw new Error("network disabled");
  }) as typeof fetch;
  try {
    const first = generateBriefs(42, 3);
    const second = generateBriefs(42, 3);
    assert.deepEqual(first, second);
    assert.deepEqual(generateBrief(42), first[0]);
    assert.deepEqual(generateBrief(42, 2), first[2]);
    assert.equal(calls, 0, "no network calls while generating");

    const other = generateBriefs(43, 3);
    assert.notDeepEqual(
      first.map((choice) => choice.brief.id),
      other.map((choice) => choice.brief.id),
    );
    // Independent calls never share mutable arrays.
    const editable = generateBriefs(42, 1)[0];
    editable.brief.constraints.push("mutated");
    editable.brief.tests.push("mutated");
    editable.offer.constraints.push("mutated");
    editable.offer.requiredFeatures[0].title = "mutated";
    assert.deepEqual(generateBriefs(42, 3), second);
  } finally {
    globalThis.fetch = realFetch;
  }

  assert.throws(() => generateBrief(-1), /Seed/);
  assert.throws(() => generateBrief(1.5), /Seed/);
  assert.throws(() => generateBrief(2 ** 32), /Seed/);
  assert.throws(() => generateBriefs(1, 0), /count/i);
  assert.throws(() => generateBriefs(1, 2.5), /count/i);
  assert.throws(() => generateBrief(1, -1), /index/i);
  assert.throws(() => createBriefSession(1, { cooldown: -1 }), /cooldown/i);
  assert.throws(() => createBriefSession(1, { cooldown: 1.5 }), /cooldown/i);
});

test("deal IDs are seeded, namespaced and stable per seed and index", () => {
  for (const seed of [0, 1, 42, 4294967295]) {
    const first = generateBrief(seed, 0);
    const replay = generateBrief(seed, 0);
    assert.equal(first.dealId, replay.dealId);
    assert.equal(first.brief.id, first.dealId);
    assert.equal(first.source, "generated");
    assert.equal(first.seed, seed);
    assert.equal(first.drawIndex, 0);
    assert.ok(isNamespacedContentId(first.dealId, "base"));
    assert.match(
      first.dealId,
      /^base\.(?:site|app|game)-[0-9a-f]{8}-[0-9a-z]+-[0-9a-f]{4}$/,
    );
    const next = generateBrief(seed, 1);
    assert.notEqual(first.dealId, next.dealId);
    assert.equal(next.drawIndex, 1);
    assert.equal(next.brief.id, next.dealId);
    assert.ok(isNamespacedContentId(next.dealId, "base"));
  }
  assert.deepEqual(
    BASE_CATEGORIES.map((category) => category.id),
    ["service-site", "utility-app", "mini-game"],
  );
  // Starter starter deal IDs stay untouched and distinct from generated ones.
  const generated = new Set<string>();
  for (let seed = 0; seed < 100; seed++)
    for (const choice of generateBriefs(seed, 3)) generated.add(choice.dealId);
  for (const brief of BASE_STARTER_BRIEFS)
    assert.equal(generated.has(brief.id), false);
});

test("locking audience preserves it through rerolls while other fields change", () => {
  for (const seed of [0, 7, 42, 99]) {
    const started = createBriefSession(seed);
    assert.equal(started.current, null);
    assert.equal(started.nextIndex, 0);
    const drawn = drawBrief(started);
    assert.equal(started.current, null, "input session is not mutated");
    assert.equal(started.nextIndex, 0);
    assert.equal(drawn.session.nextIndex, 1);
    assert.equal(drawn.session.current, drawn.choice);
    assert.deepEqual(started.lastSeen, {});

    const fixedAudience = drawn.choice.brief.audience;
    const fixedAudienceId = drawn.choice.audienceId;
    const fixedCategory = drawn.choice.brief.categoryId;
    let session = drawn.session;
    let changed = false;

    for (let step = 0; step < 6; step++) {
      const before = session;
      const locks: BriefLocks = { audience: true };
      const next = rerollBrief(session, locks);
      assert.equal(next.choice.brief.audience, fixedAudience);
      assert.equal(next.choice.audienceId, fixedAudienceId);
      assert.equal(next.choice.brief.categoryId, fixedCategory);
      assert.equal(next.choice.source, "generated");
      assert.equal(next.choice.drawIndex, step + 1);
      assert.notEqual(next.choice.key, before.current!.key);
      assert.notEqual(next.choice.needId, before.current!.needId);
      assert.notEqual(next.choice.dealId, before.current!.dealId);
      assert.equal(before.current?.brief.id, before.current?.dealId);
      if (
        next.choice.needId !== before.current!.needId ||
        next.choice.packId !== before.current!.packId ||
        next.choice.constraintIds.join("|") !==
          before.current!.constraintIds.join("|") ||
        next.choice.brief.feeCents !== before.current!.brief.feeCents
      )
        changed = true;
      assert.equal(session.nextIndex, step + 1);
      session = next.session;
    }
    assert.ok(changed);
    assert.ok(
      validateCatalog(BASE_CATEGORIES, [
        ...BASE_STARTER_BRIEFS,
        session.current!.brief,
      ]) === undefined,
    );

    // Every field can be pinned at once without mutating the held draft.
    const held = session.current!;
    const allLocked: BriefLocks = {
      categoryId: true,
      audience: true,
      need: true,
      constraints: true,
      deliveryPack: true,
    };
    const pinned = rerollBrief(session, allLocked);
    assert.equal(pinned.choice.brief.categoryId, held.brief.categoryId);
    assert.equal(pinned.choice.brief.audience, held.brief.audience);
    assert.equal(pinned.choice.audienceId, held.audienceId);
    assert.equal(pinned.choice.brief.need, held.brief.need);
    assert.equal(pinned.choice.needId, held.needId);
    assert.deepEqual(pinned.choice.brief.constraints, held.brief.constraints);
    assert.deepEqual(pinned.choice.constraintIds, held.constraintIds);
    assert.equal(
      pinned.choice.brief.optionalFeatureIds.join("|"),
      held.brief.optionalFeatureIds.join("|"),
    );
    assert.equal(pinned.choice.packId, held.packId);
    assert.deepEqual(
      pinned.choice.brief.requiredFeatureIds,
      held.brief.requiredFeatureIds,
    );
    assert.notEqual(pinned.choice.brief.id, held.brief.id);
    assert.equal(pinned.choice.brief.id, pinned.choice.dealId);
    assert.equal(session.nextIndex, held.drawIndex + 1);

    // Locking constraints and pack keeps them while audience/need may reroll.
    const partial = rerollBrief(session, {
      constraints: true,
      deliveryPack: true,
    });
    assert.deepEqual(partial.choice.constraintIds, held.constraintIds);
    assert.deepEqual(partial.choice.brief.constraints, held.brief.constraints);
    assert.equal(partial.choice.packId, held.packId);
    assert.equal(partial.choice.brief.categoryId, held.brief.categoryId);
  }

  assert.throws(() => rerollBrief(createBriefSession(3)), /current|reroll/i);
  const unlockedStart = drawBrief(createBriefSession(5), { audience: true });
  assert.ok(unlockedStart.choice.brief.id);
});

test("cooldown keeps category, need and audience combinations apart", () => {
  for (let seed = 0; seed < 20; seed++) {
    for (const cooldown of [3, 5]) {
      const choices = generateBriefs(seed, 15, { cooldown });
      for (let i = 0; i < choices.length; i++) {
        assert.equal(choices[i].drawIndex, i);
        for (let j = i + 1; j < choices.length; j++) {
          if (choices[j].key === choices[i].key)
            assert.ok(
              j - i >= cooldown,
              `seed ${seed} cooldown ${cooldown}: ${choices[i].key} at ${i} and ${j}`,
            );
        }
      }
    }
  }

  // With cooldown off, closer repeats do happen, proving cooldown is active.
  let sawCloseRepeat = false;
  for (let seed = 0; seed < 60 && !sawCloseRepeat; seed++) {
    const choices = generateBriefs(seed, 20, { cooldown: 0 });
    for (let i = 1; i < choices.length; i++)
      if (choices[i].key === choices[i - 1].key) sawCloseRepeat = true;
  }
  assert.ok(
    sawCloseRepeat,
    "unthrottled draws eventually repeat a combination",
  );

  // An exhausted cooldown window still draws deterministically (soft fallback).
  const fallback = generateBriefs(3, 80, { cooldown: 100000 });
  assert.equal(fallback.length, 80);
  assert.equal(new Set(fallback.map((choice) => choice.dealId)).size, 80);

  const start = createBriefSession(5, { cooldown: 3 });
  const drawn = drawBrief(start);
  assert.deepEqual(start.lastSeen, {});
  assert.equal(start.nextIndex, 0);
  assert.equal(drawn.session.lastSeen[drawn.choice.key], 0);
  assert.equal(drawn.session.nextIndex, 1);
  const rerolled = rerollBrief(drawn.session, { audience: true });
  assert.equal(rerolled.session.lastSeen[drawn.choice.key], 0);
  assert.equal(rerolled.session.lastSeen[rerolled.choice.key], 1);
  assert.notEqual(rerolled.choice.key, drawn.choice.key);
  assert.equal(drawn.session.lastSeen[rerolled.choice.key], undefined);
});

test("free brief validates custom local text into a usable offer and idea", () => {
  const input = {
    categoryId: "service-site" as const,
    title: "Laundry Hours Card",
    client: "Corner laundromat owner",
    clientPriority: "Neighbors want the last wash time before walking over.",
    audience: "Neighbors planning an evening wash",
    need: "Show opening hours, prices and a filter for wash and dry groups.",
    constraints: [
      "Local-only static files",
      "No online booking or shared slots",
    ],
    requiredFeatureIds: [
      "base.site-hours",
      "base.site-prices",
      "base.site-filter",
    ],
    optionalFeatureIds: ["base.site-contact"],
    days: 2,
    feeCents: 88000,
    seed: 12,
  };
  const first = freeBrief(input);
  const replay = freeBrief(input);
  assert.deepEqual(first, replay);
  assert.equal(first.source, "free");
  assert.equal(first.brief.id, first.dealId);
  assert.ok(isNamespacedContentId(first.brief.id, "base"));
  assert.match(first.brief.id, /^base\.custom-/);
  assert.equal(first.brief.title, input.title);
  assert.equal(first.brief.audience, input.audience);
  assert.equal(first.brief.need, input.need);
  assert.equal(first.brief.days, 2);
  assert.equal(first.brief.feeCents, 88000);
  assert.deepEqual(first.brief.tests, ["hours", "prices", "filter"]);
  assert.doesNotThrow(() =>
    validateCatalog(BASE_CATEGORIES, [...BASE_STARTER_BRIEFS, first.brief]),
  );
  assert.equal(first.offer.briefId, first.brief.id);
  assert.equal(first.offer.title, input.title);
  assert.equal(first.offer.feeCents, 88000);
  assert.deepEqual(
    first.offer.optionalFeatures.map((feature) => feature.id),
    ["base.site-contact"],
  );
  assert.deepEqual(first.offer.tests, ["hours", "prices", "filter"]);
  assert.equal(first.idea.id, first.brief.id);
  assert.equal(first.idea.title, input.title);
  assert.equal(first.idea.audience, input.audience);
  assert.equal(first.idea.goal, input.need);
  assert.equal(first.idea.fee, 88000);

  const files = starterForOffer(first.offer);
  const checks = checkStarterFiles(files, first.offer.tests);
  assert.ok(checks.length > 0);
  assert.ok(checks.every((check) => check.result === "pass"));

  // Minimal input fills required features, days and fee from the local catalog.
  const minimal = freeBrief({
    categoryId: "mini-game",
    title: "Hallway Kicker",
    client: "Break room coordinator",
    clientPriority: "Quick rounds for a shared screen.",
    audience: "Office teams on a five-minute break",
    need: "Tap targets for five hits, show a score and restart.",
    constraints: ["Local-only single player"],
  });
  assert.deepEqual(minimal.brief.requiredFeatureIds, [
    "base.game-input",
    "base.game-score",
    "base.game-finish",
    "base.game-restart",
  ]);
  assert.deepEqual(minimal.brief.optionalFeatureIds, []);
  assert.equal(minimal.brief.days, 3);
  assert.equal(minimal.brief.feeCents, 110000);
  assert.doesNotThrow(() =>
    validateCatalog(BASE_CATEGORIES, [...BASE_STARTER_BRIEFS, minimal.brief]),
  );
  assert.ok(isNamespacedContentId(minimal.brief.id, "base"));
  assert.equal(
    freeBrief({ ...input, id: "base.custom-laundry" }).brief.id,
    "base.custom-laundry",
  );
  assert.equal(
    freeBrief({ ...input, id: "base.custom-laundry" }).dealId,
    "base.custom-laundry",
  );

  assert.throws(
    () =>
      freeBrief({
        ...input,
        need: "Show the logo from https://example.com/logo.png on the page.",
      }),
    CatalogError,
  );
  assert.throws(
    () =>
      freeBrief({
        ...input,
        categoryId: "restaurant" as unknown as typeof input.categoryId,
      }),
    CatalogError,
  );
  assert.throws(() => freeBrief({ ...input, days: 1 }), CatalogError);
  assert.throws(
    () =>
      freeBrief({
        ...input,
        requiredFeatureIds: ["base.app-add"],
      }),
    CatalogError,
  );
  assert.throws(() => freeBrief({ ...input, feeCents: 0 }), CatalogError);
  assert.throws(() => freeBrief({ ...input, id: "base.cafe" }), CatalogError);
  assert.throws(
    () => freeBrief({ ...input, id: "sample.custom" }),
    CatalogError,
  );

  const withoutOptional = freeBrief({ ...input, optionalFeatureIds: [] });
  assert.deepEqual(withoutOptional.brief.optionalFeatureIds, []);
  assert.deepEqual(withoutOptional.offer.optionalFeatures, []);
  assert.equal(withoutOptional.brief.id, first.brief.id);
});

test("generated choices plug into studio offers, pack registration and starters", () => {
  const choices = [0, 1, 2].map((seed) => generateBriefs(seed, 3)).flat();
  const offers = choices.map((choice) => choice.offer);
  const first = choices[0];
  assert.deepEqual(briefToOffer(first.brief), first.offer);

  const accepted = reduceStudio(
    newStudio(9),
    {
      type: "accept_contract",
      briefId: first.brief.id,
      optionalFeatureIds: [],
    },
    offers,
  );
  assert.equal(accepted.ok, true);
  if (accepted.ok) {
    const project = accepted.state.projects[0];
    assert.equal(project.briefId, first.brief.id);
    assert.equal(project.feeCents, first.brief.feeCents);
    assert.equal(project.audience, first.brief.audience);
    assert.equal(project.deadlineDay, 1 + first.brief.days);
    assert.deepEqual(project.requiredTestIds, first.brief.tests);
    assert.deepEqual(
      project.requiredFeatures.map((feature) => feature.id),
      first.brief.requiredFeatureIds,
    );
  }

  const withOptional = choices.find(
    (choice) => choice.offer.optionalFeatures.length === 1,
  );
  assert.ok(withOptional, "catalog offers include an optional feature pack");
  const optionalId = withOptional.offer.optionalFeatures[0].id;
  const optionalAccepted = reduceStudio(
    newStudio(10),
    {
      type: "accept_contract",
      briefId: withOptional.brief.id,
      optionalFeatureIds: [optionalId],
    },
    offers,
  );
  assert.equal(optionalAccepted.ok, true);
  if (optionalAccepted.ok) {
    const project = optionalAccepted.state.projects[0];
    assert.equal(project.optionalFeatures.length, 1);
    assert.equal(project.optionalFeatures[0].id, optionalId);
    assert.ok(
      project.workPoints >
        withOptional.offer.requiredFeatures.reduce(
          (sum, feature) => sum + feature.workPoints,
          0,
        ) +
          withOptional.offer.baseWorkPoints,
    );
  }

  for (const category of BASE_CATEGORIES) {
    const choice = choices.find(
      (candidate) => candidate.categoryId === category.id,
    );
    assert.ok(choice);
    const files = starterForOffer(choice.offer);
    const checks = checkStarterFiles(files, choice.offer.tests);
    assert.ok(checks.length > 0);
    assert.ok(
      checks.every((check) => check.result === "pass"),
      `${category.id} starter checks: ${JSON.stringify(checks)}`,
    );
  }

  const pack = {
    api: 1 as const,
    id: "base",
    version: "1.0.0",
    ideas: choices.map((choice) => choice.idea),
  };
  const catalog = register(pack);
  assert.equal(catalog.size, choices.length);
  for (const choice of choices)
    assert.deepEqual(catalog.get(choice.idea.id), choice.idea);

  assert.deepEqual(
    base.ideas.map((idea) => idea.id),
    ["base.cafe", "base.tasks", "base.arcade"],
  );
});
