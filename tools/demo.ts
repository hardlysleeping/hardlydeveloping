import { mkdir, writeFile } from "node:fs/promises";
import { base } from "../extensions/base/index.ts";
import { starter, archive } from "../packages/core/src/artifacts.ts";
for (const idea of base.ideas) {
  const dir = "output/" + idea.id;
  await mkdir(dir, { recursive: true });
  const files = starter(idea);
  for (const [k, v] of Object.entries(files)) await writeFile(dir + "/" + k, v);
  await writeFile(dir + ".zip", archive(files));
  console.log("Exported", dir);
}
