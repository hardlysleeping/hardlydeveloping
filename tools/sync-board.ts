import { readFile, writeFile } from "node:fs/promises";

const boardPath = "docs/board.json";
const htmlPath = "docs/HardlyDeveloping-Board-v2.html";
const board = JSON.parse(await readFile(boardPath, "utf8"));
const html = await readFile(htmlPath, "utf8");
const pattern =
  /(<script type="application\/json" id="data">)[\s\S]*?(<\/script>)/;
if (!pattern.test(html)) throw Error("Board data block not found");
const next = html.replace(
  pattern,
  (_match, open: string, close: string) =>
    open + JSON.stringify(board, null, 2) + close,
);
await writeFile(htmlPath, next);
console.log(`Synced ${board.length} cards into ${htmlPath}`);
