<script lang="ts">
  import { onMount, tick, type ComponentProps } from "svelte";
  import DataPanel from "./DataPanel.svelte";
  import {
    DRAWER_PANELS,
    buildBoardModel,
    buildDecisionQueue,
    buildModelStatus,
    buildPackList,
    buildWorkModel,
    panelForKey,
    type BoardStageId,
    type DecisionItem,
    type DrawerPanelId,
    type PackInput,
  } from "./drawer.ts";
  import type { DisplaySettings } from "./settings.ts";
  import type {
    StudioAction,
    StudioOffer,
    StudioState,
  } from "../../../../packages/core/src/studio.ts";

  type Props = {
    state: StudioState;
    offers: readonly StudioOffer[];
    selectedOptional?: Record<string, string[]>;
    settings: DisplaySettings;
    activePacks?: readonly PackInput[];
    availablePacks?: readonly PackInput[];
    canExport?: boolean;
    busy?: boolean;
    onclose: () => void;
    onaction: (action: StudioAction) => void;
    onstarter: (projectId: string) => void;
    onexport: () => void;
    onsettings: (patch: Partial<DisplaySettings>) => void;
    exportLabel?: string;
    onpanelchange?: (panel: DrawerPanelId) => void;
    data?: ComponentProps<typeof DataPanel>;
  };

  let {
    state: studioState,
    offers,
    selectedOptional = {},
    settings,
    activePacks = [],
    availablePacks = [],
    canExport = false,
    busy = false,
    onclose,
    onaction,
    onstarter,
    onexport,
    onsettings,
    exportLabel = "Export ZIP",
    onpanelchange,
    data,
  }: Props = $props();

  const PIPELINE_LABELS: Readonly<Record<BoardStageId, string>> = {
    ideas: "Ideas & briefs",
    developing: "Developing",
    review: "Test & review",
    accepted: "Ready to ship",
    delivered: "Delivered",
  };

  let activePanel = $state<DrawerPanelId>("board");
  let armedKey = $state<string | null>(null);
  let dialogEl = $state<HTMLElement | null>(null);
  let closeButtonEl = $state<HTMLButtonElement | null>(null);

  const board = $derived(buildBoardModel(studioState, offers));
  const work = $derived(buildWorkModel(studioState));
  const decisions = $derived(
    buildDecisionQueue(studioState, offers, { selectedOptional }),
  );
  const packs = $derived(buildPackList(activePacks, availablePacks));
  const modelStatus = $derived(buildModelStatus(offers.length));

  onMount(() => {
    void tick().then(() => closeButtonEl?.focus());
  });

  function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    onclose();
  }

  function selectPanel(id: DrawerPanelId) {
    activePanel = id;
    armedKey = null;
    onpanelchange?.(id);
  }

  function handleTabKeydown(event: KeyboardEvent) {
    const next = panelForKey(activePanel, event.key);
    if (next === activePanel) return;
    event.preventDefault();
    selectPanel(next);
    void tick().then(() => {
      dialogEl
        ?.querySelector<HTMLButtonElement>(`#drawer-tab-${next}`)
        ?.focus();
    });
  }

  function handleDialogKeydown(event: KeyboardEvent) {
    if (event.key !== "Tab" || !dialogEl) return;
    const items = Array.from(
      dialogEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function runDecision(item: DecisionItem) {
    if (!item.action) return;
    armedKey = null;
    onaction(item.action);
  }

  function confirmCancel(item: DecisionItem) {
    armedKey = null;
    if (item.action) onaction(item.action);
  }

  function startStarter(item: DecisionItem) {
    armedKey = null;
    if (item.projectId) onstarter(item.projectId);
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="drawer-layer">
  <button
    class="backdrop"
    type="button"
    aria-label="Close management drawer"
    tabindex="-1"
    onclick={onclose}
  ></button>
  <div
    class="drawer"
    id="management-drawer"
    role="dialog"
    tabindex="-1"
    aria-modal="true"
    aria-labelledby="drawer-title"
    bind:this={dialogEl}
    onkeydown={handleDialogKeydown}
  >
    <header class="drawer-head">
      <div>
        <small>Studio management</small>
        <h2 id="drawer-title">Management</h2>
      </div>
      <button
        class="ghost"
        type="button"
        bind:this={closeButtonEl}
        onclick={onclose}
      >
        Close
      </button>
    </header>

    <div
      class="drawer-tabs"
      role="tablist"
      tabindex="-1"
      aria-label="Management panels"
      onkeydown={handleTabKeydown}
    >
      {#each DRAWER_PANELS as panel (panel.id)}
        <button
          class="tab"
          class:selected={activePanel === panel.id}
          type="button"
          role="tab"
          id={`drawer-tab-${panel.id}`}
          aria-selected={activePanel === panel.id}
          aria-controls={`drawer-panel-${panel.id}`}
          tabindex={activePanel === panel.id ? 0 : -1}
          onclick={() => selectPanel(panel.id)}
        >
          {panel.label}
        </button>
      {/each}
    </div>

    <div
      class="drawer-panel"
      role="tabpanel"
      id={`drawer-panel-${activePanel}`}
      aria-labelledby={`drawer-tab-${activePanel}`}
      tabindex="0"
    >
      {#if activePanel === "board"}
        <div class="panel-head">
          <h3>Board</h3>
          <p class="muted small">
            The studio pipeline, open briefs and every contract stage.
          </p>
        </div>
        <dl class="summary-grid">
          <div>
            <dt>Day</dt>
            <dd>{board.summary.dayLabel}</dd>
          </div>
          <div>
            <dt>Week</dt>
            <dd>{board.summary.weekLabel}</dd>
          </div>
          <div>
            <dt>Cash</dt>
            <dd>{board.summary.cashLabel}</dd>
          </div>
          <div>
            <dt>This week</dt>
            <dd>{board.summary.weeklyNetLabel}</dd>
          </div>
          <div>
            <dt>Active contract</dt>
            <dd>{board.summary.activeLabel}</dd>
          </div>
          <div>
            <dt>Completed</dt>
            <dd>
              {board.summary.deliveredCount} delivered · {board.summary
                .cancelledCount} cancelled
            </dd>
          </div>
        </dl>
        <section class="panel-section" aria-label="Pipeline stages">
          <h4>Pipeline</h4>
          <ul class="pipeline">
            {#each board.summary.pipeline as stage (stage.id)}
              <li data-stage={stage.id}>
                <span>{PIPELINE_LABELS[stage.id]}</span>
                <strong>{stage.count}</strong>
              </li>
            {/each}
          </ul>
        </section>
        <section class="panel-section">
          <h4>Contracts</h4>
          {#if board.emptyProjects}
            <p class="muted small">
              No contracts yet. Accept a brief from Decisions to start.
            </p>
          {:else}
            <ul class="cards">
              {#each board.projects as item (item.id)}
                <li class="mini-card" data-stage={item.stage}>
                  <div class="mini-head">
                    <strong>{item.title}</strong>
                    <span class="pill">{item.statusLabel}</span>
                  </div>
                  <p class="muted small">{item.client}</p>
                  <p class="small">
                    {item.stageLabel} · {item.workLabel} · {item.feeLabel} · {item.deadlineLabel}
                  </p>
                  <p class="small">{item.detail}</p>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
        <section class="panel-section">
          <h4>Open briefs</h4>
          <ul class="cards">
            {#each board.offers as offer (offer.id)}
              <li class="mini-card">
                <div class="mini-head">
                  <strong>{offer.title}</strong>
                  <span class="pill">{offer.kindLabel}</span>
                </div>
                <p class="muted small">{offer.client}</p>
                <p class="small">
                  {offer.feeLabel} · {offer.daysLabel} · {offer.workDaysLabel}
                </p>
              </li>
            {/each}
          </ul>
        </section>
      {:else if activePanel === "decisions"}
        <div class="panel-head">
          <h3>Decisions</h3>
          <p class="muted small">
            Calls that need your answer, with the cost and consequence shown.
          </p>
        </div>
        {#if decisions.length === 0}
          <p class="muted small">Nothing needs a decision right now.</p>
        {:else}
          <ul class="cards">
            {#each decisions as item (item.key)}
              <li class="mini-card decision" data-kind={item.kind}>
                <div class="mini-head">
                  <strong>{item.title}</strong>
                  <span class="pill">{item.kindLabel}</span>
                </div>
                <p class="small">{item.reason}</p>
                <p class="muted small">{item.consequence}</p>
                <div class="row">
                  {#if item.kind === "cancel_contract"}
                    {#if armedKey === item.key}
                      <button
                        class="danger"
                        type="button"
                        disabled={busy}
                        onclick={() => confirmCancel(item)}
                      >
                        {item.confirmLabel}
                      </button>
                      <button
                        class="secondary"
                        type="button"
                        disabled={busy}
                        onclick={() => (armedKey = null)}
                      >
                        Keep contract
                      </button>
                    {:else}
                      <button
                        class="secondary"
                        type="button"
                        disabled={busy}
                        onclick={() => (armedKey = item.key)}
                      >
                        {item.primaryLabel}
                      </button>
                    {/if}
                  {:else if item.kind === "create_starter"}
                    <button
                      type="button"
                      disabled={busy}
                      onclick={() => startStarter(item)}
                    >
                      {item.primaryLabel}
                    </button>
                  {:else}
                    <button
                      type="button"
                      disabled={busy || !item.action}
                      onclick={() => runDecision(item)}
                    >
                      {item.primaryLabel}
                    </button>
                  {/if}
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      {:else if activePanel === "work"}
        <div class="panel-head">
          <h3>Work</h3>
          <p class="muted small">
            Active jobs, progress toward the deadline and the cash ledger.
          </p>
        </div>
        <dl class="summary-grid">
          <div>
            <dt>Day</dt>
            <dd>{work.summary.dayLabel}</dd>
          </div>
          <div>
            <dt>Week</dt>
            <dd>{work.summary.weekLabel}</dd>
          </div>
          <div>
            <dt>Cash</dt>
            <dd>{work.summary.cashLabel}</dd>
          </div>
          <div>
            <dt>This week</dt>
            <dd>{work.summary.weeklyNetLabel}</dd>
          </div>
        </dl>
        <section class="panel-section">
          <h4>Active job</h4>
          {#if work.active}
            {@const job = work.active}
            <article class="mini-card">
              <div class="mini-head">
                <strong>{job.title}</strong>
                <span class="pill">{job.statusLabel}</span>
              </div>
              <p class="muted small">{job.client}</p>
              <div
                class="progress"
                role="progressbar"
                aria-label="Job progress"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={job.progressPercent}
              >
                <span style={`width: ${job.progressPercent}%`}></span>
              </div>
              <p class="small">{job.pointsLabel} · {job.progressPercent}%</p>
              <p class="small">{job.remainingLabel}</p>
              <p class="small" class:overdue={job.overdue}>
                {job.deadlineLabel}
              </p>
            </article>
          {:else}
            <p class="muted small">
              No active job. Accept a brief from Decisions to start building.
            </p>
          {/if}
        </section>
        <section class="panel-section">
          <h4>Production allocation</h4>
          {#if work.allocation}
            {@const allocation = work.allocation}
            <p class="small">{allocation.summaryLabel}</p>
            <p class="muted small">
              You can change pace during development. Faster builds trade
              quality for an earlier release.
            </p>
            <div
              class="choice-row"
              role="group"
              aria-label="Production allocation"
            >
              {#each allocation.options as option (option.id)}
                <button
                  type="button"
                  class:active={option.current}
                  aria-pressed={option.current}
                  disabled={!option.action || busy}
                  onclick={() => {
                    if (option.action) onaction(option.action);
                  }}
                >
                  <strong>{option.label}</strong>
                  <span>
                    {option.workPointsPerDay} pts/day · quality {option.qualityPercent}%
                    {#if option.arcadeDemand === undefined}· deadline risk {option.deadlineRiskLabel}{/if}
                  </span>
                  <span>
                    Finish day {option.projectedFinishDay} · {#if option.arcadeDemand !== undefined}{option.arcadeDemand}%
                      demand{:else}settles {option.projectedSettlementLabel}{option.projectedLateDays >
                      0
                        ? ` · ${option.projectedLateDays} late`
                        : ""}{/if}
                  </span>
                </button>
              {/each}
            </div>
            {#if !allocation.canReallocate}
              <p class="muted small">
                Allocation is locked once work is ready for review.
              </p>
            {/if}
          {:else}
            <p class="muted small">No active or recent project to allocate.</p>
          {/if}
        </section>
        <section class="panel-section">
          <h4>Room growth</h4>
          {#if work.roomProps.length}
            <ul class="plain-list" data-testid="room-growth">
              {#each work.roomProps as item (item.id)}
                <li>
                  <span>
                    {item.label}
                    <span class="pill">{item.statusLabel}</span>
                  </span>
                  <small>{item.description} · {item.costLabel}</small>
                  {#if item.owned}
                    <strong>Shown in the studio</strong>
                  {:else if item.action}
                    <button
                      type="button"
                      disabled={busy}
                      onclick={() => {
                        if (item.action) onaction(item.action);
                      }}
                    >
                      Buy {item.label} · {item.costLabel}
                    </button>
                  {:else}
                    <small>Not enough cash yet — {item.costLabel}.</small>
                  {/if}
                </li>
              {/each}
            </ul>
          {:else}
            <p class="muted small">No room growth available.</p>
          {/if}
        </section>
        <section class="panel-section">
          <h4>Jobs</h4>
          {#if work.jobs.length}
            <ul class="plain-list">
              {#each work.jobs as job (job.id)}
                <li>
                  <span>{job.title} · {job.statusLabel}</span>
                  <small>{job.remainingLabel}</small>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="muted small">No jobs in progress.</p>
          {/if}
        </section>
        <section class="panel-section">
          <h4>Cash ledger</h4>
          {#if work.ledger.length}
            <ul class="plain-list" data-testid="drawer-ledger">
              {#each work.ledger as entry (entry.id)}
                <li>
                  <span>{entry.dayLabel} · {entry.typeLabel}</span>
                  <small>{entry.memo}</small>
                  <strong>{entry.amountLabel}</strong>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="muted small">No ledger entries yet.</p>
          {/if}
        </section>
      {:else if activePanel === "settings"}
        <div class="panel-head">
          <h3>Settings</h3>
          <p class="muted small">
            Display, accessibility, packs and local export. Preferences stay on
            this device.
          </p>
        </div>
        <section class="panel-section">
          <h4>Display</h4>
          <div class="choice-row" role="group" aria-label="Theme">
            <button
              class="chip"
              class:selected={settings.theme === "mint"}
              type="button"
              aria-pressed={settings.theme === "mint"}
              onclick={() => onsettings({ theme: "mint" })}
            >
              Day theme
            </button>
            <button
              class="chip"
              class:selected={settings.theme === "night"}
              type="button"
              aria-pressed={settings.theme === "night"}
              onclick={() => onsettings({ theme: "night" })}
            >
              Night theme
            </button>
          </div>
        </section>
        <section class="panel-section">
          <h4>Accessibility</h4>
          <label class="toggle">
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onchange={(event) =>
                onsettings({
                  reducedMotion: (event.currentTarget as HTMLInputElement)
                    .checked,
                })}
            />
            <span>
              <strong>Reduced motion</strong>
              <small>Stops stage motion and calms transitions.</small>
            </span>
          </label>
          <label class="toggle">
            <input
              type="checkbox"
              checked={settings.muted}
              onchange={(event) =>
                onsettings({
                  muted: (event.currentTarget as HTMLInputElement).checked,
                })}
            />
            <span>
              <strong>Mute sound</strong>
              <small>Silences studio sound; the choice is saved.</small>
            </span>
          </label>
        </section>
        <section class="panel-section">
          <h4>Packs</h4>
          {#if packs.length}
            <ul class="plain-list">
              {#each packs as pack (pack.id)}
                <li>
                  <span>
                    {pack.name}
                    <span class="pill">{pack.statusLabel}</span>
                  </span>
                  <small>{pack.versionLabel} · {pack.detail}</small>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="muted small">No packs loaded.</p>
          {/if}
        </section>
        <section class="panel-section">
          <h4>Backup &amp; export</h4>
          <div class="row">
            <button
              type="button"
              disabled={busy || !canExport}
              onclick={onexport}
            >
              {exportLabel}
            </button>
          </div>
          <p class="muted small">
            {#if canExport}
              Downloads the pinned starter version as a portable site archive.
            {:else}
              No artifact version yet — create a starter in review to export a
              ZIP.
            {/if}
          </p>
        </section>
        <section class="panel-section">
          <h4>Model status</h4>
          <div class="mini-card">
            <div class="mini-head">
              <strong>{modelStatus.modeLabel}</strong>
              <span class="pill">
                {modelStatus.connected ? "Connected" : "Offline"}
              </span>
            </div>
            <p class="small">{modelStatus.providerLabel}</p>
            <p class="small muted">{modelStatus.detail}</p>
            <p class="small muted">{modelStatus.costLabel}</p>
          </div>
        </section>
      {:else if activePanel === "data"}
        {#if data}
          <DataPanel {...data} />
        {:else}
          <p class="muted small">Data is not ready yet.</p>
        {/if}
      {/if}
    </div>
  </div>
</div>

<style>
  .drawer-layer {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: flex;
    justify-content: flex-end;
    pointer-events: none;
  }
  .drawer-layer button {
    pointer-events: auto;
  }
  .backdrop {
    position: absolute;
    inset: 0;
    width: 100%;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: rgba(16, 12, 20, 0.52);
    color: transparent;
    cursor: pointer;
  }
  .drawer {
    position: relative;
    pointer-events: auto;
    width: min(440px, 100%);
    height: 100%;
    max-height: 100dvh;
    overflow-y: auto;
    background: var(--bg);
    color: var(--fg);
    border-left: 1px solid var(--line);
    box-shadow: -12px 0 32px rgba(0, 0, 0, 0.28);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    font: var(--font-body);
  }
  .drawer-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 10px;
  }
  .drawer-head small {
    display: block;
    font-size: 11px;
    letter-spacing: 0.8px;
    text-transform: uppercase;
    font-weight: 700;
    color: var(--muted);
  }
  h2,
  h3,
  h4,
  p {
    margin: 0;
  }
  h2 {
    font: var(--font-display);
    font-size: 22px;
    letter-spacing: -1px;
  }
  h3 {
    font: var(--font-display);
    font-size: 20px;
    letter-spacing: -0.8px;
  }
  h4 {
    font-size: 11px;
    letter-spacing: 0.7px;
    text-transform: uppercase;
    color: var(--muted);
  }
  .drawer-tabs {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
  }
  .drawer-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    max-width: 100%;
    overflow-x: clip;
  }
  .drawer-panel:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 4px;
  }
  .panel-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .panel-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .summary-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px 12px;
    margin: 0;
  }
  .summary-grid div {
    min-width: 0;
  }
  .summary-grid dt {
    font-size: 11px;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    color: var(--muted);
  }
  .summary-grid dd {
    margin: 2px 0 0;
    overflow-wrap: anywhere;
  }
  .pipeline,
  .cards,
  .plain-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .pipeline li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    padding: 6px 10px;
  }
  .mini-card {
    background: var(--panel);
    color: var(--panel-fg);
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }
  .mini-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
  }
  .pill {
    display: inline-block;
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 1px 7px;
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
  }
  .plain-list li {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 0;
    border-bottom: 1px solid var(--line);
    overflow-wrap: anywhere;
  }
  .plain-list small {
    color: var(--muted);
    font-size: 12px;
  }
  .progress {
    height: 8px;
    border-radius: 999px;
    background: var(--line);
    overflow: hidden;
    margin-top: 4px;
  }
  .progress span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
  }
  .overdue {
    color: #b23f2a;
    font-weight: 700;
  }
  .toggle {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 4px 0;
    cursor: pointer;
  }
  .toggle input {
    width: 18px;
    height: 18px;
    margin-top: 2px;
    accent-color: var(--accent);
    flex: none;
  }
  .toggle span {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .toggle small {
    color: var(--muted);
    font-size: 12px;
  }
  .row,
  .choice-row {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 12px;
  }
  button {
    cursor: pointer;
    border: 0;
    border-radius: var(--radius-control);
    padding: 9px 12px;
    min-height: 38px;
    background: var(--accent);
    color: var(--on-accent);
    font: var(--font-button);
    max-width: 100%;
    white-space: normal;
    text-align: center;
  }
  button:disabled {
    opacity: 0.42;
    cursor: default;
  }
  button.ghost,
  button.secondary,
  button.chip,
  button.tab {
    background: transparent;
    border: 1px solid currentColor;
    color: inherit;
  }
  button.chip {
    padding: 6px 10px;
    min-height: 34px;
    font-size: 12px;
  }
  button.chip.selected,
  button.chip[aria-pressed="true"] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  button.tab {
    border-color: transparent;
    color: var(--muted);
    padding: 6px 10px;
    min-height: 36px;
  }
  button.tab.selected,
  button.tab[aria-selected="true"] {
    border-color: var(--accent);
    color: var(--fg);
  }
  button.danger {
    background: #a33828;
    color: #fff;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
  @media (max-width: 760px) {
    .drawer-layer {
      align-items: flex-end;
      justify-content: stretch;
    }
    .drawer {
      width: 100%;
      height: auto;
      max-height: min(92dvh, calc(100dvh - 8px));
      border-left: 0;
      border-top: 1px solid var(--line);
      border-radius: 16px 16px 0 0;
      box-shadow: 0 -12px 32px rgba(0, 0, 0, 0.25);
      padding: 14px 12px calc(16px + env(safe-area-inset-bottom, 0px));
      gap: 10px;
    }
    .drawer-head {
      position: sticky;
      top: 0;
      z-index: 2;
      flex-shrink: 0;
      align-items: center;
      gap: 8px;
      margin: -14px -12px 0;
      padding: 10px 12px;
      background: var(--bg);
      border-bottom: 1px solid var(--line);
    }
    .drawer-tabs,
    .drawer-panel {
      flex-shrink: 0;
    }
    .drawer-head button {
      min-height: 44px;
      padding: 9px 14px;
      font-size: 13px;
    }
    .drawer-tabs {
      flex-wrap: nowrap;
      overflow-x: auto;
      overscroll-behavior: contain;
      gap: 6px;
      padding-bottom: 6px;
      max-width: 100%;
    }
    .drawer-tabs button {
      flex: 0 0 auto;
      min-height: 44px;
      padding: 9px 12px;
      font-size: 13px;
    }
    .drawer button {
      min-height: 44px;
    }
    .drawer button.chip,
    .drawer button.tab {
      min-height: 44px;
      padding: 9px 12px;
      font-size: 13px;
    }
    .drawer input:not([type="checkbox"]),
    .drawer select,
    .drawer textarea {
      font-size: 16px;
      min-height: 44px;
      padding: 10px 12px;
    }
    .drawer p,
    .drawer .small,
    .panel-section p,
    .mini-card p {
      font-size: 13px;
      line-height: 1.4;
    }
    .drawer h2 {
      font-size: 22px;
    }
    .summary-grid {
      grid-template-columns: 1fr;
    }
    .toggle {
      min-height: 44px;
      align-items: center;
      padding: 8px 0;
    }
    .toggle input {
      width: 22px;
      height: 22px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      scroll-behavior: auto !important;
      transition: none !important;
      animation: none !important;
    }
  }
</style>
