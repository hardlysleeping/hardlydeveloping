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
  const catalog = register(base, market);
  let s = $state(initial()),
    theme = $state("mint"),
    last = $state("");
  const offers = ideas(catalog, s.seed);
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

<main class:night={theme === "night"}>
  <div class="wrap">
    <header>
      <b>HardlyDeveloping</b><button
        class="swap"
        onclick={() => (theme = theme === "mint" ? "night" : "mint")}
      >
        {theme === "mint" ? "Night" : "Day"} theme
      </button>
    </header>
    <section class="scene" aria-label="Bedroom studio">
      <div class="window"><i></i><i></i><i></i></div>
      <div class="plant">✳</div>
      <div class="desk"></div>
      <div class="monitor"></div>
      <div class="person"></div>
      <div class="stats">
        <span>Day {s.day} · Bedroom</span><strong>
          ${(s.cents / 100).toLocaleString("en-US")}
        </strong>
      </div>
    </section>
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
    --bg: #f7f6ef;
    --fg: #143e37;
    --muted: #486763;
    --accent: #166452;
    --sky: #c5e6d4;
    --sun: #ffcc70;
    color: var(--fg);
    background: var(--bg);
    min-height: 100vh;
    font: 16px/1.45 system-ui;
    padding: 0 20px 52px;
  }
  .night {
    --bg: #162234;
    --fg: #fbf6e5;
    --muted: #adc3d9;
    --accent: #3a6460;
    --sky: #53547c;
    --sun: #fbeec8;
  }
  .wrap {
    max-width: 850px;
    margin: auto;
  }
  header,
  article {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    align-items: center;
    padding: 20px 0;
  }
  header b {
    font-size: 20px;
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
    border-bottom: 1px solid #89989066;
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
    border-radius: 9px;
    padding: 12px 17px;
    white-space: nowrap;
    background: var(--accent);
    color: white;
    font: 600 14px system-ui;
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
  .scene {
    position: relative;
    overflow: hidden;
    height: 215px;
    border-radius: 18px;
    background: linear-gradient(var(--sky) 78%, #b77c52 78%);
  }
  .scene div {
    position: absolute;
  }
  .window {
    height: 106px;
    width: 116px;
    bottom: 76px;
    right: 8%;
    background: #96bfce;
    border: 8px solid #fff5da;
    box-shadow: 0 7px #6b797861;
  }
  .window:before {
    content: "";
    position: absolute;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: var(--sun);
    top: 8px;
    left: 12px;
  }
  .window i {
    position: absolute;
    bottom: 0;
    background: #638b93;
    width: 32%;
    height: 25%;
  }
  .window i:nth-child(2) {
    height: 41%;
    left: 32%;
  }
  .window i:nth-child(3) {
    height: 58%;
    left: 64%;
  }
  .desk {
    bottom: 14px;
    right: 12%;
    width: 218px;
    height: 70px;
    border: 12px solid #754c37;
    border-bottom: 0;
  }
  .monitor {
    right: calc(12% + 88px);
    bottom: 84px;
    width: 92px;
    height: 64px;
    background: repeating-linear-gradient(0deg, #24404d 0 7px, #91ebcb 7px 9px);
    border: 8px solid #23313b;
    border-radius: 6px;
  }
  .person {
    bottom: 6px;
    right: calc(12% + 30px);
    height: 80px;
    width: 64px;
    background: #ef855e;
    border-radius: 28px 28px 8px 8px;
    box-shadow: inset 0 -44px #345664;
  }
  .person:before {
    content: "";
    display: block;
    position: absolute;
    top: -42px;
    left: 4px;
    width: 54px;
    height: 50px;
    border-radius: 22px;
    background: #d99366;
    box-shadow: inset -12px 19px #442f36;
  }
  .plant {
    bottom: 30px;
    right: calc(12% + 216px);
    color: #286d46;
    font-size: 70px;
  }
  .stats {
    top: 18px;
    left: 18px;
    color: #173434;
    background: #faf7e6;
    padding: 12px 18px;
    border-radius: 12px;
  }
  .stats strong {
    font-size: 29px;
    display: block;
  }
  @media (max-width: 600px) {
    article {
      align-items: start;
      flex-direction: column;
    }
    .scene {
      height: 245px;
    }
    .stats {
      font-size: 12px;
      padding: 8px;
      top: 9px;
      left: 10px;
    }
    .stats strong {
      font-size: 20px;
    }
    .plant {
      display: none;
    }
  }
</style>
