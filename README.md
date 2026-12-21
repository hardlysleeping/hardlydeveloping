# HardlyDeveloping • starter and agent handoff

Open docs/HardlyDeveloping-Handoff-v2.md for the full specification and docs/HardlyDeveloping-Board-v2.html in a browser for the 107-card delivery board. The board is standalone. Use Save JSON to preserve status and Export CSV to import into another tracker. To synchronize a board export back into this checkout, review the downloaded JSON and copy its statuses into docs/board.json by stable ID. Opening the HTML does not write to the repo.

## Run the baseline

Node 24, npm, a modern browser. From this directory run

```sh
npm ci
npm run check
npm test
npm run build
npm run demo
npm run dev
```

Open the local address printed by Astro. Pick a job, work until completion and download the ZIP. Extract it and serve it on a static host. The demo command writes three samples into output/. For example, run the following and open http://127.0.0.1:8090/

```sh
python3 -m http.server 8090 --bind 127.0.0.1 --directory output/base.cafe
```

For the optional browser smoke test use a Python virtual environment with Playwright and its Chromium browser installed. Set CHROMIUM_PATH if using a separate compatible binary.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/smoke.py
```

The offline demo includes four hand-authored commissions, a CSS room with two palettes, workday progression, single-payment delivery and working ZIP downloads. It is intentionally small. No persistence of game progress across reloads, no user-facing model integration, no secure execution worker or live AI ratings yet. Only the exported checklist app stores its own tasks. The checker covers TS modules, while the Astro build compiles the Svelte interface.

## Optional paid pilot

Only run after approving real API usage. Set DEEPSEEK_API_KEY in the local process environment, never in frontend files. DEEPSEEK_MODEL optionally overrides deepseek-flash. Each command below issues one real call. Pick one command, not all three, for a first test.

```sh
npm run generate -- base.cafe --approve
npm run generate -- base.tasks --approve
npm run generate -- base.arcade --approve
```

The default requests a single feature against a runnable local starter (900 output tokens maximum). A separate --full flag requests whole files with a larger allowance (4096). The result is an untrusted .unreviewed.json file inside output/. Inspect it as text. No execution, installation, auto-publishing, retries or overwrites. Only deterministic mock tests ran during preparation. Validate live output inside the planned isolated worker before integration. No API keys or external game assets are included.

## Suggested reading

- AGENTS.md for the first assignment and verification rules.
- docs/HardlyDeveloping-Handoff-v2.md for the design, sample economy, architecture, release gates, asset sources and checklist.
- docs/board.json for the machine-readable board.
- apps/gateway/src/staged.ts for feature requests and base-version checks.
- packages/core/src for simulation, scoring, archive and starter functions.
- extensions/weekend-market for the second content pack. General-purpose plugin loading is still planned.

## Team orchestration dry run · v2.1

Run `npm run plan:team` without a key. The same five-person assignment produces a single proposed MVP job, a single Economy job and a preview of three future Balanced jobs. Each role contributes guidance without paying for a manager model. The planner never contacts the provider. It does not grant approval or run child jobs. Production gateway enforcement, team integration and post-MVP dispatch are tracked in HS-101–107.

Use the updated board to import older 100-ticket JSON progress. The seven additional tasks stay open. Review downstream cards whose prerequisites changed, especially HS-099, HS-047 and HS-054.
