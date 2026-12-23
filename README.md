# HardlyDeveloping • Port Juniper

Open docs/HardlyDeveloping-Handoff-v2.md for the full specification and docs/HardlyDeveloping-Board-v2.html in a browser for the 130-card delivery board. The board is standalone. Use Save JSON to preserve status and Export CSV to import into another tracker. To synchronize a board export back into this checkout, review the downloaded JSON and copy its statuses into docs/board.json by stable ID. Opening the HTML does not write to the repo.

## Play the campaign

Start on the studio screen. Compare the pay, duration and quality for each pace, then choose **Build**. The team works automatically. Click the little bug while work is underway for two extra quality points. You can catch one per day, up to three per project, with quality capped at 100%. Switch between A and B, try the product on the monitor, check your design and ship it. The phone and pinboard still offer detailed controls. Earn extra stars for reaching the combined fee target and averaging 90% quality. Your first portfolio unlocks Port Juniper. Keep playing to start a three-contract season with its own bonus target. Fresh offers arrive after each shipment. Paid changes add work without extending the deadline.

Each shipment earns one research point, or two for 95% quality or higher. Select **Research** on the shipment receipt or in the journal. Each level of Workshop adds one work point per day at your desk. Art direction adds one quality point up to 100%. Pitch team adds 6% to new City and seasonal fees. Levels cost 1, 3, 6 and 10 points per track. These upgrades are permanent for the save.

Open **City** and drag across Port Juniper. Use + and − to zoom and the center control to see the whole city. Select the yellow Studio label to return home. Select **Station** to follow the trains between the pier and uptown. Their timetable runs while you watch without spending studio time. Reduced motion shows a train at the platform. Office purchases add lit windows and flags. Assigned work and its progress appear above the office. Advancing a week shows costs and sales where they occurred.

Choose a building to compare weekly demand and upkeep. The index multiplies the base fee when you sign. Games studios offer both volatile arcade releases and steadier number puzzles. IT and health tend to command reliable fees. These are simulated markets. The estimated days depend on product features and your developer level. The Team panel also offers testing and production specialists. Hires and property purchases are permanent for that save. Select the star to open **Studio journal** to check the season, revisit work and hire your team. In **City**, choose an owned office and assign a hire. Each office can build one project alongside your own. Assigned staff still earn wages and temporarily stop contributing their studio bonuses. Advance time to progress all jobs together. When your desk is free, choose **Review ready** and take over a completed build to test and ship it. Its deadline waits for you while it sits in the review queue.

After four commissions, choose **★ Arcade** in the studio or **Juniper Arcade** in City. Name a puzzle ($750) or action game ($1,250) and pick a pace. Compare demand on the expected completion date. Waiting to launch can change the market. Cancelling loses the budget. Once you launch, the arcade keeps the exact playable version.

In Juniper Arcade pick A for a quick, accessible game or B for a greater challenge. Families and visitors favor A, while league players and regulars prefer B. A tends to open stronger. B retains more players and turns more buyers into fans. The weekly chart compares your sales with three simulated rivals. Beat all three on opening day to gain 25 extra fans. You can wait before releasing, while rent, staff costs and other jobs continue.

Opening sales and six weekly payouts depend on quality, demand and age. Arcade profit deducts production and prize money. Studio rent, payroll and upkeep still apply. Use a free desk to host one tournament per game ($250 and two days) to boost sales for up to two weeks. Each five fans of the same genre or ten fans from the other genre bring one guaranteed opening sale on your next release, up to 80. Client work and branch jobs advance the same clock. Releases stay playable after their last payout.

Pick either vacant lot to create a specialist office. Preview the name, sector, floors, roof and finish for free. Each floor adds 10% of the comparable purchase price and 5% of base contract revenue. The optional AI architect sends your idea on approval and can propose only those five fields. The game computes the quote and waits for a separate construction click. No AI service is needed to build manually.

With Node.js 24, run `npm ci`, `npm run build` and `npm run play`. Open http://127.0.0.1:4317. Run `python3 tools/pack-game.py` after building to make a standalone ZIP with a Node 24 launcher and no install step.

For **Manifest**, run `npm run play:manifest` or launch the extracted ZIP with `node play.mjs --manifest`. The server reads the OpenCode `provider.harness.options` URL and API key from `~/.config/opencode/opencode.json` at startup. It uses the OpenAI-compatible chat endpoint with model `auto`. Keep the harness on a trusted network if it uses HTTP. The key stays out of the game files and the browser.

For direct DeepSeek instead, provide `DEEPSEEK_API_KEY` in the private server environment before running `npm run play`. Before checking a design, type optional **Design notes** and approve one provider call. You can request a new tagline, palette or one of the listed features. A first draft and two successful revisions cost no game time. Each later change advances the studio one day and can make delivery late. Discarding a draft keeps the count. Failed and unchanged responses cost no game time. The key stays on the server. The model receives the catalog title, need, audience, direction, available features, your design notes and the current draft for that direction. Raw design notes stay out of the save. Each approval authorizes a single request with up to 200 output tokens. Pricing is unknown in the game. Cancellation may still incur charges. Never expose this loopback pilot publicly. The regular static build works without a key.

## Development and verification

Node 24, npm, a modern browser. From this directory run

```sh
npm ci
npm run check
npm test
npm run build
npm run demo
npm run dev
```

Open the local address printed by Astro. Pick an offer, advance work days,
review the first-party starter preview, approve that exact version, deliver it
and download the portable ZIP. Studio progress persists in browser IndexedDB
across reloads, while delivered artifacts stay in the global portfolio when you
start a new save. Extract the ZIP and serve it on any static host. The legacy
`demo` command still writes three sample exports into output/. For example,
serve one and open http://127.0.0.1:8090/

```sh
python3 -m http.server 8090 --bind 127.0.0.1 --directory output/base.cafe
```

For the browser smoke test (run `npm run build` first), use a Python virtual
environment with Playwright and Chromium installed. Set CHROMIUM_PATH if using
a separate compatible binary.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/smoke.py
```

The studio offers four hand-authored commissions, workday progression with
explicit day/week controls and pauses, a single-settlement cash ledger, sandboxed starter
review, immutable artifact versions, and independent static ZIP exports. The
smoke test covers mobile and desktop layouts, export, and reload. Run `python3 tests/campaign.py` to play the opening jobs, construct an office, ship a social app and solve a puzzle with a mocked local gateway. No real credits are used.

## Separate command-line generation pilot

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
