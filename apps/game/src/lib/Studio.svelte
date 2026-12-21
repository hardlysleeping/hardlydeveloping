<script>
  import { base } from "../../../../extensions/base/index.ts";
  import { market } from "../../../../extensions/weekend-market/index.ts";
  import {
    register,
    ideas,
    step,
    initial,
  } from "../../../../packages/core/src/game.ts";
  import { starter, archive } from "../../../../packages/core/src/artifacts.ts";
  import {
    createRoomRenderer,
    cssVarsText,
    projectScene,
  } from "../renderers/index.ts";
  const catalog = register(base, market);
  const room = createRoomRenderer();
  let s = $state(initial()),
    theme = $state("mint"),
    last = $state(""),
    roomEl = $state(null);
  const offers = ideas(catalog, s.seed);
  const themeStyle = $derived(cssVarsText(theme));
  $effect(() => {
    if (!roomEl) return;
    room.mount(roomEl);
    return () => room.dispose();
  });
  $effect(() => {
    if (!roomEl) return;
    room.render(projectScene(s, catalog));
  });
  function act(a) {
    s = step($state.snapshot(s), a, catalog);
  }
  function ship(idea) {
    const url = URL.createObjectURL(
      new Blob([archive(starter(idea))], { type: "application/zip" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = idea.id + ".zip";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    if (!s.completed.includes(idea.id))
      act({ type: "deliver", id: idea.id, version: "starter-1" });
    last = idea.title;
  }
</script>

<main data-theme={theme} style={themeStyle}>
  <div class="wrap">
    <header>
      <b>HardlyDeveloping</b><button
        class="swap"
        onclick={() => (theme = theme === "mint" ? "night" : "mint")}
      >
        {theme === "mint" ? "Night" : "Day"} theme
      </button>
    </header>
    <section
      class="scene"
      aria-label="Bedroom studio"
      bind:this={roomEl}
    ></section>
    <h1>First commissions</h1>
    <p>
      Choose a brief and spend workdays to deliver it. Each download is a
      working, hand-built starter. Progress resets on reload.
    </p>
    {#each offers as item}
      {@const current = s.active?.id === item.id}
      <article>
        <div>
          <small>{item.kind} · {item.days} days · ${item.fee / 100}</small>
          <h2>{item.title}</h2>
          <p>{item.goal}</p>
        </div>
        {#if s.completed.includes(item.id)}<button
            class="swap"
            onclick={() => ship(item)}
          >
            Download again
          </button>
        {:else if current && s.active.left}<button
            onclick={() => act({ type: "day" })}
          >
            Work a day · {s.active.left} left
          </button>
        {:else if current}<button onclick={() => ship(item)}>
            Deliver &amp; get ZIP
          </button>
        {:else}<button
            disabled={!!s.active}
            onclick={() => act({ type: "pick", id: item.id })}
          >
            Accept
          </button>{/if}
      </article>
    {/each}
    {#if last}<p role="status">
        Requested {last} ZIP. Extract it and serve the folder locally.
      </p>{/if}
  </div>
</main>

<style>
  :global(body) {
    margin: 0;
  }
  * {
    box-sizing: border-box;
  }
  main {
    color: var(--fg);
    background: var(--bg);
    min-height: 100vh;
    font: var(--font-body);
    padding: 0 var(--space-page-x) var(--space-page-bottom);
  }
  .wrap {
    max-width: 850px;
    margin: auto;
  }
  header,
  article {
    display: flex;
    justify-content: space-between;
    gap: var(--space-gap);
    align-items: center;
    padding: 20px 0;
  }
  header b {
    font: var(--font-display);
    letter-spacing: -1px;
  }
  h1,
  h2,
  p {
    margin: 0;
  }
  h1 {
    margin-top: 26px;
    letter-spacing: -1.3px;
  }
  h2 {
    font-size: 21px;
  }
  p {
    color: var(--muted);
    max-width: 60ch;
  }
  article {
    border-bottom: 1px solid var(--line);
  }
  small {
    font-size: 12px;
    letter-spacing: 1px;
    text-transform: uppercase;
    font-weight: 700;
  }
  button {
    cursor: pointer;
    border: 0;
    border-radius: var(--radius-control);
    padding: 12px 17px;
    white-space: nowrap;
    background: var(--accent);
    color: var(--on-accent);
    font: var(--font-button);
  }
  button:disabled {
    opacity: 0.38;
    cursor: default;
  }
  .swap {
    background: transparent;
    border: 1px solid currentColor;
    color: inherit;
  }
  @media (max-width: 600px) {
    article {
      align-items: start;
      flex-direction: column;
    }
  }
</style>
