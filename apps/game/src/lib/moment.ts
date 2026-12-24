import { changeRequest } from "../../../../packages/core/src/career.ts";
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
  if (
    after.day !== before.day &&
    after.ledger
      .slice(before.ledger.length)
      .some((e) => e.type === "product_sale")
  )
    parts.push("Arcade payday");
  if (points > 0) parts.push(`+${points} work`);
  if (prior?.status === "developing" && project?.status === "review")
    parts.push("Ready for review");
  if (prior?.work.spent === 0 && project && changeRequest(project))
    parts.push("New request on pinboard");
  switch (action.type) {
    case "save_design":
      parts.push(
        !action.draft
          ? "Draft discarded"
          : action.revision
            ? "Revision ready"
            : "First draft ready",
      );
      break;
    case "research":
      parts.push("Research complete · Level " + action.level);
      break;
    case "squash_bug":
      parts.push("Bug squashed! Quality up");
      break;
    case "take_review":
      parts.push("Build handed over");
      break;
    case "acquire":
    case "recruit":
      parts.push(after.ledger.at(-1)!.memo);
      break;
    case "accept_change":
      parts.push("Extra work approved");
      break;
    case "decide_midbuild":
      parts.push(
        action.option === "polish" ? "Polish pass chosen" : "Scope trimmed",
      );
      break;
    case "accept_contract":
      parts.push(action.originalTitle ? "Game funded" : "Deposit received");
      break;
    case "cancel_contract":
      parts.push(prior?.original ? "Game cancelled" : "Deposit refunded");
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
      parts.push(project?.original ? "Opening sales" : "Delivered");
      if (after.ledger.at(-1)?.type === "adjustment")
        parts.push(after.ledger.at(-1)!.memo);
      break;
  }
  if (cash) parts.push((cash > 0 ? "+" : "") + formatCash(cash));
  return { label: parts.join(" · "), cash, points, kind: action.type };
}
