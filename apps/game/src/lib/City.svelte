<script lang="ts">
  import Port from "./Port.svelte";
  import {
    addresses,
    finishes as paints,
    type Site,
  } from "../renderers/port.ts";
  import {
    sectors,
    puzzle,
    properties,
    demand,
    quote,
    parseBlueprint,
    companyOffer,
    type Blueprint,
  } from "../../../../packages/core/src/city.ts";
  import {
    team,
    season,
    branchProfile,
    officeId,
  } from "../../../../packages/core/src/career.ts";
  import {
    latestReception,
    receptionSummary,
  } from "../../../../packages/core/src/reception.ts";
  import {
    cashCents,
    activeProject,
    teamProfile,
    type StudioAction,
    type StudioOffer,
    type StudioState,
  } from "../../../../packages/core/src/studio.ts";
  import { formatCash as money } from "../renderers/readout.ts";
  let {
    studio,
    catalog,
    unlocked,
    session,
    provider,
    busy,
    act,
    leave,
    reduced,
    openArcade,
    wailerOpen,
    unread,
    openWailer,
    closeWailer,
  }: {
    studio: StudioState;
    catalog: StudioOffer[];
    unlocked: boolean;
    session: string;
    provider: string;
    busy: boolean;
    act: (a: StudioAction) => Promise<boolean>;
    leave: (id?: string) => void;
    reduced: boolean;
    openArcade: () => void;
    wailerOpen: boolean;
    unread: boolean;
    openWailer: () => void;
    closeWailer: () => void;
  } = $props();
  let weekStart = $state<number | null>(null);
  async function advanceWeek() {
    const index = studio.ledger.length;
    if (await act({ type: "advance_week" })) weekStart = index;
  }
  let selected = $state("");
  let opened = $state("");
  let inspector = $state<HTMLElement>();
  const defaultNames = ["Juniper Works", "Juniper Works 2"];
  function choose(id: string) {
    if (id === "wailer") return openWailer();
    if (pending || busy) return;
    if (id === "home") return leave();
    if (id === "arcade") return openArcade();
    if ((id === "north" || id === "south") && defaultNames.includes(plan.name))
      plan = {
        ...plan,
        name: id === "north" ? "Juniper Works" : "Juniper Works 2",
      };
    selected = id;
    message = "";
    opened = "";
    weekStart = null;
    inspector?.scrollTo(0, 0);
  }
  let sites = $derived.by((): Site[] =>
    addresses.map((a) => {
      const id = a.id;
      const prop = built.find((p) => p.id === id);
      const info = prop?.sector ?? sectors.find((s) => s.id === id);
      const job = studio.projects.find(
        (j) => j.contractStatus === "active" && officeId(j.briefId) === id,
      );
      const custom =
        prop?.blueprint ?? (selected === id && vacant ? plan : undefined);
      const market =
        info?.id === "games" && selected === id && puzzleSelected
          ? puzzle
          : info;
      return {
        ...a,
        height: custom ? custom.floors * 14 + 49 : a.height,
        label:
          prop?.blueprint?.name ??
          info?.label ??
          (id === "station"
            ? "Juniper Station"
            : id === "home"
              ? "Studio"
              : id === "arcade"
                ? "Juniper Arcade"
                : id === "wailer"
                  ? "Wailer"
                  : id === "north"
                    ? "Lot 01"
                    : "Lot 02"),
        plan: custom,
        activity: job
          ? job.status === "developing"
            ? (staff.roster
                .find((h) => h.id === job.specialist)
                ?.name.split(" ")[0] ?? "Team") + " working"
            : "Review ready"
          : undefined,
        change:
          weekStart === null
            ? 0
            : studio.ledger
                .slice(weekStart)
                .filter(
                  (e) =>
                    e.week === studio.week &&
                    (id === "home"
                      ? e.type === "rent" || e.type === "wage"
                      : id === "arcade"
                        ? e.type === "product_sale"
                        : e.id === "led_upkeep_" + id + "_" + studio.week),
                )
                .reduce((n, e) => n + e.cents, 0),
        owned: !!prop,
        progress: job
          ? job.status === "developing"
            ? Math.floor((job.work.spent * 100) / job.workPoints)
            : 100
          : undefined,
        demand: market
          ? Math.max(
              1,
              demand(studio.seed, studio.week, market) + reception.demandBoost,
            )
          : undefined,
        rising: market
          ? Math.max(
              1,
              demand(studio.seed, studio.week + 1, market) +
                reception.demandBoost,
            ) >
            Math.max(
              1,
              demand(studio.seed, studio.week, market) + reception.demandBoost,
            )
          : undefined,
      };
    }),
  );
  let plan = $state<Blueprint>({
    name: "Juniper Works",
    sector: "social",
    roof: "garden",
    color: "mint",
    floors: 2,
  });
  let idea = $state("");
  let message = $state("");
  let pending = $state(false);
  let built = $derived(properties(studio));
  let staff = $derived(team(studio));
  let reception = $derived(receptionSummary(studio));
  let reaction = $derived(latestReception(studio)?.staffReactions[0] ?? null);
  let receptionDemand = $derived(
    (reception.demandBoost >= 0 ? "+" : "") + reception.demandBoost + "%",
  );
  let owned = $derived(built.find((p) => p.id === selected));
  const officeJob = $derived(
    studio.projects.find(
      (j) => j.contractStatus === "active" && officeId(j.briefId) === selected,
    ),
  );
  let vacant = $derived(
    !owned && (selected === "north" || selected === "south"),
  );
  let comparison = $derived(quote(plan));
  let puzzleSelected = $state(false);
  let business = $derived(
    owned?.sector ??
      sectors.find((s) => s.id === selected) ??
      comparison.comparable,
  );
  let sector = $derived(
    business.id === "games" && puzzleSelected ? puzzle : business,
  );
  let floors = $derived(owned?.blueprint?.floors ?? (vacant ? plan.floors : 0));
  let cost = $derived(vacant ? comparison.price : sector.price);
  let weekly = $derived(owned?.weekly ?? Math.round(cost / 4000) * 100);
  let cash = $derived(cashCents(studio));
  let current = $derived(activeProject(studio));
  let outlook = $derived(
    Array.from({ length: 7 }, (_, i) =>
      Math.max(
        1,
        demand(studio.seed, studio.week + i, sector) + reception.demandBoost,
      ),
    ),
  );
  let offer = $derived(
    companyOffer(
      studio,
      catalog,
      sector,
      season(studio).total,
      staff.days,
      selected,
      floors,
    ),
  );
  let days = $derived(
    Math.ceil(
      (offer.baseWorkPoints +
        offer.requiredFeatures.reduce((n, f) => n + f.workPoints, 0)) /
        teamProfile(studio, "balanced").workPointsPerDay,
    ),
  );
  let upkeep = $derived(
    7500 + staff.payroll + built.reduce((n, p) => n + p.weekly, 0),
  );
  async function design() {
    pending = true;
    message = "Drawing plans…";
    try {
      const response = await fetch("/api/building", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Session": session,
        },
        body: JSON.stringify({
          id: "job_" + crypto.randomUUID(),
          approve: true,
          idea,
        }),
        signal: AbortSignal.timeout(35000),
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      plan = parseBlueprint(result.design);
      message =
        "Plan ready · " +
        (result.tokens ?? "Unknown") +
        " tokens. Review your quote before building.";
    } catch {
      message =
        "No usable plan returned. Edit the local design or try again later.";
    } finally {
      pending = false;
    }
  }
  async function acquire() {
    try {
      const action: StudioAction = vacant
        ? {
            type: "acquire",
            building: selected,
            blueprint: parseBlueprint(plan),
          }
        : { type: "acquire", building: selected };
      if (await act(action)) {
        opened = selected;
        message = "Open for business! Your first brief is ready.";
        inspector?.scrollTo(0, 0);
      }
    } catch (e) {
      message = String(e);
    }
  }
</script>

<section class="city" aria-label="City map">
  <Port
    {sites}
    {selected}
    {choose}
    {opened}
    {unlocked}
    day={studio.day}
    {reduced}
    disabled={busy || pending}
  />
  <header>
    <strong>Port Juniper</strong>
    <span>{built.length} / 8 owned · {money(upkeep)}/wk costs</span>
    <span data-testid="city-reception">
      {reception.releases
        ? `★ ${reception.fans} fans · ${reception.label} · offers ${receptionDemand} demand`
        : "No releases yet · offers at list demand"}
    </span>
    {#if reaction}
      <span class="reaction" data-testid="city-reaction">
        {reaction.name}: {reaction.line}
      </span>
    {/if}
    <button
      class="wailer-city-toggle"
      type="button"
      data-testid="wailer-toggle-city"
      aria-pressed={wailerOpen}
      aria-expanded={wailerOpen}
      aria-label={wailerOpen ? "Close Wailer feed" : "Open Wailer feed"}
      onclick={() => (wailerOpen ? closeWailer() : openWailer())}
    >
      Wailer
      {#if unread && !wailerOpen}
        <span class="unread-dot" aria-hidden="true"></span>
      {/if}
    </button>
  </header>
  {#if !selected}
    <footer>
      <span class="hint">Drag to explore · Pick a building</span>
      <button disabled={busy || !!current || pending} onclick={advanceWeek}>
        Next week · −{money(upkeep)}
      </button>
    </footer>
  {:else if selected !== "station"}
    <aside bind:this={inspector} aria-label="Property details">
      <button
        class="close"
        aria-label="Close property"
        disabled={pending || busy}
        onclick={() => choose("")}
      >
        ×
      </button>
      {#if message}<strong class="message" role="status">{message}</strong>{/if}
      {#if vacant}
        <small>Vacant lot · {selected === "north" ? "01" : "02"}</small>
        <h2>Design an office</h2>
        <label>
          Company name<input maxlength="22" bind:value={plan.name} />
        </label>
        <div class="fields">
          <label>
            Specialty<select bind:value={plan.sector}>
              {#each sectors as s (s.id)}<option value={s.id}>
                  {s.label}
                </option>{/each}
            </select>
          </label>
          <label>
            Scale<select bind:value={plan.floors}>
              {#each [2, 3, 4] as n (n)}<option value={n}>
                  {n} floors
                </option>{/each}
            </select>
          </label>
          <label>
            Roof<select bind:value={plan.roof}>
              {#each ["garden", "dome", "spire"] as r (r)}<option>
                  {r}
                </option>{/each}
            </select>
          </label>
          <label>
            Finish<select bind:value={plan.color}>
              {#each Object.keys(paints) as c (c)}<option>{c}</option>{/each}
            </select>
          </label>
        </div>
        {#if session && unlocked}
          <label>
            Optional AI architect<input
              maxlength="120"
              placeholder="A mint games studio with a dome"
              bind:value={idea}
            />
          </label>
          <p>
            Sends only this idea to {provider}. Up to 200 output tokens at your
            provider rate.
          </p>
          <button onclick={design} disabled={pending || idea.trim().length < 3}>
            Approve one paid building design
          </button>
        {:else}<small>
            {unlocked
              ? "Local editor · AI architect needs a configured provider"
              : "Explore the local editor now. Construction opens after your first portfolio."}
          </small>{/if}
        <p>
          {sector.name} costs {money(sector.price)}. Each floor adds 10% to cost
          and 5% to fees.
        </p>
      {:else}
        <small>{owned ? "Owned" : "For sale"} · {business.label}</small>
        {#if business.id === "games"}
          <div class="fields">
            <button
              aria-pressed={!puzzleSelected}
              onclick={() => (puzzleSelected = false)}
            >
              Arcade
            </button>
            <button
              aria-pressed={puzzleSelected}
              onclick={() => (puzzleSelected = true)}
            >
              Puzzle
            </button>
          </div>
        {/if}
        <h2>{owned?.name ?? sector.name}</h2>
        <strong>
          {sector.swing < 10
            ? "Steady demand"
            : sector.swing > 40
              ? "Hit driven"
              : "Seasonal"} · {outlook[0]}% today
        </strong>
        <svg
          class="trend"
          viewBox="0 0 300 72"
          role="img"
          aria-label={"Weekly demand forecast " +
            outlook.join(", ") +
            " percent"}
        >
          <path
            d="M0 36H300"
            stroke="currentColor"
            opacity=".4"
            stroke-dasharray="4 4"
          />
          <polyline
            points={outlook
              .map((v, i) => [6 + i * 48, 36 - (v - 100) * 0.5].join(","))
              .join(" ")}
            stroke="var(--accent)"
            stroke-width="3"
            fill="none"
          />
          {#each outlook as v, i (i)}<circle
              cx={6 + i * 48}
              cy={36 - (v - 100) * 0.5}
              r={i ? 3 : 5}
              fill="var(--accent)"
            />{/each}
        </svg>
        <p>
          Week {studio.week} → {studio.week + 6} · Next week {outlook[1]}%. Fees
          lock when you sign.
        </p>
      {/if}
      {#if officeJob}
        <div class="job">
          <strong>{officeJob.title}</strong>
          <p>
            {staff.roster.find((h) => h.id === officeJob.specialist)?.name ??
              "Your studio"} · {officeJob.status === "developing"
              ? "Building"
              : "Ready to review"}
          </p>
          <progress
            aria-label={officeJob.title}
            value={officeJob.work.spent}
            max={officeJob.workPoints}
          ></progress>
          <button onclick={() => leave()}>Return to studio</button>
        </div>
      {:else}
        <div class="job">
          <strong>{sector.product} · {money(offer.feeCents)}</strong>
          <p>{sector.need}</p>
          <small>
            {days} days at balanced pace · {sector.points} extra pts for {sector.task.toLowerCase()}
          </small>
        </div>
        <strong>{money(weekly)}/week upkeep</strong>
        {#if owned}
          <button
            disabled={!!current || busy}
            onclick={() => leave(offer.briefId)}
          >
            Open brief
          </button>
          <strong>Delegate to this office</strong>
          <p>
            Start a second build. Assigned staff leave your room until you take
            their build for review. Wages continue.
          </p>
          {#each staff.roster.filter((h) => h.level > 0) as hire (hire.id)}
            {@const profile = branchProfile(hire.id, hire.level)}
            {@const work =
              offer.baseWorkPoints +
              offer.requiredFeatures.reduce((a, f) => a + f.workPoints, 0)}
            <button
              disabled={busy || !!hire.assignment}
              onclick={async () => {
                if (
                  await act({
                    type: "accept_contract",
                    briefId: offer.briefId,
                    specialist: hire.id,
                  })
                )
                  message =
                    hire.name + " started work. Advance time in the studio.";
              }}
            >
              {hire.assignment
                ? hire.name + " · Busy"
                : "Assign " +
                  hire.name +
                  " · " +
                  Math.ceil(work / profile.workPointsPerDay) +
                  "d · " +
                  profile.qualityBps / 100 +
                  "%"}
            </button>
          {:else}<small>
              Hire your first specialist in the studio journal.
            </small>{/each}
        {:else}
          <button
            disabled={!unlocked || !!current || cash < cost || busy || pending}
            onclick={acquire}
          >
            {vacant ? "Construct" : "Buy"} · {money(cost)}
          </button>
          <small>
            {!unlocked
              ? "Ship all four first commissions to unlock property."
              : cash < cost
                ? money(cost - cash) + " more needed"
                : money(cash - cost) + " left after purchase"}
          </small>
        {/if}
        {#if !owned && cash >= cost && cash - cost < upkeep + weekly}<p>
            Less than a week of costs left after purchase. Sign a job for a
            deposit.
          </p>{/if}
        {#if current && !owned}<p>Finish your current job first.</p>{/if}{/if}
    </aside>
  {/if}
</section>

<style>
  .city {
    position: absolute;
    inset: 0;
    overflow: clip;
    color: var(--ink);
    background: #53bdd0;
  }
  header {
    position: absolute;
    top: 12px;
    left: 18px;
    color: white;
    display: grid;
    gap: 4px;
    pointer-events: none;
  }
  header strong {
    font: 1000 clamp(23px, 2.5vw, 37px)/1 system-ui;
    letter-spacing: -1px;
    -webkit-text-stroke: 5px var(--ink);
    paint-order: stroke fill;
    text-shadow: 0 4px var(--ink);
    color: #ffe085;
  }
  header span,
  .hint {
    font-size: 13px;
    font-weight: 800;
    width: fit-content;
    padding: 4px 8px;
    color: #fff9e6;
    background: var(--ink);
    border-radius: 7px;
  }
  header span {
    max-width: min(70vw, 520px);
    line-height: 1.3;
  }
  header .reaction {
    font-weight: 700;
    background: #3b2a45e6;
  }
  header .wailer-city-toggle {
    pointer-events: auto;
    position: relative;
    justify-self: start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: fit-content;
    min-height: 30px;
    padding: 5px 10px;
    border: 2px solid var(--ink);
    border-radius: 8px;
    background: var(--paper);
    color: var(--ink);
    font: 850 13px/1.1 system-ui;
    box-shadow: 0 2px var(--ink);
    cursor: pointer;
  }
  header .wailer-city-toggle:hover {
    color: var(--accent);
  }
  header .wailer-city-toggle .unread-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #e0483e;
    box-shadow: 0 0 0 2px var(--paper);
  }
  aside {
    position: absolute;
    top: 82px;
    bottom: auto;
    right: 16px;
    width: min(378px, 36%);
    box-sizing: border-box;
    max-height: calc(100% - 106px);
    overflow: auto;
    overscroll-behavior: contain;
    border: var(--shell);
    border-radius: 18px;
    box-shadow:
      var(--lift),
      0 12px 18px #20264942;
    background: var(--panel);
    color: var(--panel-fg);
    padding: 18px;
  }
  .close {
    position: sticky;
    top: 0;
    justify-self: end;
    grid-row: 1;
    grid-column: 1;
    z-index: 1;
    color: var(--ink);
    background: var(--paper);
    border: 2px solid var(--ink);
    width: 36px;
    height: 36px;
    font-size: 24px;
    padding: 0;
    line-height: 1;
  }
  aside > small:first-of-type {
    grid-row: 1;
    grid-column: 1;
    align-self: center;
    padding-right: 42px;
  }
  .message {
    color: var(--accent);
    font-size: 14px;
  }
  h2 {
    font-size: 24px;
    line-height: 1.1;
    letter-spacing: -0.8px;
  }
  small,
  label {
    color: var(--muted);
    font-size: 13px;
  }
  footer {
    position: absolute;
    bottom: 18px;
    right: 18px;
    left: 180px;
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: end;
    pointer-events: none;
  }
  footer button {
    pointer-events: auto;
    background: var(--gold);
    color: var(--ink);
    border: var(--shell);
    box-shadow: var(--lift);
    font-weight: 850;
  }
  .hint {
    position: absolute;
    right: calc(50vw - 18px);
    transform: translateX(50%);
    white-space: nowrap;
  }
  @media (max-width: 850px) {
    .hint {
      display: none;
    }
  }
  button,
  input,
  select {
    box-sizing: border-box;
    font: inherit;
    font-size: 14px;
    font-weight: 650;
    padding: 10px;
    border-radius: 10px;
    border: 1px solid var(--line);
    max-width: 100%;
    min-width: 0;
  }
  button {
    cursor: pointer;
    background: var(--accent);
    color: var(--on-accent);
  }
  button:disabled {
    opacity: 0.62;
    cursor: default;
  }
  .fields button[aria-pressed="false"] {
    background: var(--bg);
    color: var(--fg);
  }
  aside,
  label {
    display: grid;
    gap: 10px;
  }
  h2,
  p {
    margin: 0;
  }
  p {
    font-size: 14px;
    line-height: 1.45;
  }
  .job {
    padding: 13px;
    background: var(--bg);
    border-radius: 12px;
    display: grid;
    gap: 7px;
  }
  .trend {
    width: 100%;
    max-height: 68px;
  }
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  label {
    min-width: 0;
    gap: 4px;
  }
  input,
  select {
    background: var(--bg);
    color: var(--fg);
    width: 100%;
  }

  @media (max-width: 760px) {
    header {
      left: 10px;
      top: calc(110px + env(safe-area-inset-top, 0px));
      gap: 5px;
      max-width: calc(100vw - 20px);
    }
    header strong {
      font-size: 21px;
      -webkit-text-stroke-width: 3px;
    }
    header span {
      font-size: 11px;
      padding: 3px 6px;
      max-width: calc(100vw - 20px);
    }
    header .wailer-city-toggle {
      min-height: 44px;
      min-width: 44px;
      padding: 9px 12px;
      font-size: 13px;
    }
    aside {
      position: fixed;
      inset: auto 0 0 0;
      top: auto;
      right: 0;
      left: 0;
      bottom: 0;
      z-index: 12;
      width: 100%;
      max-height: min(68dvh, calc(100dvh - 90px));
      padding: 14px 12px
        calc(16px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)));
      gap: 10px;
      border-radius: 16px 16px 0 0;
      border-bottom: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      box-shadow: 0 -12px 40px #20264942;
    }
    aside .close {
      width: 44px;
      height: 44px;
      min-height: 44px;
      font-size: 26px;
      padding: 0;
    }
    aside > small:first-of-type {
      padding-right: 52px;
      font-size: 12px;
    }
    aside h2 {
      font-size: 22px;
    }
    aside p {
      font-size: 13px;
      line-height: 1.4;
    }
    aside small,
    aside label {
      font-size: 13px;
    }
    aside input,
    aside select {
      font-size: 16px;
      min-height: 44px;
      padding: 10px 12px;
    }
    aside button,
    .job button {
      min-height: 44px;
    }
    aside > button:not(.close),
    .job button {
      width: 100%;
      padding: 10px 12px;
      font-size: 14px;
    }
    .fields {
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .fields button {
      min-height: 44px;
      padding: 8px;
    }
    aside > p {
      font-size: 13px;
    }
    footer {
      bottom: calc(12px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)));
      right: 12px;
      left: 12px;
      justify-content: stretch;
    }
    footer button {
      flex: 1 1 100%;
      width: 100%;
      min-height: 48px;
      font-size: 14px;
      padding: 10px 12px;
    }
    .job {
      padding: 10px;
      gap: 8px;
    }
    .trend {
      max-height: 54px;
    }
  }
</style>
