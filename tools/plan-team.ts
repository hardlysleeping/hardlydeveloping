import { planBuild, type Request } from "../packages/core/src/orchestration.ts";
const example: Request = {
  studioSize: 5,
  mode: "balanced",
  slotsAvailable: 3,
  callsRemaining: 3,
  outputTokensRemaining: 2700,
  team: [
    { id: "founder", role: "developer" },
    { id: "artist", role: "designer" },
    { id: "game-dev", role: "gameplay" },
    { id: "tester", role: "qa" },
    { id: "lead", role: "architect" },
  ],
  changes: [
    { target: "gameplay.js", role: "gameplay", goal: "Add a timed round." },
    {
      target: "interface.css",
      role: "designer",
      goal: "Style the existing score display.",
    },
    {
      target: "levels.json",
      role: "developer",
      goal: "Supply three difficulty presets in the agreed format.",
    },
  ],
};
console.log(
  JSON.stringify(
    {
      mvp: planBuild(example),
      economy: planBuild({
        ...example,
        allowSpecialists: true,
        mode: "economy",
      }),
      futureBalanced: planBuild({ ...example, allowSpecialists: true }),
    },
    null,
    2,
  ),
);
