import {
  activeProject,
  cashCents,
  currentProject,
  type StudioState,
  type StudioAction,
} from "../../../../packages/core/src/studio.ts";
import { formatCash } from "../renderers/readout.ts";

// Only compare committed snapshots. Restoring a save never generates a reward.
export function studioMoment(
  before: StudioState,
  after: StudioState,
  action: StudioAction,
) {
  const cash = cashCents(after) - cashCents(before);
  const prior = activeProject(before);
  const project = currentProject(after);
  const points =
    prior && project?.id === prior.id
      ? project.work.spent - prior.work.spent
      : 0;
  const parts: string[] = [];
  if (after.day !== before.day) parts.push(`Day ${after.day}`);
  if (points > 0) parts.push(`+${points} work`);
  if (prior?.status === "developing" && project?.status === "review")
    parts.push("Ready for review");
  switch (action.type) {
    case "accept_contract":
      parts.push("Deposit received");
      break;
    case "cancel_contract":
      parts.push("Deposit refunded");
      break;
    case "buy_room_prop":
      parts.push("Plant added");
      break;
    case "set_allocation":
      parts.push(`${action.allocation} pace`);
      break;
    case "set_paused":
      parts.push(after.paused ? "Paused" : "Resumed");
      break;
    case "set_speed":
      parts.push(`${after.speed}× speed`);
      break;
    case "attach_artifact": {
      const checks = project?.review?.checks ?? [];
      parts.push(
        `${checks.filter((c) => c.result === "pass").length} / ${checks.length} checks passed`,
      );
      break;
    }
    case "approve_review":
      parts.push("Approved");
      break;
    case "deliver":
      parts.push("Delivered");
      break;
  }
  if (cash) parts.push((cash > 0 ? "+" : "") + formatCash(cash));
  return { label: parts.join(" · "), cash, points, kind: action.type };
}
