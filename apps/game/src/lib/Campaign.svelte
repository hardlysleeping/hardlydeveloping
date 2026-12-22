<script lang="ts">
  import { formatCash } from "../renderers/readout.ts";
  import type { campaign } from "./campaign.ts";
  let {
    run,
    ondownload,
    onrestart,
    onresume,
    onbrief,
    busy,
  }: {
    run: ReturnType<typeof campaign>;
    ondownload: (id: string) => void;
    onrestart: () => void;
    onresume: () => void;
    onbrief: (id: string) => void;
    busy: boolean;
  } = $props();
  let results = $state<HTMLDialogElement>();
  export function show() {
    results?.showModal();
  }
</script>

<section class="career" aria-label="Studio campaign">
  <div class="heading">
    <strong>
      {run.complete ? "Studio established" : "First portfolio"}
    </strong><span>{run.count} / {run.jobs.length} shipped</span>
  </div>
  <div class="marks">
    {#each run.jobs as job (job.id)}
      <button
        class:sent={job.version}
        disabled={busy}
        onclick={() =>
          job.version ? ondownload(job.version) : onbrief(job.id)}
        aria-label={job.version ? "Download " + job.title : "Read " + job.title}
      >
        <span>{job.version ? "✓" : "○"}</span>
        {job.title}
      </button>
    {/each}
  </div>
  {#if run.complete}
    <button class="primary" onclick={show}>
      View results · {run.stars} / 3 stars
    </button>
  {:else}
    <p>
      Ship each brief once. Earn extra stars for {formatCash(run.target)} in fees
      and 90% average quality.
    </p>
  {/if}
</section>
<dialog
  bind:this={results}
  aria-labelledby="finish-title"
  data-testid="campaign-results"
>
  <div class="stars" aria-label={run.stars + " of 3 stars"}>
    {#each [1, 2, 3] as n (n)}<span style:animation-delay={n * 100 + "ms"}>
        {n <= run.stars ? "★" : "☆"}
      </span>{/each}
  </div>
  <h2 id="finish-title">First portfolio complete!</h2>
  <p>
    City businesses and seasonal contracts are open. Visit the city to buy a
    company or build on a vacant lot.
  </p>
  <div class="score">
    <strong>{formatCash(run.earned)} earned</strong><strong>
      {run.quality}% quality
    </strong>
  </div>
  <p>
    {run.earned >= run.target ? "✓" : "○"} Fees of {formatCash(run.target)} · {run.quality >=
    90
      ? "✓"
      : "○"} Quality of 90%
  </p>
  {#each run.jobs as job (job.id)}
    <button class="file" onclick={() => job.version && ondownload(job.version)}>
      <strong>{job.title}</strong><span>{formatCash(job.earned)} · ZIP ↓</span>
    </button>
  {/each}
  <button
    class="primary"
    onclick={() => {
      results?.close();
      onresume();
    }}
  >
    Keep playing
  </button>
  <button
    disabled={busy}
    onclick={() => {
      results?.close();
      onrestart();
    }}
  >
    Start a new run
  </button>
</dialog>

<style>
  .career,
  dialog {
    box-sizing: border-box;
    color: var(--panel-fg);
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: var(--radius-panel);
    padding: 14px;
  }
  .career {
    display: grid;
    gap: 8px;
  }
  .heading,
  .score,
  .file {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
  }
  .heading span,
  p {
    font-size: 13px;
    color: var(--muted);
    line-height: 1.5;
    margin: 0;
  }
  .marks {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  button {
    font: var(--font-button);
    font-size: 13px;
    text-align: left;
    cursor: pointer;
    color: inherit;
    background: transparent;
    padding: 9px;
    border-radius: var(--radius-control);
    border: 1px solid var(--line);
    min-height: 42px;
  }
  button:hover,
  button:focus-visible {
    outline: 2px solid var(--accent);
  }
  .sent {
    background: color-mix(in srgb, var(--accent) 14%, var(--panel));
  }
  .primary {
    background: var(--accent);
    color: var(--on-accent);
    text-align: center;
  }
  dialog {
    max-width: min(440px, 94vw);
    max-height: 94dvh;
    padding: 22px;
    overflow: auto;
  }
  dialog::backdrop {
    background: #111a21b8;
  }
  dialog[open] {
    display: grid;
    gap: 10px;
  }
  .stars {
    display: flex;
    justify-content: center;
    gap: 14px;
    font-size: 50px;
    color: #efad24;
    text-shadow: 0 3px #885212;
  }
  h2 {
    text-align: center;
    margin: 0;
    font: var(--font-display);
    font-size: 26px;
  }
  .score {
    color: var(--accent);
    font-size: 18px;
  }
  @media (prefers-reduced-motion: no-preference) {
    :global(main[data-reduced-motion="false"]) dialog[open] .stars span {
      animation: award 0.4s ease-out backwards;
    }
  }
  @keyframes award {
    from {
      transform: translateY(16px) rotate(-20deg) scale(0.6);
      opacity: 0;
    }
    70% {
      transform: scale(1.15);
    }
  }
</style>
