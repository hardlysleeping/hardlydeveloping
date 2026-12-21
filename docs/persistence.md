# Local persistence (schema v1)

`packages/persistence` wraps IndexedDB through Dexie and validates every write
with the schema-v1 contract parsers before it reaches storage. Simulation stays
free of DOM, clock, network and storage code; only repositories read the
environment.

## `HardlyDatabase`

| Table | Key / indexes | Contents |
| --- | --- | --- |
| `saves` | `id` | Validated `SaveRecord` plus `revision`, replay `state` and the ordered `actions` log (`StoredSave`) |
| `artifacts` | `id`, `latestVersionId`, `ownerSaveId` | Global portfolio records shared across saves |
| `versions` | `id`, `artifactId`, `parentVersionId` | Immutable artifact versions |
| `ledger` | `id`, `&sourceKey`, `companyId`, `day` | Cash-moving ledger entries; `sourceKey` is unique |
| `jobs` | `id`, `projectId`, `state`, `idempotencyKey` | Build job records |

## Repositories

- **`GameRepository`** — `createSave`, `applyAction`, `getSave`, `listSaves`,
  `deleteSave`. A save starts on day 1 with the seed stored as both `seed` and
  `rngState`. `applyAction` runs the core reducer and writes the next state,
  action log, revision, clock week and RNG state in one `rw` transaction; an
  invalid action throws and changes nothing. Creating or deleting a save never
  touches `artifacts` or `versions` (the global portfolio survives new games).
- **`PortfolioRepository`** — `addArtifact`, `commitVersion`, `getArtifact`,
  `listArtifacts`, `getVersion`, `listVersions`. `commitVersion` requires the
  parent artifact, rejects duplicate version IDs and sets `latestVersionId`
  atomically with the version insert.
- **`LedgerRepository`** — `appendLedgerEntry`, `listLedger`. Duplicate entry
  IDs and duplicate `sourceKey` values are rejected inside the write
  transaction.
- **`JobRepository`** — `putJob`, `getJob`, `listJobs`.

## Validation and secrets

- Contract parsers reject unknown fields, malformed IDs, invalid clocks and
  invalid values with `ContractError` (`code`, dotted `path`).
- Secret-like object keys (`apiKey`, `secret`, `password`, `accessToken`, …)
  are rejected anywhere in a record, including pack state, so raw provider
  keys are never persisted or exported.
- Multi-table updates and compare-check-then-write sequences use Dexie
  transactions; a thrown error rolls back the transaction.

## Tests and limits

`tests/persistence.test.ts` runs against `fake-indexeddb` in Node and covers
reopen-after-reload, new-game portfolio retention, forced transaction rollback,
and malformed/key-bearing records. Browser quota/backup and cross-tab writer
locks are later cards (HS-048, HS-032); this layer assumes one writer at a time.
