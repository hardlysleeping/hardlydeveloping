# HardlyDeveloping Mobile Playability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the complete Port Juniper tycoon loop comfortable and playable on handsets at 360×800 and 390×844, without changing the approved desktop layout at ≥761 px or any game state, save schema, economy or provider behavior.

**Architecture:** A phone-only CSS layout pass (`.playing .wrap`, stage, controls, desk card, sheets, city inspector, management drawer) plus the minimal Svelte lifecycle needed for phone sheets: focus on open, Escape close, focus return and `aria-controls` only while expanded. One existing game shell and the same components, actions, labels and test IDs; all changes are under `max-width: 760px` (or existing ≤640/≤520 sheet refinements). A single new Playwright journey `tests/mobile.py` proves the real loop at 360×800 and 390×844, offline fallback and desktop parity via the existing `tests/dialogue.py`.

**Tech Stack:** Astro/Svelte 5, TypeScript, CSS custom properties/media queries, Three/Canvas renderer, Playwright Python with the mock provider server from `apps/gateway/src/play.ts`.

**Spec:** `docs/superpowers/specs/2026-12-24-mobile-playability-design.md`

## Global Constraints

- Desktop ≥761 px must stay visually and behaviorally unchanged; shared markup changes must be inert at desktop width.
- No `StudioState`, save schema, reducer, economy, dialogue pipeline, gateway, city geometry or provider changes; no new dependencies.
- Existing test IDs/selectors/accessible names stay intact: `cash`, `play-project`, `world-chat`, `wailer-toggle`, `wailer-toggle-city`, `stage-popup`, `stage-phone`, `stage-pinboard`, `chat-input`, `chat-send`, `chat-target`, `project`, `preview`, etc.
- Phone touch targets ≥44 px for primary/recurring controls; 16 px inputs/selects/textareas; body ≥13–14 px; micro-labels ≥11 px; no horizontal overflow at 360 px (`scrollWidth <= innerWidth`).
- Sheets stay inside the viewport (`x ≥ -1`, `x + width ≤ viewport + 1`, height ≤ viewport), scroll internally, have sticky 44 px close and safe-area bottom padding.
- Tests mock providers and never spend real provider budget; offline path makes no `/api/dialogue` request and no `mock-private-key` appears in the page.
- Minimum proof: targeted check per task where useful, one full `npm test` + `npm run check` + `npm run build` + `npm run format:check` on the final tree, `tests/mobile.py` and one desktop journey (`tests/dialogue.py`). No browser sweeps.
- Node 24: `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH"`; Playwright `/tmp/hd-pw/bin/python`; Chromium `$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome` via `CHROMIUM_PATH`.
- Update `docs/progress.md` and `docs/board.json` per accepted change and run `npm run sync:board`.

## Review Focus

- Overflow or layering regressions at 360 px: fixed `100dvh` shell, capped `desk-card`, slow controls, sticky review actions and fixed sheets must not create horizontal scroll, cover the composer, or hide the city footer under the inspector. Pinned in Tasks 1–5 and `tests/mobile.py`.
- Sheet lifecycles: chatter opens/closes with Escape/focus return, `aria-controls` only while expanded, Wailer still contains focus and makes `.wrap` inert, close buttons are 44 px, desktop dialog behavior unchanged. Pinned in Tasks 3–4 and `tests/dialogue.py`.
- Functional parity: every existing action/label (Pause/speed/Next day/Advance week, pace/allocation, build, review/deliver, reception, research, journal, portfolio, city buy/upgrade, Wailer, management tabs, save) remains reachable on phone with 16 px inputs and 44 px targets. Pinned in Task 6 journey.

---

### Task 1: Shared phone metrics and scrollable studio shell

**Files:**
- Modify: `apps/game/src/lib/Studio.svelte` (CSS blocks under `.playing` and `@media (max-width: 760px)`; minimal markup only if needed for sticky action wrapper class; keep desktop inert)

**Steps:**

- [ ] **Step 1: Add phone metrics and reflow `.playing .wrap` on phones** under the existing `@media (max-width: 760px)` media block in `Studio.svelte`: define `--tap: 44px; --phone-gutter: 12px; --sheet-radius: 16px; --safe-bottom: env(safe-area-inset-bottom, 0px)` on `.playing`/`.mapview`; override `.playing .wrap { height: auto; min-height: 100dvh; display: block; padding: 0 var(--phone-gutter) calc(16px + var(--safe-bottom)); }`; `.playing .layout { display: flex; flex-direction: column; gap: 12px; padding: 0; }` with `.desk-card { order: 0 }` so the stage stays above chatter/desk card; `.topbar { flex-wrap: wrap; padding: 10px 0 6px; }`.
- [ ] **Step 2: Compact header/HUD** on phones: header actions wrap into a predictable row; `.top-actions button, .top-actions button.ghost` get `min-height: var(--tap)`, `padding: 8px 12px`, `font-size: 13px`; keep brand/connected readable; HUD becomes a compact in-flow row (not overlapping header) with readable 13 px labels.
- [ ] **Step 3: Stage and controls** at 240–280 px height (`height: clamp(230px, 40dvh, 280px)` on `.scene` renderer), keep existing phone anchors (`stage-phone`, `stage-pinboard`) reachable and readable with 44 px targets, keep bubbles inside the stage (`max-width`, `overflow-wrap: anywhere`). Make `.stage-time` a 44 px control strip (`.chip`, buttons, `button` min-height 44 px, readable 13 px text) and keep its existing labels/`aria-pressed`; ensure `Advance week`/`Advance day` remain present.
- [ ] **Step 4: Desk card and inputs** on phones: remove nested `max-height`/`overflow` on `.desk-card` and its inner scroll panels (`max-height: none; overflow: visible`); primary actions (`.go`, start/build/choose/deliver) `min-height: 48px`, full width where appropriate; review `.go` may stick above safe-area bottom (`position: sticky; bottom: calc(8px + var(--safe-bottom))`) while not covering content; all `input, select, textarea` on phones `font-size: 16px; min-height: 44px`; body copy ≥13 px, uppercase micro-labels ≥11 px. Only change phone media selectors so desktop stays identical.
- [ ] **Step 5: Smoke check** with existing phone assertions before moving on: run a short ad-hoc Playwright check at 360×800 that `document.documentElement.scrollWidth <= innerWidth`, stage height between 220 and 300 px, and primary `.go` computed height ≥48 px. Report result; do not sweep other journeys.

---

### Task 2: Phone bottom sheets for studio dialogs, journal, lab, archive and viewer

**Files:**
- Modify: `apps/game/src/lib/Studio.svelte` (CSS for `.popup-layer`, `.stage-popup`, `dialog.viewer`, `.journal`, `.lab`, `.archive`, and open/close focus handling only if missing)

**Steps:**

- [ ] **Step 1: Shared phone sheet treatment** for `.stage-popup`, `dialog.journal`, `dialog.lab`, `dialog.archive`, `dialog.viewer` under `@media (max-width: 760px)`: anchored to bottom/full viewport, `width: 100%`, `left/right: 0`, `bottom: 0`, `max-height: min(92dvh, calc(100dvh - 8px))` (viewer may stay full screen with expanded toggle intact), internal `overflow-y: auto`, `border-radius: var(--sheet-radius) var(--sheet-radius) 0 0`, `padding: 14px 12px calc(16px + var(--safe-bottom))`.
- [ ] **Step 2: Sticky headers and close controls** inside phone sheets: `.popup-head` sticky top with background `var(--bg)`, 44 px min-height `.chip` close buttons; existing labels ("Close", "Fullscreen", etc.) unchanged; dialog `.popup-head`/headers get sticky treatment; ensure `.stage-popup:has(.popup-live)` scroll padding still works.
- [ ] **Step 3: Touch sizing** inside sheets on phones: buttons ≥44 px (chips/ghost/primary), inputs/selects `font-size: 16px; min-height: 44px`, readable 13–14 px copy, ≥11 px micro-labels, no horizontal scroll (`scrollWidth <= clientWidth` for lab/journal/archive).
- [ ] **Step 4: Verify existing sheet keyboard behavior** remains intact: stage popup Escape returns focus to `stage-phone`/`stage-pinboard` opener (already handled by existing popup lifecycle); native dialogs (`journal`/`lab`/`archive`/`viewer`) keep close/return focus; add minimal `onclose` focus return only where a dialog lacks it (journal/lab/archive opened by existing triggers). Do not alter desktop CSS.

---

### Task 3: Studio chatter dock phone sheet lifecycle

**Files:**
- Modify: `apps/game/src/lib/DialogueDock.svelte`
- Test: `tests/mobile.py` (created Task 6, assertions listed here)

**Steps:**

- [ ] **Step 1: Markup/lifecycle**: add `id="studio-chatter-toggle"` (or bind ref) and close button ref; put `aria-controls="studio-chatter-panel"` on `.dock-toggle` ONLY when `open` (Svelte `aria-controls={open ? "studio-chatter-panel" : undefined}`), keep `aria-expanded={open}`. On open, focus the close button (`tick()` after render); on Escape inside dock/panel or document while open, close and return focus to `.dock-toggle`; close button does the same. Keep desktop behavior otherwise unchanged (focus close only on phone or always acceptable if desktop tests don't object; prefer phone matchMedia ≤640 or focus close whenever sheet opens).
- [ ] **Step 2: Composer fixed at sheet bottom**: keep `.log` scrollable and `.composer` at bottom of the sheet; phone sheet `max-height: min(78dvh, calc(100dvh - 8px))`, `bottom: calc(8px + var(--safe-bottom))`, header/title sticky or top row with 44 px close control, `display: flex; flex-direction: column; overflow: hidden` with `.log { flex: 1; min-height: 0; overflow-y: auto }` and `.composer` not scrolling away; close button min-height 44 px; select/input min-height 44 px and `font-size: 16px`; Send min-height 44 px. Keep existing desktop `@media (min-width: 560px)` composer grid unchanged.
- [ ] **Step 3: Ensure panel sits above `.wrap` and is not covered**: phone `.dock.open .dock-panel { position: fixed; z-index: 60 }` already; verify inside `tests/mobile.py`.

---

### Task 4: City phone composition and property inspector bottom sheet

**Files:**
- Modify: `apps/game/src/lib/City.svelte`, `apps/game/src/lib/Port.svelte` (phone labels/pin hit area only)

**Steps:**

- [ ] **Step 1: City header and footer** on phones (`@media (max-width: 760px)`): Wailer toggle (`wailer-toggle-city`) and header buttons min-height 44 px; footer `Next week` full-width 48 px button above `env(safe-area-inset-bottom)` with clear space; with no property selected nothing overlaps it. Keep labels/accessible names (`Wailer feed`, `Open Wailer feed`, `Next week`, `Back to studio`).
- [ ] **Step 2: Property inspector as bottom sheet**: phone `aside[aria-label="Property details"]` becomes fixed bottom sheet (`left/right: 0; bottom: 0; max-height: 68dvh; width: 100%; border-radius: 16px 16px 0 0; overflow-y: auto; padding: 14px 12px calc(16px + var(--safe-bottom)); z-index above map/footer`) with sticky header/close button 44 px, 16 px inputs/selects, 44 px action buttons, primary action at end/sticky above safe area. It must not be covered by the footer; map stays visible above it. Closing clears selection as today. Desktop inspector styles untouched.
- [ ] **Step 3: Wailer pin/label at 360 px**: ensure `Wailer building — open feed` pin and its visible `Wailer` label stay inside viewport and clickable with at least a 44 px hit area on phones; no property inspector opens for Wailer; cross-view open/focus return still works (existing Wailer lifecycle).
- [ ] **Step 4: Desktop guard** — no changes outside `@media (max-width: 760px)` except phone-only label sizing; verify via `tests/dialogue.py` at the end.

---

### Task 5: Management drawer and Wailer phone sheets

**Files:**
- Modify: `apps/game/src/lib/ManagementDrawer.svelte`, `apps/game/src/lib/Wailer.svelte`

**Steps:**

- [ ] **Step 1: Management drawer phone sheet** across `max-width: 760px` (extend current ≤520 phone treatment or add ≤760 block, keeping desktop drawer `width: min(440px, 100%)` unchanged at ≥761): panel becomes bottom/full-height sheet within viewport (`max-height: min(92dvh, calc(100dvh - 8px))` or full height), sticky header with 44 px close, tabs wrap or scroll horizontally within the sheet header (all tabs reachable), internal vertical scroll, `padding-bottom: calc(16px + var(--safe-bottom))`, buttons/tabs/inputs 44 px, 16 px inputs, readable text. Existing focus trap/Escape/focus return stays.
- [ ] **Step 2: Wailer phone sheet** keeps existing full-screen/focus-trap/Escape/inert behavior at ≤640 and 760: sticky 44 px close, safe-area bottom padding in footer, readable tags/text, 44 px controls, exact tagline `What Port Juniper is wailing about.` and local footer text unchanged; verify width ≥ viewport at 360 and no overflow.
- [ ] **Step 3: Desktop guard** — desktop management drawer and Wailer unchanged.

---

### Task 6: Mobile Playwright journey (`tests/mobile.py`)

**Files:**
- Create: `tests/mobile.py`

**Steps:**

- [ ] **Step 1: Write the journey** modeled on `tests/dialogue.py`/`tests/quickplay.py` with the same mock provider server (no real spend), run at two viewports `(360, 800)` and `(390, 844)`:
  - New save via journal (`New save`, confirm `$2,500`); accept authored `Early Bird` commission with pace/allocation (`Rush`/`Balanced` or direct accept + allocation if phone popup path); click `Next day` ticks until review, complete mid-build decision/debug if it appears, `Check design A` then `Ship Early Bird`; assert reception/journal receipt, research lab, chatter dock open/send/close, Wailer open/Escape/focus return, city map (Wailer pin, property purchase/select/close, footer `Next week` not overlapped), management menu tabs/panel, save/export where available.
  - Assertions each viewport: `document.documentElement.scrollWidth <= innerWidth` after major transitions; key phone controls (`top-actions button`, time controls, `.go`, dock close, sheet close, city footer, Wailer close) computed height ≥44 (primary `.go` ≥48); inputs/selects computed `font-size` ≥16 px; open sheets bounding boxes fit viewport and scroll internally where required; chatter opens with focus on close, Escape closes and returns focus to toggle, `aria-controls` absent when collapsed; city inspector box bottom does not overlap footer and map region remains in viewport; stage height 220–300 px; no `pageerror`; no `mock-private-key` in page content.
  - Offline page (`offline_server = playServer("", …)`): local dialogue line + seeded Wailer posts, no `/api/dialogue` requests, same overflow checks at 360×800.
- [ ] **Step 2: Run** `PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH" CHROMIUM_PATH="$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome" /tmp/hd-pw/bin/python tests/mobile.py`, fix regressions in browser-visible layout rather than weakening assertions.

---

### Task 7: Docs, board, final verification and commit

**Files:**
- Modify: `docs/progress.md`, `docs/board.json`, `docs/superpowers/specs/2026-12-24-mobile-playability-design.md`

**Steps:**

- [ ] **Step 1: Flip design status** to approved (Q6 A) and implemented/verified after acceptance; record limitations (Chromium only, no real iOS keyboard/Safari/device proof; narrow landscape >760 uses desktop).
- [ ] **Step 2: Record evidence in `docs/progress.md`** and add HS-136 to `docs/board.json` with accepted change items (shell, sheets, dock, city, management/Wailer, journey), then run `npm run sync:board`.
- [ ] **Step 3: Final verification** once on final tree: `PATH=…24 npm test`, `npm run check`, `npm run build`, `npm run format:check`, `tests/mobile.py`, `tests/dialogue.py` (desktop + phone + offline parity). Fix any failures, rerun only affected command.
- [ ] **Step 4: Commit** source + tests + docs with a descriptive `feat:`/`fix:` message.

---

## Self-review notes

- Every task's changes are phone media queries or phone-only lifecycle; desktop selectors/markup remain inert. `tests/dialogue.py` guards Wailer, chatter, city pin and desktop parity.
- No logic changes expected; no unit test additions unless lifecycle code introduces pure helpers.
- Acceptance assertions in `tests/mobile.py` cover each spec section: studio shell, sheets, chatter, city, management, Wailer, engine/provider constraints, offline, focus/Escape, 44/16 px sizing, overflow.
