# Third-party notices and reference ledger

HardlyDeveloping's starter code, styles, CSS room art and product recipes are
original work. No third-party game code or art is bundled. This ledger records
every direct dependency and the study-only references from the handoff.

## Direct dependencies (package-lock.json)

| Package | Version | Licence | Role |
| --- | --- | --- | --- |
| `astro` | 7.5.2 | MIT | Static game shell build |
| `@astrojs/svelte` | 9.1.7 | MIT | Svelte integration for Astro |
| `svelte` | 5.63.0 | MIT | Interactive studio root |
| `fflate` | 0.8.4 | MIT | Browser ZIP generation |
| `dexie` | 4.4.7 | Apache-2.0 | IndexedDB repository layer |
| `typescript` | 5.9.3 | Apache-2.0 | Type checking (dev) |
| `@types/node` | 24.19.5 | MIT | Node type definitions (dev) |
| `fake-indexeddb` | 6.2.9 | Apache-2.0 | In-memory IndexedDB for tests (dev) |
| `prettier` | 3.10.3 | MIT | Formatting (dev) |
| `prettier-plugin-svelte` | 4.2.0 | MIT | Svelte formatting (dev) |

Transitive packages are pinned in `package-lock.json`; each installed package
retains its own licence file under `node_modules`. External CI tools
(Playwright, Chromium) run only in test environments and are not shipped in the
game or its exports.

## Study-only references (nothing copied)

| Project | Listed licence | Use |
| --- | --- | --- |
| Business Tycoon | MIT | Design study: office/staff/economy/research separation |
| SimDev | MIT | Design study: phased development and reputation |
| Founder's Way | AGPL-3.0 | Design study only; no code incorporated |
| Industry Idle | GPL-3.0 (art separate) | Design study only; no code or art incorporated |
| OpenTTD | GPL-2.0 | Design study only; no code incorporated |
| Office Tycoon | Unverified | Not used; no code or art incorporated |

Documentation links (Astro, Three.js, Phaser, DeepSeek API, Playwright,
MDN iframe, DiceBear) were consulted as documentation only. Optional asset
packs (DiceBear, Quaternius, Kenney) are not downloaded or bundled; adopting
one requires an asset-registry entry before commit (ADR 0003).

## Project licence

Not yet selected — an owner decision. Nothing in this ledger grants a licence
to the original HardlyDeveloping code or art.
