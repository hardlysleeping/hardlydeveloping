# Pack contracts (API v1)

`packages/contracts/src/packs.ts` freezes the v1 manifest, loader, ordering,
save-state compatibility and trusted hook contracts. Local defaults live in
`extensions/registry.ts`.

## Manifest

```json
{
  "id": "remote-studio",
  "version": "1.0.0",
  "api": 1,
  "requires": ["base"],
  "stateVersion": 1,
  "contributes": { "policies": ["remote.rent"], "panels": ["studio.remote"] },
  "hooks": { "rent": "remoteRent" },
  "priority": 0
}
```

- `id` — lowercase pack slug; content IDs are namespaced `<packId>.<slug>`.
- `version` — semantic version of the pack.
- `api` — must equal `PACK_API_VERSION` (1); other APIs fail with
  `incompatible_pack_api`.
- `requires` — pack IDs that must load first and be active in a save. No
  self-requirements, duplicates or missing dependencies.
- `stateVersion` — schema version of the pack's slice in a save's
  `activePacks[].state`; mismatches fail with `incompatible_state_version`.
- `contributes` — declared contribution IDs for `ideas`, `industries`, `tasks`,
  `art`, `personas`, `cities`, `buildings`, `research`, `tests`, `policies`,
  `panels` or `themes`. Unknown kinds fail with `unknown_contribution`, and an
  ID may be claimed by one pack only (`duplicate_contribution`).
- `hooks` — optional trusted rule hooks among `project-work`, `rent`, `hiring`,
  `demand`, `day-start`, `day-end`. Each names a handler registered in code
  (never downloaded); missing handlers fail with `missing_hook_handler`.
- `priority` — higher loads earlier among ready packs; ties sort by pack ID.

## Loading local defaults

`loadPacks(inputs, handlers)` parses, orders and registers manifests (each input
may be a manifest or `{ manifest, hooks }`, where `hooks` are trusted local
functions). `loadDefaultPacks()` loads the local defaults in fixed order:
`base`, `weekend`, `starter-art`.

- `base` contributes the starter ideas; `weekend` requires `base` and
  contributes `weekend.bakery`; `starter-art` contributes optional procedural
  art mappings and is required by nothing.
- Removing the optional art pack (or optional weekend content) leaves play,
  exports and identical replay intact; missing required dependencies fail with
  `missing_pack_dependency`.
- `checkActivePacks(save.activePacks, loaded)` verifies every saved pack is
  installed at the exact version and `stateVersion`, and that dependencies of
  loaded active packs are present. Changing a pack version or state schema
  requires an explicit migration; the original save is never edited in place.

## Named errors

`ContractError` carries `code`, `path` and a message naming the offending pack
or contribution: `duplicate_pack_id`, `dependency_cycle`,
`missing_pack_dependency`, `incompatible_pack_api`, `incompatible_pack_version`,
`incompatible_state_version`, `duplicate_contribution`, `unknown_hook`,
`unknown_contribution`, `missing_hook_handler`, plus the base schema codes.

Fixtures and tests: `tests/contracts.test.ts`, `tests/packs.test.ts`.
