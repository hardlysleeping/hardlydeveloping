export type IssueCode =
  | "invalid_schema"
  | "missing_field"
  | "unknown_field"
  | "invalid_type"
  | "invalid_value"
  | "duplicate"
  | "duplicate_pack_id"
  | "missing_pack_dependency"
  | "dependency_cycle"
  | "incompatible_pack_api"
  | "incompatible_pack_version"
  | "incompatible_state_version"
  | "duplicate_contribution"
  | "unknown_hook"
  | "unknown_contribution"
  | "missing_hook_handler";

export class ContractError extends Error {
  readonly code: IssueCode;
  readonly path: string;

  constructor(code: IssueCode, path: string, message: string) {
    super(path ? `${path}: ${message}` : message);
    this.name = "ContractError";
    this.code = code;
    this.path = path;
  }
}

export function fail(code: IssueCode, path: string, message: string): never {
  throw new ContractError(code, path, message);
}

function show(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value === "string")
    return JSON.stringify(
      value.length > 60 ? value.slice(0, 57) + "..." : value,
    );
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  try {
    const text = JSON.stringify(value);
    return text.length > 60 ? text.slice(0, 57) + "..." : text;
  } catch {
    return typeof value;
  }
}

export function expectObject(
  value: unknown,
  path: string,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    fail("invalid_type", path, `expected object, got ${show(value)}`);
  return value as Record<string, unknown>;
}

export function expectShape(
  value: unknown,
  path: string,
  required: string[],
  optional: string[] = [],
): Record<string, unknown> {
  const obj = expectObject(value, path);
  const allowed = new Set([...required, ...optional]);
  for (const key of required) {
    if (!Object.hasOwn(obj, key) || obj[key] === undefined)
      fail("missing_field", `${path}.${key}`, "required field is missing");
  }
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key))
      fail(
        "unknown_field",
        `${path}.${key}`,
        `unexpected field ${show(key)}; allowed: ${[...allowed].join(", ")}`,
      );
  }
  return obj;
}

export function expectString(
  value: unknown,
  path: string,
  opts: {
    min?: number;
    max?: number;
    pattern?: RegExp;
    patternHint?: string;
  } = {},
): string {
  if (typeof value !== "string")
    fail("invalid_type", path, `expected string, got ${show(value)}`);
  if (value.length > (opts.max ?? 4000))
    fail(
      "invalid_value",
      path,
      `string is longer than ${opts.max ?? 4000} characters`,
    );
  if (opts.pattern && !opts.pattern.test(value))
    fail(
      "invalid_value",
      path,
      `expected ${opts.patternHint ?? "matching " + opts.pattern}, got ${show(value)}`,
    );
  if (value.length < (opts.min ?? 1))
    fail(
      opts.min === 0 ? "invalid_type" : "invalid_value",
      path,
      `expected string of at least ${opts.min ?? 1} character(s)`,
    );
  return value;
}

export function expectInteger(
  value: unknown,
  path: string,
  opts: { min?: number; max?: number } = {},
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value))
    fail("invalid_type", path, `expected safe integer, got ${show(value)}`);
  if (opts.min !== undefined && value < opts.min)
    fail(
      "invalid_value",
      path,
      `expected integer >= ${opts.min}, got ${value}`,
    );
  if (opts.max !== undefined && value > opts.max)
    fail(
      "invalid_value",
      path,
      `expected integer <= ${opts.max}, got ${value}`,
    );
  return value;
}

export function expectNumber(
  value: unknown,
  path: string,
  opts: { min?: number; max?: number } = {},
): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    fail("invalid_type", path, `expected finite number, got ${show(value)}`);
  if (opts.min !== undefined && value < opts.min)
    fail("invalid_value", path, `expected number >= ${opts.min}, got ${value}`);
  if (opts.max !== undefined && value > opts.max)
    fail("invalid_value", path, `expected number <= ${opts.max}, got ${value}`);
  return value;
}

export function expectBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean")
    fail("invalid_type", path, `expected boolean, got ${show(value)}`);
  return value;
}

export function expectEnum<T extends string>(
  value: unknown,
  path: string,
  values: readonly T[],
): T {
  if (typeof value !== "string" || !values.includes(value as T))
    fail(
      "invalid_value",
      path,
      `expected one of ${values.map((v) => show(v)).join(", ")}, got ${show(value)}`,
    );
  return value as T;
}

export function expectArray<T>(
  value: unknown,
  path: string,
  item: (entry: unknown, path: string) => T,
  opts: { min?: number; max?: number } = {},
): T[] {
  if (!Array.isArray(value))
    fail("invalid_type", path, `expected array, got ${show(value)}`);
  const min = opts.min ?? 0;
  const max = opts.max ?? 1000;
  if (value.length < min)
    fail(
      "invalid_value",
      path,
      `expected at least ${min} item(s), got ${value.length}`,
    );
  if (value.length > max)
    fail(
      "invalid_value",
      path,
      `expected at most ${max} item(s), got ${value.length}`,
    );
  return value.map((entry, index) => item(entry, `${path}[${index}]`));
}

export function expectUniqueStrings(value: string[], path: string): string[] {
  const seen = new Set<string>();
  for (const entry of value) {
    if (seen.has(entry))
      fail("duplicate", path, `duplicate entry ${show(entry)}`);
    seen.add(entry);
  }
  return value;
}

export function expectStringArray(
  value: unknown,
  path: string,
  opts: { min?: number; max?: number; pattern?: RegExp; unique?: boolean } = {},
): string[] {
  const list = expectArray(
    value,
    path,
    (entry, p) =>
      expectString(entry, p, {
        min: 1,
        max: 120,
        pattern: opts.pattern,
        patternHint: opts.pattern ? "allowed identifier" : undefined,
      }),
    opts,
  );
  return opts.unique === false ? list : expectUniqueStrings(list, path);
}

export function expectNullable<T>(
  value: unknown,
  path: string,
  item: (entry: unknown, path: string) => T,
): T | null {
  return value === null ? null : item(value, path);
}

export function expectRecord<T>(
  value: unknown,
  path: string,
  item: (entry: unknown, path: string) => T,
): Record<string, T> {
  const obj = expectObject(value, path);
  const out: Record<string, T> = {};
  for (const [key, entry] of Object.entries(obj))
    out[key] = item(entry, `${path}.${key}`);
  return out;
}

export const isPlainJson = (value: unknown, depth = 0): boolean => {
  if (depth > 8) return false;
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value))
    return value.length <= 200 && value.every((v) => isPlainJson(v, depth + 1));
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return (
      entries.length <= 200 &&
      entries.every(
        ([key, v]) =>
          key.length <= 80 &&
          !["__proto__", "constructor", "prototype"].includes(key) &&
          isPlainJson(v, depth + 1),
      )
    );
  }
  return false;
};
