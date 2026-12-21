# Tycoon genre research — formula, Game Dev Tycoon, and what it means for HardlyDeveloping

Research pass requested 2026-12-21 after the avatar-walk / mini-game pitch was rejected.
Sources are listed at the bottom.

## 1. What a tycoon game is

Business simulation games ("tycoon games") are games about **managing economic
processes** — building something, earning a resource, spending the surplus to expand
capacity, then optimizing the larger operation (Wikipedia, citing Rollings & Adams;
GameDesign.gg). Pure business sims are essentially **numeric** simulations that hold
the player's attention with **creative graphics and theme**. The player's actions
are closely tied to plausible consequences; depth comes from the simulation's
emergent behaviour. Micromanagement is a common emphasis, and the interface —
not a controllable avatar — is where the game is played. In Game Dev Tycoon, "all
the menus, where the game is actually played, are easy to navigate" (Hardcore Gaming
101).

**Player role:** "Players don't wait tables, sweep floors or prescribe medicine
themselves; they decide what to build, whom to hire and what to charge. The staff do
the work and the customers pay the bills. The organization runs itself according to
the rules the player sets up, and the player's job is to tune it into a machine with
positive cash flow, then make it bigger." (Ludo Atlas, Management Sim).
High-level decisions (what/who/pricing) stay manual; mid-level policy is set once and
runs; low-level execution is automated (Ludo Atlas §3.4).

**What this rules out:** a player-controlled avatar walking around and doing manual
labour (my earlier pitch) is a different genre shell — adventure / job-sim / arcade —
glued onto a tycoon. It steals the tycoon fantasy (being the boss who decides) and
replaces it with being the intern at the keyboard.

## 2. The formula

### Core loop

Build → earn → expand → optimize, repeated (GameDesign.gg). Each beat:

| Beat | What the player does | What must be visible |
|---|---|---|
| Invest | Spend on capacity, staff, upgrades, research | Cost and what it buys are clear |
| Produce | Start work, tune allocation/priorities, watch it run | Cause and effect within seconds |
| Cash in | Settle revenue, reviews, feedback | A celebratory, readable moment |
| Expand | Unlock new capabilities, places, layers | New toys + new problems, not just bigger numbers |
| Optimize | Rebalance ratios, kill bottlenecks | Numbers trace to visible causes |

### Nested time scales (Ludo Atlas §1)

- **Minute level** (seconds–tens of seconds): a unit completes, a payment lands —
  immediate sound and floating text.
- **Business-day level** (minutes): a day's operations settle into a report.
- **Stage level** (hours): a goal/unlock is reached — new facility, new mechanic.

The player is always somewhere in all three at once.

### Rules of the loop

- **Fast start, natural slowdown.** "The early loop is a sugar rush… momentum has to
  start in the first five minutes or you are dead." Growth should cost more and
  take longer as you scale (Polylusion).
- **Visible cause and effect.** "Bad ones are spreadsheets in a costume, good ones
  are slot machines pretending to be spreadsheets." Every action should visibly
  react on screen, not behind a stats screen. RCT guests are legible feedback
  signals; GDT's reviews are a learnable system (Polylusion).
- **No off-ramps / overlapping arcs.** Always have 2–3 things almost finished so
  there is never a clean stopping point (Polylusion). "Make sure something exciting
  is always 90 seconds away."
- **Layer complexity, gate rewards.** Start with 2–3 things; each mastered layer
  hands over a new toy/layer (Polylusion; Words by MH on GDT). Unlock gates, cost
  ladders, breathing stretches (Ludo Atlas §3.1).
- **Meaningful trade-offs.** Every decision should cost something; avoid one
  dominant strategy (Elite Studios; Hayao codex).
- **The player must be the active participant in growth.** "The system can grow of
  its own accord" → no reason to interfere (Rollings & Adams CMS chapter).
- **Positive feedback with brakes**; success raises expectations/costs/scrutiny so
  the target keeps moving (Hayao; GameDesign.gg).
- **Per-loop mini wins** + long arc (Polylusion). Weak endgame is a common flaw
  (Words by MH on GDT).
- **Dashboard discipline**: ≤5 key metrics, traceable cause and effect, one tiered
  alert at a time; the interface is the game (Ludo Atlas §3.3; Hayao).
- **Easy to understand, hard to master**; clear goal; visible progress; ownership
  ("I built this") (Gavlora).
- **Friction should be strategic/puzzle friction, never repetitive busywork**
  (Game Developer 2019).

### Economy

Sources → drains → converters (Rollings & Adams). Money is the spine; any secondary
resource (research, reputation, hype) must enable a trade-off no other resource can
express, and its conversion rule should be written down (Ludo Atlas §3.2).

## 3. Game Dev Tycoon as the reference case

### Actual format

- Started as a **turn-based, almost-no-graphics phone game**; pivoted to a
  **real-time isometric office-visible simulation** for Windows 8; algorithms were
  ported from turn-based to real-time (Greenheart 5th anniversary post). Wikipedia
  classifies it as a business simulation with isometric graphics.
- **The office is always visible** as set dressing. The player clicks to open
  contextual popup menus (Develop New Game, Research, Game Report, Game History).
  You do not control the founder; the founder sits at the desk and occasionally
  wiggles/types/stretches (Greenheart; Words by MH; TekRevue; Hardcore Gaming 101).
- **Making a game is configuration + time allocation**: topic, genre, platform,
  audience; then three development stages where the player allocates time among
  tasks (engine/design/tech/dialogue/level/AI) with sliders; design and tech points
  accrue as popping bubbles; bugs appear and must be cleaned before release
  (Alamantus; Words by MH; Bi The Dark Side; Destructoid; Wikipedia).
- **Release is the drama**: four fictional critics score out of 10 with comments
  and advice; sales arrive over subsequent days; a game report gives feedback on
  what worked; money climbs; research points unlock topics, tech, engines, new
  platforms/consoles; contracts; offices; hiring; R&D lab; Hardware Lab (Words by
  MH; Wikipedia; Hardcore Gaming 101).
- **Randomness keeps runs imperfect**: review scores roll like dice, staff output
  varies, staff occasionally stretch and pause productivity (Bi The Dark Side).
- **Negative loop**: making the same topic+genre back-to-back scores lower, forcing
  variety (Words by MH).

### Visual / whimsy formula (what makes it charming despite low-fi graphics)

- Deliberate art direction: replaced 3D-modeled characters with **cartoony 2D
  characters**; reworked level art to be **"more crisp, stylized, and colorful"**;
  ditched the cut-off wall look; **big readable text and minimal UI** (Greenheart
  post).
- **Set dressing as collectible humor**: parody consoles rendered with care;
  posters and figurines (DeLorean under a tarp in the garage, "MARS" DOOM poster,
  Super Meat Boy in the corporate office); parody companies/platforms and comedic
  market reports; random silly events (Hardcore Gaming 101; GamingBolt; Destructoid;
  TekRevue; Bi The Dark Side).
- **Autonomous character charm**: "vibrant and playful with a diverse cast of game
  development caricatures"; occasional wiggle/typing animations; bubbles that pop
  during development; "ca-ching" money sounds; cozy cells/garage/offices (Winterwind;
  TekRevue; Destructoid; Pixelated Geek).
- **Whimsy is in the theme, copy and feedback moments**, not in giving the player a
  body to walk around with. Reviews were a high point of charm (die-roll scores
  settling, funny fake outlets). Reviewers still complained there was "very little
  life or animation" in places (GameSkinny), so juice matters but sits on top of
  the management decisions.

### Why it hooks (and its known weak points)

- Teaching by experimentation + feedback: low starting complexity (one resource:
  money; one decision: make a game), reviews/reports teach the hidden rules,
  complexity drips in (research → contracts → audience → staff → engines → medium
  games) (Words by MH).
- Strong positive feedback loop: a hit funds bigger choices; a flop pressures you
  into cheap options or bank bailout.
- Weak points identified: complexity plateaus halfway, failure gives little
  learning, endgame is anticlimactic (Words by MH); visuals called bland by some
  (GameSkinny; Pixelated Geek 4/10 visuals).

## 4. Synthesis: the genre's fun formula

1. **You are the boss, not an avatar** — decisions, sliders, menus and time controls
   are your hands. Characters animate on their own.
2. **A living miniature stage** — always-visible stylized office/room that reacts
   to your decisions (posters, props, upgrades, employees, bits of comic business).
3. **A short, legible cause→effect chain** — act, then see the result within seconds
   (bubbles, coin ticks, review stamps, speech bubbles, room changes), not after
   digging into a table.
4. **A real decision at every beat** — trade-offs with costs (time vs quality vs
   money vs risk); not pressing Next Day.
5. **Overlapping mini-goals and unlocks** — something is always about to pop; each
   milestone hands over a new toy/layer.
6. **A learnable hidden simulation** — reviews/customers as feedback you get better
   at reading; randomness keeps runs imperfect.
7. **Theme + humor + ownership** — specific, funny client/reviewer/news copy,
   collectible room objects, visible growth from bare room to empire.

## 5. HardlyDeveloping vs the formula

What exists now (M1 slice): contracts, an offer list, day/week ticks, work points,
a review step, deliver/settle, ZIP export, portfolio, packs.

Gaps that make it feel like "a chore list / website":

- **No meaningful decision during production.** The only choice is which brief and
  an optional checkbox; then days tick on a timer or on clicking Next day.
- **No feedback spectacle.** Money changes in a ledger; reviews are a checklist;
  delivery is a button. Nothing pops, stamps, chimes or visibly changes in the room.
- **No ownership / growth toys.** The CSS room never changes; no unlocks, no
  collectibles, no upgrade ladder.
- **No humor or personality.** Copy is functional business prose, not funny clients,
  fictional reviewers, parody news or quirky props.
- **The interface is a two-column web form**, not a stage with the room always
  visible and contextual popups.
- **It is numeric without the creative graphics half** — the exact failure mode the
  genre definition warns about ("essentially numeric but try to hold the player's
  attention by using creative graphics").

## 6. Consequences for direction

- **Reject** the click-to-walk player avatar, "playable dollhouse" control scheme,
  and the arcade mini-game as the work verb. They contradict the tycoon role.
- **Keep 3D as core**: the 3D toy bedroom/office is the always-visible, stylized
  miniature stage that reacts, upgrades and charms. 3D carries the genre's visual
  half; it does not become a third-person game.
- **Keep the sim underneath** (deterministic, integer cents, contracts, packs,
  portfolio, export) and put the *game* on top of it:
  - decisions each beat (allocation sliders, quality/time trade-offs, optional
    scope, take/ship/cancel, pricing/expansion later);
  - autonomous founder/staff animations and room props fueled by state;
  - feedback moments with juice: review scores rolling in with stamps and
    comments, coin ticks into a cash jar, client reply bubbles, delivery parcel;
  - unlock/reward ladder visible in the room (stickers, plant, lamp, cat, better
    gear), plus milestone toys;
  - humor in briefs, fictional reviewers, and playful news/notes;
  - game-first UI: room always visible, chunky contextual popups on click, big
    readable text, minimal chrome, time controls.
- **The origin of the idea (user, 2026-12-21):** a mockup showing AI agents working
  in 3D as employees in different buildings across a city, with a city view, a
  building view and a station view, and people moving around showing what's going on.
  It also had a submenu (board, decisions, inbox, voice, work, settings, etc.).
  Game Dev Tycoon is an inspiration too. The agent making the site is represented as
  the person — the employee/dev — while the player plays the tycoon manager. Hiring
  agent-people and AI-persona clients is the bread and butter; the distinction is
  real playable/viewable/exportable results from the agents' work. It is about
  economy and AI building and gamified visuals of what the AI is making — not manual
  building/placing like some modern tycoon games. Take the zoomable living-world and
  management-submenu inspiration, not the mockup's concept/art/copy.
- **Whimsy budget** goes into: cartoony shapes/colors, character idle/stretch/
  cheer animations, floating bubbles/particles, stamps/coin pops/sounds, parody
  props, funny copy, toy-like upgrades. Not into controlling a body.
- **Not manual building/placing.** Decisions are economic and management-level
  (offers, scope, allocation, spend, hire/move, ship); props, rooms and buildings
  arrive from those decisions, not from dragging furniture or laying out a city.
- **Distinct edge: real results.** Employees are agent-persons and clients can be AI
  personas; the work they do produces a real playable/viewable/exportable artifact
  (starter -> Host ZIP now; approved live AI later), and the 3D stage is the gamified
  visual of what the AI is making.

## Sources

1. Business simulation game — Wikipedia (genre definition; cites Rollings & Adams
   2003 and Fundamentals of Game Design). https://en.wikipedia.org/wiki/Business_simulation_game
2. Game Dev Tycoon — Wikipedia (gameplay, isometric graphics, unlocks).
   https://en.wikipedia.org/wiki/Game_Dev_Tycoon
3. Greenheart Games, "Happy 5th Steam Release Anniversary" (2018) — prototype →
   real-time isometric office; cartoony 2D art; stylized colorful level art;
   minimal big-text UI. https://www.greenheartgames.com/2018/08/31/happy-5th-steam-release-anniversary/
4. Mark Heydenrych, "Game Dev Tycoon" design analysis — teaching, starting
   complexity, time allocation, research unlocks, feedback, feedback loops,
   endgame critique. https://wordsbymh.home.blog/2019/06/07/game-dev-tycoon/
5. Alamantus GameDev, "Game Dev Tycoon Teaches Workflow and Strategies" (2013) —
   time-allocation bar. https://gamedev.alamantus.com/post/52402846376/game-dev-tycoon-teaches-workflow-and-strategies
6. Bi The Dark Side, "Luck of the Game Dev Tycoon" — simple mechanics + dice
   scores + staff randomness + stretch animation. https://bithedarkside.wordpress.com/2016/07/30/luck-of-the-game-dev-tycoon/
7. Hardcore Gaming 101, "Game Dev Tycoon" — menus are where the game is played;
   visual references and props; charm and self-aware humor. https://hardcoregaming101.net/game-dev-tycoon/
8. Destructoid review — popping bubbles; consoles and posters as fun; animation
   critique. https://www.destructoid.com/reviews/review-game-dev-tycoon/
9. TekRevue review — lo-fi charm, limited wiggle/typing animation, ca-ching sounds,
   lovingly drawn platforms. https://www.tekrevue.com/game-dev-tycoon-review-minor-flaws-dont-kill-the-fun/
10. Winterwind review — minimal direct UI, vibrant playful studios, caricatures.
    https://www.winterwind-productions.com/game-dev-tycoon-review/
11. GamingBolt review — humor, parody consoles/companies, posters, market reports.
    https://gamingbolt.com/game-dev-tycoon-review
12. GameSkinny review — hooked after variety; critique of static visuals.
    https://www.gameskinny.com/reviews/game-dev-tycoon-retread-rip-off-or-rebirth/
13. Pixelated Geek review — scoring animations, clean menus, consoles as high point.
    https://pixelatedgeek.com/2013/09/review-game-dev-tycoon/
14. Chris McAulay, "What Developers Need to Know about Making a Management/Simulator"
    — Game Developer (2019): systems dependencies, strategic friction, testing.
    https://www.gamedeveloper.com/design/what-developers-need-to-know-about-making-a-management-simulator
15. Ludo Atlas, "Management Sim" — player as decider; three time scales; invest/
    produce/expand; gates, cost ladders, breathing stretches; dashboard; automation.
    https://huanmoovo.github.io/ludo-atlas/en/docs/genres/management/
16. Hayao Design Codex, "Management / Tycoon" — pillars, loop stack, interface is
    the game. https://hayao.dev/docs/codex/genre-management-tycoon
17. GameDesign.gg, "Simulation Game Design: Modeling Worlds Players Love to Manage"
    — build/earn/expand/optimize; sources/drains/converters; brakes.
    https://gamedesign.gg/articles/simulation-game-design/
18. Polylusion Games, "What Makes a Great Tycoon Game? A Design Analysis" —
    spreadsheets in costume vs slot machines; first five minutes; visible cause and
    effect; overlapping arcs; layering; customer simulation; failure modes.
    https://polylusion.com/blog/what-makes-great-tycoon-game
19. Elite Studios, "Beginner's Guide to Tycoon Games" — meaningful trade-offs.
    https://elitestudios.uk/blog/tycoon-games-beginners-guide/
20. Gavlora Games, "What Makes a Good Management Game?" — clear goals, visible
    outcomes, progression, ownership, easy to learn hard to master.
    https://gavloragames.com/blog/how-we-design-management-games
