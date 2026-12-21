# Initial content catalog (base pack)

`extensions/base/catalog.ts` authors the three original starter categories and
their starter briefs. `extensions/base/index.ts` derives the `base` pack's
`ideas` from these briefs, so the catalog, game UI and starter exports share one
source of content. All names, client copy, feature requirements and tests are
original HardlyDeveloping text; no third-party logos, images, fonts or copied
assets are included, and validation rejects external URLs and image file
references in catalog text.

## Categories and feature costs

Costs are integer work points. The founder produces **10 work points per day**
in the starter economy (`FOUNDER_WORK_POINTS_PER_DAY`), and an early project may
add at most **one optional feature** (`EARLY_MAX_OPTIONAL_FEATURES`).

### Service site (`service-site`, kind `site`)

Base scope: 11 work points. Base requirements: responsive layout at 375 px and
1440 px without horizontal scrolling; hours and contact render locally with no
network requests; no form pretends to send a message. Constraints: local-only
static files, no online booking or shared appointment slots, no external logos
or copied assets.

| Feature | ID | Cost | Observable test | Requirement |
| --- | --- | ---: | --- | --- |
| Visible opening hours | `base.site-hours` | 2 | `hours` | Hours appear near the title on mobile and desktop. |
| Menu prices and groups | `base.site-prices` | 3 | `prices` | Each item shows a price and the group filter excludes other groups. |
| Touch and keyboard filter | `base.site-filter` | 4 | `filter` | Filter buttons work by touch and keyboard; reset restores every item. |
| Local contact path (optional) | `base.site-contact` | 3 | `contact` | Tap-to-call phone link is visible and the page states online booking is unavailable. |

Starter brief **Early Bird** (`base.cafe`): required scope 20 points = two
founder days, fee $850.00, promised tests `hours`, `prices`, `filter`; optional
`base.site-contact` adds 3 points (3 founder days).

### Local utility app (`utility-app`, kind `app`)

Base scope: 14 work points. Base requirements: works on this device with
keyboard and touch controls; unavailable storage is reported without losing the
visible list; responsive layout at 375 px and 1440 px with labelled controls.
Constraints: local device storage only, no account/sync/shared queue, no
external logos or copied assets.

| Feature | ID | Cost | Observable test | Requirement |
| --- | --- | ---: | --- | --- |
| Add items | `base.app-add` | 4 | `add` | Submitting a non-empty item shows it in the list. |
| Complete items | `base.app-complete` | 4 | `complete` | Marking an item done shows its completed state. |
| Remove items | `base.app-remove` | 4 | `remove` | Removing one item removes only that row. |
| Reload persistence | `base.app-reload` | 4 | `reload` | Reload restores items and completed state on this device. |
| Clear completed (optional) | `base.app-clear` | 5 | `clear` | Removes only checked items and saves the remaining list. |

Starter brief **Shift Notes** (`base.tasks`): required scope 30 points = three
founder days, fee $1,250.00, promised tests `add`, `complete`, `remove`,
`reload`; optional `base.app-clear` adds 5 points (4 founder days).

### Playable mini-game (`mini-game`, kind `game`)

Base scope: 16 work points. Base requirements: single-screen playfield fits
375 px and 1440 px without scrolling; no external images, fonts or logos;
controls respond to touch/pointer and keyboard. Constraints: local-only single
player, no network/leaderboards/shared accounts, no external logos or copied
assets.

| Feature | ID | Cost | Observable test | Requirement |
| --- | --- | ---: | --- | --- |
| Input control | `base.game-input` | 3 | `input` | Pointer or keyboard activation registers a hit on the moving target. |
| Visible score | `base.game-score` | 3 | `score` | Score updates after each hit and is announced politely. |
| Win condition | `base.game-finish` | 4 | `finish` | Five hits show a win message and stop accepting hits. |
| Restart | `base.game-restart` | 4 | `restart` | Restart resets score and target and returns focus to play. |
| Timed round (optional) | `base.game-timer` | 6 | `timer` | A countdown ends the round and shows the final score. |

Starter brief **Beacon Tap** (`base.arcade`): required scope 30 points = three
founder days, fee $1,100.00, promised tests `input`, `score`, `finish`,
`restart`; optional `base.game-timer` adds 6 points (4 founder days).

## Validation and early opportunities

- `validateCatalog(categories, briefs)` requires exactly three distinct kinds
  (`site`, `app`, `game`), unique category/feature/brief IDs and test IDs,
  positive integer work-point costs, non-empty original requirement text,
  required features with test IDs, at most one optional feature per early brief,
  brief tests matching the required features' tests, at least one brief per
  category, and no external URL/image asset references.
- `briefScope(category, brief, optionalIds?)` computes total work points,
  founder days (`ceil(workPoints / 10)`) and promised tests.
- `generateEarlyOpportunities()` validates the catalog and emits one reachable
  opportunity per distinct category when required scope fits the brief's day
  capacity (`workPoints <= days * 10`); it throws if a category has none.

`tests/catalog.test.ts` proves the authored content validates, costs and
requirements match the promised tests (20/30/30 points), all three categories
generate reachable early opportunities with optional features priced one day
above the starter scope, the derived `base` pack matches the authored briefs,
and malformed/duplicated/external-asset catalog entries are rejected.

## Limits and next cards

This card authors the initial content and deterministic early opportunities
only. Seeded combinatorial generation with locked fields, cooldowns and custom
briefs belongs to HS-073; contract offers and the brief builder belong to
HS-010; the actual service site, utility app and mini-game starters belong to
HS-013, HS-026 and HS-027.
