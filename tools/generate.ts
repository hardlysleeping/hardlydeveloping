import { stage } from "../apps/gateway/src/staged.ts";
import { mkdir, writeFile } from "node:fs/promises";
import { base } from "../extensions/base/index.ts";
import { generate } from "../apps/gateway/src/deepseek.ts";
const idea = base.ideas.find((x) => x.id === process.argv[2]);
if (!idea || !process.argv.includes("--approve"))
  throw Error(
    "Choose base.cafe, base.tasks or base.arcade and explicitly add --approve for one billable request",
  );
const build = process.argv.includes("--full") ? generate : stage;
const job = await build(idea, process.env.DEEPSEEK_API_KEY || "");
await mkdir("output", { recursive: true });
const file = "output/" + idea.id + "-" + Date.now() + ".unreviewed.json";
await writeFile(file, JSON.stringify(job.files, null, 2), { flag: "wx" });
console.log(
  "Untrusted source for manual review only:",
  file,
  "Provider usage:",
  job.usage,
);
