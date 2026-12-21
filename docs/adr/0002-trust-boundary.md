# ADR 0002 · Model and preview trust boundary

- Status: Accepted
- Date: 2026-12-20
- Owners: HardlyDeveloping implementation

## Context

DeepSeek output, generated source files and third-party packs are untrusted
input. The game is a browser/server app with a local gateway, so a generated
artifact must never be injected into the game document, executed on the host,
given the gateway key, or allowed to touch another project's data.

## Decision

1. **Model calls are optional and gated.** Only the gateway talks to the
   provider. The browser sends a frozen, minimal request (brief, audience,
   design tokens, expected interactions, allowlisted source fragments, stable
   IDs) and receives only validated results. API keys stay in server
   environment variables and never enter previews, model input, saves,
   backups, logs or downloads.
2. **All model output is data until validated.** Parse JSON, check finish
   reason and usage, enforce input/output/call/timeout budgets, require an
   allowlisted virtual file map with canonical relative paths, reject
   traversal, absolute paths, duplicate names, unexpected files and network or
   build configuration. Execute no install commands, server routes or hooks.
   A blank, malformed or truncated response fails closed with no automatic
   paid retry.
3. **Preview isolation.** Generated products are served from a separate origin
   inside a sandboxed iframe with permissions limited to scripts actually
   needed and without same-origin access. Apply restrictive response CSP,
   block external requests, popups, forms, navigation and extra permissions;
   expose only a capability-limited bridge addressed by project namespace,
   frame nonce, schema and quota. No generic network or command bridge exists.
4. **Host isolation for automatic checks.** Untrusted scripts in automatic
   tests run in a disposable browser worker with OS-enforced outbound
   isolation, no secrets/mounts, nonprivileged execution and wall-clock,
   memory and CPU limits, separate from the gateway. If that worker is
   unavailable, the game reports supported local checks honestly and offers a
   clearly labelled review download instead of claiming verification.
5. **Never inject artifacts into the game document.** The studio preview
   mounts the artifact in its isolated frame; the game DOM never executes
   generated code. Downloads are separate native storage actions.
6. **Version and job safety.** Every job records its base artifact digest,
   frozen brief revision, idempotency key and measured usage. A job applies
   only to the matching base version and a changed base, cancellation, stale
   callback or competing revision produces a discarded/detached candidate,
   never an overwrite. One immutable version is committed after review; the
   last working version stays playable and exportable throughout. Reload
   never replays a billable operation. Settlement is pinned to the approved
   version and happens at most once.
7. **Team execution (post-MVP).** Browser tabs cannot authorize spending.
   The gateway reserves account-wide calls/tokens/cost/slots atomically,
   rechecks operator limits, runs at most one writer in the default Economy
   mode, and only schedules independent modules with disjoint ownership and
   interface checks. Server-side caps, never client flags or pack hints, bound
   every request. Specialist/gameplay splits stay disabled until HS-105/106
   comparative evidence passes.

## Current state (starter)

- `apps/gateway/src/deepseek.ts` and `staged.ts` are CLI-only adapters with
  fixed provider destination, output caps, abort signal and base-digest checks.
  They are not exposed as HTTP routes yet (HS-019).
- Generated files are written as `.unreviewed.json` for manual reading only;
  nothing executes or auto-publishes them.
- The browser demo uses first-party recipe starters only. The Playwright smoke
  serves extracted exports from a temporary origin on 127.0.0.1, which is a
  baseline check, not yet the full adversarial preview sandbox (HS-014,
  HS-025, HS-033).

## Enforcement points

- HS-014/HS-025: isolated preview wrapper, CSP and data bridge.
- HS-019/HS-021/HS-022: authenticated local gateway, schema-constrained
  responses, approval and budgets.
- HS-033: adversarial preview, gateway and export tests.
- HS-076/HS-077/HS-078: independent browser evidence and scoring.
- HS-102/HS-105: cross-tab consent and server-side team caps.
