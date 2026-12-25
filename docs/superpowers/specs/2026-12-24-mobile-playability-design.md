# HardlyDeveloping mobile playability — design

- Date: 2026-12-24
- Status: implemented and verified (Q6 A), 2026-12-24
- Size: project (phone layout across studio, sheets, city and dialogs)
- Ticket: new card after HS-135 (proposal: HS-136)
- Choice: Approach A, phone-comfort layout pass (Q5)

## Intent and why

Port Juniper can be played on a phone today, but only because the desktop
game shell is squeezed into a narrow viewport: a fixed `100dvh` stage plus a
capped, internally scrolling desk card, small labels and mostly 32–42 px
buttons, 36 px inputs that trigger iOS zoom, a chatter sheet that can sit
behind the keyboard, and city/journal/lab surfaces with little handset
layout. The goal is to make the **whole game loop comfortable on a handset**,
not just technically overflow-free.

The desktop presentation is already approved and must not change. This is a
targeted phone layout pass that keeps the same shell, state, actions and
components while giving phones a scrollable, thumb-friendly composition and
full-height sheets.

## Goals and anti-goals

Goals:

- Play the complete tycoon loop comfortably at 360×800 and 390×844: start,
  pace choice, build ticks, mid-build decision, review/deliver, reception,
  research, journal, city map, property purchase/upgrades, Wailer, chatter,
  management menu and save/export.
- Keep the game feel: the bedroom stage and city map remain primary and
  visible, not reduced to a settings form.
- Minimum 44×44 px touch targets for primary and recurring controls; 16 px
  input/select text on phones; readable body and labels; no horizontal page
  overflow.
- Phone sheets (desk popups, journal, research, portfolio, management,
  chatter, Wailer) open as full-height or high bottom sheets with sticky
  headers, contained scrolling, safe-area padding, Escape/close and focus
  return. The composer and primary actions stay above the keyboard.
- City on phones becomes a bottom-sheet inspector that does not collide with
  the footer; the map stays visible and the sheet scrolls naturally.
- Every existing gameplay action and label remains available (functional
  parity). Desktop layout at ≥761 px stays visually unchanged.

Anti-goals:

- No separate mobile-only game state, reduced feature set, or server changes.
- No dedicated bottom-tab mobile shell (Approach B) and no decorative-only
  restyle (Approach C).
- No new gameplay mechanics, content, economy, saves or provider calls.
- No pointer-only affordances, text truncation that hides required info, or
  removal of keyboard/focus/ARIA behavior.
- No broad desktop refactor; changes are scoped to phone media queries and
  the minimum markup/lifecycle needed for responsive sheets.

## Approaches considered

1. **Phone-comfort layout pass (chosen, Q5 A).** Keep one game shell; under
   the phone breakpoint reflow the studio into a scrollable composition with
   a compact stage, 44 px controls, sticky time/action access and full-height
   sheets; give city/menu/dialogs handset treatment. Moderate change, full
   parity, least regression risk.
2. **Dedicated mobile game shell (Q5 B).** A separate tabbed handset shell
   (Studio, City, Chatter, Wailer, Menu). Potentially cleaner at scale, but a
   large duplicate presentation and parity risk; deferred.
3. **Minimal fixes (Q5 C).** Only overflow, tiny-control and layering fixes.
   Fastest, but does not make long play sessions comfortable; rejected.

## Design

### 1. Breakpoint and invariants

- Phone layout applies at `max-width: 760px`, matching the current handset
  breakpoint. Existing ≤640 / ≤520 refinements remain for sheets.
- Desktop (`≥761px`) retains current layout, sizes and ordering. Any shared
  markup must be inert at desktop width.
- Use CSS custom properties for phone metrics: touch target `--tap: 44px`,
  page gutter `12px`, sheet radius/inset, and safe-area values; no horizontal
  scroll at 360 px (`scrollWidth <= innerWidth`).
- Inputs/selects/textareas on phone use `font-size: 16px` with at least 44 px
  height to prevent iOS focus zoom and missed taps. Body copy is at least
  13–14 px; uppercase micro-labels do not drop below 11 px.

### 2. Studio composition

- Phone `.wrap` stops trapping the game in a fixed `100dvh` grid with a
  min-height larger than small screens. It becomes a natural page column:
  compact header/HUD in flow, stage section, chatter strip, desk card, with
  document scrolling and bottom safe-area padding.
- Header: brand, compact cash/day HUD and the existing actions (Wailer,
  Journal, City/Back, Menu) fit without overlap or clipped text. Action
  buttons are at least 44 px high and wrap/condense in a predictable row;
  connected-provider text stays readable without colliding with HUD.
- Stage: the 3D stage stays visible at a stable phone height (around 240–280 px
  or ~34dvh) rather than consuming the remaining viewport. The existing phone
  anchors (phone/pinboard) and monitor/arcade/branch entry points stay
  reachable and readable; bubbles do not cover controls or overflow the stage.
- Time controls: Pause/speed/Next day/Advance week render as a thumb-friendly
  control strip with 44 px targets, always reachable while building. Keep the
  existing controls, labels and `aria-pressed` states; no desktop strip change.
- Desk card: removes its nested `max-height` scroll on phone. It grows with
  content and the page scrolls, so offers, pace choices, optional scope,
  build status, mid-build decision and review/deliver controls are readable
  without fighting a small inner scroll area. Primary actions (start, build,
  choose, deliver) are full-width, 48–52 px high, and remain easy to find;
  review actions may stick above the safe-area bottom while scrolling.
- Chatter: keep the collapsed `Studio chatter` bar visible under the stage.
  On phone, opening it is a contained bottom sheet (max ~78dvh) with sticky
  header/close, scrollable log and composer fixed at the sheet bottom so the
  input and Send stay above the keyboard. Focus moves to the close control
  on open, Escape closes and returns focus to the toggle, and `aria-controls`
  is present only while expanded. World log lines remain readable and plain
  text with the `local` tag unchanged.

### 3. Sheets and dialogs

- At phone widths, modal surfaces share one treatment: anchored to the
  bottom/full viewport, width `100%`, max-height within the visual viewport,
  internal vertical scrolling, sticky header with a 44 px close control, and
  bottom padding including `env(safe-area-inset-bottom)`.
- Apply to stage popups (offers, brief/optional scope, allocation, mid-build,
  work/review/deliver), the studio journal, research lab, portfolio archive,
  preview viewer where opened from the stage, management drawer, and Wailer.
- Preserve keyboard behavior: initial focus, focus containment, Escape close,
  focus return to the opener, live errors/status, and no focus lost behind
  sheets. Wailer keeps its exact tagline, footer and plain-text rendering.
- Management drawer's tabs remain reachable on a narrow screen (wrap or
  horizontally scroll within the sheet header) and its panel content/buttons
  use 44 px targets.
- Desaturated/reduced-motion modes still suppress animation; no phone change
  relies on motion.

### 4. City on phones

- City header is compact and safe-area aware; the Wailer toggle has a 44 px
  target and the existing accessible name behavior.
- With no property selected, the bottom `Next week` action is a full-width
  (or clearly bounded) 48 px button above the safe-area with no overlap.
- Selecting a property opens its inspector as a bottom sheet from the bottom
  edge, max-height around 62–68dvh, scrollable inside, close button 44 px,
  inputs 16 px, and its primary action at the end/sticky above the safe area.
  It must not be covered by the footer; the map remains visible above it.
  Closing returns to the city map and clears selection as today.
- The Wailer building pin/label remains clickable and inside the viewport at
  360 px; cross-view open and focus return still work. No property inspector
  appears for Wailer.

### 5. Data, behavior and compatibility

- No `StudioState`/save schema, reducers, economy, dialogue pipeline,
  gateway, city renderer geometry or provider behavior changes.
- No new dependencies; use existing Svelte components and CSS.
- Existing selectors/test IDs (`cash`, `play-project`, `world-chat`,
  `wailer-toggle`, `wailer-toggle-city`, `stage-popup`, etc.) remain intact
  so journeys still prove the real loop.
- Storage/offline behavior stays as-is; offline `playServer("")` still plays
  with local dialogue lines and seeded Wailer posts.

## Testing and acceptance

- Add one Playwright journey `tests/mobile.py` that plays the real built app
  at 360×800 and 390×844 with the existing mock provider (no real spend):
  new save → accept an authored commission with pace → advance/build ticks →
  mid-build decision → review/deliver → reception/journal → research lab →
  chatter open/send/close → Wailer open/close → city map → property
  purchase/select/close → management menu panel → save/export where available.
  Assert no horizontal overflow, no page errors, no secret leakage, key
  controls within the viewport when interacted with, 44 px target height on
  primary/recurring phone controls, 16 px input font, bottom sheets staying
  within the viewport with internal scroll, footer not overlapping the city
  inspector, and focus return/Escape on sheets.
- Keep desktop browser journeys untouched and verify at least one desktop
  journey to guard parity. Targeted unit coverage where logic changes
  (none expected).
- Verification per project rules: `npm test`, `npm run check`, `npm run build`,
  `npm run format:check` once on the final tree, plus the new mobile journey
  and one existing desktop journey. No unrelated browser sweeps.
- Record results and limitations in `docs/progress.md`; add HS-136 to
  `docs/board.json` and sync the board HTML.

## Limits

- Comfort is verified in Chromium only, at 360×800 and 390×844 (plus
  offline 360×800); Safari/iOS keyboard behavior, notch safe areas and
  low-end GPUs need real-device confirmation and are not claimed by this pass.
- The city map remains drag/click based with existing camera controls; no new
  pinch-zoom gesture is introduced.
- Desktop remains the reference layout; narrow landscape phones over 760 px
  wide keep the desktop presentation.
