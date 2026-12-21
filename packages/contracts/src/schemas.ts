import {
  ID_PATTERN,
  isNamespacedContentId,
  isPackId,
  isPrefixedId,
  type IdKind,
} from "./ids.ts";
import {
  ContractError,
  expectArray,
  expectBoolean,
  expectEnum,
  expectInteger,
  expectNullable,
  expectNumber,
  expectObject,
  expectRecord,
  expectShape,
  expectString,
  expectStringArray,
  expectUniqueStrings,
  fail,
  isPlainJson,
} from "./validation.ts";

export { ContractError } from "./validation.ts";

export const SCHEMA_VERSION = 1 as const;
export type SchemaVersion = typeof SCHEMA_VERSION;

export const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
export const DATA_EDIT_ID_PATTERN =
  /^[a-z][a-zA-Z0-9]*(?:\.[a-z][a-zA-Z0-9]*)*$/;
export const TEST_ID_PATTERN = /^[a-z][a-z0-9_-]{0,40}$/;
export const SAFE_ARTIFACT_FILE_PATTERN =
  /^(?:index\.html|style\.css|app\.js|assets\/[a-z0-9][a-z0-9_-]*\.(?:svg|png|jpg|jpeg|webp|css|js|json))$/;
export const MAX_ARTIFACT_BYTES = 256_000;
export const MAX_ARTIFACT_FILES = 32;
export const HEX_DIGEST_PATTERN = /^[a-f0-9]{64}$/;

type Ver = { schemaVersion: SchemaVersion };
type Obj = Record<string, unknown>;

function shape(
  value: unknown,
  path: string,
  required: string[],
  optional: string[] = [],
): Obj {
  const obj = expectShape(
    value,
    path,
    ["schemaVersion", ...required],
    optional,
  );
  const version = expectInteger(obj.schemaVersion, `${path}.schemaVersion`, {
    min: 0,
  });
  if (version !== SCHEMA_VERSION)
    fail(
      "invalid_value",
      `${path}.schemaVersion`,
      `expected ${SCHEMA_VERSION} (current schema), got ${version}`,
    );
  return obj;
}

function prefixedId(value: unknown, path: string, kind: IdKind): string {
  if (!isPrefixedId(value, kind))
    fail(
      "invalid_value",
      path,
      `expected ${kind} ID like ${kind}_<name>, got ${typeof value === "string" ? JSON.stringify(value) : typeof value}`,
    );
  return value;
}

function nullablePrefixedId(
  value: unknown,
  path: string,
  kind: IdKind,
): string | null {
  return expectNullable(value, path, (v, p) => prefixedId(v, p, kind));
}

function semver(value: unknown, path: string): string {
  return expectString(value, path, {
    max: 40,
    pattern: SEMVER_PATTERN,
    patternHint: "semantic version like 1.0.0",
  });
}

function digestValue(value: unknown, path: string): string {
  return expectString(value, path, {
    min: 64,
    max: 64,
    pattern: HEX_DIGEST_PATTERN,
    patternHint: "64-character lowercase hex digest",
  });
}

function namespacedId(value: unknown, path: string, packId?: string): string {
  if (!isNamespacedContentId(value, packId))
    fail(
      "invalid_value",
      path,
      `expected namespaced content ID <pack>.<slug>${packId ? ` from pack ${packId}` : ""}`,
    );
  return value;
}

/* ------------------------------------------------------------------ */
/* Save                                                               */
/* ------------------------------------------------------------------ */

export type Clock = { day: number; week: number };

export type ActivePack = {
  id: string;
  version: string;
  stateVersion: number;
  state?: Record<string, unknown>;
};

export type SaveRecord = Ver & {
  id: string;
  seed: number;
  rngState: number;
  clock: Clock;
  companyId: string;
  activePacks: ActivePack[];
};

export function parseClock(value: unknown, path = "clock"): Clock {
  const obj = expectShape(value, path, ["day", "week"]);
  const day = expectInteger(obj.day, `${path}.day`, {
    min: 1,
    max: 10_000_000,
  });
  const expectedWeek = Math.ceil(day / 7);
  const week = expectInteger(obj.week, `${path}.week`, { min: 1 });
  if (week !== expectedWeek)
    fail(
      "invalid_value",
      `${path}.week`,
      `week must be ceil(day/7) = ${expectedWeek} for day ${day}, got ${week}`,
    );
  return { day, week };
}

function parseActivePack(value: unknown, path: string): ActivePack {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    fail("invalid_type", path, "expected active pack object");
  const hasState = Object.hasOwn(value, "state");
  const obj = expectShape(
    value,
    path,
    ["id", "version", "stateVersion"],
    hasState ? ["state"] : [],
  );
  if (typeof obj.id !== "string" || !isPackId(obj.id))
    fail("invalid_value", `${path}.id`, "expected lowercase pack ID like base");
  const version = semver(obj.version, `${path}.version`);
  const stateVersion = expectInteger(obj.stateVersion, `${path}.stateVersion`, {
    min: 1,
  });
  const pack: ActivePack = { id: obj.id, version, stateVersion };
  if (hasState) {
    const state = expectObject(obj.state, `${path}.state`);
    if (!isPlainJson(state))
      fail(
        "invalid_value",
        `${path}.state`,
        "pack state must be plain JSON data within size limits",
      );
    pack.state = state;
  }
  return pack;
}

export function parseSave(value: unknown, path = "save"): SaveRecord {
  const obj = shape(value, path, [
    "id",
    "seed",
    "rngState",
    "clock",
    "companyId",
    "activePacks",
  ]);
  const id = prefixedId(obj.id, `${path}.id`, "save");
  const seed = expectInteger(obj.seed, `${path}.seed`, {
    min: 0,
    max: 0xffffffff,
  });
  const rngState = expectInteger(obj.rngState, `${path}.rngState`, {
    min: 0,
    max: 0xffffffff,
  });
  const clock = parseClock(obj.clock, `${path}.clock`);
  const companyId = prefixedId(obj.companyId, `${path}.companyId`, "company");
  const activePacks = expectArray(
    obj.activePacks,
    `${path}.activePacks`,
    parseActivePack,
    { min: 1, max: 64 },
  );
  const seen = new Set<string>();
  activePacks.forEach((pack, i) => {
    if (seen.has(pack.id))
      fail(
        "duplicate",
        `${path}.activePacks[${i}].id`,
        `duplicate active pack ${JSON.stringify(pack.id)}`,
      );
    seen.add(pack.id);
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    seed,
    rngState,
    clock,
    companyId,
    activePacks,
  };
}

/* ------------------------------------------------------------------ */
/* Company, staff, location, property                                 */
/* ------------------------------------------------------------------ */

export const STAFF_ROLES = [
  "generalist",
  "developer",
  "designer",
  "tester",
  "gameplay",
  "architect",
  "manager",
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export type CompanyRecord = Ver & {
  id: string;
  name: string;
  cents: number;
  reputation: number;
  capacity: number;
  locationId: string;
  propertyId: string;
  staffIds: string[];
  research: string[];
  foundedDay: number;
};

export function parseCompany(value: unknown, path = "company"): CompanyRecord {
  const obj = shape(value, path, [
    "id",
    "name",
    "cents",
    "reputation",
    "capacity",
    "locationId",
    "propertyId",
    "staffIds",
    "research",
    "foundedDay",
  ]);
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "company"),
    name: expectString(obj.name, `${path}.name`, { max: 80 }),
    cents: expectInteger(obj.cents, `${path}.cents`, {
      min: -Number.MAX_SAFE_INTEGER,
      max: Number.MAX_SAFE_INTEGER,
    }),
    reputation: expectNumber(obj.reputation, `${path}.reputation`, {
      min: 0,
      max: 100,
    }),
    capacity: expectInteger(obj.capacity, `${path}.capacity`, {
      min: 1,
      max: 10_000,
    }),
    locationId: prefixedId(obj.locationId, `${path}.locationId`, "location"),
    propertyId: prefixedId(obj.propertyId, `${path}.propertyId`, "property"),
    staffIds: expectStringArray(obj.staffIds, `${path}.staffIds`, {
      max: 10_000,
    }).map((id, i) => prefixedId(id, `${path}.staffIds[${i}]`, "staff")),
    research: expectStringArray(obj.research, `${path}.research`, {
      max: 1000,
    }).map((id, i) => prefixedId(id, `${path}.research[${i}]`, "research")),
    foundedDay: expectInteger(obj.foundedDay, `${path}.foundedDay`, { min: 1 }),
  };
}

export type StaffAssignment =
  | { kind: "idle" }
  | { kind: "project"; projectId: string }
  | { kind: "research"; capabilityId: string };

export type StaffRecord = Ver & {
  id: string;
  name: string;
  role: StaffRole;
  skill: number;
  weeklyWageCents: number;
  experiencePoints: number;
  assignment: StaffAssignment;
  appearanceSeed: string;
  hiredDay: number;
};

function parseAssignment(value: unknown, path: string): StaffAssignment {
  const obj = expectObject(value, path);
  const kind = expectEnum(obj.kind, `${path}.kind`, [
    "idle",
    "project",
    "research",
  ] as const);
  if (kind === "idle") {
    expectShape(value, path, ["kind"]);
    return { kind };
  }
  if (kind === "project") {
    expectShape(value, path, ["kind", "projectId"]);
    return {
      kind,
      projectId: prefixedId(obj.projectId, `${path}.projectId`, "project"),
    };
  }
  expectShape(value, path, ["kind", "capabilityId"]);
  return {
    kind,
    capabilityId: expectString(obj.capabilityId, `${path}.capabilityId`, {
      max: 80,
    }),
  };
}

export function parseStaff(value: unknown, path = "staff"): StaffRecord {
  const obj = shape(value, path, [
    "id",
    "name",
    "role",
    "skill",
    "weeklyWageCents",
    "experiencePoints",
    "assignment",
    "appearanceSeed",
    "hiredDay",
  ]);
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "staff"),
    name: expectString(obj.name, `${path}.name`, { max: 80 }),
    role: expectEnum(obj.role, `${path}.role`, STAFF_ROLES),
    skill: expectInteger(obj.skill, `${path}.skill`, { min: 1, max: 100 }),
    weeklyWageCents: expectInteger(
      obj.weeklyWageCents,
      `${path}.weeklyWageCents`,
      { min: 0, max: 100_000_000 },
    ),
    experiencePoints: expectInteger(
      obj.experiencePoints,
      `${path}.experiencePoints`,
      { min: 0 },
    ),
    assignment: parseAssignment(obj.assignment, `${path}.assignment`),
    appearanceSeed: expectString(obj.appearanceSeed, `${path}.appearanceSeed`, {
      max: 64,
    }),
    hiredDay: expectInteger(obj.hiredDay, `${path}.hiredDay`, { min: 1 }),
  };
}

export type LocationRecord = Ver & {
  id: string;
  name: string;
  city: string;
  region: string;
  description: string;
  salaryModifierBps: number;
  propertyCostModifierBps: number;
  clientPoolModifierBps: number;
};

export function parseLocation(
  value: unknown,
  path = "location",
): LocationRecord {
  const obj = shape(value, path, [
    "id",
    "name",
    "city",
    "region",
    "description",
    "salaryModifierBps",
    "propertyCostModifierBps",
    "clientPoolModifierBps",
  ]);
  const bps = (key: string) =>
    expectInteger(obj[key], `${path}.${key}`, { min: 1_000, max: 10_000 });
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "location"),
    name: expectString(obj.name, `${path}.name`, { max: 80 }),
    city: expectString(obj.city, `${path}.city`, { max: 80 }),
    region: expectString(obj.region, `${path}.region`, { max: 80 }),
    description: expectString(obj.description, `${path}.description`, {
      max: 240,
    }),
    salaryModifierBps: bps("salaryModifierBps"),
    propertyCostModifierBps: bps("propertyCostModifierBps"),
    clientPoolModifierBps: bps("clientPoolModifierBps"),
  };
}

export const PROPERTY_TIERS = [
  "bedroom",
  "small-office",
  "regional",
  "metro",
  "hq",
  "skyscraper",
] as const;
export type PropertyTier = (typeof PROPERTY_TIERS)[number];

export type PropertyRecord = Ver & {
  id: string;
  name: string;
  locationId: string;
  tier: PropertyTier;
  capacity: number;
  purchaseCents: number;
  weeklyCostCents: number;
  sceneId: string;
  description: string;
};

export function parseProperty(
  value: unknown,
  path = "property",
): PropertyRecord {
  const obj = shape(value, path, [
    "id",
    "name",
    "locationId",
    "tier",
    "capacity",
    "purchaseCents",
    "weeklyCostCents",
    "sceneId",
    "description",
  ]);
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "property"),
    name: expectString(obj.name, `${path}.name`, { max: 80 }),
    locationId: prefixedId(obj.locationId, `${path}.locationId`, "location"),
    tier: expectEnum(obj.tier, `${path}.tier`, PROPERTY_TIERS),
    capacity: expectInteger(obj.capacity, `${path}.capacity`, {
      min: 1,
      max: 10_000,
    }),
    purchaseCents: expectInteger(obj.purchaseCents, `${path}.purchaseCents`, {
      min: 0,
    }),
    weeklyCostCents: expectInteger(
      obj.weeklyCostCents,
      `${path}.weeklyCostCents`,
      { min: 0 },
    ),
    sceneId: expectString(obj.sceneId, `${path}.sceneId`, {
      max: 64,
      pattern: /^[a-z][a-z0-9-]*$/,
      patternHint: "lowercase scene ID",
    }),
    description: expectString(obj.description, `${path}.description`, {
      max: 240,
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Project and contract                                               */
/* ------------------------------------------------------------------ */

export const PROJECT_PATHS = ["contract", "product", "template"] as const;
export type ProjectPath = (typeof PROJECT_PATHS)[number];

export const PROJECT_STATUSES = [
  "draft",
  "planned",
  "developing",
  "awaiting_build",
  "review",
  "accepted",
  "delivered",
  "published",
  "maintenance",
  "retired",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export type ProjectRecord = Ver & {
  id: string;
  ownerSaveId: string;
  path: ProjectPath;
  status: ProjectStatus;
  title: string;
  briefRevision: number;
  recipeId: string | null;
  work: { gross: number; credited: number; spent: number };
  dueDay: number | null;
  artifactId: string | null;
  approvedVersionId: string | null;
  settlementKey: string | null;
  listingId: string | null;
  parentArtifactId: string | null;
};

function parseWork(value: unknown, path: string) {
  const obj = expectShape(value, path, ["gross", "credited", "spent"]);
  const gross = expectInteger(obj.gross, `${path}.gross`, { min: 0 });
  const credited = expectInteger(obj.credited, `${path}.credited`, {
    min: 0,
  });
  const spent = expectInteger(obj.spent, `${path}.spent`, { min: 0 });
  if (credited * 100 > gross * 40)
    fail(
      "invalid_value",
      `${path}.credited`,
      `module credits are capped at 40% of gross work; got ${credited} credits for ${gross} gross`,
    );
  if (spent > gross)
    fail(
      "invalid_value",
      `${path}.spent`,
      `spent work ${spent} cannot exceed gross ${gross}`,
    );
  return { gross, credited, spent };
}

export function parseProject(value: unknown, path = "project"): ProjectRecord {
  const obj = shape(value, path, [
    "id",
    "ownerSaveId",
    "path",
    "status",
    "title",
    "briefRevision",
    "recipeId",
    "work",
    "dueDay",
    "artifactId",
    "approvedVersionId",
    "settlementKey",
    "listingId",
    "parentArtifactId",
  ]);
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "project"),
    ownerSaveId: prefixedId(obj.ownerSaveId, `${path}.ownerSaveId`, "save"),
    path: expectEnum(obj.path, `${path}.path`, PROJECT_PATHS),
    status: expectEnum(obj.status, `${path}.status`, PROJECT_STATUSES),
    title: expectString(obj.title, `${path}.title`, { max: 120 }),
    briefRevision: expectInteger(obj.briefRevision, `${path}.briefRevision`, {
      min: 1,
    }),
    recipeId: expectNullable(obj.recipeId, `${path}.recipeId`, namespacedId),
    work: parseWork(obj.work, `${path}.work`),
    dueDay: expectNullable(obj.dueDay, `${path}.dueDay`, (v, p) =>
      expectInteger(v, p, { min: 1 }),
    ),
    artifactId: nullablePrefixedId(
      obj.artifactId,
      `${path}.artifactId`,
      "artifact",
    ),
    approvedVersionId: nullablePrefixedId(
      obj.approvedVersionId,
      `${path}.approvedVersionId`,
      "version",
    ),
    settlementKey: expectNullable(
      obj.settlementKey,
      `${path}.settlementKey`,
      (v, p) => expectString(v, p, { max: 120 }),
    ),
    listingId: nullablePrefixedId(
      obj.listingId,
      `${path}.listingId`,
      "listing",
    ),
    parentArtifactId: nullablePrefixedId(
      obj.parentArtifactId,
      `${path}.parentArtifactId`,
      "artifact",
    ),
  };
}

export const CONTRACT_STATUSES = [
  "active",
  "settled",
  "waived",
  "cancelled",
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export type ContractRecord = Ver & {
  id: string;
  projectId: string;
  clientName: string;
  clientPriority: string;
  audience: string;
  promisedActionIds: string[];
  requiredTestIds: string[];
  feeCents: number;
  depositCents: number;
  acceptedDay: number;
  deadlineDay: number;
  status: ContractStatus;
  settlementKey: string | null;
};

export function parseContract(
  value: unknown,
  path = "contract",
): ContractRecord {
  const obj = shape(value, path, [
    "id",
    "projectId",
    "clientName",
    "clientPriority",
    "audience",
    "promisedActionIds",
    "requiredTestIds",
    "feeCents",
    "depositCents",
    "acceptedDay",
    "deadlineDay",
    "status",
    "settlementKey",
  ]);
  const feeCents = expectInteger(obj.feeCents, `${path}.feeCents`, {
    min: 1,
    max: 1_000_000_000,
  });
  const depositCents = expectInteger(obj.depositCents, `${path}.depositCents`, {
    min: 0,
    max: feeCents,
  });
  const acceptedDay = expectInteger(obj.acceptedDay, `${path}.acceptedDay`, {
    min: 1,
  });
  const deadlineDay = expectInteger(obj.deadlineDay, `${path}.deadlineDay`, {
    min: acceptedDay,
  });
  const projectId = prefixedId(obj.projectId, `${path}.projectId`, "project");
  const promisedActionIds = expectStringArray(
    obj.promisedActionIds,
    `${path}.promisedActionIds`,
    { min: 1, max: 50, pattern: TEST_ID_PATTERN },
  );
  const requiredTestIds = expectStringArray(
    obj.requiredTestIds,
    `${path}.requiredTestIds`,
    { min: 1, max: 50, pattern: TEST_ID_PATTERN },
  );
  for (const id of requiredTestIds)
    if (!promisedActionIds.includes(id))
      fail(
        "invalid_value",
        `${path}.requiredTestIds`,
        `required test ${JSON.stringify(id)} must name one of promisedActionIds`,
      );
  const status = expectEnum(obj.status, `${path}.status`, CONTRACT_STATUSES);
  const settlementKey = expectNullable(
    obj.settlementKey,
    `${path}.settlementKey`,
    (v, p) => expectString(v, p, { max: 120 }),
  );
  if (status === "settled" && settlementKey === null)
    fail(
      "invalid_value",
      `${path}.settlementKey`,
      "settled contracts require a settlementKey (at-most-once settlement)",
    );
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "contract"),
    projectId,
    clientName: expectString(obj.clientName, `${path}.clientName`, {
      max: 80,
    }),
    clientPriority: expectString(obj.clientPriority, `${path}.clientPriority`, {
      max: 160,
    }),
    audience: expectString(obj.audience, `${path}.audience`, { max: 160 }),
    promisedActionIds,
    requiredTestIds,
    feeCents,
    depositCents,
    acceptedDay,
    deadlineDay,
    status,
    settlementKey,
  };
}

/* ------------------------------------------------------------------ */
/* Ledger                                                             */
/* ------------------------------------------------------------------ */

export const LEDGER_ENTRY_TYPES = [
  "deposit",
  "settlement",
  "wage",
  "rent",
  "product_sale",
  "template_sale",
  "operating",
  "refund",
  "adjustment",
] as const;
export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

export type LedgerEntry = Ver & {
  id: string;
  companyId: string;
  day: number;
  week: number;
  type: LedgerEntryType;
  cents: number;
  sourceKey: string;
  memo: string;
};

export function parseLedgerEntry(
  value: unknown,
  path = "ledgerEntry",
): LedgerEntry {
  const obj = shape(value, path, [
    "id",
    "companyId",
    "day",
    "week",
    "type",
    "cents",
    "sourceKey",
    "memo",
  ]);
  const day = expectInteger(obj.day, `${path}.day`, { min: 1 });
  const week = expectInteger(obj.week, `${path}.week`, { min: 1 });
  const expectedWeek = Math.ceil(day / 7);
  if (week !== expectedWeek)
    fail(
      "invalid_value",
      `${path}.week`,
      `week must be ceil(day/7) = ${expectedWeek} for day ${day}, got ${week}`,
    );
  const cents = expectInteger(obj.cents, `${path}.cents`, {
    min: -1_000_000_000,
    max: 1_000_000_000,
  });
  if (cents === 0)
    fail("invalid_value", `${path}.cents`, "ledger entries must move cash");
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "ledger"),
    companyId: prefixedId(obj.companyId, `${path}.companyId`, "company"),
    day,
    week,
    type: expectEnum(obj.type, `${path}.type`, LEDGER_ENTRY_TYPES),
    cents,
    sourceKey: expectString(obj.sourceKey, `${path}.sourceKey`, {
      max: 120,
      pattern: /^[a-z][a-z0-9:_-]{2,119}$/,
      patternHint: "lowercase source key like company:1:week:1:rent",
    }),
    memo: expectString(obj.memo, `${path}.memo`, { min: 0, max: 240 }),
  };
}

export function parseLedger(value: unknown, path = "ledger"): LedgerEntry[] {
  const entries = expectArray(value, path, parseLedgerEntry, {
    min: 1,
    max: 100_000,
  });
  const ids = new Map<string, number>();
  const keys = new Map<string, number>();
  entries.forEach((entry, i) => {
    const previousId = ids.get(entry.id);
    if (previousId !== undefined)
      fail(
        "duplicate",
        `${path}[${i}].id`,
        `duplicate ledger entry ID ${JSON.stringify(entry.id)} (first at index ${previousId})`,
      );
    ids.set(entry.id, i);
    const previousKey = keys.get(entry.sourceKey);
    if (previousKey !== undefined)
      fail(
        "duplicate",
        `${path}[${i}].sourceKey`,
        `duplicate sourceKey ${JSON.stringify(entry.sourceKey)} (first at index ${previousKey}); receipts must post once`,
      );
    keys.set(entry.sourceKey, i);
  });
  return entries;
}

/* ------------------------------------------------------------------ */
/* Build jobs                                                         */
/* ------------------------------------------------------------------ */

export const BUILD_JOB_KINDS = ["feature", "full", "repair"] as const;
export type BuildJobKind = (typeof BUILD_JOB_KINDS)[number];

export const BUILD_JOB_STATES = [
  "queued",
  "requesting",
  "validating",
  "previewable",
  "committed",
  "canceled",
  "failed",
  "interrupted",
] as const;
export type BuildJobState = (typeof BUILD_JOB_STATES)[number];

export type TokenUsage = {
  promptTokens: number | null;
  completionTokens: number | null;
};

export type BuildJobRecord = Ver & {
  id: string;
  projectId: string;
  kind: BuildJobKind;
  baseArtifactId: string | null;
  baseVersionId: string | null;
  baseDigest: string;
  briefRevision: number;
  idempotencyKey: string;
  state: BuildJobState;
  model: string | null;
  maxOutputTokens: number;
  usage: TokenUsage | null;
  error: string | null;
  candidateDigest: string | null;
  committedVersionId: string | null;
};

function parseUsage(value: unknown, path: string): TokenUsage | null {
  return expectNullable(value, path, (v, p) => {
    const obj = expectShape(v, p, ["promptTokens", "completionTokens"]);
    return {
      promptTokens: expectNullable(
        obj.promptTokens,
        `${p}.promptTokens`,
        (x, q) => expectInteger(x, q, { min: 0 }),
      ),
      completionTokens: expectNullable(
        obj.completionTokens,
        `${p}.completionTokens`,
        (x, q) => expectInteger(x, q, { min: 0 }),
      ),
    };
  });
}

export function parseBuildJob(
  value: unknown,
  path = "buildJob",
): BuildJobRecord {
  const obj = shape(value, path, [
    "id",
    "projectId",
    "kind",
    "baseArtifactId",
    "baseVersionId",
    "baseDigest",
    "briefRevision",
    "idempotencyKey",
    "state",
    "model",
    "maxOutputTokens",
    "usage",
    "error",
    "candidateDigest",
    "committedVersionId",
  ]);
  const state = expectEnum(obj.state, `${path}.state`, BUILD_JOB_STATES);
  const candidateDigest = expectNullable(
    obj.candidateDigest,
    `${path}.candidateDigest`,
    digestValue,
  );
  const committedVersionId = nullablePrefixedId(
    obj.committedVersionId,
    `${path}.committedVersionId`,
    "version",
  );
  if (state === "committed" && committedVersionId === null)
    fail(
      "invalid_value",
      `${path}.committedVersionId`,
      "committed build jobs require committedVersionId",
    );
  if (
    (state === "previewable" || state === "committed") &&
    candidateDigest === null
  )
    fail(
      "invalid_value",
      `${path}.candidateDigest`,
      `state ${JSON.stringify(state)} requires candidateDigest`,
    );
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "buildJob"),
    projectId: prefixedId(obj.projectId, `${path}.projectId`, "project"),
    kind: expectEnum(obj.kind, `${path}.kind`, BUILD_JOB_KINDS),
    baseArtifactId: nullablePrefixedId(
      obj.baseArtifactId,
      `${path}.baseArtifactId`,
      "artifact",
    ),
    baseVersionId: nullablePrefixedId(
      obj.baseVersionId,
      `${path}.baseVersionId`,
      "version",
    ),
    baseDigest: digestValue(obj.baseDigest, `${path}.baseDigest`),
    briefRevision: expectInteger(obj.briefRevision, `${path}.briefRevision`, {
      min: 1,
    }),
    idempotencyKey: expectString(obj.idempotencyKey, `${path}.idempotencyKey`, {
      min: 8,
      max: 120,
      pattern: /^[A-Za-z0-9._:-]{8,120}$/,
      patternHint: "stable idempotency key (letters, digits, . _ : -)",
    }),
    state,
    model: expectNullable(obj.model, `${path}.model`, (v, p) =>
      expectString(v, p, { max: 80 }),
    ),
    maxOutputTokens: expectInteger(
      obj.maxOutputTokens,
      `${path}.maxOutputTokens`,
      { min: 1, max: 4096 },
    ),
    usage: parseUsage(obj.usage, `${path}.usage`),
    error: expectNullable(obj.error, `${path}.error`, (v, p) =>
      expectString(v, p, { max: 500 }),
    ),
    candidateDigest,
    committedVersionId,
  };
}

/* ------------------------------------------------------------------ */
/* Artifacts and immutable versions                                   */
/* ------------------------------------------------------------------ */

export const ARTIFACT_PROFILES = ["site", "app", "game"] as const;
export type ArtifactProfile = (typeof ARTIFACT_PROFILES)[number];

export type ArtifactRecord = Ver & {
  id: string;
  title: string;
  profile: ArtifactProfile;
  createdAtDay: number;
  parentArtifactId: string | null;
  latestVersionId: string | null;
  ownerSaveId: string | null;
};

export function parseArtifact(
  value: unknown,
  path = "artifact",
): ArtifactRecord {
  const obj = shape(value, path, [
    "id",
    "title",
    "profile",
    "createdAtDay",
    "parentArtifactId",
    "latestVersionId",
    "ownerSaveId",
  ]);
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "artifact"),
    title: expectString(obj.title, `${path}.title`, { max: 120 }),
    profile: expectEnum(obj.profile, `${path}.profile`, ARTIFACT_PROFILES),
    createdAtDay: expectInteger(obj.createdAtDay, `${path}.createdAtDay`, {
      min: 1,
    }),
    parentArtifactId: nullablePrefixedId(
      obj.parentArtifactId,
      `${path}.parentArtifactId`,
      "artifact",
    ),
    latestVersionId: nullablePrefixedId(
      obj.latestVersionId,
      `${path}.latestVersionId`,
      "version",
    ),
    ownerSaveId: expectNullable(
      obj.ownerSaveId,
      `${path}.ownerSaveId`,
      (v, p) => prefixedId(v, p, "save"),
    ),
  };
}

export type ArtifactManifest = {
  entry: "index.html";
  fileNames: string[];
  totalBytes: number;
};

export type ArtifactProvenance = {
  source: "starter" | "ai-assisted" | "fork";
  recipeId: string | null;
  recipeVersion: string | null;
  packVersions: Record<string, string>;
  model: string | null;
  jobId: string | null;
};

export type ArtifactVersionRecord = Ver & {
  id: string;
  artifactId: string;
  parentVersionId: string | null;
  digest: string;
  files: Record<string, string>;
  provenance: ArtifactProvenance;
  manifest: ArtifactManifest;
  dataSchemaVersion: number;
  editableFields: string[];
  evidenceRefs: string[];
};

function parseDigest(value: unknown, path: string): string {
  return digestValue(value, path);
}

function parseProvenance(
  value: unknown,
  path: string,
  parentVersionId: string | null,
): ArtifactProvenance {
  const obj = expectShape(value, path, [
    "source",
    "recipeId",
    "recipeVersion",
    "packVersions",
    "model",
    "jobId",
  ]);
  const source = expectEnum(obj.source, `${path}.source`, [
    "starter",
    "ai-assisted",
    "fork",
  ] as const);
  const recipeId = expectNullable(
    obj.recipeId,
    `${path}.recipeId`,
    namespacedId,
  );
  const recipeVersion = expectNullable(
    obj.recipeVersion,
    `${path}.recipeVersion`,
    semver,
  );
  const packVersions = expectRecord(
    obj.packVersions,
    `${path}.packVersions`,
    semver,
  );
  for (const packId of Object.keys(packVersions))
    if (!isPackId(packId))
      fail(
        "invalid_value",
        `${path}.packVersions.${packId}`,
        "invalid pack ID",
      );
  const model = expectNullable(obj.model, `${path}.model`, (v, p) =>
    expectString(v, p, { max: 80 }),
  );
  const jobId = nullablePrefixedId(obj.jobId, `${path}.jobId`, "buildJob");
  if (source === "starter" && (recipeId === null || recipeVersion === null))
    fail(
      "invalid_value",
      path,
      "starter artifacts require recipeId and recipeVersion",
    );
  if (source === "ai-assisted" && jobId === null)
    fail(
      "invalid_value",
      `${path}.jobId`,
      "ai-assisted artifacts require jobId",
    );
  if (source === "fork" && parentVersionId === null)
    fail(
      "invalid_value",
      `${path}.source`,
      "fork artifacts require a parentVersionId",
    );
  return { source, recipeId, recipeVersion, packVersions, model, jobId };
}

export function parseArtifactVersion(
  value: unknown,
  path = "artifactVersion",
): ArtifactVersionRecord {
  const obj = shape(value, path, [
    "id",
    "artifactId",
    "parentVersionId",
    "digest",
    "files",
    "provenance",
    "manifest",
    "dataSchemaVersion",
    "editableFields",
    "evidenceRefs",
  ]);
  const parentVersionId = nullablePrefixedId(
    obj.parentVersionId,
    `${path}.parentVersionId`,
    "version",
  );
  const filesObj = expectObject(obj.files, `${path}.files`);
  const names = Object.keys(filesObj);
  if (names.length < 1 || names.length > MAX_ARTIFACT_FILES)
    fail(
      "invalid_value",
      `${path}.files`,
      `expected 1..${MAX_ARTIFACT_FILES} files, got ${names.length}`,
    );
  const files: Record<string, string> = {};
  let totalBytes = 0;
  const encoder = new TextEncoder();
  for (const name of names) {
    if (!SAFE_ARTIFACT_FILE_PATTERN.test(name))
      fail(
        "invalid_value",
        `${path}.files`,
        `disallowed file path ${JSON.stringify(name)}; allowed: index.html, style.css, app.js, assets/<name>.(svg|png|jpg|jpeg|webp|css|js|json)`,
      );
    const text = expectString(filesObj[name], `${path}.files.${name}`, {
      min: 1,
      max: MAX_ARTIFACT_BYTES,
    });
    totalBytes += encoder.encode(text).length;
    files[name] = text;
  }
  if (totalBytes > MAX_ARTIFACT_BYTES)
    fail(
      "invalid_value",
      `${path}.files`,
      `artifact is ${totalBytes} bytes; limit is ${MAX_ARTIFACT_BYTES}`,
    );
  for (const required of ["index.html", "style.css", "app.js"])
    if (!Object.hasOwn(files, required))
      fail(
        "missing_field",
        `${path}.files.${required}`,
        "required entry file missing",
      );
  const manifestObj = expectShape(obj.manifest, `${path}.manifest`, [
    "entry",
    "fileNames",
    "totalBytes",
  ]);
  const expectedNames = [...names].sort();
  const entry = expectEnum(manifestObj.entry, `${path}.manifest.entry`, [
    "index.html",
  ] as const);
  const manifestNames = expectStringArray(
    manifestObj.fileNames,
    `${path}.manifest.fileNames`,
    { min: 1, max: MAX_ARTIFACT_FILES, unique: true },
  );
  if (
    manifestNames.length !== expectedNames.length ||
    manifestNames.some((n, i) => n !== expectedNames[i])
  )
    fail(
      "invalid_value",
      `${path}.manifest.fileNames`,
      `expected sorted file names ${JSON.stringify(expectedNames)}, got ${JSON.stringify(manifestNames)}`,
    );
  const manifestBytes = expectInteger(
    manifestObj.totalBytes,
    `${path}.manifest.totalBytes`,
    { min: 1, max: MAX_ARTIFACT_BYTES },
  );
  if (manifestBytes !== totalBytes)
    fail(
      "invalid_value",
      `${path}.manifest.totalBytes`,
      `manifest says ${manifestBytes} bytes but files total ${totalBytes}`,
    );
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "version"),
    artifactId: prefixedId(obj.artifactId, `${path}.artifactId`, "artifact"),
    parentVersionId,
    digest: parseDigest(obj.digest, `${path}.digest`),
    files,
    provenance: parseProvenance(
      obj.provenance,
      `${path}.provenance`,
      parentVersionId,
    ),
    manifest: { entry, fileNames: manifestNames, totalBytes: manifestBytes },
    dataSchemaVersion: expectInteger(
      obj.dataSchemaVersion,
      `${path}.dataSchemaVersion`,
      { min: 1 },
    ),
    editableFields: expectStringArray(
      obj.editableFields,
      `${path}.editableFields`,
      { max: 120, pattern: DATA_EDIT_ID_PATTERN },
    ),
    evidenceRefs: expectStringArray(obj.evidenceRefs, `${path}.evidenceRefs`, {
      max: 100,
      pattern: TEST_ID_PATTERN,
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Templates                                                          */
/* ------------------------------------------------------------------ */

export const TEMPLATE_FIELD_TYPES = [
  "text",
  "number",
  "list",
  "color",
  "boolean",
] as const;
export type TemplateFieldType = (typeof TEMPLATE_FIELD_TYPES)[number];

export type TemplateField = {
  id: string;
  label: string;
  type: TemplateFieldType;
  default: unknown;
  required: boolean;
};

export type TemplateRecord = Ver & {
  id: string;
  name: string;
  artifactVersionId: string;
  version: string;
  capabilityVersion: number;
  fields: TemplateField[];
  editableIds: string[];
  tags: string[];
  supportedProfiles: ArtifactProfile[];
  provenance: {
    author: string;
    license: string;
    sourceArtifactId: string;
  };
  sampleConfig: Record<string, unknown>;
  workCreditPoints: number;
};

function parseTemplateField(value: unknown, path: string): TemplateField {
  const obj = expectShape(value, path, [
    "id",
    "label",
    "type",
    "default",
    "required",
  ]);
  const id = expectString(obj.id, `${path}.id`, {
    max: 60,
    pattern: /^[a-z][a-zA-Z0-9_]*$/,
    patternHint: "lowercase field ID like heading",
  });
  const type = expectEnum(obj.type, `${path}.type`, TEMPLATE_FIELD_TYPES);
  let defaultValue: unknown;
  if (type === "text")
    defaultValue = expectString(obj.default, `${path}.default`, {
      min: 0,
      max: 400,
    });
  else if (type === "number")
    defaultValue = expectNumber(obj.default, `${path}.default`);
  else if (type === "color")
    defaultValue = expectString(obj.default, `${path}.default`, {
      min: 7,
      max: 7,
      pattern: /^#[0-9a-fA-F]{6}$/,
      patternHint: "#rrggbb color",
    });
  else if (type === "boolean")
    defaultValue = expectBoolean(obj.default, `${path}.default`);
  else {
    const list = expectArray(obj.default, `${path}.default`, (v, p) =>
      expectString(v, p, { max: 200 }),
    );
    defaultValue = list;
  }
  return {
    id,
    label: expectString(obj.label, `${path}.label`, { max: 80 }),
    type,
    default: defaultValue,
    required: expectBoolean(obj.required, `${path}.required`),
  };
}

export function parseTemplate(
  value: unknown,
  path = "template",
): TemplateRecord {
  const obj = shape(value, path, [
    "id",
    "name",
    "artifactVersionId",
    "version",
    "capabilityVersion",
    "fields",
    "editableIds",
    "tags",
    "supportedProfiles",
    "provenance",
    "sampleConfig",
    "workCreditPoints",
  ]);
  const fields = expectArray(obj.fields, `${path}.fields`, parseTemplateField, {
    min: 1,
    max: 100,
  });
  expectUniqueStrings(
    fields.map((f) => f.id),
    `${path}.fields`,
  );
  const supportedProfiles = expectArray(
    obj.supportedProfiles,
    `${path}.supportedProfiles`,
    (v, p) => expectEnum(v, p, ARTIFACT_PROFILES),
    { min: 1, max: ARTIFACT_PROFILES.length },
  );
  expectUniqueStrings(supportedProfiles, `${path}.supportedProfiles`);
  const provenanceObj = expectShape(obj.provenance, `${path}.provenance`, [
    "author",
    "license",
    "sourceArtifactId",
  ]);
  const sampleConfig = expectObject(obj.sampleConfig, `${path}.sampleConfig`);
  if (!isPlainJson(sampleConfig))
    fail(
      "invalid_value",
      `${path}.sampleConfig`,
      "sampleConfig must be plain JSON within size limits",
    );
  return {
    schemaVersion: SCHEMA_VERSION,
    id: prefixedId(obj.id, `${path}.id`, "template"),
    name: expectString(obj.name, `${path}.name`, { max: 120 }),
    artifactVersionId: prefixedId(
      obj.artifactVersionId,
      `${path}.artifactVersionId`,
      "version",
    ),
    version: semver(obj.version, `${path}.version`),
    capabilityVersion: expectInteger(
      obj.capabilityVersion,
      `${path}.capabilityVersion`,
      { min: 1 },
    ),
    fields,
    editableIds: expectStringArray(obj.editableIds, `${path}.editableIds`, {
      max: 200,
      pattern: DATA_EDIT_ID_PATTERN,
    }),
    tags: expectStringArray(obj.tags, `${path}.tags`, {
      max: 20,
      pattern: /^[a-z0-9][a-z0-9-]{0,24}$/,
    }),
    supportedProfiles,
    provenance: {
      author: expectString(provenanceObj.author, `${path}.provenance.author`, {
        max: 80,
      }),
      license: expectString(
        provenanceObj.license,
        `${path}.provenance.license`,
        { max: 80 },
      ),
      sourceArtifactId: prefixedId(
        provenanceObj.sourceArtifactId,
        `${path}.provenance.sourceArtifactId`,
        "artifact",
      ),
    },
    sampleConfig,
    workCreditPoints: expectInteger(
      obj.workCreditPoints,
      `${path}.workCreditPoints`,
      { min: 0 },
    ),
  };
}

export { ID_PATTERN };
