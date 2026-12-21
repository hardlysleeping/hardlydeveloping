import {
  TEST_ID_PATTERN,
  isNamespacedContentId,
} from "../../packages/contracts/src/index.ts";
import type { Category, Idea } from "../../packages/core/src/game.ts";

/** One founder produces ten work points per day in the starter economy. */
export const FOUNDER_WORK_POINTS_PER_DAY = 10;
/** Early contracts allow at most one optional feature on top of core scope. */
export const EARLY_MAX_OPTIONAL_FEATURES = 1;

export type CatalogCategoryId = "service-site" | "utility-app" | "mini-game";

export type FeatureSpec = {
  id: string;
  title: string;
  requirement: string;
  testId: string;
  workPoints: number;
};

export type CategorySpec = {
  id: CatalogCategoryId;
  kind: Category;
  label: string;
  description: string;
  baseWorkPoints: number;
  baseRequirements: string[];
  constraints: string[];
  requiredFeatures: FeatureSpec[];
  optionalFeatures: FeatureSpec[];
};

export type StarterBrief = {
  id: string;
  categoryId: CatalogCategoryId;
  title: string;
  client: string;
  clientPriority: string;
  audience: string;
  need: string;
  constraints: string[];
  requiredFeatureIds: string[];
  optionalFeatureIds: string[];
  days: number;
  feeCents: number;
  tests: string[];
};

export type BriefScope = {
  requiredFeatures: FeatureSpec[];
  optionalFeatures: FeatureSpec[];
  workPoints: number;
  founderDays: number;
  requiredTests: string[];
};

export type EarlyOpportunity = {
  brief: StarterBrief;
  category: CategorySpec;
  requiredFeatures: FeatureSpec[];
  optionalFeatures: FeatureSpec[];
  workPoints: number;
  capacityWorkPoints: number;
  founderDays: number;
  tests: string[];
};

export class CatalogError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(path ? `${path}: ${message}` : message);
    this.name = "CatalogError";
    this.path = path;
  }
}

function failCatalog(path: string, message: string): never {
  throw new CatalogError(path, message);
}

const CATEGORY_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
const EXTERNAL_ASSET_PATTERN =
  /(?:https?:\/\/|www\.|\.(?:png|jpe?g|gif|svg|webp|ico)\b)/i;

function assertText(
  value: unknown,
  path: string,
  max: number,
): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0)
    failCatalog(path, "expected non-empty text");
  if (value.length > max)
    failCatalog(path, `expected at most ${max} characters`);
  if (EXTERNAL_ASSET_PATTERN.test(value))
    failCatalog(
      path,
      "catalog text must not reference external URLs or image assets; use original words and local shapes only",
    );
}

function assertInt(value: unknown, path: string, min: number, max: number) {
  if (
    !Number.isSafeInteger(value) ||
    (value as number) < min ||
    (value as number) > max
  )
    failCatalog(
      path,
      `expected an integer between ${min} and ${max}, got ${String(value)}`,
    );
}

function assertTextList(
  value: unknown,
  path: string,
  min: number,
  max: number,
): asserts value is string[] {
  if (!Array.isArray(value))
    failCatalog(path, "expected a list of original requirement texts");
  if (value.length < min || value.length > max)
    failCatalog(path, `expected ${min}..${max} entries, got ${value.length}`);
  value.forEach((item, i) => assertText(item, `${path}[${i}]`, 280));
}

function validateFeatures(
  features: unknown,
  path: string,
  seenFeatureIds: Set<string>,
  seenTestIds: Set<string>,
): void {
  if (!Array.isArray(features))
    failCatalog(path, "expected a feature list with costs and requirements");
  features.forEach((raw, i) => {
    const p = `${path}[${i}]`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
      failCatalog(p, "expected feature object");
    const feature = raw as Record<string, unknown>;
    if (!isNamespacedContentId(feature.id, "base"))
      failCatalog(
        `${p}.id`,
        "feature ID must be namespaced like base.site-hours",
      );
    if (seenFeatureIds.has(feature.id))
      failCatalog(`${p}.id`, `duplicate feature ID ${feature.id}`);
    seenFeatureIds.add(feature.id);
    assertText(feature.title, `${p}.title`, 80);
    assertText(feature.requirement, `${p}.requirement`, 280);
    if (
      typeof feature.testId !== "string" ||
      !TEST_ID_PATTERN.test(feature.testId)
    )
      failCatalog(`${p}.testId`, "expected a stable test ID like filter");
    if (seenTestIds.has(feature.testId))
      failCatalog(
        `${p}.testId`,
        `duplicate observable test ID ${feature.testId}`,
      );
    seenTestIds.add(feature.testId);
    assertInt(feature.workPoints, `${p}.workPoints`, 1, 1000);
  });
}

/**
 * Validate the authored categories and starter briefs. Rejects duplicate
 * kinds/IDs/tests, missing requirements, invalid costs, external image/URL
 * references and briefs whose promised tests do not match required features.
 */
export function validateCatalog(
  categories: readonly CategorySpec[],
  briefs: readonly StarterBrief[],
): void {
  if (!Array.isArray(categories) || categories.length !== 3)
    failCatalog(
      "categories",
      "expected three distinct initial categories: service site, local utility app and playable mini-game",
    );
  const categoryIds = new Set<string>();
  const categoryKinds = new Set<string>();
  const categoryById = new Map<string, CategorySpec>();
  const seenFeatureIds = new Set<string>();

  categories.forEach((raw, i) => {
    const path = `categories[${i}]`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
      failCatalog(path, "expected category object");
    const category = raw as CategorySpec;
    if (
      typeof category.id !== "string" ||
      !CATEGORY_ID_PATTERN.test(category.id)
    )
      failCatalog(`${path}.id`, "expected lowercase category ID");
    if (categoryIds.has(category.id))
      failCatalog(`${path}.id`, `duplicate category ID ${category.id}`);
    categoryIds.add(category.id);
    categoryById.set(category.id, category);
    if (!["site", "app", "game"].includes(category.kind))
      failCatalog(`${path}.kind`, "expected product kind site, app or game");
    if (categoryKinds.has(category.kind))
      failCatalog(
        `${path}.kind`,
        `categories must be distinct product kinds; duplicate ${category.kind}`,
      );
    categoryKinds.add(category.kind);
    assertText(category.label, `${path}.label`, 80);
    assertText(category.description, `${path}.description`, 240);
    assertInt(category.baseWorkPoints, `${path}.baseWorkPoints`, 1, 1000);
    assertTextList(
      category.baseRequirements,
      `${path}.baseRequirements`,
      1,
      12,
    );
    assertTextList(category.constraints, `${path}.constraints`, 1, 12);
    const tests = new Set<string>();
    validateFeatures(
      category.requiredFeatures,
      `${path}.requiredFeatures`,
      seenFeatureIds,
      tests,
    );
    if (
      !Array.isArray(category.requiredFeatures) ||
      category.requiredFeatures.length < 1
    )
      failCatalog(
        `${path}.requiredFeatures`,
        "each category needs at least one required feature with a cost",
      );
    validateFeatures(
      category.optionalFeatures,
      `${path}.optionalFeatures`,
      seenFeatureIds,
      tests,
    );
  });

  for (const kind of ["site", "app", "game"] as const)
    if (!categoryKinds.has(kind))
      failCatalog(
        "categories",
        `expected three distinct categories covering site, app and game; missing ${kind}`,
      );

  if (!Array.isArray(briefs) || briefs.length === 0)
    failCatalog("briefs", "expected at least one original starter brief");
  const briefIds = new Set<string>();
  const briefCountByCategory = new Map<string, number>();
  briefs.forEach((raw, i) => {
    const path = `briefs[${i}]`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
      failCatalog(path, "expected starter brief object");
    const brief = raw as StarterBrief;
    if (!isNamespacedContentId(brief.id, "base"))
      failCatalog(`${path}.id`, "brief ID must be namespaced like base.cafe");
    if (briefIds.has(brief.id))
      failCatalog(`${path}.id`, `duplicate brief ID ${brief.id}`);
    briefIds.add(brief.id);
    const category = categoryById.get(brief.categoryId);
    if (!category)
      failCatalog(
        `${path}.categoryId`,
        `unknown category ${JSON.stringify(brief.categoryId)}`,
      );
    briefCountByCategory.set(
      category.id,
      (briefCountByCategory.get(category.id) ?? 0) + 1,
    );
    assertText(brief.title, `${path}.title`, 80);
    assertText(brief.client, `${path}.client`, 160);
    assertText(brief.clientPriority, `${path}.clientPriority`, 200);
    assertText(brief.audience, `${path}.audience`, 160);
    assertText(brief.need, `${path}.need`, 280);
    assertTextList(brief.constraints, `${path}.constraints`, 1, 8);
    assertInt(brief.days, `${path}.days`, 1, 60);
    assertInt(brief.feeCents, `${path}.feeCents`, 1, 1_000_000_000);

    if (
      !Array.isArray(brief.requiredFeatureIds) ||
      brief.requiredFeatureIds.length < 1
    )
      failCatalog(
        `${path}.requiredFeatureIds`,
        "brief must name at least one required feature",
      );
    const requiredIds = new Set<string>();
    const requiredFeatures: FeatureSpec[] = [];
    for (const [j, featureId] of brief.requiredFeatureIds.entries()) {
      if (requiredIds.has(featureId))
        failCatalog(
          `${path}.requiredFeatureIds[${j}]`,
          `duplicate required feature ${featureId}`,
        );
      requiredIds.add(featureId);
      const feature = category.requiredFeatures.find((f) => f.id === featureId);
      if (!feature)
        failCatalog(
          `${path}.requiredFeatureIds[${j}]`,
          `required feature ${JSON.stringify(featureId)} is not a required feature of category ${category.id}`,
        );
      requiredFeatures.push(feature);
    }
    if (!Array.isArray(brief.optionalFeatureIds))
      failCatalog(
        `${path}.optionalFeatureIds`,
        "expected optional feature ID list",
      );
    if (brief.optionalFeatureIds.length > EARLY_MAX_OPTIONAL_FEATURES)
      failCatalog(
        `${path}.optionalFeatureIds`,
        `early projects allow at most ${EARLY_MAX_OPTIONAL_FEATURES} optional feature`,
      );
    const optionalIds = new Set<string>();
    brief.optionalFeatureIds.forEach((featureId, j) => {
      if (optionalIds.has(featureId))
        failCatalog(
          `${path}.optionalFeatureIds[${j}]`,
          `duplicate optional feature ${featureId}`,
        );
      optionalIds.add(featureId);
      if (!category.optionalFeatures.some((f) => f.id === featureId))
        failCatalog(
          `${path}.optionalFeatureIds[${j}]`,
          `optional feature ${JSON.stringify(featureId)} is not an optional feature of category ${category.id}`,
        );
    });

    if (!Array.isArray(brief.tests) || brief.tests.length === 0)
      failCatalog(`${path}.tests`, "brief must list observable tests");
    if (new Set(brief.tests).size !== brief.tests.length)
      failCatalog(`${path}.tests`, "brief tests must be distinct");
    const expectedTests = requiredFeatures.map((f) => f.testId);
    if (
      brief.tests.length !== expectedTests.length ||
      brief.tests.some((testId, j) => testId !== expectedTests[j])
    )
      failCatalog(
        `${path}.tests`,
        `brief tests must match required feature tests ${JSON.stringify(expectedTests)}, got ${JSON.stringify(brief.tests)}`,
      );
  });

  for (const category of categories) {
    if (!briefCountByCategory.get(category.id))
      failCatalog(
        "briefs",
        `category ${category.id} needs at least one original starter brief`,
      );
  }
}

/** Compute integer work-point cost and promised tests for a brief scope. */
export function briefScope(
  category: CategorySpec,
  brief: StarterBrief,
  selectedOptionalFeatureIds: readonly string[] = [],
): BriefScope {
  if (brief.categoryId !== category.id)
    failCatalog(
      "brief.categoryId",
      `brief ${brief.id} belongs to ${brief.categoryId}, not ${category.id}`,
    );
  if (selectedOptionalFeatureIds.length > EARLY_MAX_OPTIONAL_FEATURES)
    failCatalog(
      "selectedOptionalFeatureIds",
      `early projects allow at most ${EARLY_MAX_OPTIONAL_FEATURES} optional feature`,
    );
  if (
    new Set(selectedOptionalFeatureIds).size !==
    selectedOptionalFeatureIds.length
  )
    failCatalog(
      "selectedOptionalFeatureIds",
      "duplicate optional feature selected",
    );
  const requiredFeatures = brief.requiredFeatureIds.map((id) => {
    const feature = category.requiredFeatures.find((f) => f.id === id);
    if (!feature)
      failCatalog(
        "brief.requiredFeatureIds",
        `unknown required feature ${JSON.stringify(id)}`,
      );
    return feature;
  });
  const optionalFeatures = selectedOptionalFeatureIds.map((id) => {
    const feature = category.optionalFeatures.find((f) => f.id === id);
    if (!feature)
      failCatalog(
        "selectedOptionalFeatureIds",
        `unknown optional feature ${JSON.stringify(id)}`,
      );
    return feature;
  });
  const workPoints =
    category.baseWorkPoints +
    requiredFeatures.reduce((sum, feature) => sum + feature.workPoints, 0) +
    optionalFeatures.reduce((sum, feature) => sum + feature.workPoints, 0);
  return {
    requiredFeatures,
    optionalFeatures,
    workPoints,
    founderDays: Math.ceil(workPoints / FOUNDER_WORK_POINTS_PER_DAY),
    requiredTests: requiredFeatures.map((feature) => feature.testId),
  };
}

/**
 * Produce one reachable early opportunity per distinct category from the
 * authored starter briefs. Reachable means the core scope fits the brief's
 * day capacity at the founder's work rate.
 */
export function generateEarlyOpportunities(
  categories: readonly CategorySpec[] = BASE_CATEGORIES,
  briefs: readonly StarterBrief[] = BASE_STARTER_BRIEFS,
): EarlyOpportunity[] {
  validateCatalog(categories, briefs);
  const opportunities: EarlyOpportunity[] = [];
  for (const category of categories) {
    const categoryBriefs = briefs.filter(
      (brief) => brief.categoryId === category.id,
    );
    let reachableCount = 0;
    for (const brief of categoryBriefs) {
      const scope = briefScope(category, brief);
      const capacityWorkPoints = brief.days * FOUNDER_WORK_POINTS_PER_DAY;
      if (scope.workPoints > capacityWorkPoints) continue;
      reachableCount++;
      opportunities.push({
        brief,
        category,
        requiredFeatures: scope.requiredFeatures,
        optionalFeatures: scope.optionalFeatures,
        workPoints: scope.workPoints,
        capacityWorkPoints,
        founderDays: scope.founderDays,
        tests: scope.requiredTests,
      });
    }
    if (!reachableCount)
      failCatalog(
        `categories.${category.id}`,
        "category has no reachable early opportunity within the founder's work capacity",
      );
  }
  return opportunities;
}

/** Map a starter brief to the legacy pack Idea shape used by the game UI. */
export function briefToIdea(
  brief: StarterBrief,
  categories: readonly CategorySpec[] = BASE_CATEGORIES,
): Idea {
  const category = categories.find((c) => c.id === brief.categoryId);
  if (!category)
    failCatalog(
      "brief.categoryId",
      `unknown category ${JSON.stringify(brief.categoryId)}`,
    );
  const scope = briefScope(category, brief);
  return {
    id: brief.id,
    kind: category.kind,
    title: brief.title,
    client: brief.client,
    audience: brief.audience,
    goal: brief.need,
    tests: scope.requiredTests,
    days: brief.days,
    fee: brief.feeCents,
  };
}

export const BASE_CATEGORIES: readonly CategorySpec[] = [
  {
    id: "service-site",
    kind: "site",
    label: "Service site",
    description:
      "A small local-service website with clear hours, prices and a menu or service filter.",
    baseWorkPoints: 11,
    baseRequirements: [
      "Responsive layout works at 375 px and 1440 px without horizontal scrolling.",
      "Hours and contact information render from local data without network requests.",
      "No form pretends to send a message; contact routes use visible local details.",
    ],
    constraints: [
      "Local-only static files",
      "No online booking or shared appointment slots",
      "No external logos or copied assets",
    ],
    requiredFeatures: [
      {
        id: "base.site-hours",
        title: "Visible opening hours",
        requirement:
          "Opening hours are visible near the title on mobile and desktop.",
        testId: "hours",
        workPoints: 2,
      },
      {
        id: "base.site-prices",
        title: "Menu prices and groups",
        requirement:
          "Each menu or service item shows its price and the group filter excludes other groups.",
        testId: "prices",
        workPoints: 3,
      },
      {
        id: "base.site-filter",
        title: "Touch and keyboard filter",
        requirement:
          "Filter buttons work by touch and keyboard and reset restores every item.",
        testId: "filter",
        workPoints: 4,
      },
    ],
    optionalFeatures: [
      {
        id: "base.site-contact",
        title: "Local contact path",
        requirement:
          "A tap-to-call phone link is visible and the page states that online booking is unavailable.",
        testId: "contact",
        workPoints: 3,
      },
    ],
  },
  {
    id: "utility-app",
    kind: "app",
    label: "Local utility app",
    description:
      "A single-device tool that stores short lists in local storage and recovers after reload.",
    baseWorkPoints: 14,
    baseRequirements: [
      "Works on this device with keyboard and touch controls.",
      "Unavailable storage is reported without losing the visible list.",
      "Responsive layout at 375 px and 1440 px with labelled controls.",
    ],
    constraints: [
      "Local device storage only",
      "No account, sync or shared queue",
      "No external logos or copied assets",
    ],
    requiredFeatures: [
      {
        id: "base.app-add",
        title: "Add items",
        requirement: "Submit a non-empty item and see it appear in the list.",
        testId: "add",
        workPoints: 4,
      },
      {
        id: "base.app-complete",
        title: "Complete items",
        requirement: "Mark an item done and show its completed state.",
        testId: "complete",
        workPoints: 4,
      },
      {
        id: "base.app-remove",
        title: "Remove items",
        requirement:
          "Remove one item and remove only that row from the visible list.",
        testId: "remove",
        workPoints: 4,
      },
      {
        id: "base.app-reload",
        title: "Reload persistence",
        requirement:
          "Reload restores saved items and their completed state on this device.",
        testId: "reload",
        workPoints: 4,
      },
    ],
    optionalFeatures: [
      {
        id: "base.app-clear",
        title: "Clear completed",
        requirement:
          "Clear completed removes only checked items and saves the remaining list.",
        testId: "clear",
        workPoints: 5,
      },
    ],
  },
  {
    id: "mini-game",
    kind: "game",
    label: "Playable mini-game",
    description:
      "A short-session browser game with a fixed win condition, score and restart.",
    baseWorkPoints: 16,
    baseRequirements: [
      "Single-screen playfield fits 375 px and 1440 px without scrolling.",
      "No external images, fonts or logos; original shapes and text only.",
      "Controls respond to both touch or pointer and keyboard.",
    ],
    constraints: [
      "Local-only single player",
      "No network, leaderboards or shared accounts",
      "No external logos or copied assets",
    ],
    requiredFeatures: [
      {
        id: "base.game-input",
        title: "Input control",
        requirement:
          "Pointer or keyboard activation registers a hit on the moving target.",
        testId: "input",
        workPoints: 3,
      },
      {
        id: "base.game-score",
        title: "Visible score",
        requirement:
          "The score updates after each hit and is announced politely.",
        testId: "score",
        workPoints: 3,
      },
      {
        id: "base.game-finish",
        title: "Win condition",
        requirement:
          "Reaching five hits shows a win message and stops accepting hits.",
        testId: "finish",
        workPoints: 4,
      },
      {
        id: "base.game-restart",
        title: "Restart",
        requirement:
          "Restart resets the score and target and returns focus to play.",
        testId: "restart",
        workPoints: 4,
      },
    ],
    optionalFeatures: [
      {
        id: "base.game-timer",
        title: "Timed round",
        requirement: "A countdown ends the round and shows the final score.",
        testId: "timer",
        workPoints: 6,
      },
    ],
  },
];

export const BASE_STARTER_BRIEFS: readonly StarterBrief[] = [
  {
    id: "base.cafe",
    categoryId: "service-site",
    title: "Early Bird",
    client: "Cafe owner who wants fewer phone questions",
    clientPriority:
      "Commuters want breakfast details without calling ahead during the morning rush.",
    audience: "Commuters ordering before work",
    need: "Show opening hours, prices and a working menu filter on mobile.",
    constraints: [
      "No online ordering or booking",
      "Hours and menu stay local and editable",
    ],
    requiredFeatureIds: [
      "base.site-hours",
      "base.site-prices",
      "base.site-filter",
    ],
    optionalFeatureIds: ["base.site-contact"],
    days: 2,
    feeCents: 85000,
    tests: ["hours", "prices", "filter"],
  },
  {
    id: "base.tasks",
    categoryId: "utility-app",
    title: "Shift Notes",
    client: "A shop lead with a shared counter device",
    clientPriority:
      "One shared counter device should keep the opening and closing checklist in order.",
    audience: "Busy opening and closing staff",
    need: "Add, complete and remove tasks on this device. Preserve tasks on reload.",
    constraints: [
      "One shared counter device",
      "Storage failure must be explained, not hidden",
    ],
    requiredFeatureIds: [
      "base.app-add",
      "base.app-complete",
      "base.app-remove",
      "base.app-reload",
    ],
    optionalFeatureIds: ["base.app-clear"],
    days: 3,
    feeCents: 125000,
    tests: ["add", "complete", "remove", "reload"],
  },
  {
    id: "base.arcade",
    categoryId: "mini-game",
    title: "Beacon Tap",
    client: "A local arcade promoter",
    clientPriority:
      "Players should understand the goal and finish within one short break.",
    audience: "Short-session mobile and keyboard players",
    need: "Hit a moving target five times, show a score and restart.",
    constraints: ["One short round", "Touch, pointer and keyboard input"],
    requiredFeatureIds: [
      "base.game-input",
      "base.game-score",
      "base.game-finish",
      "base.game-restart",
    ],
    optionalFeatureIds: ["base.game-timer"],
    days: 3,
    feeCents: 110000,
    tests: ["input", "score", "finish", "restart"],
  },
];
