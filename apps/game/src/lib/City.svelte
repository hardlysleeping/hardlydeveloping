<script lang="ts">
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
    openArcade,
  }: {
    studio: StudioState;
    catalog: StudioOffer[];
    unlocked: boolean;
    session: string;
    provider: string;
    busy: boolean;
    act: (a: StudioAction) => Promise<boolean>;
    leave: (id?: string) => void;
    openArcade: () => void;
  } = $props();
  const blocks = [
    "games",
    "north",
    "health",
    "social",
    "home",
    "it",
    "retail",
    "education",
    "south",
  ];
  const paints = {
    mint: "#56cfaf",
    sky: "#7eb7f3",
    gold: "#ffbd5b",
    berry: "#f18db3",
  };
  let selected = $state("games");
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
      demand(studio.seed, studio.week + i, sector),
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
      if (await act(action))
        message = "Open for business! Your first brief is ready.";
    } catch (e) {
      message = String(e);
    }
  }
</script>

<section class="city" aria-label="City map">
  <div class="town">
    <header>
      <strong>Port Juniper</strong><span>
        {built.length} / 8 owned · {money(upkeep)}/wk costs
      </span>
    </header>
    {#if unlocked}
      {@const latest = studio.projects
        .filter((p) => p.original?.launchDay)
        .at(-1)}
      <button class="arcade" onclick={openArcade}>
        ★ Juniper Arcade · {latest
          ? "Play " + latest.title
          : "Fund your own game"} ▶
      </button>
    {/if}
    <div class="map">
      <svg
        class="streets"
        viewBox="0 0 600 480"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <rect width="600" height="480" fill="#9fcf96" />
        {#each [200, 400] as x (x)}
          <path
            d={"M" + x + " 0v480 M0 " + x * 0.8 + "h600"}
            stroke="#e7ddb9"
            stroke-width="42"
          />
        {/each}
        {#each [200, 400] as x (x)}
          <path
            d={"M" + x + " 0v480 M0 " + x * 0.8 + "h600"}
            stroke="#667986"
            stroke-width="29"
          />
        {/each}
        {#each [200, 400] as x (x)}
          <path
            d={"M" + x + " 0v480 M0 " + x * 0.8 + "h600"}
            stroke="#fff1b7"
            stroke-width="2"
            stroke-dasharray="10 9"
          />
        {/each}
        <path
          d="M-10 28Q70 246 6 343T44 500"
          fill="none"
          stroke="#ebe2b5"
          stroke-width="50"
        />
        <path
          d="M-10 28Q70 246 6 343T44 500"
          fill="none"
          stroke="#57bbcd"
          stroke-width="38"
        />
        {#each [160, 320] as y (y)}
          <path d={"M0 " + y + "h78"} stroke="#667986" stroke-width="28" />
          <path
            d={"M0 " + y + "h78"}
            stroke="#fff1b7"
            stroke-dasharray="10 9"
            stroke-width="2"
          />
        {/each}
        {#each Array(9) as _, i (i)}
          <g
            transform={"translate(" +
              ((i % 3) * 200 + 52) +
              " " +
              (Math.floor(i / 3) * 160 + 53) +
              ")"}
          >
            <ellipse rx="13" ry="6" cy="16" fill="#477954" /><path
              d="M0 12V25"
              stroke="#785337"
              stroke-width="5"
            /><circle r="14" fill="#34835f" /><circle
              r="10"
              cx="-2"
              cy="-5"
              fill="#6eb764"
            />
          </g>
        {/each}
        <rect
          class="car"
          x="-25"
          y="163"
          width="21"
          height="10"
          rx="4"
          fill="#ffe163"
        /><rect
          class="car reverse"
          x="-25"
          y="307"
          width="21"
          height="10"
          rx="4"
          fill="#f8ede0"
        />
      </svg>
      {#each blocks as id (id)}
        {@const job = studio.projects.find(
          (p) => p.contractStatus === "active" && officeId(p.briefId) === id,
        )}
        {@const prop = built.find((p) => p.id === id)}
        {@const custom =
          prop?.blueprint ?? (selected === id && vacant ? plan : undefined)}
        {@const info = prop?.sector ?? sectors.find((s) => s.id === id)}
        {@const home = id === "home"}
        {@const label = home
          ? "Studio"
          : (prop?.blueprint?.name ??
            info?.label ??
            (id === "north" ? "Lot 01" : "Lot 02"))}
        {@const color = custom
          ? paints[custom.color]
          : (info?.color ?? "#ed9777")}
        {@const height = custom
          ? custom.floors * 11 + 14
          : id === "it"
            ? 63
            : home
              ? 29
              : id === "games"
                ? 44
                : 39}
        <button
          class="plot"
          class:chosen={selected === id}
          aria-pressed={selected === id}
          aria-label={label + (prop ? " · owned" : "")}
          disabled={pending || busy}
          onclick={() => {
            if (home) leave();
            else {
              selected = id;
              message = "";
            }
          }}
        >
          <svg viewBox="0 0 160 116" aria-hidden="true">
            <path
              d="M14 92L58 73H149L110 111H14Z"
              fill="#446656"
              opacity=".3"
            />
            {#if info || home || custom}
              <g class:ghost={!info && !home} class:opened={!!prop}>
                <g transform={"translate(0 " + (96 - height) + ")"}>
                  <path d={"M37 0h69v" + height + "H37z"} fill={color} />
                  <path
                    d={"M106 0l22 -13v" + height + "l-22 13z"}
                    fill="#3c5068"
                  />
                  <path d="M34 0l23 -15h74L108 0Z" fill="#fff3cb" />
                  <path d="M34 0h74l23-15v6L108 6H34Z" fill="#465172" />
                  {#each Array(Math.floor((height - 10) / 13)) as _, j (j)}
                    <path
                      d={"M43 " + (12 + j * 13) + "h58"}
                      stroke={prop || home ? "#fff7aa" : "#29496a"}
                      stroke-width="7"
                      stroke-dasharray="10 5"
                    />
                    <path
                      d={"M111 " + (11 + j * 13) + "l14 -9"}
                      stroke="#91c7d8"
                      stroke-width="6"
                      stroke-dasharray="5 3"
                    />
                  {/each}
                  <rect
                    x="63"
                    y={height - 15}
                    width="17"
                    height="15"
                    fill="#283b55"
                  />
                  {#if custom}
                    {#if custom.roof === "garden"}{#each [61, 80, 99] as x (x)}<circle
                          cx={x}
                          cy="-12"
                          r="10"
                          fill="#26845c"
                        />{/each}
                    {:else if custom.roof === "spire"}<path
                        d="M67 -8l13 -29 12 29Z"
                        fill={color}
                        stroke="#34506b"
                        stroke-width="3"
                      />
                    {:else}<path
                        d="M56 -8a24 24 0 0 1 48 0Z"
                        fill={color}
                        stroke="#34506b"
                        stroke-width="3"
                      />{/if}
                  {:else if home}<path
                      d="M25 3l45 -32L114 3Z"
                      fill="#cf5d47"
                      stroke="#903e39"
                      stroke-width="4"
                    /><circle cx="70" cy="-8" r="7" fill="#fff4bf" />
                  {:else if id === "health"}<path
                      d="M77 -34v33M61 -18h32"
                      stroke="#fff"
                      stroke-width="12"
                    />
                  {:else if id === "games"}<rect
                      x="51"
                      y="-31"
                      width="53"
                      height="28"
                      rx="12"
                      fill="#44356f"
                    /><path
                      d="M65 -24v14M58 -17h14"
                      stroke="white"
                      stroke-width="4"
                    /><circle cx="91" cy="-20" r="4" fill="#ffb27d" /><circle
                      cx="83"
                      cy="-13"
                      r="3"
                      fill="#aeffcc"
                    />
                  {:else if id === "social"}<path
                      d="M54 -31h47v24H80L69 1v-8H54Z"
                      fill="#fff"
                    /><path
                      d="M62 -19h32"
                      stroke="#db6b69"
                      stroke-width="6"
                      stroke-dasharray="6 6"
                    />
                  {:else if id === "retail"}<path
                      d="M36 6h70"
                      stroke="#fff"
                      stroke-width="16"
                    /><path
                      d="M36 6h70"
                      stroke="#e75e4e"
                      stroke-width="16"
                      stroke-dasharray="10 10"
                    />
                  {:else if id === "education"}<path
                      d="M57 -19v14q20 10 40 0v-14"
                      fill="#4a4d79"
                    /><path
                      d="M42 -21l35 -12 35 12-35 12Z"
                      fill="#252f52"
                    /><path d="M106 -20v17" stroke="#ed952d" stroke-width="4" />
                  {:else}<path d="M65 -9v-14h28v14" fill="#48698e" /><path
                      d="M80 -21v-18"
                      stroke="#2c4468"
                      stroke-width="4"
                    /><circle cx="80" cy="-39" r="4" fill="#ff8270" />{/if}
                </g>
              </g>
            {:else}<rect
                x="32"
                y="44"
                width="96"
                height="51"
                rx="10"
                stroke="#fffce6"
                stroke-width="3"
                stroke-dasharray="8 5"
                fill="#76ae74"
              /><path
                d="M80 55v29M66 70h28"
                stroke="white"
                stroke-width="6"
              />{/if}
          </svg>
          {#if info}
            {@const index = demand(studio.seed, studio.week, info)}
            <small class="index" class:hot={index >= 120} aria-hidden="true">
              {index}% {demand(studio.seed, studio.week + 1, info) > index
                ? "↗"
                : "↘"}
            </small>
          {/if}

          <span>
            {job
              ? job.status === "developing"
                ? Math.floor((job.work.spent * 100) / job.workPoints) + "% "
                : "★ "
              : prop
                ? "✓ "
                : ""}{label}
          </span>
        </button>
      {/each}
    </div>
    <p class="legend">
      Demand · 100% pays the base fee. Arrows show next week’s direction.
    </p>
    <footer>
      <button onclick={() => leave()}>← Studio</button><button
        disabled={busy || !!current || pending}
        onclick={() => act({ type: "advance_week" })}
      >
        Next week · −{money(upkeep)}
      </button>
    </footer>
  </div>
  <aside>
    {#if vacant}
      <small>Vacant lot · {selected === "north" ? "01" : "02"}</small>
      <h2>Design an office</h2>
      <label>Company name<input maxlength="22" bind:value={plan.name} /></label>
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
        aria-label={"Weekly demand forecast " + outlook.join(", ") + " percent"}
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
    <strong role="status">{message}</strong>
  </aside>
</section>

<style>
  .city {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(300px, 32%);
    gap: 14px;
    align-items: start;
  }
  .legend {
    font-size: 12px;
    color: var(--muted);
    margin-top: 10px;
  }
  .town,
  aside {
    background: var(--panel);
    border-radius: 18px;
    padding: 16px;
    border: 1px solid var(--line);
    min-width: 0;
  }
  header,
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }
  header {
    margin-bottom: 14px;
  }
  header strong,
  h2 {
    font-size: 23px;
    letter-spacing: -0.7px;
  }
  header span,
  small,
  label {
    font-size: 12px;
    color: var(--muted);
  }
  footer {
    margin-top: 14px;
  }
  button.arcade {
    width: 100%;
    background: #372451;
    color: #ffdf85;
    border: 3px solid #fa96b5;
    margin-bottom: 12px;
    overflow-wrap: anywhere;
  }
  .map {
    position: relative;
    isolation: isolate;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    aspect-ratio: 1.25;
    border-radius: 14px;
    overflow: hidden;
    background: #9fcf96;
  }
  .streets {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: -1;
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
  .plot {
    border: 0;
    background: none;
    min-width: 0;
    position: relative;
    padding: 0;
    display: grid;
    place-items: center;
  }
  .plot svg {
    position: absolute;
    width: 86%;
    height: 87%;
    top: -3%;
    transition: transform 180ms ease;
  }
  .plot:hover svg,
  .chosen svg {
    transform: translateY(-4%);
  }
  .index {
    position: absolute;
    top: 12%;
    right: 10%;
    background: #f8f4d9;
    color: #20384a;
    border-radius: 6px;
    padding: 3px 6px;
    font-weight: 750;
    font-size: clamp(10px, 1vw, 13px);
  }
  .index.hot {
    background: #ffca76;
  }
  @media (max-width: 580px) {
    .plot .index {
      top: 8%;
      right: 3%;
      font-size: 9px;
      padding: 1px 3px;
    }
  }
  .plot span {
    position: absolute;
    bottom: 12%;
    background: #243b50;
    color: #fff;
    border-radius: 9px;
    padding: 4px 8px;
    max-width: 94%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: clamp(10px, 1.1vw, 14px);
  }
  .plot:hover span {
    box-shadow: 0 0 0 2px white;
  }
  .fields button[aria-pressed="false"] {
    background: var(--bg);
    color: var(--fg);
  }
  .chosen span {
    background: #ffe38c;
    color: #20384a;
    box-shadow: 0 0 0 2px #243b50;
  }
  .plot:focus-visible {
    outline: 4px solid #242c5c;
    outline-offset: -6px;
  }
  .ghost {
    opacity: 0.72;
  }
  .car {
    animation: drive 11s linear infinite;
  }
  .reverse {
    animation-direction: reverse;
    animation-duration: 8s;
  }
  @keyframes drive {
    to {
      transform: translateX(630px);
    }
  }
  .opened {
    transform-origin: bottom;
    animation: open 0.38s ease-out;
  }
  @keyframes open {
    from {
      transform: scaleY(0.25);
    }
    70% {
      transform: scaleY(1.06);
    }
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
  @media (max-width: 800px) {
    .city {
      grid-template-columns: 1fr;
    }
    .town {
      padding: 8px;
    }
    .plot span {
      padding: 3px 5px;
      bottom: 8%;
    }
    footer button {
      font-size: 12px;
      padding: 9px;
    }
  }
  :global([data-reduced-motion="true"]) .city * {
    animation: none;
    transition: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .city * {
      animation: none;
      transition: none;
    }
  }
</style>
