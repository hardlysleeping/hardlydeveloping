<script lang="ts">
  import { onMount } from "svelte";
  import {
    genres,
    arcadeWeek,
    weeklyChart,
    results,
    arcadeOffer,
    returningFans,
    tournamentCost,
    tournamentDays,
    validTitle,
    type Genre,
  } from "../../../../packages/core/src/arcade.ts";
  import {
    activeProject,
    cashCents,
    teamProfile,
    type StudioState,
    type StudioOffer,
    type StudioAction,
    type StudioAllocationId,
  } from "../../../../packages/core/src/studio.ts";
  import { demand } from "../../../../packages/core/src/city.ts";
  import { PREVIEW_SANDBOX } from "../../../../packages/artifacts/src/preview.ts";
  import { formatCash as money } from "../renderers/readout.ts";
  let {
    studio,
    catalog,
    act,
    close,
    load,
    busy,
    launch,
    reduced,
    error,
  }: {
    studio: StudioState;
    catalog: StudioOffer[];
    act: (a: StudioAction) => Promise<boolean>;
    close: () => void;
    load: (id: string) => Promise<string>;
    busy: boolean;
    launch: boolean;
    reduced: boolean;
    error: string;
  } = $props();
  let dialog = $state<HTMLDialogElement>();
  onMount(() => dialog?.showModal());
  let genre = $state<Genre>("puzzle");
  let name = $state("");
  let pace = $state<StudioAllocationId>("balanced");
  let games = $derived(
    studio.projects.filter((p) => p.original?.launchDay).reverse(),
  );
  let selected = $state("");
  const game = $derived(games.find((p) => p.id === selected) ?? games[0]);
  const stats = $derived(game ? results(studio, game) : null);
  const offer = $derived(arcadeOffer(studio, catalog, genre));
  const returning = $derived(returningFans(studio, genre));
  const cost = $derived(genres[genre].budget);
  const cash = $derived(cashCents(studio));
  const work = $derived(
    offer.baseWorkPoints +
      offer.requiredFeatures.reduce((n, f) => n + f.workPoints, 0),
  );
  const profile = $derived(teamProfile(studio, pace));
  const days = $derived(Math.ceil(work / profile.workPointsPerDay));
  const event = $derived(
    arcadeWeek(studio.seed, Math.ceil((studio.day + days) / 7)),
  );
  const forecast = $derived(
    demand(
      studio.seed,
      Math.ceil((studio.day + days) / 7),
      genres[genre].market,
    ),
  );
  let newGame = $state(false);
  let playing = $state("");
  let loading = $state(false);
  let message = $state("");
  async function play(id: string) {
    loading = true;
    message = "";
    try {
      playing = await load(id);
    } catch {
      message = "Couldn’t open this saved build.";
    } finally {
      loading = false;
    }
  }
  async function fund() {
    if (
      await act({
        type: "accept_contract",
        briefId: offer.briefId,
        originalTitle: name.trim() || offer.title,
        allocation: pace,
      })
    ) {
      if (studio.paused) await act({ type: "set_paused", paused: false });
      close();
    }
  }
</script>

<dialog
  bind:this={dialog}
  class:reduced
  aria-label="Juniper Arcade"
  onclose={close}
>
  <header>
    <strong>★ Juniper Arcade</strong><button onclick={() => dialog?.close()}>
      Close
    </button>
  </header>
  {#if playing}
    <iframe
      title="Play saved release"
      sandbox={PREVIEW_SANDBOX}
      srcdoc={playing}
    ></iframe>
    <button class="go" onclick={() => (playing = "")}>Back to arcade</button>
  {:else}
    {@const creating = newGame || !game}
    <div class="marquee">
      <svg viewBox="0 0 320 70" aria-hidden="true" shape-rendering="crispEdges">
        <path fill="#191533" d="M0 53h320v17H0z" />
        {#each [0, 1, 2, 3, 4] as i (i)}
          <g
            transform={"translate(" + (15 + i * 63) + ",6)"}
            fill={["#ff7896", "#68f0db", "#ffda65", "#a199ff", "#ff7896"][i]}
          >
            <path d="M0 0h38v11h-4v18h5v6h-3v23H2V35H0v-6h4V11H0Z" />
            <path fill="#30204b" d="M3 3h32v5H3zm4 8h24v17H7zm0 27h24v20H7z" />
            <path d="M12 17h4v-3h6v3h4v7h-3v-3h-8v3h-3zM16 41h6v5h-6Z" />
            <path fill="white" d="M6 5h15v1H6zm2 26h6v2H8zm19 0h3v2h-3z" />
          </g>
        {/each}
        {#each Array(creating ? 2 : Math.min(12, Math.ceil((stats?.fans ?? 0) / 10))) as _, i (i)}
          <g
            transform={"translate(" +
              (10 + ((i * 73) % 290)) +
              "," +
              (31 + (i % 3) * 4) +
              ")"}
          >
            <g class="fan" style:animation-delay={-i * 0.23 + "s"}>
              <path
                fill="#140f2e"
                d="M1 0h12v3h3v10h-3v3h-2v14H8v-7H6v7H2V16H0V4h1z"
              />
              <path fill="#ffbf92" d="M3 9h11v5H3z" />
              <path
                fill={["#e68cff", "#ff835d", "#57c1f8", "#fff477"][i % 4]}
                d="M2 14h10v9H2zM0 0h12v5H0z"
              />
            </g>
          </g>
        {/each}
      </svg>
    </div>
    {#if message || error}<p role="alert">{message || error}</p>{/if}
    {#if creating}
      <small>YOUR OWN GAME · {money(cash)} AVAILABLE</small>
      <h2>Fund a release</h2>
      <p>
        Pay for the build now. Earn sales at launch and for six more weeks. You
        keep the game even after sales end.
      </p>
      <div class="options">
        {#each ["puzzle", "games"] as id (id)}
          {@const g = genres[id as Genre]}
          <button
            aria-pressed={genre === id}
            onclick={() => (genre = id as Genre)}
          >
            <strong>{g.label} · {money(g.budget)}</strong><br />{id === "puzzle"
              ? "Steady crowd"
              : "Big swings"} · {money(g.price)}/copy
          </button>
        {/each}
      </div>
      <label>
        Game title<input
          maxlength="30"
          placeholder={offer.title}
          bind:value={name}
        />
      </label>
      <p>{offer.need}</p>
      <div class="options">
        {#each ["rush", "balanced", "craft"] as id (id)}
          {@const choice = teamProfile(studio, id as StudioAllocationId)}
          <button
            aria-pressed={pace === id}
            onclick={() => (pace = id as StudioAllocationId)}
          >
            {choice.label}<br />{Math.ceil(work / choice.workPointsPerDay)}d · {Math.round(
              choice.qualityBps / 100,
            )}%
          </button>
        {/each}
      </div>
      <div class="news">
        <strong>★ {event.name} · Day {studio.day + days}</strong>
        <span>{event.tip} {forecast}% demand.</span>
        <span>
          Rival to beat · {event.chart[0].title} ({event.chart[0].copies} copies)
        </span>
      </div>
      <p>Cancel and you lose the budget.</p>
      {#if returning}<p class="quote">
          ★ {returning} returning fans will buy on launch day. Fans favor their favorite
          genre.
        </p>{/if}
      {#if activeProject(studio)}<p>
          Finish your current build to free up your desk.
        </p>
      {:else if cost > cash}<p>
          Earn another {money(cost - cash)} to fund this game.
        </p>
      {:else if name.trim() && !validTitle(name.trim())}<p>
          Start with a letter or number. Use letters, numbers, spaces or . ! ? :
          -
        </p>{/if}
      <button
        class="go"
        disabled={busy ||
          !!activeProject(studio) ||
          cost > cash ||
          !validTitle(name.trim() || offer.title)}
        onclick={fund}
      >
        Fund {name.trim() || offer.title} · {money(cost)}
      </button>
      {#if games.length}<button onclick={() => (newGame = false)}>
          Back to releases
        </button>{/if}
    {:else if game && stats}
      {@const opening = stats.sales[0]}
      {@const g = genres[game.original!.genre]}
      {#if games.length > 1}
        <label>
          Cabinet<select
            value={game.id}
            disabled={loading}
            onchange={(e) => {
              selected = e.currentTarget.value;
              message = "";
            }}
          >
            {#each games as item (item.id)}<option value={item.id}>
                {item.title} · Day {item.original?.launchDay}
              </option>{/each}
          </select>
        </label>
      {/if}
      {#key game.id}
        <small>
          {launch &&
          game === games[0] &&
          studio.day === game.original?.launchDay
            ? "★ LAUNCH DAY ★"
            : "NOW PLAYING"} · {g.label}
          · {stats.demand}% opening demand
        </small>
        <h2>{game.title}</h2>
        {#if game.original?.returning}<small>
            ★ {game.original.returning} returning fans on opening day
          </small>{/if}
        <p class="quote">
          “{stats.review}”
          <strong>· {Math.round(game.qualityBps / 100)}% quality</strong>
        </p>
        <div class="tally" aria-live="polite">
          <div><b>{stats.gross / g.price}</b>Copies</div>
          <div><b>{stats.fans}</b>Fans</div>
          <div>
            <b class:loss={stats.profit < 0}>{money(stats.profit)}</b>Profit
          </div>
        </div>
        {#if game.original?.direction}
          {@const week = stats.sales.at(-1)?.week ?? studio.week}
          {@const chart = weeklyChart(studio, week)}
          {@const rank =
            chart.findIndex((row) => row.projectId === game.id) + 1}
          <details class="standings" open={launch && week === studio.week}>
            <summary>Week {week} chart · #{rank} {game.title}</summary>
            {#each chart as row, i (row.projectId || row.studio)}
              <div
                class:mine={row.projectId === game.id}
                style:--delay={i * 70 + "ms"}
              >
                <strong>#{i + 1}</strong><span>
                  {row.title} <em>· {row.studio}</em>
                </span><strong>{row.copies}</strong>
              </div>
            {/each}
          </details>
          <small>
            {stats.event.name} · {stats.beatRival
              ? "★ Beat all rivals! +25 fans"
              : "Opening target was " +
                (stats.event.chart[0].copies + 1) +
                " copies"}
          </small>
        {/if}
        <div class="chart" aria-label="Sales by week">
          {#each ["Open", "W1", "W2", "W3", "W4", "W5", "W6"] as label, i (i)}
            {@const sale = stats.sales[i]}
            <div>
              <span>{sale ? money(sale.cents) : "–"}</span><i
                style:height={sale
                  ? Math.max(
                      4,
                      (44 * sale.cents) /
                        Math.max(...stats.sales.map((s) => s.cents)),
                    ) + "px"
                  : "2px"}
              ></i>{label}
            </div>
          {/each}
        </div>
        <p>
          {money(opening?.cents ?? 0)} on opening day · {money(stats.gross)} total
          sales · {stats.next
            ? "Next payout on day " + stats.next
            : "Sales complete"}
        </p>
        <button
          class="go"
          disabled={loading}
          onclick={() => play(game.approvedVersionId!)}
        >
          ▶ Play {game.title}
        </button>
      {/key}
      {#if game.original?.tournamentDay}
        <p>
          ★ Tournament held on day {game.original.tournamentDay}. Boosted sales
          through day {Math.min(stats.end, game.original.tournamentDay + 13)}.
        </p>
      {:else if studio.day + tournamentDays <= stats.end}
        <p>
          Host one tournament to boost sales for up to two weeks. {activeProject(
            studio,
          )
            ? "Finish your current job first."
            : cash < tournamentCost
              ? "You need more prize money."
              : ""}
        </p>
        <button
          class="wide"
          disabled={busy || cash < tournamentCost || !!activeProject(studio)}
          onclick={() => act({ type: "host_tournament", projectId: game.id })}
        >
          Host tournament · {money(tournamentCost)} + {tournamentDays} days
        </button>
      {/if}
      <div class="options">
        <button disabled={busy || loading} onclick={() => (newGame = true)}>
          + New release
        </button>
        {#if stats.next && !activeProject(studio)}<button
            disabled={busy}
            onclick={() => act({ type: "advance_week" })}
          >
            Advance week
          </button>{/if}
      </div>
    {/if}
  {/if}
</dialog>

<style>
  dialog {
    box-sizing: border-box;
    margin: auto;
    padding: 16px;
    width: min(94vw, 530px);
    max-height: 94dvh;
    overflow: auto;
    background: #292347;
    color: #fff6da;
    font: 600 14px/1.35 system-ui;
    border: 4px solid #16142e;
    border-radius: 20px;
    box-shadow:
      inset 0 0 0 3px #877ec3,
      0 8px #17112f;
    overflow-wrap: anywhere;
  }
  dialog::backdrop {
    background: #17112fc9;
    backdrop-filter: blur(4px);
  }
  b.loss {
    color: #ff99aa;
  }
  header,
  .options,
  .tally,
  .chart {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  header strong {
    font-size: 18px;
    color: #ffda65;
    text-shadow: 0 3px #7d3563;
  }
  button,
  input,
  select {
    border: 2px solid #13112f;
    background: #fff4d7;
    border-radius: 10px;
    box-shadow: 0 3px #13112f;
    color: #232041;
    padding: 9px;
    font: 800 13px/1.35 system-ui;
    min-height: 40px;
    cursor: pointer;
  }
  button:hover {
    filter: brightness(1.08);
  }
  button:active {
    transform: translateY(2px);
  }
  button:disabled {
    opacity: 0.6;
    cursor: default;
  }
  button[aria-pressed="true"] {
    background: #ffda65;
  }
  .go,
  .wide,
  input,
  select {
    width: 100%;
    box-sizing: border-box;
    margin: 5px 0 9px;
  }
  input {
    cursor: text;
  }
  .go {
    background: #78ebcb;
    font-size: 16px;
    overflow-wrap: anywhere;
  }
  .options {
    margin: 10px 0;
    align-items: stretch;
  }
  .options button {
    flex: 1;
    padding: 8px 3px;
  }
  small,
  label {
    color: #ffda65;
    font-weight: 900;
    letter-spacing: 0.05em;
  }
  h2 {
    font-size: clamp(22px, 5vw, 32px);
    margin: 3px 0 5px;
    line-height: 1.1;
  }
  p {
    margin: 7px 0 10px;
  }
  .marquee {
    margin: 12px 0;
    border-radius: 10px;
    background: repeating-linear-gradient(
      -45deg,
      #583574 0 10px,
      #512e68 10px 20px
    );
    overflow: hidden;
  }
  svg {
    display: block;
    width: 100%;
  }
  .news,
  .standings {
    padding: 10px 12px;
    background: #191433;
    border-radius: 10px;
    margin: 9px 0;
    font-size: 13px;
  }
  .news {
    display: grid;
    gap: 5px;
  }
  .news strong,
  .standings summary {
    color: #ffda65;
    font-weight: 900;
  }
  .standings summary {
    cursor: pointer;
  }
  .standings div {
    display: grid;
    grid-template-columns: 28px 1fr auto;
    align-items: center;
    gap: 4px;
    padding: 4px 6px;
    border-radius: 6px;
    animation: rise 0.3s ease both;
    animation-delay: var(--delay);
  }
  .standings em {
    font-size: 11px;
    font-style: normal;
    opacity: 0.86;
  }
  .standings .mine {
    background: #82e6c2;
    color: #221c41;
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
  .reduced .standings div {
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .standings div {
      animation: none;
    }
  }
  .quote {
    color: #f6cee8;
  }
  .tally {
    padding: 9px 5px;
    background: #15122f;
    border-radius: 10px;
    text-align: center;
    font-size: 12px;
  }
  .tally div,
  .chart div {
    flex: 1;
  }
  b {
    display: block;
    color: #7af6d6;
    font-size: clamp(17px, 4vw, 23px);
  }
  .chart {
    align-items: end;
    margin: 14px 0;
    font-size: clamp(9px, 2.5vw, 12px);
    text-align: center;
    color: #e1daf9;
    gap: 2px;
  }
  .chart i {
    display: block;
    margin: 4px auto;
    background: #f99bba;
    border-radius: 3px;
    width: 75%;
    transform-origin: bottom;
    animation: grow 0.45s ease-out;
  }
  iframe {
    width: 100%;
    height: 60dvh;
    border: 0;
    background: white;
    border-radius: 10px;
    margin: 12px 0;
  }
  .fan {
    animation: bob 0.8s steps(2) infinite alternate;
  }
  @keyframes grow {
    from {
      transform: scaleY(0);
    }
  }
  @keyframes bob {
    to {
      transform: translateY(-4px);
    }
  }
  .reduced .fan,
  .reduced .chart i {
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .fan,
    .chart i {
      animation: none;
    }
  }
</style>
