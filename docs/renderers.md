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

The studio loads the procedural Three.js stage and falls back to the CSS room or text. The host projects the monitor control from the screen mesh and recomputes its position when the room changes size. The CSS fallback anchors the same button over the drawn screen. The first four deliveries add framed checks to the 3D wall. Cancelled projects do not count.

The monitor and pinboard share one sandboxed preview implementation. Before review the monitor uses the local starter for the chosen scope and reports real work points. Once a version is attached, the viewer waits for that exact saved version. Expanding the dialog uses the full viewport and retains iframe state.

The stage and popup show work progress and a short status message computed from the previous and next committed snapshots. Reloading a save restores progress without repeating a reward. The visual cues have no route back into the reducer.

Run the renderer, stage and popup tests with `npm test`. The browser smoke test exercises a narrow phone, desktop resizing, forced WebGL fallback, keyboard and pointer input, reduced motion, export and reload.
