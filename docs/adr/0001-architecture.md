# ADR 0001 · Architecture, package boundaries and UI shape

- Status: Accepted
- Date: 2026-12-20
- Scope: P0/MVP foundation for HardlyDeveloping

## Context

HardlyDeveloping is a browser/server-based web game: the studio runs in the
browser and a small local Node gateway handles approved model calls. The game
must stay playable, exportable and scoreable with no model key. It must work
from phone width through desktop, and the results of work (live artifact,
evidence, cash and settlement) should sit alongside the working area rather
than behind navigation detours.

## Decision

1. **Client shell.** Astro static output with one Svelte interactive root
   (`apps/game`, Astro 7, Svelte 5). Astro builds the game shell once; exported
   user products never depend on Astro, Svelte or the game.
2. **Server.** A locally bound Node 24 gateway (`apps/gateway`, Hono from
   HS-019) owns the DeepSeek key, request validation, budgets and idempotency.
   The browser never receives the key and never calls the provider directly.
   The gateway is optional for play; local recipes and free checks work without
   it.
3. **Pure domain.** `packages/core` owns simulation, deterministic seeded RNG,
   integer cents, work points, scoring and starter/artifact helpers. It imports
   no DOM, clock, storage, network or fetch. Browser services live in their own
   modules and call the domain through commands.
4. **Interfaces are layered.** `packages/contracts` owns versioned runtime
   schemas and IDs; `packages/artifacts` owns profiles, versions, files,
   templates and ZIP; `packages/persistence` owns IndexedDB repositories and
   backups; `packages/qa` owns trusted recipes and evidence. During the starter
   phase `rating.ts` and `artifacts.ts` remain in `packages/core/src` and move
   behind compatibility exports in HS-076/HS-081.
5. **Extensions stay narrow.** Data packs (content and art mappings), trusted
   rule plugins (policies, events, commands) and renderers/skins (read-only
   projection) are separate extension points with their own manifests and
   versions. Downloaded packs are data only. Gameplay state never depends on a
   specific renderer.
6. **Responsive layout contract.** Every screen is usable at 360 px and on
   desktop. Desktop keeps the room/working surface central with the decision
   panel alongside it; the build review puts the live artifact and its
   evidence/results side by side. Mobile uses four bottom tabs (Studio, Work,
   Market, Portfolio), sheets for decisions and a visible settings action. No
   hover-only actions. Results (preview, checks, cash, settlement) stay visible
   next to the action that produced them.
7. **No-build user products.** Products are portable HTML/CSS/JS (or a
   documented local utility/game template) with no install step, no CDN and no
   game runtime. Profile upgrades (Astro source, Three.js, backend) stay
   optional and isolated.

## Current starter mapping

| Path | Role today | Planned home |
| --- | --- | --- |
| `apps/game/src/lib/Studio.svelte` | Working demo shell, four briefs, ZIP download | HUD and project screens in HS-017 |
| `apps/game/src/renderers/` | Added by HS-072 | Renderer lifecycle and skins |
| `packages/core/src/game.ts` | Deterministic state transitions, packs, ideas | core simulation |
| `packages/core/src/artifacts.ts` | Starter recipes, validation, ZIP | `packages/artifacts` |
| `packages/core/src/rating.ts` | Free score, review bounds, packet | `packages/qa` |
| `packages/core/src/orchestration.ts` | Pure team planning dry run | core orchestration |
| `apps/gateway/src/*` | DeepSeek adapters (CLI use only) | Hono gateway routes |
| `extensions/base`, `extensions/weekend-market` | First-party content packs | versioned pack loader |

## P0 exclusions and non-goals

- No live provider call in automated tests, no key in browser/save/export.
- No real money in the in-game ledger; simulated cents only.
- No shared appointment slots, live accounts or paid commerce in the
  local-only profile; local demonstrations are labelled as such.
- No full-stack sandbox execution, heavy framework adapters, 3D diorama,
  cloud sync, Git hosting or public sharing in MVP (later optional cards).
- No background AI economy or autonomous agents; one active coding request and
  explicit approval for any paid work.
- No third-party art bundled in the starter.

## Trade-offs

- Plain DOM/CSS products are less expressive than framework output but ship
  immediately, stay hostable anywhere and keep validation small.
- Keeping starter helpers in `packages/core/src` until HS-076/HS-081 avoids a
  churn-heavy move before the public interfaces stabilize.
- A static shell plus an optional local gateway means hosting the game is just
  static hosting until AI is enabled.

## Open owner decision

The repository license has not been chosen. Code and art are original; no
external game code or art was copied. Choosing a project license is an owner
decision and does not block development.
