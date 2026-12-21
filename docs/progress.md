# Initial evidence

The starter has twelve offline unit tests, TypeScript checks, an Astro production build and a Python Playwright smoke test covering all four independent ZIP exports. The smoke runs first-party fixtures at a 375 px viewport. The board was checked for stable unique IDs and ordered dependencies, browser storage, filtering and JSON/CSV output.

Remaining work includes real DeepSeek calls with approved credits, runtime isolation, job orchestration and resume, storage and migrations, fully extensible packs, UI review, versioned templates, economy, expansion and release qualification. No card is pre-closed.

Next card is HS-012. Use the fields below for each entry.

## HS-073 · Generate practical briefs from local catalogs — Done

- Files: `extensions/base/ideas.ts` (new local brief catalogs + seeded generator), `extensions/base/index.ts` (exports), `tests/briefs.test.ts` (8 tests).
- Generator: authored `BRIEF_AUDIENCES`/`BRIEF_NEEDS`/`BRIEF_DELIVERY_PACKS`/`BRIEF_CONSTRAINTS` for all three categories, `BRIEF_FIELDS`, `DEFAULT_BRIEF_COOLDOWN`; immutable `createBriefSession` + `drawBrief`/`rerollBrief` supporting locks (category, audience, need, constraints, delivery pack) and cooldowns; deterministic `generateBriefs`/`generateBrief` decks; `freeBrief` validates custom local briefs into usable choices; `briefToOffer` maps each brief to a `StudioOffer`/`Idea` keeping tests, required/optional features and work points reachable; seeded namespaced deal IDs (`base.<kind>-<seed>-<draw>-<hash>` or `base.custom-...`). No provider or network calls.
- Acceptance proof: all 8 brief tests pass — 100 seeds × 3 yield 300 unique valid choices accepted by `validateCatalog` and `generateEarlyOpportunities`, scoped within their days and varied across categories/needs/audiences; every chosen need pairs with its audience; locks survive rerolls; cooldown separates category/need/audience combinations and falls back deterministically when all are cooling; free-brief validation; generated choices plug into studio offers, pack registration and starters.
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 95/95 pass; `npm run build` exit 0; `tests/smoke.py` exit 0.
- Remaining limitation: generator is exported from the base pack and covered by tests, but the Studio Decisions/offer picker still shows the authored offer list; surfacing generated/locked brief decks in the UI belongs to later ideas/Decisions cards.
- Next eligible cards: HS-110 (contextual stage popups), HS-112 (ship→review→cash feedback), HS-075, HS-074.

## HS-109 · Animate the autonomous agent at the desk — Done

- Files: `apps/game/src/renderers/agentAnimation.ts` (new), `apps/game/src/renderers/stageAgent.ts` (new), `apps/game/src/renderers/stage.ts`, `tests/stage-agent.test.ts` (new, 11 tests).
- Agent: procedural toy founder/dev rig pinned by staff ID, readable as the dev-agent (DEV badge, headset, teal hoodie) and distinct from other staff; everything derives from the read-only Scene activity/agent state — working types at the desk with thought bubbles, waiting walks to the hold spot and shows a hold cue, relaxing rests in the break room (stretch/slump/sleep), station changes walk between desk/test bench/pinboard/phone/door/break room via stage-local anchors; delivery triggers a brief cheer that settles. Reduced motion renders a static pose/cue per state with no frame loop. No input or control moves the character; no external assets, clocks or randomness.
- Acceptance proof: 11 stage-agent tests pass (behavior timings/cues, every station spot and route, procedural read-only rig, each state animation, station-change walks, reduced-motion static poses, founder identity/staff distinctness, source guard against external assets/clocks/randomness/controls); existing renderers tests 5 pass.
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 95/95 pass; `npm run build` exit 0; `tests/smoke.py` exit 0 (`M1 browser journey, independent export and reload passed`).
- Remaining limitation: subagent verified with unit/source/stub tests; no pixel-level browser screenshot run was added for the staged agent (the smoke journey passes with the stage loading its lazy Three.js chunk).
- Next eligible cards: HS-110, HS-112, HS-113, HS-115.

## HS-111 · Add a production allocation decision to the simulation — Done

- Files: `packages/core/src/studio.ts` (`PRODUCTION_ALLOCATIONS`, `allocationProfile`/`allocationLabel`/`studioAllocationProfiles`, `allocationPreview`, `set_allocation` reducer action while `developing`, optional `allocation` on `accept_contract`, `STUDIO_SCHEMA_VERSION` 2), `packages/persistence/src/repositories.ts` (v1→v2 migration), `tests/allocation.test.ts` (6 tests), plus parent integration: `apps/game/src/renderers/{scene,readout,stage,domRoom,textFallback,roomCss}.ts`, `apps/game/src/lib/{drawer.ts,ManagementDrawer.svelte,Studio.svelte}`, `tests/{drawer,renderers,stage}.test.ts`.
- Sim: three deterministic integer-cent paces — Balanced (10 pts/day, 90% quality), Rush (20 pts/day, 80% quality, higher late penalty exposure), Craft (6 pts/day, 100% quality, quality bump); `allocationPreview` forecasts finish day, late days, deadline risk, blended quality, settlement and is frozen/read-only; `set_allocation` is rejected for unchanged allocation, unknown profile or non-developing project, and keeps replay identical. Schema v1 saves migrate with balanced/90% defaults; malformed states fail loudly; repository reload preserves the choice.
- Visible in stage/UI: frozen `Scene.allocation` validated view (id/label/description/workPointsPerDay/qualityPercent/deadlineRiskLabel); shared `readoutParts.allocation` line (e.g. `Rush · 20 pts/day · quality 80% · deadline risk none` or `No active allocation`); stage, CSS room and text fallback render `data-scene="allocation"` plus `data-allocation`/`data-deadline-risk`; Work-panel `work.allocation` lists all paces with quality, deadline risk, projected finish day/late days and settlement, exposing reducer actions only while developing; active job estimates use the chosen pace (`Rush pace` label) and Studio maps `allocationPreview` into the stage's `sceneAllocation`.
- Acceptance proof: allocation profiles/preview trade-offs, reallocation work/quality determinism, action/state validation, settlement/ledger reconciliation, v1→v2 migration and repository reload all pass; work-model allocation forecasts/actions, drawer wiring, and stage/CSS/text allocation readout pass in the 95-test suite.
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 95/95 pass; `npm run build` exit 0; `tests/smoke.py` exit 0.
- Remaining limitation: stage readout shows the current allocation; interactive reallocation lives in the Work drawer panel (no direct stage click control, consistent with drawer-first UI).
- Next eligible cards: HS-110, HS-112, HS-113, HS-115.

## HS-114 · Build the management drawer shell (Board, Decisions, Work, Settings) — Done

- Files: `apps/game/src/lib/settings.ts` (new persisted display settings), `apps/game/src/lib/drawer.ts` (new pure view models), `apps/game/src/lib/ManagementDrawer.svelte` (new accessible modal drawer), `apps/game/src/lib/Studio.svelte` (trigger/drawer wiring over the stage), `tests/drawer.test.ts` (9 tests, extended for allocation controls).
- Drawer: opens over the stage from the persistent management submenu and returns focus to the trigger on close; `role="dialog"`/`aria-modal`/`aria-labelledby`, Escape closes, Tab trap, roving arrow/Home/End tablist with `tabpanel` panels; exactly four panels — Board (real pipeline stages/offers/projects), Decisions (reducer-routed queue with two-step cancel arm), Work (summary, active job progress/deadline pace, production allocation forecasts + `set_allocation` actions, jobs, cash ledger), Settings (theme, reduced motion, mute persisted locally; pack list, model status, export). No raw JSON dumps; no `advance_day`/`advance_week` in the drawer — panels read state and route actions only through `onaction`. Stage remains default screen.
- Acceptance proof: 9 drawer tests — four panels/keyboard cycling, settings normalize/persist across reload, board pipeline, work job progress/pace/ledger, decision queue reducer-only actions and non-mutation, pack/model status without raw dumps, allocation forecasts/actions, source parity (drawer wiring + Studio stage/drawer/settings controls + M1 labels/selectors intact).
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 95/95 pass; `npm run build` exit 0; `tests/smoke.py` exit 0.
- Remaining limitation: drawer unit/source coverage is strong, but the browser smoke journey does not open the drawer panels; Inbox and Voice panels intentionally absent (later cards).
- Next eligible cards: HS-110, HS-112, HS-113, HS-115.

## HS-108 · Build the tycoon stage renderer with Three.js — Done

- Files: `apps/game/src/renderers/stage.ts` (new), `apps/game/src/renderers/scene.ts` (extended read-only hints), `apps/game/src/renderers/index.ts`, `apps/game/src/lib/Studio.svelte` (default stage renderer), `package.json` + `package-lock.json` (`three@0.188.0`, dev `@types/three@0.187.0`), `tests/stage.test.ts` (new), `tests/smoke.py`, `docs/board.json` + synced board HTML.
- Stage: procedural-primitive bedroom studio built entirely in code (`window`/sky/clouds/sun, `door`, `desk`, `monitor`, `chair`, `bed`, `rug`, `lamp`, `plant`, `cashJar`); orthographic diorama camera; warm hemisphere + key/fill directional + lamp point light; drifting cloud loop and day/night tint driven by `dayMood`; `mount`/`render`/`dispose` contract. Missing Three.js or WebGL falls back to the CSS room, then the text renderer; WebGL context loss swaps live to the CSS room; lazy dynamic `import("three")` lets the CSS room paint first and upgrades to the stage. Reduced motion is honoured from `prefers-reduced-motion` or an explicit option by skipping the animation loop; dispose cancels pending frames and releases canvas, style, geometries, materials and WebGL state.
- Scene projection: now deeply frozen with `props` (`window`, `door`, `desk`, `monitor`, `chair`, `bed`, `rug`, `lamp`, `plant`, `cashJar`), `agents` (visible staff with derived `working`/`waiting`/`relaxing` state and `desk`/`hold`/`breakroom` station), `latestDelivery` (`projectId`, `title`, `client` or null), and `dayMood` (same deterministic day ambient). Existing readout and state/save semantics unchanged.
- Acceptance proof (7 new stage tests, 60 total pass): scene hints frozen and derived through choosing/working/ready/delivered/night transitions; procedural stage has ≥20 meshes with no texture maps, no external asset loaders/URLs/fetch in source, and no network/asset DOM elements; game-state sha-256 unchanged across mount/render/fallback/dispose; stage, CSS room and text readouts match; morning vs night tint differs; clouds drift only when motion is allowed; missing Three.js, WebGL failure and WebGL context loss fall back without state loss; lazy load upgrades CSS room to stage; reduced-motion preference schedules zero frames.
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 60/60 pass; `npm run build` exit 0; `tests/smoke.py` exit 0 — full M1 browser journey passed on the built app (local `three.module` chunk loaded, shared scene readout matched `Day 1 · Bedroom` / `1 on floor · Avery Chen`, export/reload/desktop/phone checks clean); `npm run sync:board` synced 117 cards.
- Remaining limitation: visible autonomous founder animation (HS-109), stage-first popups (HS-110), clickable monitor product viewer (HS-116) and A/B alternative picking (HS-117) remain open; the stage currently renders the procedural room and shared readout, with agent/delivery hints projected for those cards. The lazy Three.js chunk triggers Vite's >500 kB chunk-size warning; no runtime failure.
- Next eligible cards: HS-109 or HS-110 (both depend only on completed work).

## Direction change — tycoon stage (2026-12-21, docs/board only)

- Trigger: owner rejected the earlier whimsy pitch (player-controlled avatar, click-to-walk, Snap & Ship mini-game) as a genre misread and ordered tycoon-genre research before any implementation.
- Decision: Q1 option A (rewrite the direction doc to the tycoon shape); Q2 option A (commit the docs and add the slice cards). Owner clarifications folded in: inspiration from a mockup of agents as employees in 3D buildings in a city with zoomable city/building/station views and a management submenu (board, decisions, inbox, voice, work, settings) — inspiration only, not copied; Game Dev Tycoon as an economy/management inspiration, not manual building/placing; employees are agent-persons and clients are AI personas (the bread and butter); the distinction is real playable/viewable/exportable results from the agents' work; 3D is core and its visuals are the gamified picture of what the AI is making.
- Files: `docs/tycoon-genre-research.md` (new; 20 sources), `docs/whimsy-direction.md` (rewritten), `docs/HardlyDeveloping-Handoff-v2.md` §7 direction-update note, `docs/board.json` + `docs/HardlyDeveloping-Board-v2.html` (cards added and synced), `apps/game/astro.config.mjs` (Vite dev `fs.allow` pointed at repo root), `docs/progress.md`.
- New phase cards (all Backlog, M1, P0): HS-108 tycoon stage renderer (Three.js toy room), HS-109 autonomous agent states/stations (working at desk, waiting/on hold at desk, relaxing in break room, moving station to station), HS-110 contextual in-world popups over the stage, HS-111 production allocation decision in the pure sim, HS-112 ship→review→cash feedback + synthesized sound, HS-113 visible room growth prop that persists, HS-114 management drawer shell (Board/Decisions/Work/Settings), HS-115 renderer-equivalence QA, HS-116 clickable in-world monitor product viewer (resizable/fullscreen real preview, sample visuals along the way), HS-117 distinct A/B alternatives the player picks between. Existing open cards HS-073/074/075 remain; HS-089's optional-3D framing is superseded by HS-108.
- Commands/outcomes: `npm run sync:board` synced 117 cards into the HTML board; `npm run format:check` passes; `npm run check` (tsc --noEmit) exits 0.
- No game code, simulation or saves changed in this step. Last green code baseline remains `a6b0129` (53 Node tests, build, demo, smoke). This direction approval was docs/board only; implementation awaits the owner picking the next card and approving the 3D slice scope.
- Next eligible cards: pending owner direction — existing M1 open cards (HS-073, HS-010, HS-075, HS-074) or the new stage cards starting at HS-108.

## M1 vertical slice (HS-008–018) — playable and exportable

- Files: `packages/core/src/studio.ts`; `packages/artifacts/src/{manifest,sha256,starter,export,preview,index}.ts`; `packages/persistence/src/{db,repositories}.ts` (Dexie v2 `studioSaves` + `StudioRepository`); `extensions/base/offers.ts`; rewritten `apps/game/src/lib/Studio.svelte`; new `tests/artifacts.test.ts`, `tests/studio.test.ts`; rewritten `tests/smoke.py`; updated `docs/persistence.md`, board statuses/synced HTML.
- Loop: new save → choose authored offer (optional scope allowed) → 20% deposit ledger → explicit day/week ticks with founder 10 work-point/day cap and weekly −$75 rent → review state → first-party original starter files validated with allowlisted paths, SHA-256 digest and manifest → immutable artifact/version commit atomically linked to the project with required checks → sandboxed `srcdoc` preview (`allow-scripts allow-forms`, no same-origin/popups/top navigation; CSP blocks network/form/object/base) → approve exact candidate version → deliver once and settle balance once → portable ZIP (source files, README, manifest, provenance, no runtime/secrets) → independent static server works → reload restores the latest studio save/version/cash; desktop and phone layouts keep work and results alongside/stacked without horizontal overflow.
- Acceptance proof: 53 Node tests pass, including 9 new M1 tests for manifest allowlist/traversal/limits and hashes, original site/app/game starters and optional scope, sandbox CSP/`$` escaping, portable ZIP contents/digest/tamper/secret rejection, contract deposit and duplicate active-job blocking, day/week boundaries/pause/speed/reload, approval/delivery pinning and single settlement, cancellation refund/replay determinism, and IndexedDB action/artifact rollback/latest-save reload. `tests/smoke.py` passes the full browser journey (cash `$2,500 → $2,670 → $3,350`, 3 passing review checks, exact dynamic version ID through approve/deliver/export/reload, sandbox cannot read parent DOM or fetch external URL, exported ZIP served on its own origin filters drinks and shows hours, two-column desktop/one-column 375 px layout, no page errors).
- Commands/outcomes: `npm run format:check`, `npm run check`, `npm test` 53/53, `npm run build`, `npm run demo`, `python tests/smoke.py` (Playwright Chromium 1248) all exit 0; `npm run sync:board` synced 107 cards.
- Remaining limitations: offers are authored/static from the base catalog plus weekend pack; seeded/lockable brief generation and saved/remixed/compared ideas remain HS-073/074. Pack is data inserted from the local repo, not an independently registered recipe/template with recovery UI (HS-075 remains open). No AI/DeepSeek or build-job/awaiting-build/deadline-grace states were added; the legacy `GameRepository`/demo remain alongside the studio flow. The smoke test is local only; hosted CI is still unrun.
- Next eligible cards: HS-073, HS-074, HS-075, then the next open board milestone cards.

## HS-007 · Author initial categories and original starter briefs — Done

- Files: `extensions/base/catalog.ts`, `extensions/base/index.ts` (base pack now derives `ideas` from the catalog), `tests/catalog.test.ts`, `docs/content-catalog.md`.
- Authored content: three distinct original categories — service site (`service-site`/`site`, base 11 points: hours 2, prices 3, filter 4, optional contact 3), local utility app (`utility-app`/`app`, base 14: add/complete/remove/reload 4 each, optional clear 5), playable mini-game (`mini-game`/`game`, base 16: input 3, score 3, finish 4, restart 4, optional timer 6). Each feature carries an integer work-point cost, an original observable requirement and a stable test ID; each category lists base requirements and local-only constraints. Three original starter briefs (`base.cafe` Early Bird, `base.tasks` Shift Notes, `base.arcade` Beacon Tap) keep the existing titles, clients, audiences, goals, tests, days and fees. All names/text are original; validator rejects external URLs and image asset references, and constraints state no external logos or copied assets.
- Validation/generation: `validateCatalog` enforces exactly three distinct kinds (site/app/game), unique category/feature/brief/test IDs, positive integer costs, non-empty text, required feature references, at most one optional feature per early brief, promised tests matching required feature tests, a brief per category and no URL/image asset text. `briefScope` computes work points, founder days at 10 points/day and promised tests; `generateEarlyOpportunities` emits one reachable opportunity per category (work points ≤ days × 10) and throws if a category has none.
- Acceptance proof (5 new tests, 44 total pass): three distinct categories validate with positive feature costs/requirements; starter brief scopes cost 20/30/30 points and fit 2/3/3 founder days while optional features total 3/5/6 points and 3/4/4 days; `generateEarlyOpportunities` deterministically yields three distinct reachable opportunities (Early Bird, Shift Notes, Beacon Tap) and rejects an under-capacity brief; base pack ideas derive from the briefs unchanged and register with the weekend pack; malformed inputs (duplicate kind/feature/test/brief IDs, non-integer/zero/negative costs, blank requirements, mismatched tests, unknown category/required/optional feature, two optional features, missing category/brief, zero fee, external URL/SVG references) are rejected with `CatalogError` paths.
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 44/44 pass; `npm run build` exit 0; `npm run demo` exit 0; `tests/smoke.py` exit 0 (`Browser + four exports passed`).
- Remaining limitation: static authored catalog only; seeded combinatorial idea generation, lockable fields/cooldowns/custom briefs (HS-073), contract offers/brief builder (HS-010) and actual service/app/game starter implementations (HS-013/HS-026/HS-027) remain open. Feature points are authored content; the full work formula with polish, QA and module credits lands with later simulation cards.
- Next card: HS-012.

## HS-006 · Create local game and global portfolio repositories — Done

- Files: `packages/persistence/src/{db,repositories,index}.ts`, `tests/persistence.test.ts`, `docs/persistence.md`, `docs/THIRD_PARTY_NOTICES.md`, `package.json`/`package-lock.json` (added `dexie@4.4.7`, dev `fake-indexeddb@6.2.9`).
- Dexie schema v1 tables: `saves` (validated SaveRecord plus revision, replay state and action log), `artifacts`, `versions`, `ledger` (unique `sourceKey`) and `jobs`, with indexes for parent/owner/state lookups. Repositories: `GameRepository` (`createSave`, atomic `applyAction`, `getSave`, `listSaves`, `deleteSave`), `PortfolioRepository` (`addArtifact`, atomic `commitVersion` requiring the artifact and updating `latestVersionId`, reads/lists), `LedgerRepository` (`appendLedgerEntry` with duplicate ID/sourceKey rejection, `listLedger`), `JobRepository` (`putJob`, `getJob`, `listJobs`).
- Contracts and safety: every write is parsed through the schema-v1 contract parsers (unknown fields, malformed IDs/clocks rejected with `ContractError` codes/paths); secret-like keys (`apiKey`, `secret`, `password`, tokens) are rejected anywhere in records including pack state; transaction writes use Dexie `rw` transactions so failures roll back. `applyAction` runs the core reducer inside the transaction, persisting state/revision/actions/rngState/clock together, and invalid actions throw without writing.
- Acceptance proof (4 new tests, 39 total pass): close/reopen IndexedDB retains saved actions, reproduced state, calendar clock and portfolio version/artifact pointer, then continues from the reloaded save; creating a second save and deleting the first retains artifacts/versions; forced transaction rollback leaves artifacts/versions empty, failed `commitVersion` for a missing artifact writes no version, and duplicate version commit is refused; unknown fields/API keys on every repository are rejected with nothing stored and no `sk-live-secret` in any table; duplicate ledger `sourceKey` rejected.
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 39/39 pass; `npm run build` exit 0. `tests/smoke.py` not rerun (no UI/export change).
- Remaining limitation: NodeNext typing needs Dexie's named `Dexie` export (default import is not constructable under this tsconfig). Quota/cross-tab writer locks and versioned backup/import remain for HS-032/HS-048; HTML/UI wiring of repositories comes with later UI cards.
- Next card: HS-007.

## HS-005 · Build deterministic action reducer and seeded RNG — Done

- Files: `packages/core/src/rng.ts`, `packages/core/src/game.ts`, `tests/reducer.test.ts`.
- Seeded RNG: `normalizeSeed`/`normalizeRngState` validate unsigned 32-bit values; `nextRng` is a deterministic LCG step with stable test vector (seed 42 → 1083814273); `newGame(seed)` stores both `seed` and `rngState`; `nextRandom(state)` returns a new state and normalized value without mutating the input. `ideas()` uses the same RNG step and seed validation.
- Reducer and actions: `newGame`/`initial`, pure `advanceDay(state)`, `reduce(state, action, catalog)` returning `{ok:true,state}` or `{ok:false,state,error:{code,message}}`, and throwing `step` wrapper kept for the UI/existing callers. Actions (`pick`, `day`, `deliver`) are strictly validated (shape, extra fields, non-empty IDs, version type/blank, catalog and state preconditions). Accepted actions consume one deterministic RNG step; rejected actions return the original state object, consume no RNG, and leave the snapshot identical. `replay(seed, actions, catalog)` and canonical stable-key `snapshot(state)` support deterministic byte comparisons.
- Acceptance proof (4 new tests, 35 total pass): `newGame` shape and seed/RNG validation; same seed/action sequence replayed twice yields byte-equivalent snapshot (`Buffer.from(snapshot(...))` equal) and exact expected JSON bytes, with different seed differing; invalid actions (unknown/duplicate/active/completed pick, early/wrong/blank/duplicate delivery, missing pack, malformed payloads and extra fields) leave state snapshots and RNG unchanged; `advanceDay` purity and parity with the `day` action.
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 35/35 pass; `npm run build` exit 0; `tests/smoke.py` exit 0 (`Browser + four exports passed`).
- Remaining limitation: actions only advance the RNG cursor; no gameplay event currently draws random effects (future briefs, demand and events will use the stored stream). Save/persistence wiring for `rngState` lands with HS-006; contracts already validate `rngState`.
- Next card: HS-006.

## HS-072 · Separate visual state, themes and renderer lifecycle — Done

- Files: `apps/game/src/renderers/{contracts,scene,readout,themes,roomCss,domRoom,textFallback,index}.ts`, `apps/game/src/lib/Studio.svelte`, `packages/core/src/game.ts` (removed unused Scene/Renderer stubs so presentation types live outside simulation), `tsconfig.json` (now type-checks `apps/game/src/**/*.ts`), `tests/renderers.test.ts`, `tests/smoke.py`, `docs/renderers.md`.
- Scene projection: deeply frozen read-only `Scene` with room/property tier, anchors, visible staff, activity/activity label, active project, ambient time derived deterministically from the day number, cash cents, day and completed count; copies staff inputs so later mutations cannot affect the scene.
- Tokens/themes: `mint` and `night` palettes as frozen independent design tokens (colors differ; fonts/spacing/radii shared), emitted as CSS custom properties; `applyTheme` sets variables on a host. No theme value exists in game state or saves.
- Lifecycle: `mount`, `render`, `dispose` contract; CSS room markup and stylesheet moved out of Studio into the room renderer (it injects/removes its own style and seat nodes); semantic text fallback renderer shares the same canonical `readoutParts` formatter for day/room, cash and staff.
- Acceptance proof (5 new renderer tests, 31 total pass): frozen scene projection and transitions; two palettes and text fallback show identical `Day 3 · Bedroom`, `$3,350`, `1 on floor · Avery Chen`; theme swap leaves game-state and save-fixture sha-256 checksums unchanged; renderer lifecycle mount/render/dispose and misuse errors verified with an in-test DOM stub.
- Browser proof: `npm run build` exit 0; `npm run demo` exit 0; `tests/smoke.py` exit 0 — 375×812 viewport checks room stats `$2,500` / `Day 1 · Bedroom` / `1 on floor · Avery Chen`, one `.hd-person`, clicking Night theme flips `data-theme="night"` with identical stats text and no horizontal overflow, then all four exports complete with `$6,450`.
- Remaining limitation: only the room renderer is wired in the UI; the text fallback exists as a tested renderer module (no user toggle yet). Room furniture colors remain fixed art; palette tokens drive sky/sun/floor/panel/surfaces/typography/spacing/radii. M0 complete.
- Next card: HS-005.

## HS-071 · Freeze v1 pack contracts — Done

- Files: `packages/contracts/src/packs.ts`, `packages/contracts/src/index.ts`, `extensions/registry.ts`, `tests/packs.test.ts`, `docs/packs.md`.
- Manifest contract: namespaced contribution IDs (`<pack>.<slug>`), API version 1, dependencies, `stateVersion`, typed contributions (`ideas`, `industries`, `tasks`, `art`, `personas`, `cities`, `buildings`, `research`, `tests`, `policies`, `panels`, `themes`), trusted hook names (`project-work`, `rent`, `hiring`, `demand`, `day-start`, `day-end`), priority and deterministic ordering (explicit dependencies, then priority, then pack ID ascending).
- Local trusted defaults: `extensions/registry.ts` mirrors `base` + `weekend` manifests and adds optional `starter-art` art mappings; `loadDefaultPacks()` loads in fixed order `base`, `weekend`, `starter-art`. Hook handlers must be trusted local functions; downloads stay data-only.
- Save compatibility: `checkActivePacks` verifies save pack IDs, exact versions and state schema versions with named errors; `checkPackState` rejects mismatches rather than silently loading.
- Tests (8 new, 26 total, all passing via Node 24 `node:test`): fixed order and namespaced contributions; dependency/priority ordering; hook registration via shared handlers map and wrapped local hooks; named errors for duplicate IDs, cycles (self and multi-pack), missing dependencies, incompatible API/version/state version, unknown contribution/hook, duplicate contribution, malformed IDs/semver; active-save validation; optional art removal preserves play and deterministic replay (base-only and base+weekend runs verified, identical catalog and cash).
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 26/26 pass.
- Remaining limitation: no trusted rule hook implementation is active in gameplay yet (contract only); pack digests/backup-before-migration and the pack manager UI are later cards.
- Next card: HS-072.

## HS-003 · Define versioned shared schemas, IDs and migrations — Done

- Files: `packages/contracts/src/{ids,validation,schemas,migrations,index}.ts`, `tests/contracts.test.ts`, `tests/fixtures/contracts/*.json` (13 fixtures), `docs/data-contracts.md`.
- Contracts cover save, company, staff, location, property, project, contract, ledger, build job, artifact, artifact version (allowlisted file map + manifest checks + sha-256 digest shape + provenance), and template; every record requires explicit `schemaVersion: 1` and rejects unknown fields with dotted paths and stable `ContractError` codes.
- IDs: prefixed entity IDs per kind, lowercase pack IDs, namespaced `<pack>.<slug>` content IDs; pack/template semver patterns.
- Predictable failures: malformed types/ranges/enums/unknown fields, duplicate ledger `sourceKey`, ledger zero-cents, module credit > 40% of gross work, required test not in promised actions, settled contract missing settlementKey, traversal file path, missing entry file, manifest byte mismatch, fork provenance without parent version.
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 18/18 pass (6 new contract tests + 12 baseline).
- Remaining limitation: save migration table has only the starter v0→v1 step; future field changes must append steps. Other record types have no legacy versions yet (explicitly rejected if missing/malformed).
- Next card: HS-071.

## HS-004 · Configure unit tests and CI browser smoke — Done

- Files: `.prettierrc.json`, `.prettierignore`, `.github/workflows/ci.yml`, `package.json` (`format`, `format:check`), `apps/game/src/lib/Studio.svelte` (formatted only).
- Gate: CI runs `npm ci`, `format:check`, `tsc --noEmit`, `npm test`, `npm run build`, `npm run demo`, `npm run plan:team`, Playwright install, then `python tests/smoke.py` with no API keys. AI paths are mocked deterministically in `tests/core.test.ts` (DeepSeek happy path, rate-limit, blank and truncated failure cases, staged feature, abort).
- Commands/outcomes: `npm run format:check` passes; `npm run check` exit 0; `npm test` 12/12 pass; browser smoke already passed in HS-001 (`Browser + four exports passed`).
- Implementation call: kept Node 24's native `node:test` instead of adding Vitest, and Prettier + `tsc` instead of ESLint, so the starter stays one lockfile with minimal toolchain. Can add them later if the suite needs Vitest-only features.
- Remaining limitation: hosted CI workflow has not run on GitHub (local repo has no remote yet); local reproduction of its steps is green.
- Next card: HS-003.

## HS-002 · Record architecture, scope and licensing decisions — Done

- Written ADRs: `docs/adr/0001-architecture.md` (browser/server split, pure domain, package boundaries, responsive layout contract for mobile + desktop with results alongside the working area, P0 exclusions), `docs/adr/0002-trust-boundary.md` (model approval, untrusted output, isolated preview, no artifact injection into the game document, job/version safety), `docs/adr/0003-provenance.md` (original starter, study-only references, utility and optional asset rules).
- Third-party ledger: `docs/THIRD_PARTY_NOTICES.md` lists every direct dependency with pinned version and licence and the study-only reference table (nothing copied). Project licence left as an explicit owner decision.
- Commands/outcomes: docs checked against package-lock direct dependencies (8 direct deps match their licences); no external game code or art present.
- Remaining limitation: project licence choice belongs to the owner; hosted CI still unrun.
- Next card: HS-004.

## HS-001 · Reproduce and lock the Astro starter — Done

- Project identity renamed HardlyStudio → HardlyDeveloping in package name/lockfile, app header/title, README, AGENTS, docs filenames and board heading. No HardlyStudio references remain outside node_modules.
- Environment: Bazzite 45 (Linux 7.3.6-ogc4.1.fc45.x86_64), Node v24.24.0 via nvm, npm 11.21.3, Python 3.15.2, Playwright Chromium 1248.
- Files: package.json, package-lock.json, apps/game/src/lib/Studio.svelte, apps/game/src/pages/index.astro, docs/HardlyDeveloping-*.{md,html}, docs/board.json, docs/progress.md, .github/workflows/ci.yml.
- Commands and outcomes:
  - `npm ci` — installed from the committed lockfile.
  - `npm run check` — exit 0 (tsc --noEmit).
  - `npm test` — 12/12 tests pass.
  - `npm run build` — exit 0, static build of 1 page into apps/game/dist.
  - `npm run demo` — exit 0, exported output/base.cafe, output/base.tasks, output/base.arcade.
  - `python3 tests/smoke.py` (CHROMIUM_PATH pointing at Chromium 1248) — "Browser + four exports passed" at 375×812: four independently delivered ZIPs extracted and served, cafe filter, task persistence across reload, theme toggle, final cash $6,450.
  - `npm run plan:team` — exit 0 (dry-run proposals only).
- CI: workflow runs install, check, test, build, demo and the Playwright smoke with no API keys. Hosted CI has not run yet (repository is local-only).
- Remaining limitation: the live DeepSeek path is not exercised (needs an approved key/spend); smoke needs Python Playwright with Chromium.
- Next card: HS-002.

## HS-XXX · change
- Acceptance evidence and files
- Commands and outcomes
- Remaining limitation or blocker
- Next eligible task

## v2.1 · team planning starter

Added HS-101–107 with three MVP, three next-release and one long-term task. The dry-run planner and four additional tests cover default single-writer behavior, useful role guidance, disjoint matching assignments, invalid inputs, budget and capacity limits. No team dispatch or live provider calls have been implemented here. Existing prototype execution remains unchanged. See HS-101 and HS-102 for the integration boundary.
