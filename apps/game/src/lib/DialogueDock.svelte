<script lang="ts">
  import { onMount } from "svelte";
  import {
    parseChatInput,
    type DialogueChatTarget,
  } from "../../../../packages/core/src/dialogue.ts";
  import type { DialogueStoredLine } from "./dialogue.ts";

  let {
    world,
    targets,
    busy,
    onsend,
  }: {
    world: readonly DialogueStoredLine[];
    targets: readonly DialogueChatTarget[];
    busy: boolean;
    onsend: (targetId: string, text: string) => boolean;
  } = $props();

  let open = $state(true);
  let selectedId = $state("");
  let text = $state("");

  const parsed = $derived(parseChatInput(text));
  const selected = $derived(
    targets.find((target) => target.id === selectedId) ?? null,
  );
  const canSend = $derived(parsed !== null && !busy && selected !== null);

  onMount(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 640px)").matches
    ) {
      open = false;
    }
  });

  $effect(() => {
    const list = targets;
    if (!list.some((target) => target.id === selectedId)) {
      selectedId = list[0]?.id ?? "";
    }
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    send();
  }

  function send() {
    const value = parseChatInput(text);
    const target = targets.find((item) => item.id === selectedId);
    if (!value || busy || !target) return;
    if (onsend(target.id, value)) text = "";
  }
</script>

<section class="dock" class:open aria-label="Studio chatter dock">
  <button
    class="dock-toggle"
    type="button"
    aria-expanded={open}
    aria-controls="studio-chatter-panel"
    onclick={() => (open = !open)}
  >
    <span class="dock-title">Studio chatter</span>
    <span class="dock-chevron" aria-hidden="true">{open ? "▾" : "▸"}</span>
  </button>
  {#if open}
    <div class="dock-panel" id="studio-chatter-panel">
      <button
        class="sheet-close"
        type="button"
        aria-label="Close studio chatter"
        onclick={() => (open = false)}
      >
        Close
      </button>
      <div
        class="log"
        data-testid="world-chat"
        role="log"
        aria-live="polite"
        aria-label="Studio chatter"
      >
        {#if world.length === 0}
          <p class="empty">
            Quiet in the studio so far. Talk to the team or start a build.
          </p>
        {:else}
          {#each world as line}
            <p
              class="line"
              data-testid="world-chat-line"
              data-source={line.source}
            >
              <strong class="speaker">{line.name}</strong>
              <span class="text">{line.text}</span>
              {#if line.source === "local"}
                <span class="local-tag">local</span>
              {/if}
            </p>
          {/each}
        {/if}
      </div>
      <form class="composer" onsubmit={submit}>
        <label class="sr-only" for="dialogue-chat-target">Chat with</label>
        <select
          id="dialogue-chat-target"
          data-testid="chat-target"
          bind:value={selectedId}
          disabled={targets.length === 0}
        >
          {#each targets as target (target.id)}
            <option value={target.id}>{target.name} · {target.role}</option>
          {/each}
        </select>
        <label class="sr-only" for="dialogue-chat-input">Your line</label>
        <input
          id="dialogue-chat-input"
          data-testid="chat-input"
          type="text"
          maxlength="240"
          placeholder={selected
            ? `Message ${selected.name}`
            : "No one to talk to yet"}
          bind:value={text}
          autocomplete="off"
          enterkeyhint="send"
        />
        <button data-testid="chat-send" type="submit" disabled={!canSend}>
          Send
        </button>
      </form>
    </div>
  {/if}
</section>

<style>
  .dock {
    background: var(--panel, #faf7e6);
    color: var(--panel-fg, #173434);
    border: 1px solid var(--line, #89989066);
    border-radius: var(--radius-panel, 12px);
    min-width: 0;
    max-width: 100%;
  }
  .dock-toggle {
    width: 100%;
    min-height: 40px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    border: 0;
    background: transparent;
    color: inherit;
    font: 700 13px/1.2 system-ui;
    text-align: left;
    cursor: pointer;
  }
  .dock-toggle:hover {
    color: var(--accent, #166452);
  }
  .dock.open .dock-toggle {
    border-bottom: 1px solid var(--line, #89989066);
    border-radius: calc(var(--radius-panel, 12px) - 1px)
      calc(var(--radius-panel, 12px) - 1px) 0 0;
  }
  .dock-chevron {
    font-size: 12px;
    opacity: 0.75;
  }
  .dock-panel {
    display: grid;
    gap: 8px;
    padding: 10px 12px 12px;
    min-width: 0;
  }
  .sheet-close {
    display: none;
  }
  .log {
    display: grid;
    gap: 6px;
    align-content: start;
    max-height: 180px;
    overflow-y: auto;
    overflow-x: hidden;
    min-width: 0;
  }
  .line {
    margin: 0;
    padding: 0;
    max-width: none;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 6px;
    font-size: 13px;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }
  .speaker {
    font-weight: 700;
  }
  .text {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .local-tag {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--muted, #486763);
    border: 1px solid var(--line, #89989066);
    border-radius: 999px;
    padding: 0 5px;
    opacity: 0.85;
  }
  .empty {
    margin: 0;
    max-width: none;
    font-size: 12px;
    line-height: 1.4;
    color: var(--muted, #486763);
  }
  .composer {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    min-width: 0;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  select,
  input {
    min-width: 0;
    width: 100%;
    min-height: 36px;
    padding: 7px 8px;
    border: 1px solid var(--line, #89989066);
    border-radius: var(--radius-control, 9px);
    background: var(--panel, #faf7e6);
    color: inherit;
    font: 400 13px/1.3 system-ui;
  }
  .composer button {
    min-height: 36px;
    padding: 7px 12px;
    border: 0;
    border-radius: var(--radius-control, 9px);
    background: var(--accent, #166452);
    color: var(--on-accent, #ffffff);
    font: 600 13px/1.2 system-ui;
    cursor: pointer;
  }
  .composer button:hover:not(:disabled) {
    filter: brightness(1.06);
  }
  .composer button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  @media (min-width: 560px) {
    .composer {
      grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.4fr) auto;
      align-items: center;
    }
  }
  @media (max-width: 640px) {
    .dock.open .dock-toggle {
      border-bottom: 0;
      border-radius: calc(var(--radius-panel, 12px) - 1px);
    }
    .sheet-close {
      display: block;
      justify-self: end;
      min-height: 32px;
      padding: 4px 10px;
      border: 1px solid var(--line, #89989066);
      border-radius: var(--radius-control, 9px);
      background: transparent;
      color: inherit;
      font: 600 12px/1.2 system-ui;
      cursor: pointer;
    }
    .dock.open .dock-panel {
      position: fixed;
      left: 8px;
      right: 8px;
      bottom: 8px;
      z-index: 60;
      max-height: 62dvh;
      overflow-y: auto;
      background: var(--panel, #faf7e6);
      color: var(--panel-fg, #173434);
      border: 1px solid var(--line, #89989066);
      border-radius: 14px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
    }
    .dock.open .dock-panel .log {
      max-height: none;
    }
  }
</style>
