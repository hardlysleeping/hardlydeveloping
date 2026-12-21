import type { Pack } from "../../packages/core/src/game.ts";
import { BASE_STARTER_BRIEFS, briefToIdea } from "./catalog.ts";

export * from "./ideas.ts";

export const base: Pack = {
  api: 1,
  id: "base",
  version: "1.0.0",
  ideas: BASE_STARTER_BRIEFS.map((brief) => briefToIdea(brief)),
};
