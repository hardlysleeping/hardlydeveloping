import { normalizeSeed, nextRng } from "../../packages/core/src/rng.ts";
import { isNamespacedContentId } from "../../packages/contracts/src/index.ts";
import type { Idea } from "../../packages/core/src/game.ts";
import type {
  StudioFeature,
  StudioOffer,
} from "../../packages/core/src/studio.ts";
import {
  BASE_CATEGORIES,
  BASE_STARTER_BRIEFS,
  CatalogError,
  FOUNDER_WORK_POINTS_PER_DAY,
  briefScope,
  briefToIdea,
  validateCatalog,
  type CatalogCategoryId,
  type CategorySpec,
  type FeatureSpec,
  type StarterBrief,
} from "./catalog.ts";

/** Fields that can be pinned while rerolling a generated brief. */
export const BRIEF_FIELDS = [
  "categoryId",
  "audience",
  "need",
  "constraints",
  "deliveryPack",
] as const;

export type BriefField = (typeof BRIEF_FIELDS)[number];

/** True pins the matching field of the session's current brief on reroll. */
export type BriefLocks = Partial<Record<BriefField, boolean>>;

/** A category, need and audience combination cannot repeat inside this window. */
export const DEFAULT_BRIEF_COOLDOWN = 3;

export type BriefAudience = {
  id: string;
  categoryId: CatalogCategoryId;
  label: string;
  client: string;
  clientPriority: string;
};

export type BriefNeed = {
  id: string;
  categoryId: CatalogCategoryId;
  title: string;
  label: string;
  audienceIds: readonly string[];
};

export type BriefConstraint = {
  id: string;
  categoryId: CatalogCategoryId;
  text: string;
  /** Null fits every delivery pack in the category; a list restricts packs. */
  packIds: readonly string[] | null;
};

export type BriefDeliveryPack = {
  id: string;
  categoryId: CatalogCategoryId;
  label: string;
  requiredFeatureIds: readonly string[];
  optionalFeatureIds: readonly string[];
  feeBaseCents: number;
  feeStepCents: number;
  feeVariants: number;
};

export const BRIEF_AUDIENCES: readonly BriefAudience[] = [
  {
    id: "base.aud-site-commuters",
    categoryId: "service-site",
    label: "Commuters ordering before work",
    client: "Cafe owner who wants fewer phone questions",
    clientPriority:
      "Commuters want breakfast details without calling ahead during the morning rush.",
  },
  {
    id: "base.aud-site-weekend",
    categoryId: "service-site",
    label: "Weekend visitors planning a late lunch",
    client: "Small bakery counter team",
    clientPriority: "Visitors decide from their phones before walking over.",
  },
  {
    id: "base.aud-site-neighbors",
    categoryId: "service-site",
    label: "New neighbors looking for a weekday routine",
    client: "Neighborhood lunch counter owner",
    clientPriority:
      "New neighbors need clear hours and prices before their first visit.",
  },
  {
    id: "base.aud-site-regulars",
    categoryId: "service-site",
    label: "Regulars checking today's pickup menu",
    client: "Family deli counter lead",
    clientPriority:
      "Regulars want the day's menu groups and prices without guessing.",
  },
  {
    id: "base.aud-app-counter",
    categoryId: "utility-app",
    label: "Busy opening and closing staff",
    client: "A shop lead with a shared counter device",
    clientPriority:
      "One shared counter device should keep the opening and closing checklist in order.",
  },
  {
    id: "base.aud-app-market",
    categoryId: "utility-app",
    label: "Market stall crew packing up",
    client: "Weekend market coordinator",
    clientPriority:
      "Crew members rotate through the stall and need the same local checklist.",
  },
  {
    id: "base.aud-app-studio",
    categoryId: "utility-app",
    label: "Studio assistants resetting rooms",
    client: "Photo studio manager",
    clientPriority:
      "Assistants share one tablet and must see which reset steps are finished.",
  },
  {
    id: "base.aud-app-kitchen",
    categoryId: "utility-app",
    label: "Small kitchen prep team",
    client: "Kitchen supervisor on a single tablet",
    clientPriority:
      "Prep tasks need to survive a reload on the shared kitchen tablet.",
  },
  {
    id: "base.aud-game-break",
    categoryId: "mini-game",
    label: "Short-session mobile and keyboard players",
    client: "A local arcade promoter",
    clientPriority:
      "Players should understand the goal and finish within one short break.",
  },
  {
    id: "base.aud-game-library",
    categoryId: "mini-game",
    label: "Young visitors at the library corner",
    client: "Children's librarian planning a demo booth",
    clientPriority:
      "New players of any reading speed should see the score and restart.",
  },
  {
    id: "base.aud-game-team",
    categoryId: "mini-game",
    label: "Office teams taking a five-minute break",
    client: "Small studio office manager",
    clientPriority:
      "Players pass a keyboard around and need quick rounds that reset cleanly.",
  },
  {
    id: "base.aud-game-fair",
    categoryId: "mini-game",
    label: "Town fair visitors waiting in line",
    client: "Fair booth volunteer coordinator",
    clientPriority:
      "Passersby get one quick round and must understand it without instructions.",
  },
];

export const BRIEF_NEEDS: readonly BriefNeed[] = [
  {
    id: "base.need-site-menu",
    categoryId: "service-site",
    title: "Morning Menu Board",
    label: "Show opening hours, prices and a working menu filter on mobile.",
    audienceIds: [
      "base.aud-site-commuters",
      "base.aud-site-weekend",
      "base.aud-site-neighbors",
    ],
  },
  {
    id: "base.need-site-groups",
    categoryId: "service-site",
    title: "Counter Group Guide",
    label:
      "Group each menu item with a price and let visitors filter down to one group.",
    audienceIds: [
      "base.aud-site-weekend",
      "base.aud-site-neighbors",
      "base.aud-site-regulars",
    ],
  },
  {
    id: "base.need-site-hours",
    categoryId: "service-site",
    title: "Hours at a Glance",
    label:
      "Lead with opening hours, then show prices by group with a reset filter.",
    audienceIds: [
      "base.aud-site-commuters",
      "base.aud-site-weekend",
      "base.aud-site-neighbors",
      "base.aud-site-regulars",
    ],
  },
  {
    id: "base.need-site-pickup",
    categoryId: "service-site",
    title: "Pickup Menu Card",
    label:
      "Let regulars scan prices by group, check hours and reset the filter.",
    audienceIds: [
      "base.aud-site-commuters",
      "base.aud-site-neighbors",
      "base.aud-site-regulars",
    ],
  },
  {
    id: "base.need-app-checklist",
    categoryId: "utility-app",
    title: "Shift Notes",
    label:
      "Add, complete and remove tasks on this device. Preserve tasks on reload.",
    audienceIds: [
      "base.aud-app-counter",
      "base.aud-app-market",
      "base.aud-app-studio",
      "base.aud-app-kitchen",
    ],
  },
  {
    id: "base.need-app-reset",
    categoryId: "utility-app",
    title: "Room Reset List",
    label:
      "Add reset steps, mark them complete and keep the list after a reload.",
    audienceIds: [
      "base.aud-app-market",
      "base.aud-app-studio",
      "base.aud-app-kitchen",
    ],
  },
  {
    id: "base.need-app-prep",
    categoryId: "utility-app",
    title: "Prep Board",
    label:
      "Track prep items with done marks, single-row removal and reload recovery.",
    audienceIds: [
      "base.aud-app-counter",
      "base.aud-app-market",
      "base.aud-app-kitchen",
    ],
  },
  {
    id: "base.need-app-packing",
    categoryId: "utility-app",
    title: "Pack-Down Sheet",
    label:
      "Keep a short pack-down checklist that survives a reload on the shared tablet.",
    audienceIds: [
      "base.aud-app-counter",
      "base.aud-app-market",
      "base.aud-app-studio",
    ],
  },
  {
    id: "base.need-game-tap",
    categoryId: "mini-game",
    title: "Beacon Tap",
    label: "Hit a moving target five times, show a score and restart.",
    audienceIds: [
      "base.aud-game-break",
      "base.aud-game-library",
      "base.aud-game-team",
      "base.aud-game-fair",
    ],
  },
  {
    id: "base.need-game-relay",
    categoryId: "mini-game",
    title: "Corner Relay",
    label:
      "Tap or key into a moving marker, count hits and offer a clean restart.",
    audienceIds: [
      "base.aud-game-break",
      "base.aud-game-library",
      "base.aud-game-team",
      "base.aud-game-fair",
    ],
  },
  {
    id: "base.need-game-dots",
    categoryId: "mini-game",
    title: "Dot Catch",
    label:
      "Players catch five moving dots with pointer or keyboard while the score stays readable.",
    audienceIds: [
      "base.aud-game-break",
      "base.aud-game-library",
      "base.aud-game-fair",
    ],
  },
  {
    id: "base.need-game-buzzer",
    categoryId: "mini-game",
    title: "Quick Buzzer",
    label:
      "Land five quick hits, show the score and reset the round for the next player.",
    audienceIds: [
      "base.aud-game-break",
      "base.aud-game-team",
      "base.aud-game-fair",
    ],
  },
];

export const BRIEF_CONSTRAINTS: readonly BriefConstraint[] = [
  {
    id: "base.con-site-local",
    categoryId: "service-site",
    text: "Local-only static files",
    packIds: null,
  },
  {
    id: "base.con-site-no-order",
    categoryId: "service-site",
    text: "No online ordering or booking",
    packIds: null,
  },
  {
    id: "base.con-site-editable",
    categoryId: "service-site",
    text: "Hours and menu stay local and editable",
    packIds: null,
  },
  {
    id: "base.con-site-mobile",
    categoryId: "service-site",
    text: "Phone layout is the first screen to finish",
    packIds: null,
  },
  {
    id: "base.con-site-call-visible",
    categoryId: "service-site",
    text: "Call button uses a visible local number",
    packIds: ["base.pack-site-contact"],
  },
  {
    id: "base.con-site-call-off",
    categoryId: "service-site",
    text: "No call button unless the client selects it",
    packIds: ["base.pack-site-core"],
  },
  {
    id: "base.con-app-local",
    categoryId: "utility-app",
    text: "Local device storage only",
    packIds: null,
  },
  {
    id: "base.con-app-no-sync",
    categoryId: "utility-app",
    text: "No account, sync or shared queue",
    packIds: null,
  },
  {
    id: "base.con-app-shared",
    categoryId: "utility-app",
    text: "Runs on one shared tablet",
    packIds: null,
  },
  {
    id: "base.con-app-storage-warning",
    categoryId: "utility-app",
    text: "Storage failure must be explained, not hidden",
    packIds: null,
  },
  {
    id: "base.con-app-clear-safe",
    categoryId: "utility-app",
    text: "Clear completed keeps unchecked rows untouched",
    packIds: ["base.pack-app-clear"],
  },
  {
    id: "base.con-app-core-first",
    categoryId: "utility-app",
    text: "Keep the core list usable before adding extras",
    packIds: ["base.pack-app-core"],
  },
  {
    id: "base.con-game-single",
    categoryId: "mini-game",
    text: "Local-only single player",
    packIds: null,
  },
  {
    id: "base.con-game-no-network",
    categoryId: "mini-game",
    text: "No network, leaderboards or shared accounts",
    packIds: null,
  },
  {
    id: "base.con-game-short",
    categoryId: "mini-game",
    text: "One short round",
    packIds: null,
  },
  {
    id: "base.con-game-controls",
    categoryId: "mini-game",
    text: "Touch, pointer and keyboard input",
    packIds: null,
  },
  {
    id: "base.con-game-timer-visible",
    categoryId: "mini-game",
    text: "Countdown stays visible through the whole round",
    packIds: ["base.pack-game-timer"],
  },
  {
    id: "base.con-game-no-timer",
    categoryId: "mini-game",
    text: "Round can finish without a timer",
    packIds: ["base.pack-game-core"],
  },
];

const SITE_CORE = [
  "base.site-hours",
  "base.site-prices",
  "base.site-filter",
] as const;
const APP_CORE = [
  "base.app-add",
  "base.app-complete",
  "base.app-remove",
  "base.app-reload",
] as const;
const GAME_CORE = [
  "base.game-input",
  "base.game-score",
  "base.game-finish",
  "base.game-restart",
] as const;

export const BRIEF_DELIVERY_PACKS: readonly BriefDeliveryPack[] = [
  {
    id: "base.pack-site-core",
    categoryId: "service-site",
    label: "Menu board core",
    requiredFeatureIds: SITE_CORE,
    optionalFeatureIds: [],
    feeBaseCents: 75000,
    feeStepCents: 5000,
    feeVariants: 8,
  },
  {
    id: "base.pack-site-contact",
    categoryId: "service-site",
    label: "Menu board with local call path",
    requiredFeatureIds: SITE_CORE,
    optionalFeatureIds: ["base.site-contact"],
    feeBaseCents: 85000,
    feeStepCents: 6000,
    feeVariants: 8,
  },
  {
    id: "base.pack-app-core",
    categoryId: "utility-app",
    label: "Shared list core",
    requiredFeatureIds: APP_CORE,
    optionalFeatureIds: [],
    feeBaseCents: 105000,
    feeStepCents: 7500,
    feeVariants: 8,
  },
  {
    id: "base.pack-app-clear",
    categoryId: "utility-app",
    label: "Shared list with clear completed",
    requiredFeatureIds: APP_CORE,
    optionalFeatureIds: ["base.app-clear"],
    feeBaseCents: 125000,
    feeStepCents: 8000,
    feeVariants: 8,
  },
  {
    id: "base.pack-game-core",
    categoryId: "mini-game",
    label: "Quick round core",
    requiredFeatureIds: GAME_CORE,
    optionalFeatureIds: [],
    feeBaseCents: 95000,
    feeStepCents: 6000,
    feeVariants: 8,
  },
  {
    id: "base.pack-game-timer",
    categoryId: "mini-game",
    label: "Quick round with timer",
    requiredFeatureIds: GAME_CORE,
    optionalFeatureIds: ["base.game-timer"],
    feeBaseCents: 110000,
    feeStepCents: 7000,
    feeVariants: 8,
  },
];

export type BriefChoice = {
  brief: StarterBrief;
  offer: StudioOffer;
  idea: Idea;
  dealId: string;
  source: "generated" | "free";
  seed: number;
  drawIndex: number;
  categoryId: CatalogCategoryId;
  audienceId: string;
  needId: string;
  constraintIds: string[];
  packId: string;
  /** Cooldown key over category, need and audience. */
  key: string;
};

export type BriefSession = {
  seed: number;
  cooldown: number;
  nextIndex: number;
  lastSeen: Record<string, number>;
  current: BriefChoice | null;
};

export type BriefSessionOptions = {
  cooldown?: number;
};

export type FreeBriefInput = {
  categoryId: CatalogCategoryId;
  title: string;
  client: string;
  clientPriority: string;
  audience: string;
  need: string;
  constraints: readonly string[];
  requiredFeatureIds?: readonly string[];
  optionalFeatureIds?: readonly string[];
  days?: number;
  feeCents?: number;
  id?: string;
  seed?: number;
};

const FREE_BRIEF_DEFAULT_FEES: Record<CatalogCategoryId, number> = {
  "service-site": 85000,
  "utility-app": 125000,
  "mini-game": 110000,
};

function normalizeCooldown(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000)
    throw Error("Brief cooldown must be a non-negative integer");
  return value;
}

function normalizeCount(count: number): number {
  if (!Number.isSafeInteger(count) || count < 1 || count > 1000)
    throw Error("Brief count must be an integer between 1 and 1000");
  return count;
}

function normalizeIndex(index: number): number {
  if (!Number.isSafeInteger(index) || index < 0)
    throw Error("Brief index must be a non-negative integer");
  return index;
}

function toStudioFeature(feature: FeatureSpec): StudioFeature {
  return {
    id: feature.id,
    title: feature.title,
    requirement: feature.requirement,
    testId: feature.testId,
    workPoints: feature.workPoints,
  };
}

/** Build the studio offer for any valid catalog brief without provider calls. */
export function briefToOffer(
  brief: StarterBrief,
  categories: readonly CategorySpec[] = BASE_CATEGORIES,
): StudioOffer {
  const category = categories.find((item) => item.id === brief.categoryId);
  if (!category)
    throw new CatalogError(
      "brief.categoryId",
      `unknown category ${JSON.stringify(brief.categoryId)}`,
    );
  const scope = briefScope(category, brief);
  const optionalFeatures = category.optionalFeatures
    .filter((feature) => brief.optionalFeatureIds.includes(feature.id))
    .map(toStudioFeature);
  return {
    briefId: brief.id,
    categoryId: category.id,
    kind: category.kind,
    title: brief.title,
    client: brief.client,
    clientPriority: brief.clientPriority,
    audience: brief.audience,
    need: brief.need,
    constraints: [...brief.constraints],
    days: brief.days,
    feeCents: brief.feeCents,
    baseWorkPoints: category.baseWorkPoints,
    baseRequirements: [...category.baseRequirements],
    requiredFeatures: scope.requiredFeatures.map(toStudioFeature),
    optionalFeatures,
    tests: [...scope.requiredTests],
  };
}

function makeChoice(
  brief: StarterBrief,
  meta: {
    source: BriefChoice["source"];
    seed: number;
    drawIndex: number;
    audienceId: string;
    needId: string;
    constraintIds: string[];
    packId: string;
    key: string;
  },
): BriefChoice {
  return {
    brief,
    offer: briefToOffer(brief),
    idea: briefToIdea(brief),
    dealId: brief.id,
    source: meta.source,
    seed: meta.seed,
    drawIndex: meta.drawIndex,
    categoryId: brief.categoryId,
    audienceId: meta.audienceId,
    needId: meta.needId,
    constraintIds: [...meta.constraintIds],
    packId: meta.packId,
    key: meta.key,
  };
}

function ensureValidBrief(brief: StarterBrief): void {
  validateCatalog(BASE_CATEGORIES, [...BASE_STARTER_BRIEFS, brief]);
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function hash32(text: string): number {
  let hash = FNV_OFFSET;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

function hex32(value: number, width: number): string {
  return (value >>> 0)
    .toString(16)
    .padStart(8, "0")
    .slice(8 - width);
}

function rngForDraw(seed: number, drawIndex: number): number {
  const base = normalizeSeed(seed);
  let state = (base ^ Math.imul(drawIndex + 1, 0x9e3779b1)) >>> 0;
  state = nextRng(state);
  state = nextRng((state ^ Math.imul(base + 1, 0x85ebca6b)) >>> 0);
  return nextRng(state);
}

function pickOne<T>(
  state: number,
  values: readonly T[],
): { value: T; state: number } {
  if (values.length === 0)
    throw Error("Brief catalog has no compatible choice for this selection");
  const next = nextRng(state);
  // Use the high bits; the low bits of an LCG have a short period.
  return { value: values[(next >>> 8) % values.length], state: next };
}

type CandidateTuple = {
  category: CategorySpec;
  audience: BriefAudience;
  need: BriefNeed;
  packs: BriefDeliveryPack[];
  key: string;
};

function locksFrom(
  locks: BriefLocks,
  current: BriefChoice | null,
  field: BriefField,
): boolean {
  return current !== null && locks[field] === true;
}

function buildCandidateTuples(
  locks: BriefLocks,
  current: BriefChoice | null,
): CandidateTuple[] {
  const locked = (field: BriefField) => locksFrom(locks, current, field);
  const anyLocked = BRIEF_FIELDS.some((field) => locked(field));
  const categories = BASE_CATEGORIES.filter(
    (category) => !anyLocked || category.id === current!.brief.categoryId,
  );
  const tuples: CandidateTuple[] = [];
  for (const category of categories) {
    const audiences = BRIEF_AUDIENCES.filter(
      (audience) =>
        audience.categoryId === category.id &&
        (!locked("audience") || audience.id === current!.audienceId),
    );
    const needs = BRIEF_NEEDS.filter(
      (need) =>
        need.categoryId === category.id &&
        (!locked("need") || need.id === current!.needId),
    );
    for (const audience of audiences) {
      for (const need of needs) {
        if (!need.audienceIds.includes(audience.id)) continue;
        let packs = BRIEF_DELIVERY_PACKS.filter(
          (pack) => pack.categoryId === category.id,
        );
        if (locked("deliveryPack"))
          packs = packs.filter((pack) => pack.id === current!.packId);
        if (locked("constraints")) {
          packs = packs.filter((pack) =>
            current!.constraintIds.every((constraintId) => {
              const constraint = BRIEF_CONSTRAINTS.find(
                (item) =>
                  item.id === constraintId && item.categoryId === category.id,
              );
              return (
                constraint !== undefined &&
                (constraint.packIds === null ||
                  constraint.packIds.includes(pack.id))
              );
            }),
          );
        }
        if (packs.length === 0) continue;
        tuples.push({
          category,
          audience,
          need,
          packs,
          key: `${category.id}|${need.id}|${audience.id}`,
        });
      }
    }
  }
  return tuples;
}

function isCoolingDown(
  lastSeen: Record<string, number>,
  key: string,
  drawIndex: number,
  cooldown: number,
): boolean {
  if (cooldown === 0) return false;
  const seen = lastSeen[key];
  return seen !== undefined && drawIndex - seen < cooldown;
}

function generateDraw(
  seed: number,
  drawIndex: number,
  cooldown: number,
  lastSeen: Record<string, number>,
  locks: BriefLocks,
  current: BriefChoice | null,
): BriefChoice {
  const tuples = buildCandidateTuples(locks, current);
  if (tuples.length === 0)
    throw Error("No compatible brief choice available for these locks");
  const fresh = tuples.filter(
    (tuple) => !isCoolingDown(lastSeen, tuple.key, drawIndex, cooldown),
  );
  const pool = fresh.length > 0 ? fresh : tuples;

  let rng = rngForDraw(seed, drawIndex);
  const tuplePick = pickOne(rng, pool);
  rng = tuplePick.state;
  const { category, audience, need, packs, key } = tuplePick.value;

  const packPick = pickOne(rng, packs);
  rng = packPick.state;
  const pack = packPick.value;

  let constraintIds: string[];
  let constraints: string[];
  const hasCurrent = current !== null;
  if (hasCurrent && locks.constraints === true) {
    constraintIds = [...current.constraintIds];
    constraints = [...current.brief.constraints];
  } else {
    const compatible = BRIEF_CONSTRAINTS.filter(
      (constraint) =>
        constraint.categoryId === category.id &&
        (constraint.packIds === null || constraint.packIds.includes(pack.id)),
    );
    if (compatible.length === 0)
      throw Error("Brief catalog has no constraints for this delivery pack");
    const counts: number[] = [];
    for (let count = 2; count <= Math.min(3, compatible.length); count++)
      counts.push(count);
    if (counts.length === 0) counts.push(1);
    const countPick = pickOne(rng, counts);
    rng = countPick.state;
    const remaining = [...compatible];
    const selected: BriefConstraint[] = [];
    for (let count = 0; count < countPick.value; count++) {
      const constraintPick = pickOne(rng, remaining);
      rng = constraintPick.state;
      selected.push(constraintPick.value);
      remaining.splice(remaining.indexOf(constraintPick.value), 1);
    }
    constraintIds = selected.map((constraint) => constraint.id);
    constraints = selected.map((constraint) => constraint.text);
  }

  const feeRoll = nextRng(rng);
  const feeCents =
    pack.feeBaseCents +
    ((feeRoll >>> 8) % pack.feeVariants) * pack.feeStepCents;

  const signature = [
    seed,
    drawIndex,
    category.id,
    need.id,
    audience.id,
    pack.id,
    constraintIds.join(","),
    feeCents,
  ].join("|");
  const dealId = `base.${category.kind}-${hex32(seed, 8)}-${drawIndex.toString(36)}-${hex32(hash32(signature), 4)}`;

  const provisional: StarterBrief = {
    id: dealId,
    categoryId: category.id,
    title: need.title,
    client: audience.client,
    clientPriority: audience.clientPriority,
    audience: audience.label,
    need: need.label,
    constraints,
    requiredFeatureIds: [...pack.requiredFeatureIds],
    optionalFeatureIds: [...pack.optionalFeatureIds],
    days: 1,
    feeCents,
    tests: [],
  };
  const scope = briefScope(category, provisional);
  const days = Math.max(
    scope.founderDays,
    Math.ceil(scope.workPoints / FOUNDER_WORK_POINTS_PER_DAY),
  );
  const brief: StarterBrief = {
    ...provisional,
    days,
    tests: [...scope.requiredTests],
  };
  if (scope.workPoints > brief.days * FOUNDER_WORK_POINTS_PER_DAY)
    throw new CatalogError(
      "brief.days",
      `brief needs at least ${scope.founderDays} days for ${scope.workPoints} work points`,
    );
  ensureValidBrief(brief);

  return makeChoice(brief, {
    source: "generated",
    seed: normalizeSeed(seed),
    drawIndex,
    audienceId: audience.id,
    needId: need.id,
    constraintIds,
    packId: pack.id,
    key,
  });
}

/** Start an immutable seeded generator session with an empty cooldown record. */
export function createBriefSession(
  seed: number,
  options: BriefSessionOptions = {},
): BriefSession {
  const normalizedSeed = normalizeSeed(seed);
  const cooldown = normalizeCooldown(
    options.cooldown ?? DEFAULT_BRIEF_COOLDOWN,
  );
  return {
    seed: normalizedSeed,
    cooldown,
    nextIndex: 0,
    lastSeen: {},
    current: null,
  };
}

/**
 * Draw the next brief from a session. When a current brief exists, any field
 * pinned in `locks` keeps its current value; everything else may reroll.
 */
export function drawBrief(
  session: BriefSession,
  locks: BriefLocks = {},
): { session: BriefSession; choice: BriefChoice } {
  const drawIndex = session.nextIndex;
  const choice = generateDraw(
    session.seed,
    drawIndex,
    session.cooldown,
    session.lastSeen,
    locks,
    session.current,
  );
  const nextSession: BriefSession = {
    ...session,
    nextIndex: drawIndex + 1,
    lastSeen: { ...session.lastSeen, [choice.key]: drawIndex },
    current: choice,
  };
  return { session: nextSession, choice };
}

/** Reroll the current brief, preserving any pinned fields. */
export function rerollBrief(
  session: BriefSession,
  locks: BriefLocks = {},
): { session: BriefSession; choice: BriefChoice } {
  if (!session.current)
    throw Error("No current brief to reroll; draw a brief first");
  return drawBrief(session, locks);
}

/** Generate a deterministic deck of local briefs for one seed. */
export function generateBriefs(
  seed: number,
  count = 3,
  options: BriefSessionOptions = {},
): BriefChoice[] {
  const total = normalizeCount(count);
  let session = createBriefSession(seed, options);
  const choices: BriefChoice[] = [];
  for (let index = 0; index < total; index++) {
    const result = drawBrief(session);
    session = result.session;
    choices.push(result.choice);
  }
  return choices;
}

/** Deterministic random-access draw for a seed and zero-based draw index. */
export function generateBrief(
  seed: number,
  index = 0,
  options: BriefSessionOptions = {},
): BriefChoice {
  const target = normalizeIndex(index);
  let session = createBriefSession(seed, options);
  let choice: BriefChoice | null = null;
  for (let step = 0; step <= target; step++) {
    const result = drawBrief(session);
    session = result.session;
    choice = result.choice;
  }
  if (!choice) throw Error("Brief generation produced no choice");
  return choice;
}

/** Validate a player-authored brief against the local catalog and map it. */
export function freeBrief(input: FreeBriefInput): BriefChoice {
  const category = BASE_CATEGORIES.find((item) => item.id === input.categoryId);
  if (!category)
    throw new CatalogError(
      "freeBrief.categoryId",
      `unknown category ${JSON.stringify(input.categoryId)}`,
    );
  const seed = normalizeSeed(input.seed ?? 0);
  const requiredFeatureIds = [
    ...(input.requiredFeatureIds ??
      category.requiredFeatures.map((feature) => feature.id)),
  ];
  const optionalFeatureIds = [...(input.optionalFeatureIds ?? [])];
  const constraints = Array.isArray(input.constraints)
    ? [...input.constraints]
    : (input.constraints as unknown as string[]);
  const feeCents = input.feeCents ?? FREE_BRIEF_DEFAULT_FEES[category.id];

  let id: string;
  if (input.id !== undefined) {
    if (!isNamespacedContentId(input.id, "base"))
      throw new CatalogError(
        "freeBrief.id",
        "brief ID must be namespaced like base.custom-name",
      );
    id = input.id;
  } else {
    const signature = [
      input.categoryId,
      input.title,
      input.client,
      input.clientPriority,
      input.audience,
      input.need,
      constraints.join(","),
    ].join("|");
    id = `base.custom-${hex32(seed, 8)}-${hex32(hash32(signature), 6)}`;
  }

  const provisional: StarterBrief = {
    id,
    categoryId: category.id,
    title: input.title,
    client: input.client,
    clientPriority: input.clientPriority,
    audience: input.audience,
    need: input.need,
    constraints,
    requiredFeatureIds,
    optionalFeatureIds,
    days: input.days ?? 1,
    feeCents,
    tests: [],
  };
  const scope = briefScope(category, provisional);
  const brief: StarterBrief = {
    ...provisional,
    days: input.days ?? scope.founderDays,
    tests: [...scope.requiredTests],
  };
  ensureValidBrief(brief);
  const finalScope = briefScope(category, brief);
  if (finalScope.workPoints > brief.days * FOUNDER_WORK_POINTS_PER_DAY)
    throw new CatalogError(
      "freeBrief.days",
      `brief needs at least ${finalScope.founderDays} days for ${finalScope.workPoints} work points`,
    );
  return makeChoice(brief, {
    source: "free",
    seed,
    drawIndex: 0,
    audienceId: "custom.audience",
    needId: "custom.need",
    constraintIds: [],
    packId: "custom.pack",
    key: `${category.id}|custom|${brief.audience}`,
  });
}
