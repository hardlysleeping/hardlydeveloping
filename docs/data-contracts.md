# Data contracts (schema v1)

`packages/contracts` is the runtime edge for persisted and shared records.
Every record is parsed through a validator that rejects malformed input with a
`ContractError` carrying a stable `code`, a dotted `path` and an actionable
message. Unknown fields are rejected so version drift surfaces immediately.

| Record | Parser | Schema | Notes |
| --- | --- | --- | --- |
| Save | `parseSave` | `SaveRecord` | ID, seed, RNG state, clock (`week = ceil(day/7)`), company reference, active packs with version + stateVersion + per-pack state. Visual preferences live separately. |
| Company | `parseCompany` | `CompanyRecord` | Safe-integer cents (can be negative), reputation 0–100, capacity ≥1, location/property/staff/research references. |
| Staff | `parseStaff` | `StaffRecord` | Role enum, skill 1–100, weekly wage cents, assignment (`idle`, `project`, `research`), appearance seed pinned by staff ID. |
| Location | `parseLocation` | `LocationRecord` | City/region and basis-point modifiers (salary, property cost, client pool). |
| Property | `parseProperty` | `PropertyRecord` | Location reference, tier enum, capacity, purchase and weekly cost cents, scene ID. |
| Project | `parseProject` | `ProjectRecord` | Owner save, path (`contract`/`product`/`template`), status lifecycle, frozen brief revision, work points (module credit capped at 40% of gross, spent ≤ gross), artifact/version/listing links, settlement key. |
| Contract | `parseContract` | `ContractRecord` | Accepted brief: client priority, audience, promised actions, required tests (subset of promises), fee/deposit cents, deadline, status; settled contracts require a settlement key. |
| Ledger entry | `parseLedgerEntry`, `parseLedger` | `LedgerEntry` | Dated integer-cent delta with unique `id` and unique `sourceKey`; zero-cents entries rejected; week must match `ceil(day/7)`. |
| Build job | `parseBuildJob` | `BuildJobRecord` | Base artifact/version/digest, idempotency key, state lifecycle, model, output cap ≤ 4096, usage, candidate digest; committed/previewable states require their outputs. |
| Artifact | `parseArtifact` | `ArtifactRecord` | Global ID, profile (`site`/`app`/`game`), parent, latest version, optional owner save. |
| Artifact version | `parseArtifactVersion` | `ArtifactVersionRecord` | Immutable file map with allowlisted canonical paths (max 32 files / 256,000 bytes, sorted manifest checked against files and byte total), sha-256 digest, provenance (starter/ai-assisted/fork rules), data schema version, stable `data-edit-id` fields, evidence references. |
| Template | `parseTemplate` | `TemplateRecord` | Versioned fields with typed defaults, editable IDs, tags, supported profiles, provenance, sample config, simulated work credit points. |

## IDs

- Entity IDs use stable prefixes from `ID_PREFIXES` (`save_`, `cmp_`, `stf_`,
  `loc_`, `prp_`, `prj_`, `ctr_`, `led_`, `job_`, `art_`, `ver_`, `tpl_`,
  `lst_`, `res_`) and are validated per kind.
- Pack IDs are lowercase slugs; pack content IDs are always
  `<packId>.<slug>` (`isNamespacedContentId`).
- Pack versions and template versions are semantic versions.

## Schema versions and migrations

- `SCHEMA_VERSION = 1`; every record states `schemaVersion` explicitly. Missing,
  future or non-integer versions fail instead of being guessed.
- `migrateSave` applies ordered save migrations (`SAVE_MIGRATIONS`) one step at a
  time and validates the output with `parseSave`. v0 → v1 converts a legacy
  `day` field into `clock: { day, week: ceil(day/7) }`.
- Adding a schema field requires bumping `SCHEMA_VERSION` and registering a
  migration step; older fixtures remain as regression inputs.

Fixtures for every record live in `tests/fixtures/contracts/` and are exercised
by `tests/contracts.test.ts`.
