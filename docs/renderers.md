# Renderers, read-only scenes and themes

`apps/game/src/renderers/` separates presentation from simulation:

- **Read-only Scene** (`scene.ts`): `projectScene(state, catalog?, staff?)` returns
  a deeply frozen projection with property tier/room, anchors (`window`, `plant`,
  `desk`, `monitor`, `seat`), visible people, activity/activity label, ambient
  time derived from the day number, cash cents, day and completed count. It
  copies staff records so renderers and later state changes cannot mutate the
  projection. No DOM, clock, fetch or save handles are involved.
- **Independent design tokens** (`themes.ts`): two palettes, `mint` (day) and
  `night`, each with colors, fonts, spacing and radii frozen as tokens. Themes
  only produce CSS custom properties (`--bg`, `--fg`, `--sky`, `--sun`,
  `--floor`, `--panel`, `--font-*`, `--space-*`, `--radius-*`). Game state and
  saves never hold a theme, so swapping themes cannot change a save checksum.
- **Canonical readout** (`readout.ts`): every renderer formats day/room, cash and
  staff through the same `readoutParts`, so palettes and fallbacks show the
  same cash, day and staff.
- **Renderer lifecycle** (`contracts.ts`): `mount(container)`, `render(scene)`,
  `dispose()`. Calling render before mount or mounting twice throws.
- **Room renderer** (`domRoom.ts`, `roomCss.ts`): builds and owns the CSS room,
  its injected stylesheet and seat nodes; `render` only reads the Scene; `dispose`
  removes everything it created. Styles read theme tokens, so the same room
  supports both palettes.
- **Text fallback** (`textFallback.ts`): semantic DOM lines showing the same
  canonical readout plus activity and ambient time, with no CSS art dependency.

`apps/game/src/lib/Studio.svelte` mounts the room renderer into its stage
section, renders from state changes through a separate effect, and applies the
derived theme CSS variables on `<main>`. Game actions stay in the pure core
command layer; themes and renderers never mutate state.

Proof: `tests/renderers.test.ts` (scene projection, theme tokens, two palettes
plus text fallback readout equality, lifecycle mount/render/dispose, checksum
stability) and `tests/smoke.py` (real Astro build at 375 px: room readout,
staff presence, theme toggle leaving the readout unchanged, unchanged scroll
width).
