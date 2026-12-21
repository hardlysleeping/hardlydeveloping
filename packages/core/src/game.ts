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
  completed: string[];
  active: null | { id: string; left: number };
};
export type Scene = Readonly<{ room: string; people: number; work: string }>;
export type Renderer = {
  mount: (el: HTMLElement) => void;
  render: (scene: Scene) => void;
  dispose: () => void;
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
export function initial(seed = 42): State {
  return { day: 1, cents: 250000, seed, completed: [], active: null };
}
export type Action =
  | { type: "pick"; id: string }
  | { type: "day" }
  | { type: "deliver"; id: string; version: string };
export function step(s: State, a: Action, c: ReadonlyMap<string, Idea>): State {
  if (a.type === "pick") {
    const x = c.get(a.id);
    if (!x || s.active || s.completed.includes(x.id))
      throw Error("Unavailable project");
    return { ...s, active: { id: x.id, left: x.days } };
  }
  if (a.type === "day") {
    return {
      ...s,
      day: s.day + 1,
      active: s.active
        ? { ...s.active, left: Math.max(0, s.active.left - 1) }
        : null,
    };
  }
  if (!s.active || s.active.id !== a.id || s.active.left || !a.version.trim())
    throw Error("No completed work");
  const x = c.get(a.id);
  if (!x) throw Error("Missing content pack");
  return {
    ...s,
    cents: s.cents + x.fee,
    completed: [...s.completed, x.id],
    active: null,
  };
}
export function ideas(c: ReadonlyMap<string, Idea>, seed: number) {
  const entries = [...c.values()];
  let n = seed >>> 0;
  for (let i = entries.length - 1; i > 0; i--) {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    const j = n % (i + 1);
    [entries[i], entries[j]] = [entries[j], entries[i]];
  }
  return entries;
}
