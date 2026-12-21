// Pure planning only. The gateway must recheck consent and reserve shared budgets at dispatch.
export type Mode = "economy" | "balanced" | "maximum";
export type Role =
  "developer" | "designer" | "gameplay" | "qa" | "architect" | "manager";
export type Assignment = { id: string; role: Role };
export type Change = {
  role: "developer" | "designer" | "gameplay";
  target: string;
  goal: string;
};
export type Request = {
  mode: Mode;
  studioSize: number;
  team: Assignment[];
  changes: Change[];
  callsRemaining: number;
  outputTokensRemaining: number;
  slotsAvailable: number;
  // A planning preview for post-MVP policies. No production execution is enabled here.
  allowSpecialists?: boolean;
};
const guidance: Record<Role, string> = {
  developer: "Preserve working interactions and keyboard support.",
  designer: "Check mobile hierarchy, spacing and contrast.",
  gameplay: "Preserve controls, score and restart behavior.",
  qa: "Cover edge cases and retain independently testable actions.",
  architect: "Reuse compatible modules and preserve public interfaces.",
  manager: "Respect dependencies and limit changes to the accepted scope.",
};
export function planBuild(input: Request) {
  const {
    team,
    changes,
    studioSize,
    slotsAvailable,
    callsRemaining,
    outputTokensRemaining,
    mode,
  } = input;
  const whole = (v: number) => Number.isSafeInteger(v) && v >= 0;
  if (
    ![studioSize, slotsAvailable, callsRemaining, outputTokensRemaining].every(
      whole,
    ) ||
    !team.length ||
    team.length > studioSize ||
    !changes.length ||
    new Set(team.map((a) => a.id)).size !== team.length ||
    team.some((a) => !a.id.trim() || !Object.hasOwn(guidance, a.role)) ||
    !["economy", "balanced", "maximum"].includes(mode) ||
    changes.some(
      (c) =>
        !["developer", "designer", "gameplay"].includes(c.role) ||
        !c.goal.trim() ||
        !/^[a-z0-9_-]+\.(js|css|html|json)$/.test(c.target),
    )
  )
    throw Error("Invalid team, limits or module contract");
  const roles = [...new Set(team.map((a) => a.role))].sort();
  const hints = roles.map((r) => guidance[r]);
  const perCall = 900;
  const available = Math.min(
    callsRemaining,
    Math.floor(outputTokensRemaining / perCall),
  );
  if (available === 0 || slotsAvailable === 0)
    return {
      state: available === 0 ? "budget" : "queued",
      hints,
      jobs: [],
      reservedOutput: 0,
    };
  const writers = team.filter((a) =>
    ["developer", "designer", "gameplay"].includes(a.role),
  );
  if (!writers.length) throw Error("Assign a coding team member");
  const maxByStudio =
    studioSize < 5
      ? 1
      : studioSize < 15
        ? 3
        : studioSize < 50
          ? 4
          : studioSize < 200
            ? 5
            : 6;
  const modeLimit = mode === "economy" ? 1 : mode === "balanced" ? 3 : 6;
  const capacity = Math.min(
    input.allowSpecialists === true ? maxByStudio : 1,
    modeLimit,
    available,
    slotsAvailable,
    writers.length,
  );
  // Mixed or shared ownership stays together. Only caller-declared independent modules qualify.
  const owners = new Map<string, Assignment>();
  const used = new Set<string>();
  for (const c of changes) {
    const worker = writers.find((w) => w.role === c.role && !used.has(w.id));
    if (!worker || owners.has(c.target)) break;
    owners.set(c.target, worker);
    used.add(worker.id);
  }
  const split =
    changes.length > 1 &&
    owners.size === changes.length &&
    changes.length <= capacity;
  const jobs = split
    ? changes.map((c) => ({
        worker: owners.get(c.target)!.id,
        changes: [c],
        maxTokens: perCall,
      }))
    : [
        {
          worker:
            writers.find((w) => w.role === "developer")?.id ?? writers[0].id,
          changes: [...changes],
          maxTokens: perCall,
        },
      ];
  return {
    state: "proposal",
    hints,
    jobs,
    reservedOutput: jobs.length * perCall,
  };
}
