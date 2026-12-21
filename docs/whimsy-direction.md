# HardlyDeveloping — Game direction (tycoon shape)

Status: proposed direction, approved route (Q1 option A). Rewritten 2026-12-21 from
`docs/tycoon-genre-research.md`.
Supersedes the earlier whimsy draft **and** the handoff's "2D office as default, 3D
optional and late" language.

**Dropped from the earlier draft, explicitly:** the player-controlled avatar,
click-to-walk, WASD/movement of any kind, the "playable dollhouse" framing, and the
"Snap & Ship" block-snapping mini-game as the work verb. Those were a misread of the
genre. None of them belong here.

## The idea

A browser **tycoon game** about running a tiny web studio, played the way you play
Game Dev Tycoon.

- **You are the owner/manager.** You never have a body, never walk anywhere, never
  drive a character. Your hands are the cursor, cards, sliders and time controls.
- **The 3D world is the living miniature stage** — your studio (later, a toy city of
  studios in different buildings). It is always on screen, runs itself, and visibly
  reacts to the decisions you make.
- **The workers are "agents".** Each developer, designer or tester is a little person
  at a desk in the 3D world. The agent that actually makes the site is represented as
  the employee — the dev. They animate, type, think, stretch, cheer and slump on
  their own; you direct what they work on and for how long, never their limbs.
- **Hiring agent-people and client personas is the bread and butter.** Employees are
  individual agent-persons (named, characterised devs/designers/testers with roles and
  personalities) you hire and assign. Clients are AI personas too — every brief
  arrives from a person with a face, a manner and a reason, not a spreadsheet row.

## The distinction: real results

Game Dev Tycoon pretends at making games; the mockups pretend at agents. HardlyDeveloping's
edge is that **the work the agents do ends in a real, playable, viewable, exportable
product**. The job completes into an actual artifact you can open and use in the browser
(review preview), download (portable Host ZIP), play in real life, and reuse; later,
approved live AI builds the site/app/game for real in the same pipeline. The 3D stage
is the **gamified face of that real output** — what the AI is making shown as it is
being made: the screen/board in the room tracks the real artifact, not a fake progress
bar. No stage spectacle ever claims live AI when the work is a local starter or a mock,
and no simulated success replaces the real passing artifact.

This came from a mockup of AI agents shown working in 3D as employees in different
buildings across a city: the agent doing the work is the person at the desk, and the
player sits above them as the tycoon. Two things from that mockup I liked and want to
take as inspiration, not copy:
- its **zoomable living world** — look at the city, a building, or a single station,
  with people moving around showing what's going on;
- its **submenu layer** — board, decisions, inbox, voice, work, settings — as a
  management console beside the world.

Game Dev Tycoon is an inspiration too — economy and management choices over a living
studio, not manual building and placing like some modern tycoon games. We build our
own version of the stage and the management drawer for HardlyDeveloping: same idea
(stage + drawer), our own art, copy and game logic. The decisions are economic
(offers, scope, allocation, spend, hire/move), never dragging furniture or laying out
rooms; bought/unlocked props and buildings appear on their own as the studio grows.
And the product being built is the real thing, not a pretend studio.

## Views: city → building → station

One world, three camera levels you flip between with the cursor (click to zoom,
Esc/back to zoom out). You are never a character in any of them; the views are how
you read and steer the simulation.

| View | What it shows | What the moving people tell you |
|---|---|---|
| **City view** | The toy town block: your studio building(s), later branches, rival/client buildings, streets, parks. | Which buildings have lit windows, parcels moving out, crowds of clients at the door; the shape of your growing empire at a glance. |
| **Building view** | A cutaway of one building — your studio floor(s), desks/stations, wall props, the door, the cash jar. | Agents walking between desks, huddling over a screen, grabbing paper from the shelf, carrying a parcel to the door, taking a break; who is working on what and where the bottleneck is. |
| **Station view** | Close-up on one desk / one agent's workstation — monitor, sticky notes, coffee, thought bubbles. | The single agent actually working at the correct station: typing, thinking, testing, cheering — with live progress and the decision controls for that job. |

### Agent states and stations

Agents are never player-controlled; the simulation state decides where each agent is
and what they do, so watching them tells you what is going on.

| Sim state | Where the agent is | What you see |
|---|---|---|
| **Working** (active job/assignment) | At their correct station (their desk; QA at the test bench; shipping at the parcel door) | Typing, thinking, thought bubbles, testing stamps, progress popping |
| **Waiting / on hold** (blocked on a decision, approval, paused job or review) | At a desk/hold spot with a clear hold cue | A pause tag or little clock/flag bubble, tapping fingers, waiting in place — visibly not working |
| **Not working** (no assignment) | The break room / rest corner (couch, bean bag, coffee, cat bed) | Relaxing: coffee, stretch, nap, chat — a living break space |
| **Moving** | Walk-cycle between stations: desk ↔ test bench ↔ pinboard/phone ↔ door ↔ break room | Carrying paper/a parcel, walking with purpose — the flow of the studio in motion |

Moving around is how the studio "shows its work": going from the right station to the
right station makes the pipeline readable without a dashboard.

Dynamic visuals are the point at every level: idle bob, walk-cycles between stations,
parcels arcing out the door, thought bubbles popping, coins jumping, day/night tint,
a review stamp dropping in. The people are the readout — you learn what the studio is
doing by watching them, then open a contextual popup to change the decision.

The views are for reading and steering, **not manual building**: no dragging furniture
into rooms or laying out buildings/roads. Growth comes from economic choices (buy,
unlock, hire, accept a move quote); props and rooms appear on their own as the studio
earns them.

The screen/board in the room is the **gamified picture of what the AI is making**: as
the dev-agent works, the real artifact (site/app/game) takes shape visually — a toy
version of the page/app assembling, icons popping for features/test checks, a parcel
when it ships — driven by the real artifact/review state, not a rigged animation.

### The in-world monitor is the product viewer

The PC monitor on the agent's desk is clickable. Clicking it opens a popup showing the
**real product** — the existing sandboxed preview iframe, never a fabricated mock —
which the player can **resize and expand to fullscreen** and drop back to the stage.
During development the monitor can show sample visuals/states of the artifact as work
progresses (the page or app growing, real intermediate states), and after approval it
shows the final checked product. Preview isolation stays exactly as in the handoff
(no same-origin access, no network, no extra permissions).

## The management drawer (submenu)

A small persistent menu opens a drawer of panels over the 3D stage — our own version
of the mockup's submenu (board, decisions, inbox, voice, work, settings), not a copy.
The stage stays the default screen; the drawer is where you read detail, make the
calls and steer the sim. Each panel maps to real game state and has a physical anchor
in the room so it still feels like part of the toy world.

| Panel | What it is in HardlyDeveloping | In-world anchor |
|---|---|---|
| **Board** | The pipeline: ideas/bookmarked offers, accepted jobs, stages from plan → build → test → ship, what's waiting on what. | Pinboard on the wall |
| **Decisions** | The queue of things that need the player's call: accept/decline an offer, pick a brief trade-off, approve a scope change, ship vs. keep polishing, accept a review, sign a hire/move quote. One card each, with cost and consequence shown. | Ringing phone / flashing clipboard |
| **Inbox** | Correspondence and the readable "what changed and why": clients, fictional critics, parody market news, dated event notes. | Mail tray / inbox on the desk |
| **Work** | Active jobs: who is on what, progress, days left, allocation controls (reallocate, reuse a template). Clicking an agent jumps to its station view. | The desks themselves |
| **Voice** | Optional: the studio's chatter feed — agent/client speech lines ("Shipping today!", "Keyboard test failed") as bubbles and an optional read-aloud/speaker toggle for accessibility. Text-first, muteable. | Speech bubbles over agents |
| **Settings** | Display, accessibility (reduced motion, sound/mute), theme and pack manager, model status/usage, import/export/backup. | Filing cabinet / gear |

Drawer panels never advance time and never replace the stage; they are where you
steer after reading the stage. The copy reads like the game's own voice (briefs,
critics, notes), not raw JSON. HUD discipline holds: a few key numbers on screen, one
tiered alert at a time, deep detail behind the drawer.

## The loop (Game Dev Tycoon-shaped)

Build → earn → expand → optimize, with two nested clocks (a day tick and a
week/milestone arc) and a small, legible dashboard.

| Beat | What the player does | What is visible in the 3D stage |
|---|---|---|
| Offer | Pick one of three brief cards (or reroll / custom) | Phone/desk notification pops; cards spring in |
| Brief | Agree scope, deadline, fee; commit the trade-off | Brief stamp; agent reads it with a little head-bob |
| Allocate | Decide where the effort goes — features vs QA vs speed — with real cost to time/risk | Sliders/choices with a preview; agent leans in |
| Produce | Start work, watch, adjust allocation, pause/1×/4× | Agent types, thought bubbles pop, progress meter fills, day/night sweeps; click the monitor for the resizable/fullscreen real preview |
| Alternatives | Compare two distinct directions — A and B — with real previews, and pick one (or ask for changes) | Two candidate previews sit side by side on the monitor; the pick pops, the other tucks away |
| Ship | Decide whether it's ready (or risk the deadline); deliver | Parcel packs; agent tosses it; client replies in a bubble |
| Review | Read the score and the fictional critics' comments | Stamps/dice roll settle, confetti or a rain cloud |
| Cash in | Collect the fee; see the ledger move | Coins arc into the jar with ticks; cash number bumps |
| Expand | Spend on room props, better gear, hiring, a bigger office/building | New thing drops in with a bounce and stays; a room visibly grows up |
| Optimize | Rebalance for the next job; choose what to reuse | Old workspace clutters with trophy props; templates/credits show as items |

Play stays fast and legible: a meaningful decision within the first minutes, a first
paid job inside one session, cause → effect within seconds of every click, and always
two or three things (a draft, a review, a delivery, a purchase) about to pop so there
is never a clean stopping point. Growth costs more and waits longer as the studio
climbs. Unlocks hand over a new toy/layer, not just a bigger number. Reviews are a
learnable hidden system with a little randomness, so runs are imperfect and
repeatable.

## What the player actually does in the first five minutes

1. **Open on a 3D room.** A bare bedroom studio: desk, one monitor, window with sky,
   a bed in the corner, an agent (the founder-dev) at the desk. The room is the
   screen; a slim HUD shows day, cash, and the next milestone.
2. **Answer the phone/pinboard.** Three chunky offer cards spring out, each with a
   client, a one-line wish, difficulty stars and coins. Pin one, or shake the tin for
   new ones.
3. **Settle the brief.** A contextual popup: scope, deadline, fee, optional extra.
   Then one real choice — where to put the effort (e.g. a tidy balanced job vs a
   more features-but-riskier job) — with the cost in days/risk shown before you
   commit. No deal is a free "yes".
4. **Start the work.** The agent starts typing; bubbles with icons pop above the
   desk; a progress thing fills; the clock runs with pause/1×/4×. You can change
   allocation mid-job or let it run. Click the in-world monitor to pop open the real
   product preview (resizable, fullscreen) and sample visuals as it takes shape.
5. **Ship it.** If the dev offers **A and B alternatives**, compare the two distinct
   real previews and pick one. Then pack the parcel and lob it out the door. Review
   stamps roll and land with a score and two funny fictional critics' lines. Coins
   burst, arc and plink into the jar; the client reacts in a speech bubble.
6. **Spend and grow the room.** Open the toy catalogue: a plant, string lights, a
   better chair, a second monitor, a cat that starts napping in its bed. The thing
   drops in with a wobble and stays in the save. Save toward a bigger office —
   the next ladder rung, with more seats and more toys.
7. **Next day.** A little fuller room, a little more reputation, a new offer.

The existing brief/business sim stays underneath all of it: the same offers, work
points, deposits, deadlines, portfolio, packs, saves and portable ZIP export. Nothing
is removed; the decision and spectacle layers sit on top.

## Whimsy / feel rules (non-negotiable)

- **3D is the core premise.** The toy room (then city) is the game's main surface and
  always visible during play — not a late optional skin.
- **Chunky and rounded.** No sharp corners, no grey business chrome, no dark
  dashboard as the main surface. Warm toy palette, soft lighting, big readable text,
  icons bigger than labels. Coins/days/stars as symbols first.
- **Everything reacts.** Hover wobbles, clicks squish, cards spring, coins arc,
  bubbles pop, stamps land, the agent blinks and stretches, the cat farts rainbows —
  at least some of that, everywhere. Nothing sits dead.
- **Motion is feedback.** Idle bob, squash-and-stretch, day/night sweep, confetti,
  rain cloud for a flop. Reduced-motion setting respected.
- **Sound is optional but present.** Synthesized WebAudio ticks, pops, coin plinks,
  stamp thunks and a sleep lullaby (no audio files). Muted by default until clicked;
  mute toggle.
- **Characters are autonomous.** They animate to show work state (typing, thinking,
  stuck with a wobble, cheering, sleeping) and are driven by the simulation, never by
  player movement input. Faces/outfits pinned by staff/agent ID so assignments never
  change identity.
- **The website chrome is furniture, not the game.** Ledger, export, portfolio,
  settings and debug live in a drawer or an in-world filing cabinet. Default screen is
  the stage plus a thin HUD; contextual popups open over the stage.
- **Humor lives in the theme.** Specific, funny client briefs, fictional reviewer
  outlets and lines, parody market/news notes, and collectible room props that carry
  gags.
- **Dashboard discipline.** At most ~5 key numbers on the HUD; traceable cause and
  effect; one tiered alert at a time. No raw form dumps.

## How the agents map

- Every in-game worker is an **agent**: founder-dev first, then hired developers,
  designers, testers, gameplay devs — each an agent-person with a name, a look, a
  role and a personality, pinned by staff/agent ID. They appear as people at desks in
  the 3D studio (later, teams in buildings across a city).
- **Clients are personas too.** Each brief comes from a client person (face, manner,
  wish) — authored in the early game, potentially AI personas later. Their reaction
  bubbles, review notes and return business are part of the charm.
- **MVP and Economy:** those agents are represented by the deterministic simulation
  (work points per day, role, assignment, wage, experience). Assigning, hiring,
  moving or ticking a day costs zero real API calls (handoff § Team growth). The
  3D agent's animation shows that deterministic state while the real artifact pipeline
  (starter now, approved AI later) makes the actual product they deliver.
- **Later, when live generation is approved and enabled** (HS-101–107): the AI build
  job is shown as the assigned dev-agent doing the work — typing/thinking bubbles
  into a reviewed candidate. Consent, budget caps, one-writer rules and "never apply
  untrusted output" stay exactly as specified. The stage never implies live AI when
  the work is a local starter or a mock.
- **The result is real:** a delivered job is a working artifact — previewable,
  playable, exportable as a Host ZIP, reusable — and the game's reviews/settlement tie
  to actual evidence. That is the difference from GDT and from mockups that only look
  like work is happening.
- **Different buildings in a city** = teams/offices/branches. That is the handoff's
  city/property ladder (bedroom → small-town office → regional studio → metro suite →
  HQ → tower → multi-city). Later milestones; the first slice is one room.

## Architecture it keeps

- Simulation stays pure, deterministic, integer-cent (`packages/core`, `StudioState`,
  reducer actions). Whimsy never changes arithmetic.
- `apps/game/src/renderers/scene.ts` stays a read-only projection; extend it with
  presentation hints the 3D stage needs (agents present + their state/activity,
  buildings/rooms, unlocked props, latest delivery, review moment, day mood, time
  controls) — no DOM, clock or save handles.
- Renderers keep the `mount / render / dispose` lifecycle. The stylized Three.js
  diorama becomes the default renderer later; the existing CSS room and text fallback
  stay as recovery paths, and both must show the same game state.
- Three.js is added to `apps/game` for the 3D slice. Geometry is procedural primitives
  (no art assets to manage at first); original art only, not Game Dev Tycoon's office.
- Saves, exports, portfolio and the pack contract (HS-073/074/075) are unchanged.

## First slice ("tycoon stage slice", cut smaller if needed)

The view ladder is built up over milestones: **station view** (one room/desk) first,
**building view** as desks and staff fill the room, **city view** last as offices and
branches open (HS-056/065/066). Do not fake a city before the first building is alive.

1. **Always-visible Three.js toy room** (station/building view of the sole bedroom
   studio) — desk, monitor, chair, window with sky, door, bed, rug, lamp, cash jar;
   soft warm lighting, drifting window clouds, day/night tint.
2. **One autonomous agent with states and stations** — procedural character, pinned
   by ID: working at their desk (typing, thought-bubble pops), waiting/on hold at a
   desk with a hold cue, relaxing in a break-room corner when not working, and moving
   between station spots (desk ↔ test bench ↔ door ↔ break spot), plus stretch,
   cheer, slump/sleep. Driven by the sim's work state; no player movement controls.
3. **Contextual in-world popups + monitor viewer** — the phone/desk opens chunky offer
   cards; brief popup with scope/deadline/fee; the one allocation decision with its
   trade-off preview; time controls (pause/1×/4×) overlapping the stage; clicking the
   in-world PC monitor opens the real product preview (sandboxed iframe) in a popup
   that resizes and goes fullscreen, with sample visuals during work.
4. **A minimal management drawer** — the submenu shell with **Board, Decisions, Work
   and Settings** (the ones the slice needs). Inbox/Voice come later. Same data the
   sim already holds; the stage remains the default screen.
5. **One decision inside work** — allocation/reallocation during a job that actually
   moves work points, deadline risk or quality; no checkbox-only job.
6. **Feedback moment for ship → review → cash** — review stamps rolling in with score
   + critics' lines, coin arcs into the jar, client bubble, parcel; synthesized sound
   with mute; reduced-motion honoured.
7. **One visible growth toy** — catalogue item / room prop (plant, string lights,
   cat) that drops in on its own (no placement controls), persists in the save and
   shows ownership; unlocks a visible next rung (e.g. a sign for "bigger office
   soon" or a stored upgrade).
8. **Kept sim contracts** — the M1 path (accept, work days, review, deliver once,
   ZIP export, reload, portfolio) still works and is tested alongside the stage.
9. **A/B alternatives** — the dev-agent can offer two distinct candidate directions
   (A and B) with real previews; the player picks one to take forward; both are real
   candidates, not cosmetic sliders.

## Not in this slice

- Full city-view / multi-building navigation, moving between offices, hiring/scene
  animation for a team, HQ/tower/departments — later milestone cards
  (HS-056/057/058/065/066 and the team cards HS-101–107). The view ladder lands
  incrementally (station → building → city), not all at once.
- Manual building/placing/decorating (free placement of furniture, rooms, buildings
  or city layout). Not that kind of tycoon.
- Live AI generation/team execution, marketplace sharing, real payments. No real
  DeepSeek/API spend without explicit approval; tests mock providers.
- Any player-character movement, click-to-walk, WASD, or an arcade mini-game as the
  work verb.

## Docs/board to follow this

- `docs/HardlyDeveloping-Handoff-v2.md` § 7 "Choose a code-drawn 2D office for the
  default release" and "for a 3D skin..." language is superseded by "3D is the core
  premise"; update the handoff text when this direction is committed.
- `docs/progress.md`: record this direction change and the Q1 decision.
- New board cards (added as HS-108–HS-117): tycoon stage renderer (Three.js room),
  autonomous agent animation + states/stations, contextual in-world popups +
  offer/brief UI, production allocation decision, management drawer shell,
  review/coin feedback juice + sound pass, visible room growth prop/unlock, stage-
  equivalence test across renderers, clickable in-world monitor product viewer
  (resizable/fullscreen), distinct A/B alternatives pick.
- Existing open cards HS-073/074/075 (idea system/packs) still stand; they are
  adjacent and not replaced by the stage slice.
