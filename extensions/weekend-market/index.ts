import type { Pack } from "../../packages/core/src/game.ts";
// A second pack contributes an idea without modifying any simulation code.
export const market: Pack = {
  api: 1,
  id: "weekend",
  version: "1.0.0",
  ideas: [
    {
      id: "weekend.bakery",
      kind: "site",
      title: "Bread Club",
      client: "Market baker",
      audience: "Sunday shoppers",
      goal: "Show bakery prices, opening hours and a filter for bread and pastry.",
      tests: ["hours", "prices", "filter"],
      days: 2,
      fee: 75000,
    },
  ],
};
