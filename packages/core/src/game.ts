import { nextRng, normalizeSeed, UINT32_MAX } from "./rng.ts";

export {
  nextRng,
  normalizeRngState,
  normalizeSeed,
  UINT32_MAX,
} from "./rng.ts";

export type Category = "site" | "app" | "game";
export type Idea = {
  id: string;
  kind: Category;
  title: string;
  client: string;
  audience: string;
  goal: string;
  tests: string[];
  days: number;
  fee: number;
};
export type Pack = { api: 1; id: string; version: string; ideas: Idea[] };
export type State = {
  day: number;
  cents: number;
  seed: number;
  rngState: number;
  completed: string[];
  active: null | { id: string; left: number };
};

export function register(...packs: Pack[]) {
  const catalog = new Map<string, Idea>();
  const ids = new Set();
  for (const p of packs) {
    if (p.api !== 1 || !/^[a-z0-9-]+$/.test(p.id) || ids.has(p.id))
      throw Error("Incompatible or duplicate pack");
    ids.add(p.id);
    for (const item of p.ideas) {
      if (
        !item.id.startsWith(p.id + ".") ||
        catalog.has(item.id) ||
        !item.tests.length ||
        !Number.isSafeInteger(item.days) ||
        item.days < 1 ||
        !Number.isSafeInteger(item.fee) ||
        item.fee < 0
      )
        throw Error("Invalid or duplicate idea");
      catalog.set(item.id, structuredClone(item));
    }
  }
  return catalog;
}

/** Start a new game with a validated seed and stored RNG state. */
export function newGame(seed = 42): State {
  const normalized = normalizeSeed(seed);
  return {
    day: 1,
    cents: 250000,
    seed: normalized,
    rngState: normalized,
    completed: [],
    active: null,
  };
}

/** Backwards-compatible starter name for newGame. */
export function initial(seed = 42): State {
  return newGame(seed);
}

export type Action =
  | { type: "pick"; id: string }
  | { type: "day" }
  | { type: "deliver"; id: string; version: string };

export type ActionErrorCode =
  | "invalid_state"
  | "malformed_action"
  | "unavailable_project"
  | "no_completed_work"
  | "version_required"
  | "missing_content_pack";

export type ActionError = Readonly<{ code: ActionErrorCode; message: string }>;

export type ReduceResult =
  | Readonly<{ ok: true; state: State }>
  | Readonly<{ ok: false; state: State; error: ActionError }>;

function reject(
  state: State,
  code: ActionErrorCode,
  message: string,
): ReduceResult {
  return {
    ok: false,
    state,
    error: Object.freeze({ code, message }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(obj: Record<string, unknown>, keys: string[]): boolean {
  const own = Object.keys(obj);
  return (
    own.length === keys.length && keys.every((key) => Object.hasOwn(obj, key))
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function stateProblem(state: State): string | null {
  if (!isRecord(state)) return "state must be an object";
  if (!Number.isSafeInteger(state.day) || state.day < 1)
    return "state.day must be a positive safe integer";
  if (!Number.isSafeInteger(state.cents))
    return "state.cents must be a whole number of cents";
  if (
    !Number.isSafeInteger(state.seed) ||
    state.seed < 0 ||
    state.seed > UINT32_MAX
  )
    return `state.seed must be an integer between 0 and ${UINT32_MAX}`;
  if (
    !Number.isSafeInteger(state.rngState) ||
    state.rngState < 0 ||
    state.rngState > UINT32_MAX
  )
    return `state.rngState must be an integer between 0 and ${UINT32_MAX}`;
  if (
    !Array.isArray(state.completed) ||
    !state.completed.every(isNonEmptyString) ||
    new Set(state.completed).size !== state.completed.length
  )
    return "state.completed must be a list of unique project IDs";
  if (
    state.active !== null &&
    (!isRecord(state.active) ||
      !isNonEmptyString(state.active.id) ||
      !Number.isSafeInteger(state.active.left) ||
      state.active.left < 0)
  )
    return "state.active must be null or a project with non-negative days left";
  return null;
}

function advanceRng(state: State): State {
  return { ...state, rngState: nextRng(state.rngState) };
}

/** Advance the simulation by one day without mutating the input state. */
export function advanceDay(state: State): State {
  const problem = stateProblem(state);
  if (problem) throw Error(problem);
  return advanceRng({
    ...state,
    day: state.day + 1,
    active: state.active
      ? { ...state.active, left: Math.max(0, state.active.left - 1) }
      : null,
  });
}

/**
 * Pure, validated action reducer. Accepted actions return the next state and
 * consume one deterministic RNG step; rejected actions return the original
 * state object untouched and consume no RNG.
 */
export function reduce(
  state: State,
  action: Action,
  catalog: ReadonlyMap<string, Idea>,
): ReduceResult {
  const problem = stateProblem(state);
  if (problem) return reject(state, "invalid_state", problem);
  if (!isRecord(action))
    return reject(state, "malformed_action", "action must be an object");

  if (action.type === "day") {
    if (!hasOnlyKeys(action, ["type"]))
      return reject(state, "malformed_action", "day takes no fields");
    return { ok: true, state: advanceDay(state) };
  }

  if (action.type === "pick") {
    if (!Object.hasOwn(action, "id") || !isNonEmptyString(action.id))
      return reject(state, "malformed_action", "pick requires id");
    if (!hasOnlyKeys(action, ["type", "id"]))
      return reject(state, "malformed_action", "pick takes only id");
    const idea = catalog.get(action.id);
    if (!idea || state.active || state.completed.includes(idea.id))
      return reject(state, "unavailable_project", "Unavailable project");
    return {
      ok: true,
      state: advanceRng({
        ...state,
        active: { id: idea.id, left: idea.days },
      }),
    };
  }

  if (action.type === "deliver") {
    if (!Object.hasOwn(action, "id") || !isNonEmptyString(action.id))
      return reject(state, "malformed_action", "deliver requires id");
    if (!Object.hasOwn(action, "version"))
      return reject(state, "malformed_action", "deliver requires version");
    if (typeof action.version !== "string")
      return reject(
        state,
        "malformed_action",
        "deliver version must be a string",
      );
    if (!hasOnlyKeys(action, ["type", "id", "version"]))
      return reject(
        state,
        "malformed_action",
        "deliver takes only id and version",
      );
    if (!state.active || state.active.id !== action.id || state.active.left)
      return reject(state, "no_completed_work", "No completed work");
    if (!action.version.trim())
      return reject(state, "version_required", "A version is required");
    const idea = catalog.get(action.id);
    if (!idea)
      return reject(state, "missing_content_pack", "Missing content pack");
    if (state.completed.includes(idea.id))
      return reject(state, "unavailable_project", "Project already delivered");
    return {
      ok: true,
      state: advanceRng({
        ...state,
        cents: state.cents + idea.fee,
        completed: [...state.completed, idea.id],
        active: null,
      }),
    };
  }

  const type = (action as { type?: unknown }).type;
  return reject(
    state,
    "malformed_action",
    `Unknown action type ${JSON.stringify(type)}`,
  );
}

/**
 * Throwing wrapper around reduce for the starter UI and existing callers.
 * Invalid actions throw before any returned state changes.
 */
export function step(
  state: State,
  action: Action,
  catalog: ReadonlyMap<string, Idea>,
): State {
  const result = reduce(state, action, catalog);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
}

/** Replay an action sequence from a seed; useful for deterministic checks. */
export function replay(
  seed: number,
  actions: readonly Action[],
  catalog: ReadonlyMap<string, Idea>,
): State {
  let state = newGame(seed);
  for (const action of actions) state = step(state, action, catalog);
  return state;
}

/** Draw one seeded value and return a new state with advanced rngState. */
export function nextRandom(state: State): { state: State; value: number } {
  const rngState = nextRng(state.rngState);
  return {
    state: { ...state, rngState },
    value: rngState / 0x100000000,
  };
}

/** Canonical JSON snapshot with stable key order for byte comparisons. */
export function snapshot(state: State): string {
  const problem = stateProblem(state);
  if (problem) throw Error(problem);
  return JSON.stringify({
    day: state.day,
    cents: state.cents,
    seed: state.seed,
    rngState: state.rngState,
    completed: [...state.completed],
    active: state.active
      ? { id: state.active.id, left: state.active.left }
      : null,
  });
}

export function ideas(c: ReadonlyMap<string, Idea>, seed: number) {
  const entries = [...c.values()];
  let n = normalizeSeed(seed);
  for (let i = entries.length - 1; i > 0; i--) {
    n = nextRng(n);
    const j = n % (i + 1);
    [entries[i], entries[j]] = [entries[j], entries[i]];
  }
  return entries;
}
