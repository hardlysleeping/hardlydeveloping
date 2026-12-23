"""Bundle the built game and loopback server without including credentials or saves."""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[1]
dist = root / "apps/game/dist"
out = root / "output/HardlyDeveloping.zip"
out.parent.mkdir(exist_ok=True)
with TemporaryDirectory() as tmp:
    server = Path(tmp) / "play.mjs"
    run([str(root / "node_modules/.bin/rolldown"), "apps/gateway/src/play.ts",
         "--platform", "node", "--format", "esm", "--file", str(server)], cwd=root, check=True)
    with ZipFile(out, "w", ZIP_DEFLATED) as archive:
        archive.write(server, "play.mjs")
        archive.write(dist / "index.html", "apps/game/dist/index.html")
        for path in (dist / "_astro").iterdir():
            if path.suffix in {".js", ".css"}:
                archive.write(path, path.relative_to(root))
        for name in ["astro", "@astrojs/svelte", "svelte", "three", "fflate", "dexie"]:
            for path in (root / "node_modules" / name).glob("LICENSE*"):
                archive.write(path, "licenses/" + name + "/" + path.name)
        archive.writestr("PLAY.txt", """HardlyDeveloping — First Portfolio

Extract this folder. In a terminal here, run node play.mjs with Node.js 24.
Open http://127.0.0.1:4317 in a modern browser. No npm install is needed.
Keep the terminal open while playing. Press Ctrl+C to stop.

Choose your pace and click Build. Use the phone and pinboard for more controls.
Catch a bug each workday for extra quality, up to three per project.
Try both designs on the monitor. Optional design notes use your AI provider.
The first two revisions cost no workdays. Each provider call can cost real money.
Review one design, approve and deliver. Spend research points on upgrades. Ship all four
different briefs to unlock seasons, specialist businesses and two vacant lots.
At Juniper Arcade, name and fund a puzzle or action game. Choose a design,
choose your crowd, compete with rivals and host a tournament. Check back for weekly sales.
Select the star to open Studio journal and hire staff. Assign them to offices in City to build
while you work. Choose Review ready to bring their project to your desk. Your portfolio lives in this browser at this address.
Download ZIPs before clearing browser data.

For Manifest run node play.mjs --manifest to use your OpenCode harness settings.
Direct DeepSeek uses the server's DEEPSEEK_API_KEY environment variable.
Set it before starting the server. Never paste your key into a project.
The product designer and city architect each need approval for a paid request.
The price is unknown. Cancellation may still incur charges.
This server is for private local use. Do not publish or forward its port.
""")
print(out)
