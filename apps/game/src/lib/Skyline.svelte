<script lang="ts">
  import { ambientForDay } from "../renderers/scene.ts";
  let { day }: { day: number } = $props();
  const time = $derived(ambientForDay(day));
  const night = $derived(time === "night");
  const buildings = Array.from({ length: 27 }, (_, i) => ({
    x: i * 54 - 15,
    y: 358 + ((i * 97) % 138),
    width: 46 + ((i * 17) % 19),
  }));
</script>

<div class="sky" data-time={time} aria-hidden="true">
  <svg
    viewBox="0 0 1440 800"
    preserveAspectRatio="xMidYMid slice"
    shape-rendering="crispEdges"
  >
    <defs>
      <g id="cloudbank">
        <path
          fill="currentColor"
          d="M0 35h17V24h23V12h24V0h42v10h22v14h28v9h22v9H0z"
        /><path
          fill="white"
          opacity=".5"
          d="M17 24h35v-9h18V5h30v8H80v9H55v8H17z"
        />
      </g>
      <pattern id="lights" width="15" height="22" patternUnits="userSpaceOnUse">
        <path fill="var(--glass)" d="M4 6h7v9H4z" /><path
          fill="#ffe79b"
          opacity=".63"
          d="M4 6h7v3H4z"
        />
      </pattern>
      <g id="cedar">
        <path fill="#263952" d="M-5 0v-60H5V0z" /><path
          fill="var(--leaves)"
          d="M-40 -16v-10h10v-12h8v-13h-11v-10h10v-10h7v-12h-5v-9h8v-13h8v-16H5v16h8v13h8v9h-5v12h7v10h10v10H22v13h8v12h10v10Z"
        /><path
          fill="#9bdfba"
          opacity=".23"
          d="M-40 -16v-10h10v-12h8v-13h-11v-10h10v-10h7v-12h-5v-9h8v-13h8v-16H4v27h-8v29h-6v21h-8v20Z"
        />
      </g>
    </defs>
    {#if night}{#each Array(63) as _, i (i)}<path
          fill="#ffefba"
          opacity={0.45 + (i % 5) * 0.12}
          d={"M" + ((i * 353) % 1440) + " " + ((i * 79) % 325) + "h4v4h-4z"}
        />{/each}{/if}
    <g transform={night ? "translate(1050 156)" : "translate(348 182)"}>
      <circle r="93" fill="#fff5c0" opacity=".13" /><circle
        r="75"
        fill="#ffedbb"
        opacity=".22"
      /><circle r="58" fill={night ? "#e0eeff" : "#fff3b0"} />
      {#if night}<circle cx="23" cy="-17" r="47" fill="#353e75" />{/if}
    </g>
    <g class="haze" color="var(--cloud)">
      {#each Array(9) as _, i (i)}<use
          href="#cloudbank"
          transform={"translate(" +
            (i * 207 - 160) +
            " " +
            (85 + ((i * 97) % 190)) +
            ") scale(" +
            (0.55 + (i % 4) * 0.22) +
            ")"}
        />{/each}
    </g>
    <path
      fill="var(--far)"
      d="M0 328h58v-39h40v-22h60v27h51v43h37v17h45v-18h48v-36h52v-28h64v34h47v48h390v-34h87v-52h58v-32h80v36h43v29h48v28h70v-21h42v-43h50v29h70v506H0z"
    />
    {#each buildings as b, i (b.x)}
      <g transform={"translate(" + b.x + " " + (b.y - 38) + ")"}>
        <path
          fill="var(--mid)"
          d={"M0 350V0h8v-12h22v12h" + (b.width - 30) + "v350z"}
        />
        <rect
          x="4"
          y="8"
          width={b.width - 10}
          height="244"
          fill="url(#lights)"
          opacity=".47"
        />
        {#if i % 4 === 1}<path
            d="M13 -12v-36"
            stroke="var(--mid)"
            stroke-width="4"
          /><circle cx="13" cy="-48" r="4" fill="#ff8775" />{/if}
      </g>
    {/each}
    <path
      fill="var(--near)"
      d="M0 495h79v-45h34v-16h52v35h58v44h68v24h80v-46h78v24h632v-43h66v24h49v-54h55v-14h46v57h46v-38h97v353H0z"
    />
    <rect y="542" width="1440" height="258" fill="var(--water)" />
    {#each Array(76) as _, i (i)}
      <rect
        x={(i * 159) % 1440}
        y={550 + ((i * 47) % 200)}
        width={8 + ((i * 37) % 66)}
        height="4"
        opacity={i % 3 === 0 ? 0.25 : 0.1}
        fill="#fff4c7"
      />
    {/each}
    <g class="ferry">
      <path fill="#283952" d="M0 0h99l-11 14H12z" /><path
        fill="#fdf1d4"
        d="M15 -12h57V0H15z"
      /><path fill="#ff946b" d="M28 -20h10v8H28z" /><path
        stroke="#568097"
        stroke-width="6"
        stroke-dasharray="6 4"
        d="M21 -6h47"
      />
    </g>
    {#each Array(34) as _, i (i)}<use
        href="#cedar"
        transform={"translate(" +
          (i * 46 - 22) +
          " " +
          (715 + ((i * 23) % 73)) +
          ") scale(" +
          (0.9 + ((i * 7) % 13) * 0.11) +
          ")"}
      />{/each}
    <rect y="727" width="1440" height="80" fill="var(--leaves)" />
  </svg>
</div>

<style>
  .sky {
    position: fixed;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
    --far: #94b7c1;
    --mid: #648ca8;
    --near: #496a8c;
    --glass: #386587;
    --cloud: #fffae7;
    --leaves: #214e58;
    --water: #5aa5b2;
    background: linear-gradient(#6bbce4, #ffedc1 55%, #65869a);
  }
  .sky[data-time="afternoon"] {
    background: linear-gradient(#568adc, #f6cc9d 55%, #877ac0);
    --far: #a8a4ce;
    --mid: #787db2;
    --near: #4f5d90;
    --water: #768cc4;
  }
  .sky[data-time="evening"] {
    background: linear-gradient(#7761a6, #fa9589 32%, #ffdb9c 55%, #734b83);
    --cloud: #ffcfac;
    --far: #ca8498;
    --mid: #936889;
    --near: #624e78;
    --glass: #ffe7b2;
    --water: #a57694;
    --leaves: #3b395d;
  }
  .sky[data-time="night"] {
    background: linear-gradient(#121835, #424b86 38%, #d595ab 70%);
    --far: #494c80;
    --mid: #333861;
    --near: #222c52;
    --water: #31436d;
    --leaves: #141e39;
    --glass: #ffc47c;
    --cloud: #686694;
  }
  svg {
    height: 100%;
    width: 100%;
  }
  .haze {
    animation: drift 60s ease-in-out infinite alternate;
    opacity: 0.84;
  }
  .ferry {
    animation: cross 82s linear infinite;
    animation-delay: -22s;
  }
  @keyframes drift {
    to {
      transform: translateX(156px);
    }
  }
  @keyframes cross {
    from {
      transform: translate(-100px, 590px);
    }
    to {
      transform: translate(1450px, 590px);
    }
  }
  :global([data-reduced-motion="true"]) g {
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    g {
      animation: none;
    }
  }
</style>
