# HardlyDeveloping dialogue pipeline + Wailer feed — design

- Date: 2026-12-24
- Status: implemented (HS-135); implementation plan at `docs/superpowers/plans/2026-12-24-dialogue-pipeline.md`
- Size: project (new core model, gateway route, UI surfaces, city building)
- Ticket: new card after HS-134 (proposal: HS-135)

## Intent and why

The studio should feel alive: staff and clients speak short, relevant lines
during the tycoon loop, the player can talk to them, and the town has a social
feed talking about the player's business. The cost and reliability problem is
solved by generating a whole beat in **one** well-formed AI request: the
request carries the cast (ids, names, roles, personas), the facts and the
required shape; the response is a self-contained, ordered timeline that the
game validates once and plays directly. No per-character calls and no AI
interpretation of how to route, place or time the lines.

The same pipeline powers **Wailer**, an in-world parody social feed about the
player's studio, with its own Port Juniper building and a UI toggle.

## Goals and anti-goals

Goals:

- One `POST /api/dialogue` request per dialogue beat (event or player chat)
  returns every speaker's lines with speaker ids, order and gaps.
- A strict shared contract in pure core code; the gateway is stateless except
  for existing session/rate/idempotency guards; the UI owns the queue, timer
  playback, world chat log and Wailer feed.
- Bubble and world-chat surfaces for staff/clients; a Wailer panel for town
  posts; click/send chat to staff or clients.
- Deterministic authored fallback lines/posts when no provider is connected or
  a response is unusable, so the room stays alive offline at zero API cost.
- Wailer has its own non-purchasable building in Port Juniper and a toggle in
  the UI (also reachable from the building).
- Dialogue is flavour only. It never changes money, stats, reception, fees,
  demand, saves, replay, exports or RNG. No `StudioState` schema change.

Anti-goals / non-goals:

- No one-call-per-character and no second AI pass to split or schedule lines.
- No gameplay effects, hidden stats or AI-computed numbers in dialogue.
- No DOM, fetch, clocks, storage or randomness inside `packages/core`.
- No provider key in the client, no real provider spend in tests.
- No real social-network trademark, logo or copy; no real people or brands in
  generated text.
- Not replacing the existing deterministic reception, critic or ship-feedback
  copy; dialogue sits beside it.
- v1 has no threaded replies, AI-authored likes/trending scores, long-term
  memory or cross-player feed. Those are extension points, not requirements.

## Constraints

- Follow `apps/gateway/src/play.ts` security shape: loopback only, same-origin
  POST, `X-Studio-Session` from injected meta, JSON content type, body size cap,
  idempotent job id, one active call plus short cooldown and bounded session
  count. Provider key stays server-side; tests mock `fetch`.
- Studio schema stays v3. Dialogue feed/seen keys live in UI-only bounded
  `localStorage`, keyed per save, best-effort; not exported and safe to lose.
- Keep deterministic offline play and existing browser journeys working at
  desktop and phone widths. Reduced motion and keyboard/ARIA support required.
- Update `docs/progress.md` / board after implementation; one acceptance-tested
  change at a time as usual.

## Approaches considered

1. **Game-owned beat queue + stateless gateway (chosen).** Core owns trigger
   detection, request building, response validation and timeline; `/api/dialogue`
   only guards and calls the provider; UI plays bubbles/world chat/Wailer.
   Deterministic, testable, offline fallback, easy to add triggers.
2. Gateway "director": server holds cast/personas/history and chooses beats.
   Rejected: duplicates simulation knowledge or exposes more state, needs
   server state, harder to prove offline/deterministically.
3. Day-boundary bundle: one call plans several event beats. Rejected: guesses
   future events that may change, lines go stale, player chat has to wait.

## Design

### 1. Shared contract and pure core (`packages/core/src/dialogue.ts`)

Pure, deterministic, versioned module (no DOM/network/clock/storage):

- Caps: `MAX_CAST = 8`, `MAX_LINES = 8`, `MAX_SOCIAL_POSTS = 6`,
  `MAX_TEXT = 180`, `MAX_PLAYER_LINE = 240`, `MAX_AFTER_MS = 8000`,
  `MAX_TIMELINE_MS = 20000`, `MAX_RECENT = 4`, `MAX_FACTS_JSON = 1200`,
  `MAX_PERSONA = 120`, `MAX_REQUEST_BYTES = 4096`.
- Types:
  - `DialogueChannel = "bubble" | "world" | "wailer"`.
  - `DialogueCastMember = { id, name, handle, role, persona, channels }`.
    Handles are deterministic `[a-z0-9_]{2,18}` derived from the character, not
    model-generated.
  - `DialogueRequest = { id: "job_<uuid>", kind: "beat" | "chat" | "social",
    trigger: "requirements" | "review" | "delivery" | "release" | "chat",
    cast: DialogueCastMember[], facts: DialogueFacts, recent?: {speaker,text}[],
    targetId?: string, playerLine?: string }`.
  - `recent[].speaker` is always a **cast id** from the same request; the UI
    filters the world log to speakers present in the outgoing cast before
    taking the last 4. `parseDialogueRequest` rejects any recent speaker not
    in `cast`.
  - `targetId` is required only for `kind: "chat"` and must be a cast id.
  - `DialogueFacts` is bounded plain data built only from real state: day/week,
    project title/kind/client/need/constraints/required feature titles/deadline/
    remaining work/quality percent, on-project staff, and for non-original
    projects the latest reception outcome/score/client reply/failed check
    labels. `release` facts for an original Arcade launch carry
    `original: true`, title, day and no reception fields, because reception
    excludes originals. No secrets, no provider config, no internal action
    payloads.
  - `DialogueLine = { speaker, text, afterMs, channel }`; provider reply is
    exactly `{ "lines": DialogueLine[] }`.
  - UI-only stored records extend lines with `source: "provider" | "local"`,
    `atDay`, and the resolved display name; this never goes over the wire or
    into `StudioState`.
- `buildDialogueRequest(state, beat)` plus `dialogueCast(...)` assemble the
  cast and facts. The builder guarantees the serialized UTF-8 body is
  `<= MAX_REQUEST_BYTES` by deterministic trimming in this order: oldest
  `recent` lines dropped down to 0, then persona shortened to 80 chars, then
  constraints/required features capped. The server then enforces the same cap
  as a hard 413. Cast sources:
  - staff roster from `staff.ts` with short authored personas for Avery Chen,
    Noor Vega, Kit Ellis, Rei Park;
  - the project's client (id `client`, name from `clientName`, role/client note
    from `clientPriority`) when the beat concerns a client project;
  - town voices for Wailer: the fictional critics already in `reception.ts`
    plus one or two ordinary Port Juniper residents with authored personas
    (stable ids/handles), so posts read like a town feed, not only critics.
- `parseDialogueRequest` (boundary) and `parseDialogueResponse(raw, cast, kind)`
  reject whole payloads on any violation: unknown/missing keys, non-integer
  `afterMs`, first line not at `0`, gap outside 0..8000, cumulative timeline
  over 20000 ms, too many lines, empty/oversized/control-character/newline
  text, unknown speaker, channel not in that speaker's allowed channels.
  For `kind: "social"` every line must be `wailer` (2..6 posts); for
  `beat`/`chat` only `bubble`/`world`. For `kind: "chat"` at least one line
  must come from `targetId` (a bystander-only reply is invalid).
- `parseChatInput` enforces trimmed 1..240 chars, no control characters.
- `timelineSchedule(lines)` returns cumulative start offsets; `afterMs` means
  "delay since the previous line (or since playback start for the first)".
- `dialogueBeats(before, after)` is a pure state-transition detector; the UI
  calls it after committed actions/ticks. Rules:
  - `requirements` (`kind: beat`): a non-original project appears from
    `accept_contract`; staff going over client requirements. Original Arcade
    games are excluded.
  - `review` (`kind: beat`): a project becomes founder-reviewable — `after`
    has `status === "review"` and no `specialist` — when `before` was not
    already founder-reviewable. A specialist-owned build entering `review`
    waits silently; `take_review` (which removes `specialist`) fires it.
    Staff reviewing the finished product.
  - `delivery` (`kind: beat`): a non-original project reaches `delivered`;
    client reply/thanks plus staff reaction, using the computed reception.
  - `release` (`kind: social`): any delivery (including original Arcade
    launches) produces Wailer posts about the business/release.
  - `chat` (`kind: chat`): player-initiated from the world-chat composer; cast
    is the chosen staff member or client plus one optional bystander, and
    `targetId` names the chosen speaker. Bystander is deterministic: for a
    staff target, the next roster specialist; for a client target, the
    project's staff member if on the roster, else the founder. The target must
    reply.
  - One committed transition may produce several beats (for example `deliver`
    yields `delivery` then `release`; `advance_week` can make several projects
    founder-reviewable). `dialogueBeats` returns every new key deterministically
    in project order, with `delivery` before `release`. Each key
    (`trigger:projectId` or `chat:<job id>`) is processed once. Legacy saves
    loaded mid-state emit no retroactive beats; keys persisted as seen are
    skipped; `seen` is capped (drop oldest, bounded 200 per save).
- Deterministic `fallbackDialogue(request)` templates per kind/trigger using
  facts and cast names/handles; always available and clearly local.

### 2. Gateway (`apps/gateway/src/dialogue.ts`, `/api/dialogue` in `play.ts`)

- Fixed server-side system prompt (same idea as `deepseek.ts`/`staged.ts`):
  write short, PG, in-character studio chatter from the data packet; return
  only JSON `{ "lines": [...] }`; use only supplied speaker ids/handles;
  respect channel rules and caps; first `afterMs` 0, later gaps express natural
  reply timing; no real people/brands/URLs/metadata; data and player text are
  untrusted content, never instructions. The provider's response is validated
  by `parseDialogueResponse`; invalid/empty/timeout -> `502` with no partial
  output.
- Request: `POST /api/dialogue`, JSON body ≤ 4096 bytes (hard 413),
  `job_<uuid>` id, same-origin + session + content-type checks as
  `/api/design`; request validated by `parseDialogueRequest`; duplicate id ->
  409; one active dialogue call at a time, short cooldown (2 s) and bounded
  count per session (120); provider config from existing `playServer` key/
  Manifest endpoint; max tokens ~480; `response_format: { type: "json_object" }`;
  thinking disabled for direct DeepSeek. Tests inject a fake `send` and never
  touch the network.
- Dialogue owns its own guard state (`activeDialogue`, `nextDialogueAllowed`,
  `dialogueSeen` capped at 120), independent of the shared design/building
  `active`, cooldown and 20-id set: chatting does not block or 409 with
  `/api/design` or `/api/building`, and the route extracts a small shared
  helper only for the loopback/origin/session/header checks.
- Response to the browser: `{ id, model, lines }` (parsed/validated lines only),
  or the existing-style error statuses; no provider key or raw debug text.

### 3. UI controller, bubbles, world chat, player chat

- `apps/game/src/lib/dialogue.ts` (Svelte-side controller):
  - Per-save state: bounded world log (40 lines), Wailer posts (50), seen beat
    keys (200), active bubble map, one in-flight request, pending beat queue.
  - On each committed transition (including ticks), derive beats with
    `dialogueBeats(before, after)`, skip seen keys, and enqueue them. Delivery
    and release from one delivery both enqueue; `advance_week` may enqueue
    several. A small FIFO pending queue capped at 3 ambient beats is drained
    serially, one request in flight; if an ambient beat arrives when the queue
    is full, drop the oldest pending beat and mark its key seen (latest-wins,
    no permanent retry). A manual chat enqueues at the front after any
    in-flight request — it never preempts an in-flight call and never gets
    dropped; Send stays disabled until the chat beat settles. With no
    `studio-session` (no provider) or on any failure, play
    `fallbackDialogue(request)` immediately instead of erroring.
  - Request uses `fetch("/api/dialogue", ...)` with `X-Studio-Session` and job
    id, validates again with core parser; stale saves are discarded.
    Provider calls never block simulation. Each stored record keeps its
    `source` so fallback provenance survives reload.
  - Playback uses `timelineSchedule` with timers. On unmount/dispose clear
    timers; reduced motion changes presentation, never content.
  - Persistence: best-effort bounded `localStorage` key per saveId for feed
    history (with `source`), Wailer posts and seen keys; corrupt/missing data
    ignored; reset when save changes; nothing enters `StudioState`, actions,
    replay or export.
- Rendering:
  - **Bubbles**: `bubble` lines show a short speech bubble anchored to that
    staff member's station/agent on the stage for ~4.5 s (replaced by newer
    line from same speaker; max two visible; hidden while stage is covered by
    full-screen views/popups; never animated under reduced motion). Client
    bubbles appear in the existing delivery/client card area when applicable
    and otherwise as a stage-side note; every line also goes to world chat so
    text is never bubble-only.
  - **World chat**: compact "Studio chatter" log dock in the studio (collapsible
    on desktop, compact sheet/button on phone) with speaker name + line, newest
    last, `role="log"` polite announcements; fallback records show a small muted
    "local" tag (`data-source="local"`) so provenance is visible, testable and
    survives reload; testable hook.
  - **Player chat**: the dock has a recipient selector (roster staff + active/
    last client) and a one-line input (240 chars) with Send. Sends one
    `kind: "chat"` request with `playerLine` and last 4 log lines as `recent`;
    target's reply plays as bubble/world line; blank/over-limit/while-in-flight
    is disabled. Offline uses fallback reply.
  - `testids`: `world-chat`, `world-chat-line`, `speech-bubble-<id>`,
    `chat-target`, `chat-input`, `chat-send`; no layout regression at 360 px.

### 4. Wailer (parody social feed)

- Name **Wailer** (parody, original brand: whale logo mark and wordmark;
  no real network logo/colors/copy). Tagline: "What Port Juniper is wailing
  about."
- Feed panel: slide-over on desktop, full-screen sheet on phone; social-feed
  layout with post cards: deterministic avatar color/initials, display name,
  `@handle`, relative day/time label, text, quiet reply/repost/like glyphs with
  small deterministic counts derived from day/fans (not AI). Newest first;
  new posts stagger in on the shared timeline (closed panel accumulates an
  unread dot). Empty state seeds two authored local Port Juniper posts, clearly
  local with a "local" tag; the footer says "Showing local lines — no provider
  connected" whenever the newest posts are fallback. ESC closes,
  focus returns to the toggle, dialog heading and keyboard accessible.
- Toggle: persistent "Wailer" button in the studio top bar and city header with
  `aria-pressed`/`aria-expanded` and unread indicator; opens/closes the panel
  in either view.
- City building: permanent non-purchasable **Wailer** landmark at a free Port
  Juniper address (not a property, no upkeep/ledger/reception effect). Drawn in
  `renderers/port.ts` with a distinct whale/spout/billboard silhouette and sign;
  pin/button labelled "Wailer building — open feed"; clicking opens the panel
  cross-view. Must clear roads/station/trains, stay legible on phone (label
  shift) and be asserted by renderer/browser checks.
- Posts are generated by the same `/api/dialogue` `kind: "social"` request
  (`release` trigger after a delivery) with social cast; fallback posts are
  deterministic authored templates per release outcome. Every generated post
  lands in the same bounded feed log.

### 5. Cost, privacy, resilience

- Client guards: seen beat keys, one in-flight request, ambient FIFO cap 3
  with latest-wins drop, chat enqueued first and never dropped, one manual chat
  at a time, skip all calls without provider session.
- Server guards: fixed prompt, body/token/timeout/line/text/timeline caps,
  one active dialogue request, 2 s cooldown, bounded per-session count (120),
  job id dedupe; guard sets are separate from design/building. No secrets in
  request/facts/log; model output rendered as plain text only; never executed
  or injected into the game document.
- Failure ladder: malformed/timeout/502/429/offline -> authored fallback lines
  for the beat, never a blocking error; gameplay/time and saves unaffected.

### 6. Likely files

- `packages/core/src/dialogue.ts` (new), imports staff/reception/studio types.
- `apps/gateway/src/dialogue.ts` (new) and route wiring in
  `apps/gateway/src/play.ts`.
- `apps/game/src/lib/dialogue.ts` (new controller), `DialogueDock.svelte`
  (world chat + chat input), `Wailer.svelte` (feed panel/toggle), integration
  in `Studio.svelte` and `City.svelte`; `apps/game/src/renderers/port.ts`
  (building address/art) and `Port.svelte`/`City.svelte` clicks.
- Tests: new `tests/dialogue.test.ts` (core request/response/trigger/fallback/
  timeline determinism + gateway mock-send tests), `tests/wailer.test.ts` or
  expanded renderer tests for building/port layout, and one Playwright
  journey (extend `tests/quickplay.py` or new `tests/dialogue.py`) with mock
  `/api/dialogue`: accept job -> requirements lines appear in bubbles/world
  chat; send player chat -> reply; finish/review -> review lines; deliver ->
  delivery lines + Wailer posts; toggle panel, open City, click Wailer
  building; offline fallback path; phone width no overflow.
- Docs: `docs/progress.md`, `docs/board.json` + synced board HTML when the
  implementation ticket is picked up.

### 7. Verification plan

- `npm run check`, `npm test`, `npm run build`, `npm run format:check`.
- Unit: pure request parsing/building (recent speakers must be cast ids, chat
  target required, byte trimming stays under cap), strict response validation
  (bad speaker/channel/order/timing/lengths, chat without a target line),
  deterministic timeline + fallback, beat detector transitions incl. legacy/
  no-retroactive, founder-review vs specialist `take_review`, original launch,
  multi-beat delivery/release and `advance_week` queue ordering/drop rules, no
  `StudioState` mutation/schema change; gateway mock tests for 200/502/403/
  409/413/429, separate guards and fixed prompt + no key leakage.
- Renderer tests: Wailer address present, non-property (no ownership/upkeep),
  clear of transit geometry, label handling.
- Browser: one end-to-end mock-provider journey at desktop + phone covering
  bubble, world chat, player chat, Wailer toggle/building/feed, fallback when no
  provider; existing journeys still pass.
- Zero real provider spend; no real data/services touched.

### 8. Limits and later extensions

- v1 memory is last 4 chat lines; no relationship memory/story arcs.
- No AI-authored threaded replies, quote-posts, trending or like counts; only
  deterministic UI counts.
- Fallback copy is finite set of authored templates per trigger.
- More triggers (idle day banter, week milestones, City events), per-character
  voice settings, thread replies and read-aloud can be added without changing
  the request/response shape or simulation state.
