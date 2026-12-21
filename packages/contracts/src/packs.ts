import { isPackId } from "./ids.ts";
import { SEMVER_PATTERN, SCHEMA_VERSION, type ActivePack } from "./schemas.ts";
import {
  expectArray,
  expectInteger,
  expectObject,
  expectShape,
  expectString,
  expectStringArray,
  fail,
  isPlainJson,
} from "./validation.ts";

export const PACK_API_VERSION = 1;

/** Hook points a trusted rule plugin may declare in its manifest. */
export const PACK_HOOK_NAMES = [
  "project-work",
  "rent",
  "hiring",
  "demand",
  "day-start",
  "day-end",
] as const;
export type PackHookName = (typeof PACK_HOOK_NAMES)[number];

export const CONTRIBUTION_KINDS = [
  "ideas",
  "industries",
  "tasks",
  "art",
  "personas",
  "cities",
  "buildings",
  "research",
  "tests",
  "policies",
  "panels",
  "themes",
] as const;
export type ContributionKind = (typeof CONTRIBUTION_KINDS)[number];

export const CONTRIBUTION_ID_PATTERN =
  /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;
export const HOOK_HANDLER_PATTERN = /^[a-z][a-zA-Z0-9_.-]{0,59}$/;

export type PackManifest = {
  id: string;
  version: string;
  api: number;
  requires: string[];
  stateVersion: number;
  contributes: Partial<Record<ContributionKind, string[]>>;
  hooks: Partial<Record<PackHookName, string>>;
  priority: number;
};

export function parsePackManifest(value: unknown, path = "pack"): PackManifest {
  const obj = expectShape(
    value,
    path,
    ["id", "version", "api", "requires", "stateVersion"],
    ["contributes", "hooks", "priority"],
  );
  if (!isPackId(obj.id))
    fail(
      "invalid_value",
      `${path}.id`,
      `expected lowercase pack ID (a-z, 0-9, -), got ${JSON.stringify(obj.id)}`,
    );
  const id = obj.id;
  const version = expectString(obj.version, `${path}.version`, {
    max: 40,
    pattern: SEMVER_PATTERN,
    patternHint: "semantic version like 1.0.0",
  });
  const api = expectInteger(obj.api, `${path}.api`, { min: 1, max: 1000 });
  const requires = expectStringArray(obj.requires, `${path}.requires`, {
    max: 64,
  });
  requires.forEach((dep, i) => {
    if (!isPackId(dep))
      fail(
        "invalid_value",
        `${path}.requires[${i}]`,
        `expected lowercase pack ID, got ${JSON.stringify(dep)}`,
      );
    if (dep === id)
      fail(
        "dependency_cycle",
        `${path}.requires[${i}]`,
        `pack ${JSON.stringify(id)} cannot require itself`,
      );
  });
  const stateVersion = expectInteger(obj.stateVersion, `${path}.stateVersion`, {
    min: 1,
    max: 1000,
  });
  const contributes: Partial<Record<ContributionKind, string[]>> = {};
  if (Object.hasOwn(obj, "contributes") && obj.contributes !== undefined) {
    const map = expectObject(obj.contributes, `${path}.contributes`);
    for (const [kind, list] of Object.entries(map)) {
      if (!CONTRIBUTION_KINDS.includes(kind as ContributionKind))
        fail(
          "unknown_contribution",
          `${path}.contributes.${kind}`,
          `unknown contribution kind ${JSON.stringify(kind)}; allowed: ${CONTRIBUTION_KINDS.join(", ")}`,
        );
      contributes[kind as ContributionKind] = expectStringArray(
        list,
        `${path}.contributes.${kind}`,
        { max: 500, pattern: CONTRIBUTION_ID_PATTERN },
      );
    }
  }
  const hooks: Partial<Record<PackHookName, string>> = {};
  if (Object.hasOwn(obj, "hooks") && obj.hooks !== undefined) {
    const map = expectObject(obj.hooks, `${path}.hooks`);
    for (const [hook, handler] of Object.entries(map)) {
      if (!PACK_HOOK_NAMES.includes(hook as PackHookName))
        fail(
          "unknown_hook",
          `${path}.hooks.${hook}`,
          `unknown hook ${JSON.stringify(hook)}; supported: ${PACK_HOOK_NAMES.join(", ")}`,
        );
      hooks[hook as PackHookName] = expectString(
        handler,
        `${path}.hooks.${hook}`,
        { max: 60, pattern: HOOK_HANDLER_PATTERN },
      );
    }
  }
  const priority = Object.hasOwn(obj, "priority")
    ? expectInteger(obj.priority, `${path}.priority`, {
        min: -1000,
        max: 1000,
      })
    : 0;
  return {
    id,
    version,
    api,
    requires,
    stateVersion,
    contributes,
    hooks,
    priority,
  };
}

/** A trusted rule handler registered in code (never downloaded as data). */
export type PackHookHandler = (input: unknown, context: unknown) => unknown;

export type PackManifestInput =
  PackManifest | { manifest: unknown; hooks?: Record<string, PackHookHandler> };

export type ContributionRecord = {
  kind: ContributionKind;
  id: string;
  packId: string;
};
export type LoadedHook = {
  packId: string;
  hook: PackHookName;
  handler: string;
};

export type LoadedPacks = {
  manifests: PackManifest[];
  contributions: Record<ContributionKind, Record<string, ContributionRecord>>;
  hooks: LoadedHook[];
};

function compareReady(a: PackManifest, b: PackManifest): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Order packs by explicit dependencies first, then priority (high first) and
 * pack ID ascending. Rejects duplicate IDs, missing dependencies and cycles.
 */
export function resolvePackOrder(
  manifests: readonly PackManifest[],
): PackManifest[] {
  const byId = new Map<string, PackManifest>();
  manifests.forEach((manifest, index) => {
    if (manifest.api !== PACK_API_VERSION)
      fail(
        "incompatible_pack_api",
        `packs[${index}].api`,
        `pack ${JSON.stringify(manifest.id)} declares API ${manifest.api}; this build supports API ${PACK_API_VERSION}`,
      );
    const existing = byId.get(manifest.id);
    if (existing)
      fail(
        "duplicate_pack_id",
        `packs[${index}].id`,
        `duplicate pack ID ${JSON.stringify(manifest.id)} (first at index ${manifests.indexOf(existing)})`,
      );
    byId.set(manifest.id, manifest);
  });
  for (const manifest of manifests) {
    for (const dep of manifest.requires) {
      if (!byId.has(dep))
        fail(
          "missing_pack_dependency",
          `packs.${manifest.id}.requires`,
          `pack ${JSON.stringify(manifest.id)} requires missing pack ${JSON.stringify(dep)}`,
        );
    }
  }
  const indegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const manifest of manifests) {
    indegree.set(manifest.id, manifest.requires.length);
    for (const dep of manifest.requires) {
      const list = dependents.get(dep) ?? [];
      list.push(manifest.id);
      dependents.set(dep, list);
    }
  }
  const ready = manifests
    .filter((m) => indegree.get(m.id) === 0)
    .sort(compareReady);
  const ordered: PackManifest[] = [];
  while (ready.length) {
    const next = ready.shift()!;
    ordered.push(next);
    for (const id of dependents.get(next.id) ?? []) {
      const remaining = (indegree.get(id) ?? 0) - 1;
      indegree.set(id, remaining);
      if (remaining === 0) {
        ready.push(byId.get(id)!);
        ready.sort(compareReady);
      }
    }
  }
  if (ordered.length !== manifests.length) {
    const stuck = manifests.filter((m) => (indegree.get(m.id) ?? 0) > 0);
    const cycle = findCycle(
      byId,
      stuck.map((m) => m.id),
    );
    fail(
      "dependency_cycle",
      "packs",
      `dependency cycle among packs: ${cycle.join(" -> ")}`,
    );
  }
  return ordered;
}

function findCycle(byId: Map<string, PackManifest>, ids: string[]): string[] {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  function walk(id: string): string[] | null {
    if (visiting.has(id)) {
      const start = stack.indexOf(id);
      return [...stack.slice(start), id];
    }
    if (visited.has(id)) return null;
    visiting.add(id);
    stack.push(id);
    for (const dep of byId.get(id)?.requires ?? []) {
      const found = walk(dep);
      if (found) return found;
    }
    stack.pop();
    visiting.delete(id);
    visited.add(id);
    return null;
  }
  for (const id of [...ids].sort())
    for (const dep of [...(byId.get(id)?.requires ?? [])].sort()) {
      const found = walk(dep);
      if (found) return found;
    }
  for (const id of [...ids].sort()) {
    const found = walk(id);
    if (found) return found;
  }
  return ids;
}

export function parseStoredPackState(
  value: unknown,
  path = "activePack",
): ActivePack {
  const obj = expectShape(
    value,
    path,
    ["id", "version", "stateVersion"],
    ["state"],
  );
  if (!isPackId(obj.id))
    fail("invalid_value", `${path}.id`, "expected lowercase pack ID");
  const pack: ActivePack = {
    id: obj.id,
    version: expectString(obj.version, `${path}.version`, {
      max: 40,
      pattern: SEMVER_PATTERN,
      patternHint: "semantic version like 1.0.0",
    }),
    stateVersion: expectInteger(obj.stateVersion, `${path}.stateVersion`, {
      min: 1,
    }),
  };
  if (Object.hasOwn(obj, "state") && obj.state !== undefined) {
    const state = expectObject(obj.state, `${path}.state`);
    if (!isPlainJson(state))
      fail(
        "invalid_value",
        `${path}.state`,
        "pack state must be plain JSON data",
      );
    pack.state = state;
  }
  return pack;
}

/**
 * Validate a saved pack record against the loaded manifest. A different pack
 * version or state schema requires an explicit migration rather than silently
 * loading mismatched data.
 */
export function checkPackState(
  manifest: PackManifest,
  stored: unknown,
  path = "activePack",
): ActivePack {
  const pack = parseStoredPackState(stored, path);
  if (pack.id !== manifest.id)
    fail(
      "invalid_value",
      `${path}.id`,
      `saved pack ID ${JSON.stringify(pack.id)} does not match manifest ${JSON.stringify(manifest.id)}`,
    );
  if (pack.version !== manifest.version)
    fail(
      "incompatible_pack_version",
      `${path}.version`,
      `pack ${JSON.stringify(manifest.id)} is ${manifest.version} but saved state came from ${pack.version}; add a migration`,
    );
  if (pack.stateVersion !== manifest.stateVersion)
    fail(
      "incompatible_state_version",
      `${path}.stateVersion`,
      `pack ${JSON.stringify(manifest.id)} state schema is v${manifest.stateVersion} but saved state is v${pack.stateVersion}; add a migration`,
    );
  return pack;
}

/**
 * Parse, order and register trusted local packs. Downloads are data only; any
 * declared hook must name a handler registered by trusted code in `handlers`.
 */
export function loadPacks(
  inputs: readonly unknown[],
  handlers: Readonly<Record<string, PackHookHandler>> = {},
): LoadedPacks {
  const manifests: PackManifest[] = [];
  const hookMaps = new Map<string, Record<string, PackHookHandler>>();
  inputs.forEach((input, index) => {
    const wrapped =
      typeof input === "object" &&
      input !== null &&
      Object.hasOwn(input, "manifest");
    const rawManifest = wrapped
      ? (input as { manifest: unknown }).manifest
      : input;
    const manifest = parsePackManifest(rawManifest, `packs[${index}]`);
    manifests.push(manifest);
    if (wrapped && Object.hasOwn(input, "hooks")) {
      const hooks = expectObject(
        (input as { hooks: unknown }).hooks,
        `packs[${index}].hooks`,
      );
      for (const [name, handler] of Object.entries(hooks)) {
        if (typeof handler !== "function")
          fail(
            "invalid_type",
            `packs[${index}].hooks.${name}`,
            "hook handler must be trusted code registered as a function",
          );
      }
      hookMaps.set(manifest.id, hooks as Record<string, PackHookHandler>);
    }
  });
  const ordered = resolvePackOrder(manifests);
  const contributions = Object.fromEntries(
    CONTRIBUTION_KINDS.map((kind) => [kind, {}]),
  ) as LoadedPacks["contributions"];
  for (const manifest of ordered) {
    for (const kind of CONTRIBUTION_KINDS) {
      for (const id of manifest.contributes[kind] ?? []) {
        const existing = contributions[kind][id];
        if (existing)
          fail(
            "duplicate_contribution",
            `packs.${manifest.id}.contributes.${kind}`,
            `contribution ${JSON.stringify(id)} from pack ${JSON.stringify(manifest.id)} is already provided by pack ${JSON.stringify(existing.packId)}`,
          );
        contributions[kind][id] = { kind, id, packId: manifest.id };
      }
    }
  }
  const hooks: LoadedHook[] = [];
  for (const manifest of ordered) {
    const localHooks = hookMaps.get(manifest.id) ?? {};
    for (const hook of PACK_HOOK_NAMES) {
      const handler = manifest.hooks[hook];
      if (!handler) continue;
      const registered = localHooks[handler] ?? handlers[handler];
      if (typeof registered !== "function")
        fail(
          "missing_hook_handler",
          `packs.${manifest.id}.hooks.${hook}`,
          `hook ${JSON.stringify(hook)} names handler ${JSON.stringify(handler)} which is not registered as trusted code`,
        );
      hooks.push({ packId: manifest.id, hook, handler });
    }
  }
  return { manifests: ordered, contributions, hooks };
}

/** Save's active pack records must all be loadable and compatible. */
export function checkActivePacks(
  savePacks: readonly ActivePack[],
  loaded: LoadedPacks,
  path = "save.activePacks",
): void {
  const manifests = new Map(loaded.manifests.map((m) => [m.id, m]));
  savePacks.forEach((pack, i) => {
    const manifest = manifests.get(pack.id);
    if (!manifest)
      fail(
        "missing_pack_dependency",
        `${path}[${i}].id`,
        `saved pack ${JSON.stringify(pack.id)} is not installed; enable it or restore a compatible save`,
      );
    checkPackState(manifest, pack, `${path}[${i}]`);
  });
  const present = new Set(savePacks.map((p) => p.id));
  for (const manifest of loaded.manifests) {
    for (const dep of manifest.requires)
      if (!present.has(dep))
        fail(
          "missing_pack_dependency",
          `${path}`,
          `pack ${JSON.stringify(manifest.id)} requires ${JSON.stringify(dep)} which is not active in the save`,
        );
  }
}

export { SCHEMA_VERSION };
