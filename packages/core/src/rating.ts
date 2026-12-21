import type { Idea } from "./game.ts";
export type Observation = {
  id: string;
  group: "feature" | "reliability" | "usability" | "fit";
  result: "pass" | "fail" | "unknown";
  critical?: boolean;
};
export type Review = {
  client: number;
  audience: number;
  evidence: string[];
  fix: string;
};
export function packet(idea: Idea, checks: Observation[]) {
  const p = {
    client: idea.client.slice(0, 120),
    audience: idea.audience.slice(0, 120),
    goal: idea.goal.slice(0, 220),
    checks: checks.map((x) => [
      x.id,
      x.result,
      x.critical ? "required" : "optional",
    ]),
  };
  if (JSON.stringify(p).length > 2200) throw Error("Summarize evidence first");
  return p;
}
// The caller supplies the entire trusted checklist, including unobserved checks.
export function score(checks: Observation[], review?: Review) {
  const ids = new Set(checks.map((x) => x.id));
  if (ids.size !== checks.length || checks.length === 0)
    throw Error("Expected distinct checks");
  function pct(group: Observation["group"]) {
    const list = checks.filter((x) => x.group === group);
    if (!list.length) throw Error("Missing rubric group");
    return (list.filter((x) => x.result === "pass").length / list.length) * 100;
  }
  const fit = pct("fit"),
    measured =
      0.45 * pct("feature") +
      0.2 * pct("reliability") +
      0.15 * pct("usability");
  const accepted =
    review &&
    [review.client, review.audience].every(
      (x) => Number.isFinite(x) && x >= 0 && x <= 100,
    ) &&
    Array.isArray(review.evidence) &&
    review.evidence.length > 0 &&
    review.evidence.every((id) =>
      checks.some((c) => c.id === id && c.result !== "unknown"),
    ) &&
    typeof review.fix === "string" &&
    review.fix.trim().length > 0 &&
    review.fix.length <= 180;
  const adjusted = accepted
    ? 0.5 * fit + 0.5 * (0.6 * review.client + 0.4 * review.audience)
    : fit;
  const fail = checks.some((x) => x.critical && x.result === "fail");
  const incomplete = checks.some((x) => x.result === "unknown");
  return {
    value: Math.min(fail ? 59 : 100, Math.round(measured + 0.2 * adjusted)),
    mode: accepted ? "persona" : "rules",
    provisional: incomplete,
    passed: !fail && !incomplete,
  };
}
