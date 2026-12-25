<script lang="ts">
  import { tick } from "svelte";
  import type { DialogueStoredLine } from "./dialogue.ts";
  import {
    wailerPostMeta,
    wailerSeedPosts,
    wailerShowsLocalFooter,
  } from "./wailer.ts";

  let {
    open,
    posts,
    currentDay,
    fans,
    onclose,
  }: {
    open: boolean;
    posts: readonly DialogueStoredLine[];
    currentDay: number;
    fans: number;
    onclose: () => void;
  } = $props();

  const FOCUSABLE =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  let dialogEl = $state<HTMLElement>();
  let closeButton = $state<HTMLButtonElement>();

  const listed = $derived(posts.length ? posts : wailerSeedPosts);
  const showsLocalFooter = $derived(wailerShowsLocalFooter(listed));

  $effect(() => {
    if (!open) return;
    void tick().then(() => closeButton?.focus());
  });

  function handleDialogKeydown(event: KeyboardEvent) {
    if (event.key !== "Tab" || !dialogEl) return;
    const items = Array.from(dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (!items.length) {
      event.preventDefault();
      dialogEl.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const outside = active === dialogEl || !dialogEl.contains(active);
    if (event.shiftKey) {
      if (outside || active === first) {
        event.preventDefault();
        last.focus();
      }
    } else if (outside || active === last) {
      event.preventDefault();
      first.focus();
    }
  }
</script>

{#if open}
  <div class="wailer-layer">
    <button
      class="wailer-backdrop"
      type="button"
      aria-label="Close Wailer"
      tabindex="-1"
      onclick={onclose}
    ></button>
    <section
      class="wailer-panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wailer-title"
      tabindex="-1"
      bind:this={dialogEl}
      onkeydown={handleDialogKeydown}
    >
      <header class="wailer-head">
        <div class="wailer-brand">
          <svg
            class="wailer-whale"
            viewBox="0 0 48 48"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M5 27c0-6.6 7.2-11 15.6-11 5 0 9.5 1.4 13.2 4 1.8-2.8 4.6-4.6 8.2-5.2-.9 2.7-.8 5 .4 7.2-2.9.2-5.2 1.2-7.2 3.2-1.9 5.7-6.8 9.3-14.2 9.3C10.2 34.5 5 32.4 5 27Z"
              fill="currentColor"
            />
            <circle cx="16" cy="25" r="1.8" fill="var(--panel, #faf7e6)" />
            <path
              d="M21.5 12.5c-1.1-3.4-.2-6.1 2.3-8.1M24 12.5c1.6-3.2 4.2-4.6 7.4-4.2"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
            />
          </svg>
          <div>
            <h2 id="wailer-title">Wailer</h2>
            <p class="wailer-tagline">What Port Juniper is wailing about.</p>
          </div>
        </div>
        <button
          class="wailer-close"
          type="button"
          aria-label="Close Wailer"
          bind:this={closeButton}
          onclick={onclose}
        >
          ×
        </button>
      </header>

      <div class="wailer-feed" aria-label="Wailer posts">
        {#each listed as post (post.id)}
          {@const meta = wailerPostMeta(post, currentDay, fans)}
          <article
            class="wailer-post"
            data-testid="wailer-post"
            data-source={post.source}
          >
            <span
              class="wailer-avatar"
              style={`--avatar-hue:${meta.hue}`}
              aria-hidden="true"
            >
              {meta.initials}
            </span>
            <div class="wailer-post-body">
              <div class="wailer-who">
                <strong>{post.name}</strong>
                <span class="wailer-handle">@{post.handle}</span>
                <span class="wailer-time">{meta.label}</span>
                {#if post.source === "local"}
                  <span class="wailer-local-tag">local</span>
                {/if}
              </div>
              <p class="wailer-text">{post.text}</p>
              <div class="wailer-metrics">
                <span aria-label={`${meta.replies} replies`} title="Replies">
                  <span aria-hidden="true">↩</span>
                  {meta.replies}
                </span>
                <span aria-label={`${meta.reposts} reposts`} title="Reposts">
                  <span aria-hidden="true">⇄</span>
                  {meta.reposts}
                </span>
                <span aria-label={`${meta.likes} likes`} title="Likes">
                  <span aria-hidden="true">♡</span>
                  {meta.likes}
                </span>
              </div>
            </div>
          </article>
        {/each}
      </div>

      {#if showsLocalFooter}
        <p class="wailer-local-footer" data-testid="wailer-local-footer">
          Showing local lines — no provider connected
        </p>
      {/if}
    </section>
  </div>
{/if}

<style>
  .wailer-layer {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    justify-content: flex-end;
  }
  .wailer-backdrop {
    position: absolute;
    inset: 0;
    border: 0;
    padding: 0;
    margin: 0;
    background: rgba(12, 20, 26, 0.5);
    cursor: pointer;
  }
  .wailer-panel {
    position: relative;
    z-index: 1;
    width: min(430px, 100vw);
    height: 100%;
    max-height: 100dvh;
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--panel, #faf7e6);
    color: var(--panel-fg, #173434);
    border-left: 1px solid var(--line, #89989066);
    box-shadow: -18px 0 44px rgba(0, 0, 0, 0.24);
    animation: wailer-slide-in 220ms ease-out;
  }
  .wailer-head {
    flex: 0 0 auto;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 16px 14px;
    border-bottom: 1px solid var(--line, #89989066);
  }
  .wailer-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .wailer-whale {
    width: 40px;
    height: 40px;
    flex: 0 0 auto;
    color: #2a8f86;
  }
  .wailer-brand h2 {
    margin: 0;
    font: 800 22px/1.1 system-ui;
    letter-spacing: -0.4px;
  }
  .wailer-tagline {
    margin: 3px 0 0;
    max-width: none;
    font-size: 12px;
    line-height: 1.35;
    color: var(--muted, #486763);
  }
  .wailer-close {
    flex: 0 0 auto;
    width: 34px;
    height: 34px;
    padding: 0;
    border: 1px solid var(--line, #89989066);
    border-radius: var(--radius-control, 9px);
    background: transparent;
    color: inherit;
    font: 400 22px/1 system-ui;
    cursor: pointer;
  }
  .wailer-close:hover {
    color: var(--accent, #166452);
  }
  .wailer-feed {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    display: grid;
    align-content: start;
    gap: 10px;
    padding: 14px;
  }
  .wailer-post {
    display: grid;
    grid-template-columns: 38px minmax(0, 1fr);
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--line, #89989066);
    border-radius: 12px;
    background: color-mix(in srgb, var(--panel, #faf7e6) 92%, white);
    min-width: 0;
  }
  .wailer-avatar {
    width: 38px;
    height: 38px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: hsl(var(--avatar-hue, 170) 46% 38%);
    color: #fff;
    font: 800 13px/1 system-ui;
    letter-spacing: 0.3px;
  }
  .wailer-post-body {
    min-width: 0;
    display: grid;
    gap: 6px;
  }
  .wailer-who {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
    min-width: 0;
  }
  .wailer-who strong {
    font-size: 13px;
  }
  .wailer-handle,
  .wailer-time {
    font-size: 11px;
    color: var(--muted, #486763);
    overflow-wrap: anywhere;
  }
  .wailer-time::before {
    content: "·";
    margin-right: 6px;
  }
  .wailer-local-tag {
    font-size: 9px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--muted, #486763);
    border: 1px solid var(--line, #89989066);
    border-radius: 999px;
    padding: 0 5px;
    opacity: 0.85;
  }
  .wailer-text {
    margin: 0;
    max-width: none;
    font-size: 13px;
    line-height: 1.42;
    overflow-wrap: anywhere;
  }
  .wailer-metrics {
    display: flex;
    gap: 16px;
    font-size: 11px;
    color: var(--muted, #486763);
  }
  .wailer-metrics span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .wailer-local-footer {
    flex: 0 0 auto;
    margin: 0;
    max-width: none;
    padding: 10px 16px;
    border-top: 1px solid var(--line, #89989066);
    font-size: 11px;
    line-height: 1.3;
    color: var(--muted, #486763);
  }
  @keyframes wailer-slide-in {
    from {
      transform: translateX(24px);
      opacity: 0;
    }
    to {
      transform: translateX(0);
      opacity: 1;
    }
  }
  :global(main[data-reduced-motion="true"]) .wailer-panel {
    animation: none;
  }
  @media (max-width: 760px) {
    .wailer-layer {
      justify-content: stretch;
    }
    .wailer-panel {
      width: 100vw;
      max-width: 100vw;
      border-left: 0;
      box-shadow: none;
    }
    .wailer-head {
      position: sticky;
      top: 0;
      z-index: 2;
      align-items: center;
      padding: calc(12px + env(safe-area-inset-top, 0px)) 12px 12px;
      background: var(--panel, #faf7e6);
    }
    .wailer-close {
      width: 44px;
      height: 44px;
      min-width: 44px;
      min-height: 44px;
      font-size: 26px;
    }
    .wailer-tagline {
      font-size: 13px;
    }
    .wailer-feed {
      padding: 10px;
      gap: 8px;
    }
    .wailer-post {
      padding: 10px;
    }
    .wailer-text {
      font-size: 14px;
    }
    .wailer-local-tag {
      font-size: 11px;
    }
    .wailer-local-footer {
      padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px));
      font-size: 12px;
    }
  }
</style>
