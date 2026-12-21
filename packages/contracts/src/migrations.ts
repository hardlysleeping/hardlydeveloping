import { SCHEMA_VERSION, parseSave, type SaveRecord } from "./schemas.ts";
import {
  expectInteger,
  expectObject,
  expectShape,
  fail,
} from "./validation.ts";

export type Migration = {
  from: number;
  to: number;
  migrate: (input: Record<string, unknown>, path: string) => unknown;
};

/**
 * Ordered save migrations. Each step moves one schema version forward; no step
 * may skip versions, and migrated output is validated with the current schema.
 * Save v0 recorded only the day; v1 introduced the clock with derived week.
 */
export const SAVE_MIGRATIONS: readonly Migration[] = [
  {
    from: 0,
    to: 1,
    migrate(raw, path) {
      const obj = expectShape(raw, path, [
        "schemaVersion",
        "id",
        "seed",
        "rngState",
        "day",
        "companyId",
        "activePacks",
      ]);
      const version = expectInteger(
        obj.schemaVersion,
        `${path}.schemaVersion`,
        {
          min: 0,
        },
      );
      if (version !== 0)
        fail(
          "invalid_value",
          `${path}.schemaVersion`,
          `expected 0 during v0 migration, got ${version}`,
        );
      const day = expectInteger(obj.day, `${path}.day`, { min: 1 });
      return {
        schemaVersion: 1,
        id: obj.id,
        seed: obj.seed,
        rngState: obj.rngState,
        clock: { day, week: Math.ceil(day / 7) },
        companyId: obj.companyId,
        activePacks: obj.activePacks,
      };
    },
  },
];

/**
 * Validate and migrate a saved record to the current schema. Missing or future
 * schemaVersion values are rejected rather than guessed.
 */
export function migrateSave(raw: unknown, path = "save"): SaveRecord {
  const obj = expectObject(raw, path);
  if (!Object.hasOwn(obj, "schemaVersion") || obj.schemaVersion === undefined)
    fail(
      "missing_field",
      `${path}.schemaVersion`,
      `required field is missing; expected integer schemaVersion (${SCHEMA_VERSION} is current)`,
    );
  let version = expectInteger(obj.schemaVersion, `${path}.schemaVersion`, {
    min: 0,
  });
  if (version > SCHEMA_VERSION)
    fail(
      "invalid_value",
      `${path}.schemaVersion`,
      `unsupported future schemaVersion ${version}; this build supports up to ${SCHEMA_VERSION}`,
    );
  let current: unknown = structuredClone(obj);
  while (version < SCHEMA_VERSION) {
    const step = SAVE_MIGRATIONS.find((m) => m.from === version);
    if (!step)
      fail(
        "invalid_value",
        `${path}.schemaVersion`,
        `no migration path from schemaVersion ${version} to ${SCHEMA_VERSION}`,
      );
    current = step.migrate(current as Record<string, unknown>, path);
    version = step.to;
  }
  return parseSave(current, path);
}
