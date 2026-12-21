import test from "node:test";
import assert from "node:assert/strict";
import { base } from "../extensions/base/index.ts";
import { market } from "../extensions/weekend-market/index.ts";
import {
  BASE_CATEGORIES,
  BASE_STARTER_BRIEFS,
  CatalogError,
  FOUNDER_WORK_POINTS_PER_DAY,
  briefScope,
  briefToIdea,
  generateEarlyOpportunities,
  validateCatalog,
  type CategorySpec,
  type StarterBrief,
} from "../extensions/base/catalog.ts";
import { register } from "../packages/core/src/game.ts";

function catalogCopy() {
  return {
    categories: structuredClone(BASE_CATEGORIES) as unknown as CategorySpec[],
    briefs: structuredClone(BASE_STARTER_BRIEFS) as unknown as StarterBrief[],
  };
}

function expectInvalid(
  mutate: (copy: ReturnType<typeof catalogCopy>) => void,
  pattern: RegExp,
) {
  const copy = catalogCopy();
  mutate(copy);
  assert.throws(
    () => validateCatalog(copy.categories, copy.briefs),
    (error: unknown) => {
      assert.ok(error instanceof CatalogError);
      assert.match(error.path, /\S/);
      assert.match(error.message, pattern);
      return true;
    },
  );
}

test("three distinct original categories validate with real feature costs and requirements", () => {
  assert.equal(BASE_CATEGORIES.length, 3);
  assert.deepEqual(
    BASE_CATEGORIES.map((category) => category.kind),
    ["site", "app", "game"],
  );
  assert.equal(new Set(BASE_CATEGORIES.map((category) => category.id)).size, 3);
  assert.doesNotThrow(() =>
    validateCatalog(BASE_CATEGORIES, BASE_STARTER_BRIEFS),
  );

  for (const category of BASE_CATEGORIES) {
    assert.ok(category.requiredFeatures.length >= 3);
    assert.ok(category.baseRequirements.length >= 3);
    assert.ok(
      category.constraints.some((text) =>
        text.includes("No external logos or copied assets"),
      ),
    );
    for (const feature of [
      ...category.requiredFeatures,
      ...category.optionalFeatures,
    ]) {
      assert.ok(feature.id.startsWith("base."));
      assert.ok(Number.isSafeInteger(feature.workPoints));
      assert.ok(feature.workPoints > 0);
      assert.match(feature.requirement, /\w/);
      assert.match(feature.testId, /^[a-z][a-z0-9_-]{0,40}$/);
    }
  }
});

test("starter briefs price required and optional features against founder capacity", () => {
  const byCategory = new Map(BASE_CATEGORIES.map((c) => [c.id, c]));
  const expected = new Map([
    ["service-site", { required: 20, optionalDays: 3 }],
    ["utility-app", { required: 30, optionalDays: 4 }],
    ["mini-game", { required: 30, optionalDays: 4 }],
  ]);
  for (const brief of BASE_STARTER_BRIEFS) {
    const category = byCategory.get(brief.categoryId);
    assert.ok(category);
    assert.match(brief.clientPriority, /\w/);
    assert.ok(brief.constraints.length >= 1);
    assert.equal(brief.optionalFeatureIds.length <= 1, true);
    assert.ok(brief.feeCents > 0);
    assert.ok(Number.isSafeInteger(brief.feeCents));

    const scope = briefScope(category, brief);
    const featureSum = scope.requiredFeatures.reduce(
      (sum, feature) => sum + feature.workPoints,
      0,
    );
    assert.equal(scope.workPoints, category.baseWorkPoints + featureSum);
    assert.equal(
      scope.founderDays,
      Math.ceil(scope.workPoints / FOUNDER_WORK_POINTS_PER_DAY),
    );
    assert.equal(scope.founderDays, brief.days);
    assert.deepEqual(scope.requiredTests, brief.tests);
    assert.equal(
      scope.workPoints,
      expected.get(brief.categoryId)?.required ?? -1,
    );

    const [optionalId] = brief.optionalFeatureIds;
    assert.ok(optionalId);
    const withOptional = briefScope(category, brief, [optionalId]);
    assert.equal(withOptional.optionalFeatures.length, 1);
    assert.equal(
      withOptional.workPoints,
      scope.workPoints + withOptional.optionalFeatures[0].workPoints,
    );
    assert.equal(
      withOptional.founderDays,
      expected.get(brief.categoryId)?.optionalDays ?? -1,
    );
    assert.throws(
      () => briefScope(category, brief, [optionalId, optionalId]),
      /at most 1 optional feature/,
    );
    assert.throws(
      () => briefScope(category, brief, ["base.none"]),
      /unknown optional feature/,
    );
  }
});

test("generateEarlyOpportunities yields three distinct reachable opportunities", () => {
  const first = generateEarlyOpportunities();
  const second = generateEarlyOpportunities();
  assert.deepEqual(first, second);
  assert.equal(first.length, 3);
  assert.deepEqual(
    first.map((o) => o.category.kind),
    ["site", "app", "game"],
  );
  assert.equal(new Set(first.map((o) => o.category.id)).size, 3);
  assert.equal(new Set(first.map((o) => o.brief.id)).size, 3);
  assert.deepEqual(
    first.map((o) => o.brief.title),
    ["Early Bird", "Shift Notes", "Beacon Tap"],
  );
  for (const opportunity of first) {
    assert.ok(
      opportunity.workPoints <= opportunity.capacityWorkPoints,
      "opportunity fits early founder capacity",
    );
    assert.equal(
      opportunity.capacityWorkPoints,
      opportunity.brief.days * FOUNDER_WORK_POINTS_PER_DAY,
    );
    assert.equal(
      opportunity.founderDays,
      Math.ceil(opportunity.workPoints / FOUNDER_WORK_POINTS_PER_DAY),
    );
    assert.ok(opportunity.founderDays <= opportunity.brief.days);
    assert.deepEqual(opportunity.tests, opportunity.brief.tests);
    assert.equal(opportunity.optionalFeatures.length, 0);
    assert.equal(opportunity.brief.optionalFeatureIds.length, 1);
  }

  const tight = catalogCopy();
  tight.briefs[0].days = 1;
  assert.throws(
    () => generateEarlyOpportunities(tight.categories, tight.briefs),
    /no reachable early opportunity/,
  );
});

test("base pack exposes the three authored starter briefs unchanged", () => {
  assert.deepEqual(
    base.ideas.map((idea) => idea.id),
    ["base.cafe", "base.tasks", "base.arcade"],
  );
  assert.deepEqual(
    base.ideas.map((idea) => idea.kind),
    ["site", "app", "game"],
  );
  const ideasById = new Map(base.ideas.map((idea) => [idea.id, idea]));
  for (const brief of BASE_STARTER_BRIEFS) {
    const idea = ideasById.get(brief.id);
    assert.deepEqual(idea, briefToIdea(brief));
    assert.ok(idea);
    assert.equal(idea.title, brief.title);
    assert.equal(idea.client, brief.client);
    assert.equal(idea.audience, brief.audience);
    assert.equal(idea.goal, brief.need);
    assert.deepEqual(idea.tests, brief.tests);
    assert.equal(idea.days, brief.days);
    assert.equal(idea.fee, brief.feeCents);
  }
  assert.equal(register(base, market).size, 4);
});

test("catalog validation rejects malformed, duplicated and copied-asset content", () => {
  expectInvalid((copy) => {
    copy.categories[1].kind = "site";
  }, /distinct product kinds/);

  expectInvalid((copy) => {
    copy.categories.pop();
  }, /expected three distinct initial categories/);

  expectInvalid((copy) => {
    copy.categories[0].requiredFeatures[1].id =
      copy.categories[0].requiredFeatures[0].id;
  }, /duplicate feature ID/);

  expectInvalid((copy) => {
    copy.categories[0].optionalFeatures[0].testId = "hours";
  }, /duplicate observable test ID/);

  for (const badCost of [0, 1.5, -2, "4" as unknown as number]) {
    expectInvalid((copy) => {
      copy.categories[2].requiredFeatures[0].workPoints = badCost;
    }, /workPoints/);
  }

  expectInvalid((copy) => {
    copy.categories[0].requiredFeatures[0].requirement = "   ";
  }, /requirement/);

  expectInvalid((copy) => {
    copy.categories[0].requiredFeatures[0].requirement =
      "Use the cafe logo from https://example.com/cafe.png";
  }, /external URLs or image assets/);

  expectInvalid((copy) => {
    copy.briefs[0].title = "Copy assets/shop-logo.svg";
  }, /external URLs or image assets/);

  expectInvalid((copy) => {
    copy.briefs[0].categoryId = "unknown" as CategorySpec["id"];
  }, /unknown category/);

  expectInvalid((copy) => {
    copy.briefs[0].requiredFeatureIds[0] = "base.missing";
  }, /not a required feature/);

  expectInvalid((copy) => {
    copy.briefs[0].optionalFeatureIds = ["base.app-clear"];
  }, /not an optional feature/);

  expectInvalid((copy) => {
    copy.briefs[0].optionalFeatureIds = [
      "base.site-contact",
      "base.site-contact",
    ];
  }, /at most 1 optional feature/);

  expectInvalid((copy) => {
    copy.briefs[0].tests[0] = "contact";
  }, /brief tests must match/);

  expectInvalid((copy) => {
    copy.briefs[1].id = copy.briefs[0].id;
  }, /duplicate brief ID/);

  expectInvalid((copy) => {
    copy.briefs.pop();
  }, /category mini-game needs at least one original starter brief/);

  expectInvalid((copy) => {
    copy.briefs[0].feeCents = 0;
  }, /feeCents/);

  expectInvalid((copy) => {
    copy.briefs[0].need = "";
  }, /\.need/);

  const emptyRequirement = catalogCopy();
  emptyRequirement.categories[1].requiredFeatures[0].requirement = "";
  assert.throws(
    () => validateCatalog(emptyRequirement.categories, emptyRequirement.briefs),
    CatalogError,
  );
});
