import type {
  StudioOffer,
  StudioState,
} from "../../../../packages/core/src/studio.ts";
import { deliveryBalance } from "./drawer.ts";

export function campaign(state: StudioState, offers: readonly StudioOffer[]) {
  const jobs = offers.map((offer) => {
    const project = state.projects.find(
      (p) => p.status === "delivered" && p.briefId === offer.briefId,
    );
    const earned = project
      ? project.depositCents + deliveryBalance(state, project)
      : 0;
    return {
      id: offer.briefId,
      title: offer.title,
      version: project?.approvedVersionId,
      earned,
      quality: project?.qualityBps ?? 0,
      fee: project?.feeCents ?? offer.feeCents,
    };
  });
  const count = jobs.filter((job) => job.version).length;
  const complete = count === jobs.length && count > 0;
  const earned = jobs.reduce((n, j) => n + j.earned, 0);
  const target = jobs.reduce((n, j) => n + j.fee, 0);
  const quality = Math.round(
    jobs.reduce((n, j) => n + j.quality, 0) / (100 * Math.max(count, 1)),
  );
  return {
    jobs,
    count,
    complete,
    earned,
    target,
    quality,
    stars: complete ? 1 + Number(earned >= target) + Number(quality >= 90) : 0,
  };
}
