<script lang="ts">
  import { formatCash } from "../renderers/readout.ts";
  import { onMount } from "svelte";
  import { project, trainAt } from "../renderers/transit.ts";
  import {
    labelShift,
    portButtonLabel,
    portRenderer,
    type Camera,
    type Site,
  } from "../renderers/port.ts";
  let {
    sites,
    selected,
    day,
    disabled,
    reduced,
    choose,
    opened,
    unlocked,
  }: {
    sites: Site[];
    selected: string;
    day: number;
    disabled: boolean;
    reduced: boolean;
    choose: (id: string) => void;
    opened: string;
    unlocked: boolean;
  } = $props();

  let width = $state(0),
    height = $state(0);
  let zoom = $state(1),
    panX = $state(0),
    panY = $state(0);
  let hover = $state("");
  let canvas: HTMLCanvasElement;
  let motion = $state(true);
  let render = $state<ReturnType<typeof portRenderer>>();
  let drag: {
    x: number;
    y: number;
    startX: number;
    startY: number;
    pointer: number;
  } | null = null;
  let dragging = $state(false);
  const station = $derived(selected === "station");
  let second = $state(0);
  const compact = $derived(width <= 760);
  const focus = $derived(sites.find((s) => s.id === selected));
  const portWidth = $derived(
    width -
      (!compact && focus && !station ? Math.min(378, width * 0.36) + 26 : 0),
  );
  const portHeight = $derived(
    height -
      (compact && focus && !station ? Math.min(height * 0.68, height - 90) : 0),
  );
  const destination = $derived.by(() => {
    const overview = Math.min(portWidth / 942, (portHeight - 110) / 635);
    if (station && focus) {
      const scale = Math.min(width / 255, (height - 126) / 168, 3.65) * zoom;
      const [u, v] = project(focus.x, focus.y, 35);
      return {
        x: width / 2 + panX - u * scale,
        y: height / 2 + panY - v * scale,
        scale,
      };
    }
    const scale =
      Math.max(
        0.3,
        focus && compact
          ? Math.min(portWidth / 390, (portHeight - 86) / 285)
          : overview,
      ) * zoom;
    const [u, v] = focus ? project(focus.x, focus.y, 30) : [0, -12];
    const approach = focus ? (compact ? 1 : 0.12) : 0;
    return {
      scale,
      x: portWidth / 2 + panX - u * scale * approach,
      y: portHeight / 2 + panY + (compact ? 30 : 45) - v * scale * approach,
    };
  });
  let elapsed = 0;
  let previous: Camera | undefined;
  let camera = $state.raw<Camera>({ x: 0, y: 0, scale: 1 });
  onMount(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    function update() {
      motion = !media.matches;
    }
    update();
    media.addEventListener("change", update);
    render = portRenderer(canvas);
    return () => media.removeEventListener("change", update);
  });
  $effect(() => {
    const draw = render,
      view = destination,
      plots = sites,
      id = selected,
      over = hover,
      date = day;
    if (!draw || !width || !height) return;
    const from = previous;
    const still = reduced || !motion;
    const travel =
      !still &&
      from &&
      !dragging &&
      (view.scale !== from.scale ||
        Math.hypot(view.x - from.x, view.y - from.y) > 100);
    let last = performance.now(),
      frame = 0;
    const start = last;
    function paint(now: number) {
      if (travel && from && now - start < 330) {
        const k = 1 - (1 - (now - start) / 330) ** 3;
        previous = {
          x: from.x + (view.x - from.x) * k,
          y: from.y + (view.y - from.y) * k,
          scale: from.scale + (view.scale - from.scale) * k,
        };
      } else previous = view;
      camera = previous;
      draw?.(previous, plots, id, over, date, still ? 7 : elapsed);
      if (id === "station") second = Math.floor(elapsed);
    }
    paint(last);
    if (still) return;
    function animate(now: number) {
      if (now - last >= 1000 / 28) {
        elapsed += Math.min(0.1, (now - last) / 1000);
        last = now;
        paint(now);
      }
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  });
  function reset() {
    zoom = 1;
    panX = panY = 0;
  }
  function pick(id: string) {
    if (dragging || (disabled && id !== "wailer")) return;
    reset();
    hover = "";
    choose(id === selected ? "" : id);
  }
  function adjust(n: number) {
    const before = zoom;
    zoom = Math.min(3, Math.max(1, zoom * n));
    panX *= zoom / before;
    panY *= zoom / before;
    if (zoom === 1) reset();
  }
  function pan(x: number, y: number) {
    const limitX = Math.max(
        0,
        Math.min(510 * camera.scale, 955 * camera.scale - portWidth / 2),
      ),
      limitY = Math.max(
        0,
        Math.min(320 * camera.scale, 830 * camera.scale - portHeight / 2),
      );
    panX = Math.max(-limitX, Math.min(limitX, x));
    panY = Math.max(-limitY, Math.min(limitY, y));
  }
  function start(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return;
    dragging = false;
    drag = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: panX,
      startY: panY,
    };
  }
  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    if (!dragging && Math.hypot(dx, dy) < 7) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragging = true;
    hover = "";
    pan(drag.startX + dx, drag.startY + dy);
  }
  function end() {
    drag = null;
    dragging = false;
  }
  function key(event: KeyboardEvent) {
    switch (event.key) {
      case "ArrowLeft":
        pan(panX + 60, panY);
        break;
      case "ArrowRight":
        pan(panX - 60, panY);
        break;
      case "ArrowUp":
        pan(panX, panY + 60);
        break;
      case "ArrowDown":
        pan(panX, panY - 60);
        break;
      case "+":
      case "=":
        adjust(1.35);
        break;
      case "-":
        adjust(1 / 1.35);
        break;
      case "Home":
        reset();
        break;
      default:
        return;
    }
    event.preventDefault();
  }
</script>

<div class="viewport" bind:clientWidth={width} bind:clientHeight={height}>
  <div
    class="world"
    class:dragging
    role="group"
    aria-label="Port Juniper streets"
    onpointerdown={start}
    onpointermove={move}
    onpointerup={end}
    onpointercancel={end}
    onlostpointercapture={end}
  >
    <canvas bind:this={canvas} aria-hidden="true"></canvas>
    {#each station ? [] : sites as site (site.id)}
      {@const [u, v] = project(site.x, site.y)}
      {@const active = site.id === selected}
      {@const arcade = site.id === "arcade"}
      {@const wailer = site.id === "wailer"}
      {@const job = site.progress !== undefined}
      {@const size = camera.scale}
      {@const screenX = camera.x + u * size}
      <button
        class="place"
        onkeydown={key}
        class:station-pin={site.id === "station"}
        class:active
        class:job
        class:arcade
        class:wailer
        class:owned={site.owned}
        class:home={site.id === "home"}
        class:lot={!site.owned && ["north", "south"].includes(site.id)}
        style:left={screenX + "px"}
        style:--label-shift={compact && !dragging
          ? labelShift(screenX, portWidth, 62, 6) + "px"
          : "0px"}
        style:top={camera.y + v * size + "px"}
        style:width={Math.max(40, (site.id === "station" ? 87 : 128) * size) +
          "px"}
        style:height={Math.max(42, (site.height + 46) * size) + "px"}
        style:--offset={Math.max(13, 40 * size) + "px"}
        aria-label={portButtonLabel(site)}
        aria-pressed={active}
        disabled={(!wailer && disabled) || (arcade && !unlocked)}
        onpointerenter={(e) => {
          if (e.pointerType === "mouse" && !dragging) hover = site.id;
        }}
        onpointerleave={() => (hover = "")}
        onfocus={(e) => {
          if (!e.currentTarget.matches(":focus-visible")) return;
          const r = e.currentTarget.getBoundingClientRect();
          if (
            r.left < 0 ||
            r.right > portWidth ||
            r.top < 60 ||
            r.bottom > portHeight - 52
          )
            pan(
              panX + portWidth / 2 - camera.x - u * size,
              panY + portHeight / 2 - camera.y - v * size,
            );
        }}
        onclick={() => pick(site.id)}
      >
        <span class="name">
          {#if job}<b>{site.progress === 100 ? "★" : site.progress + "%"}</b>
          {:else if site.owned}✓
          {:else if arcade}★
          {:else if site.id === "north" || site.id === "south"}+
          {/if}
          {#if site.id === "station"}
            <svg
              width="15"
              height="15"
              viewBox="0 0 16 16"
              aria-hidden="true"
              fill="currentColor"
            >
              <path
                fill-rule="evenodd"
                d="M5 0h6q4 0 4 4v6q0 2-3 2l2 3h-3l-1-2H6l-1 2H2l2-3q-3 0-3-2V4q0-4 4-4M3 3v4h10V3zm1 6v1h2V9zm6 0v1h2V9z"
              />
            </svg><span>Station</span>
          {:else if site.id === "wailer"}
            <svg
              class="whale-glyph"
              width="15"
              height="15"
              viewBox="0 0 48 48"
              aria-hidden="true"
              fill="currentColor"
            >
              <path
                d="M5 27c0-6.6 7.2-11 15.6-11 5 0 9.5 1.4 13.2 4 1.8-2.8 4.6-4.6 8.2-5.2-.9 2.7-.8 5 .4 7.2-2.9.2-5.2 1.2-7.2 3.2-1.9 5.7-6.8 9.3-14.2 9.3C10.2 34.5 5 32.4 5 27Z"
              />
            </svg><span>Wailer</span>
          {:else}<span>{arcade ? "Arcade" : site.label}</span>{/if}
          {#if site.demand !== undefined && !job}
            <b class:hot={site.demand >= 120}>
              {site.demand}%{site.rising ? "↗" : "↘"}
            </b>
          {/if}
        </span>
        {#if job}<span class="progress">
            <i style:width={site.progress + "%"}></i>
          </span>{/if}
        {#if site.activity}<span class="activity">{site.activity}</span>{/if}
        {#key day}
          {#if site.change}
            <span class="change" class:profit={site.change > 0}>
              {site.change > 0 ? "+" : ""}{formatCash(site.change)}
            </span>
          {/if}
        {/key}
        {#if opened === site.id}
          <span class="opening">★ Open for business!</span>
          {#each Array(14) as _, i (i)}
            <i
              class="spark"
              style:--x={Math.cos(i * 2.4) * 87 + "px"}
              style:--y={Math.sin(i * 2.4) * 61 - 66 + "px"}
              style:--angle={i * 49 + "deg"}
            ></i>
          {/each}
        {/if}
      </button>
    {/each}
  </div>
  {#if station}
    <section class="board" aria-label="Juniper Station">
      <div>
        <strong>Juniper Station</strong>
        {#if reduced || !motion}<span>Coast Line · Motion off</span>
        {:else}
          {#each [1, -1] as dir (dir)}
            {@const train = trainAt(second, dir === 1 ? 1 : -1)}
            <span>
              <b>{dir === 1 ? "1  Pier" : "2  Uptown"}</b>
              {train.phase === "Boarding"
                ? "Boarding"
                : train.time > 17
                  ? "In " + (39 - train.time) + "s"
                  : train.phase}
            </span>
          {/each}
        {/if}
      </div>
      <button onkeydown={key} onclick={() => pick("")}>Back to map</button>
    </section>
  {/if}
  <div class="tools">
    <button
      aria-label="Zoom out"
      disabled={zoom <= 1}
      onclick={() => adjust(1 / 1.35)}
    >
      −
    </button>
    <button
      aria-label="Show whole city"
      title="Show whole city"
      onclick={() => {
        reset();
        choose("");
      }}
    >
      <svg
        width="19"
        height="19"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        aria-hidden="true"
      >
        <path d="M2 8V2h6m4 0h6v6m0 4v6h-6m-4 0H2v-6" /><circle
          cx="10"
          cy="10"
          r="2"
        />
      </svg>
    </button>
    <button
      aria-label="Zoom in"
      disabled={zoom >= 3}
      onclick={() => adjust(1.35)}
    >
      +
    </button>
  </div>
</div>

<style>
  .activity,
  .change {
    position: absolute;
    top: 0;
    background: #fff3ce;
    color: var(--ink);
    border: 2px solid var(--ink);
    border-radius: 8px;
    padding: 3px 6px;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 850;
    pointer-events: none;
  }
  .change {
    background: #9e3d4b;
    color: white;
    animation: cheer 2.3s both;
    z-index: 3;
  }
  .change.profit {
    background: #14634b;
  }
  .station-pin .name {
    background: #146081;
    border-color: #fff6d4;
  }
  .board {
    position: absolute;
    bottom: 18px;
    left: 50%;
    transform: translateX(-50%);
    border: var(--shell);
    border-radius: 15px;
    display: flex;
    align-items: center;
    gap: 20px;
    background: #24243f;
    color: var(--paper);
    padding: 12px 16px;
    box-shadow: var(--lift);
    white-space: nowrap;
  }
  .board div {
    display: grid;
    gap: 3px;
    font-size: 13px;
  }
  .board strong {
    font-size: 18px;
  }
  .board span {
    display: flex;
    justify-content: space-between;
    gap: 16px;
  }
  .board b {
    color: #ffce60;
  }
  .board button {
    background: var(--gold);
    font-weight: 800;
    border: 0;
    border-radius: 9px;
    padding: 10px;
  }
  .viewport,
  .world,
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: clip;
  }
  .world {
    touch-action: none;
    cursor: grab;
    user-select: none;
  }
  .dragging,
  .dragging button {
    cursor: grabbing;
  }
  button {
    font: inherit;
    cursor: pointer;
    color: var(--ink);
  }
  .place {
    position: absolute;
    transform: translate(-50%, calc(-100% + var(--offset)));
    padding: 0;
    border: 0;
    background: none;
    display: flex;
    align-items: end;
    justify-content: center;
    overflow: visible;
    outline: none;
  }
  .name,
  .opening {
    display: flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    color: #fff9e3;
    background: #282849;
    box-shadow: 0 3px 0 #23214355;
    border: 2px solid #302845;
    font-size: clamp(11px, 1vw, 15px);
    font-weight: 850;
    border-radius: 7px;
    padding: 3px 6px;
    translate: var(--label-shift, 0px) 0;
    transform: translateY(50%);
    transition: transform 140ms ease;
  }
  .name span {
    max-width: 105px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .name b {
    font-size: 0.86em;
    color: #a2e9cc;
  }
  .name .hot {
    color: #ffbe64;
  }
  .place:hover .name,
  .place:focus-visible .name,
  .active .name {
    transform: translateY(39%);
    box-shadow:
      0 0 0 3px white,
      0 6px 0 #24213d55;
  }
  .place:hover,
  .place:focus-visible,
  .active {
    z-index: 2;
  }
  .active .name,
  .home .name {
    background: #ffda67;
    color: #292540;
  }
  .active b,
  .active .hot {
    color: #383050;
  }
  .owned .name {
    background: #11665e;
    color: white;
  }
  .owned b {
    color: #ffebaa;
  }
  .arcade .name {
    background: #643384;
    color: #ffebb2;
  }
  .arcade:disabled {
    cursor: default;
  }
  .arcade:disabled .name {
    display: none;
  }
  .wailer .name {
    background: #176e69;
    color: #f3fff8;
  }
  .wailer .whale-glyph {
    color: #ffe9a8;
  }
  .wailer .name span {
    max-width: 105px;
  }
  .lot .name {
    background: #fff0c8;
    color: var(--ink);
  }
  .progress {
    display: block;
    height: 5px;
    background: var(--ink);
    width: 62%;
    position: absolute;
    bottom: -18px;
    border: 2px solid var(--ink);
    border-radius: 4px;
    overflow: hidden;
  }
  .progress i {
    display: block;
    height: 100%;
    background: #79e6ab;
  }
  .tools {
    position: absolute;
    bottom: 18px;
    left: 18px;
    display: flex;
    gap: 4px;
  }
  .tools button {
    background: var(--paper);
    border: var(--shell);
    box-shadow: 0 3px var(--ink);
    height: 40px;
    width: 42px;
    border-radius: 10px;
    font-size: 24px;
    display: grid;
    place-items: center;
    font-weight: 850;
  }
  .tools button:disabled {
    background: #dbc6a6;
    color: #776556;
  }
  .opening {
    position: absolute;
    top: -12px;
    background: #fcdb69;
    color: var(--ink);
    animation: cheer 1.9s ease-out both;
  }
  .spark {
    position: absolute;
    top: 20%;
    height: 9px;
    width: 6px;
    background: #ffdf56;
    animation: pop 0.98s ease-out both;
  }
  .spark:nth-child(even) {
    background: #ff6e89;
  }
  .spark:nth-child(3n) {
    background: #8ef0c2;
  }
  @keyframes pop {
    from {
      opacity: 1;
    }
    to {
      transform: translate(var(--x), var(--y)) rotate(var(--angle));
      opacity: 0;
    }
  }
  @keyframes cheer {
    0% {
      transform: translateY(20px) scale(0.7);
    }
    15%,
    80% {
      transform: translateY(0);
    }
    100% {
      transform: translateY(-16px);
      opacity: 0;
    }
  }
  @media (max-width: 760px) {
    .activity {
      font-size: 9px;
      top: -10px;
    }
    .station-pin .name span {
      display: none;
    }
    .board {
      bottom: 59px;
      gap: 10px;
      padding: 8px 11px;
    }
    .board button {
      font-size: 12px;
    }
    .board div {
      font-size: 12px;
    }
    .name {
      font-size: 10px;
      padding: 2px 4px;
      gap: 2px;
    }
    .name span {
      max-width: 63px;
    }
    .place:not(.job) .name b {
      display: none;
    }
    .tools {
      left: 10px;
      bottom: 12px;
    }
    .place {
      min-width: 44px;
      min-height: 44px;
    }
    .tools button {
      height: 44px;
      width: 44px;
    }
    .board button {
      min-height: 44px;
    }
    .viewport:has(.active) .tools {
      bottom: calc(68dvh + 10px);
    }
  }
  :global([data-reduced-motion="true"]) .change {
    animation: none;
  }
  :global([data-reduced-motion="true"]) .spark,
  :global([data-reduced-motion="true"]) .opening {
    display: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .change {
      animation: none;
    }
    .spark,
    .opening {
      display: none;
    }
    .name {
      transition: none;
    }
  }
</style>
