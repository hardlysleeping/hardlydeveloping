import { market } from "../weekend-market/index.ts";
import type {
  StudioFeature,
  StudioOffer,
} from "../../packages/core/src/studio.ts";
import {
  offerFromIdea,
  starterForOffer,
} from "../../packages/artifacts/src/starter.ts";
import {
  BASE_CATEGORIES,
  BASE_STARTER_BRIEFS,
  generateEarlyOpportunities,
} from "./catalog.ts";

function toStudioFeature(feature: {
  id: string;
  title: string;
  requirement: string;
  testId: string;
  workPoints: number;
}): StudioFeature {
  return {
    id: feature.id,
    title: feature.title,
    requirement: feature.requirement,
    testId: feature.testId,
    workPoints: feature.workPoints,
  };
}

/** Authored base offers derived from the local catalog (no provider calls). */
export function baseStudioOffers(): StudioOffer[] {
  const opportunities = generateEarlyOpportunities(
    BASE_CATEGORIES,
    BASE_STARTER_BRIEFS,
  );
  return opportunities.map((opportunity) => {
    const { brief, category } = opportunity;
    const optionalFeatures = category.optionalFeatures
      .filter((feature) => brief.optionalFeatureIds.includes(feature.id))
      .map(toStudioFeature);
    return {
      briefId: brief.id,
      categoryId: category.id,
      kind: category.kind,
      title: brief.title,
      client: brief.client,
      clientPriority: brief.clientPriority,
      audience: brief.audience,
      need: brief.need,
      constraints: [...brief.constraints],
      days: brief.days,
      feeCents: brief.feeCents,
      baseWorkPoints: category.baseWorkPoints,
      baseRequirements: [...category.baseRequirements],
      requiredFeatures: opportunity.requiredFeatures.map(toStudioFeature),
      optionalFeatures,
      tests: [...opportunity.tests],
    };
  });
}

/**
 * Offers shown in the early studio, including the optional external weekend
 * pack. Readable without network access; the pack contributes data only.
 */
export function studioOffers(): StudioOffer[] {
  const offers = baseStudioOffers();
  for (const idea of market.ideas) {
    if (!offers.some((offer) => offer.briefId === idea.id))
      offers.push(offerFromIdea(idea));
  }
  return offers;
}

/** Rebuild the effective offer for an accepted project scope. */
export function offerForProject(
  offer: StudioOffer,
  selectedOptionalFeatureIds: readonly string[],
): StudioOffer {
  return {
    ...offer,
    optionalFeatures: offer.optionalFeatures.filter((feature) =>
      selectedOptionalFeatureIds.includes(feature.id),
    ),
  };
}

export function starterFilesForOffer(
  offer: StudioOffer,
): Record<string, string> {
  return starterForOffer(offer);
}
