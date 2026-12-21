<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import { base } from "../../../../extensions/base/index.ts";
  import { market } from "../../../../extensions/weekend-market/index.ts";
  import { studioOffers } from "../../../../extensions/base/offers.ts";
  import ManagementDrawer from "./ManagementDrawer.svelte";
  import type { PackInput } from "./drawer.ts";
  import {
    loadSettings,
    saveSettings,
    type DisplaySettings,
  } from "./settings.ts";
  import {
    POPUP_FOCUSABLE_SELECTOR,
    buildAllocationPopup,
    buildBriefPopup,
    buildOfferCards,
    buildStageModel,
    buildTimeControls,
    buildWorkPopup,
    type StagePopupView,
  } from "./popups.ts";
  import { createFeedbackSound } from "./sound.ts";
  import { feedbackCueKey, shipFeedback } from "../renderers/feedback.ts";
  import {
    activeProject,
    allocationPreview,
    cashCents,
    currentProject,
    newStudio,
    weeklyNetCents,
    STUDIO_ROOM_PROPS,
    type StudioAction,
    type StudioOffer,
    type StudioState,
  } from "../../../../packages/core/src/studio.ts";
  import {
    HardlyDatabase,
    PortfolioRepository,
    StudioRepository,
  } from "../../../../packages/persistence/src/index.ts";
  import {
    artifactInput,
    artifactVersionInput,
  } from "../../../../packages/artifacts/src/manifest.ts";
  import {
    checkStarterFiles,
    starterForOffer,
  } from "../../../../packages/artifacts/src/starter.ts";
  import { portablePackage } from "../../../../packages/artifacts/src/export.ts";
  import {
    buildPreviewDocument,
    PREVIEW_SANDBOX,
  } from "../../../../packages/artifacts/src/preview.ts";
  import {
    ROOM_PROPS,
    createStageRenderer,
    cssVarsText,
    formatCash,
    projectScene,
    type RoomProp,
  } from "../renderers/index.ts";
  import type { ArtifactVersionRecord } from "../../../../packages/contracts/src/index.ts";
  import type {
    Idea,
    State as LegacyState,
  } from "../../../../packages/core/src/game.ts";

  const offers: StudioOffer[] = studioOffers();
  const offerById = new Map(offers.map((offer) => [offer.briefId, offer]));
  const availablePacks: readonly PackInput[] = [
    { id: base.id, version: base.version, stateVersion: 1 },
    { id: market.id, version: market.version, stateVersion: 1 },
  ];
  const fallbackState = newStudio(42);
  const feedbackSound = createFeedbackSound();

  let db: HardlyDatabase | null = null;
  let studioRepo: StudioRepository | null = null;
  let portfolio: PortfolioRepository | null = null;

  let saveId = $state("save_main");
  let studio = $state<StudioState | null>(null);
  let revision = $state(0);
  let currentVersion = $state<ArtifactVersionRecord | null>(null);
  let previewMode = $state<"phone" | "desktop">("phone");
  let selectedOptional = $state<Record<string, string[]>>({});
  let busy = $state(false);
  let error = $state("");
  let notice = $state("");
  let loadError = $state("");
  let initialized = $state(false);
  let cancelArmed = $state(false);
  let settings: DisplaySettings = $state.raw({ ...loadSettings() });
  let drawerOpen = $state(false);
  let drawerTrigger = $state<HTMLButtonElement | null>(null);
  let popup = $state<StagePopupView | null>(null);
  let popupTrigger = $state<HTMLElement | null>(null);
  let popupEl = $state<HTMLElement | null>(null);
  let activePacks = $state<PackInput[]>([]);
  let stageInstance: ReturnType<typeof createStageRenderer> | null =
    $state.raw(null);
  let sceneEl = $state<HTMLElement | null>(null);
  let sceneMounted = $state(false);
  let cueTimers: ReturnType<typeof setTimeout>[] = [];
  let lastCueKey = "";

  const theme = $derived(settings.theme);
  const themeStyle = $derived(cssVarsText(theme));
  const project = $derived(studio ? currentProject(studio) : null);
  const active = $derived(studio ? activeProject(studio) : null);
  const cash = $derived(studio ? cashCents(studio) : 0);
  const weeklyNet = $derived(studio ? weeklyNetCents(studio) : 0);
  const stageModel = $derived(buildStageModel(studio ?? fallbackState, offers));
  const feedback = $derived(
    studio
      ? shipFeedback(studio, { reducedMotion: settings.reducedMotion })
      : null,
  );
  const showFeedback = $derived(
    feedback !== null &&
      feedback.phase !== "idle" &&
      feedback.phase !== "developing",
  );
  const rainDrops = $derived(
    feedback?.rainCloud && !feedback.rainCloud.static
      ? Array.from({ length: feedback.rainCloud.dropCount }, (_, n) => n)
      : [],
  );
  const offerCards = $derived(buildOfferCards(studio ?? fallbackState, offers));
  const timeControls = $derived(buildTimeControls(studio ?? fallbackState));
  const briefPopup = $derived(
    studio && popup && popup.id === "brief"
      ? buildBriefPopup(studio, offers, popup.briefId, selectedOptional)
      : null,
  );
  const allocationPopup = $derived(
    studio && popup && popup.id === "allocation"
      ? buildAllocationPopup(studio, popup.projectId)
      : null,
  );
  const workPopup = $derived(
    studio && popup && popup.id === "work" ? buildWorkPopup(studio) : null,
  );
  const previewDoc = $derived.by(() => {
    if (!currentVersion) return "";
    try {
      return buildPreviewDocument(currentVersion.files);
    } catch {
      return "";
    }
  });
  const activeDeveloping = $derived(
    active !== null && active.status === "developing",
  );
  const sceneAllocation = $derived.by(() => {
    const state = studio;
    const running = state ? activeProject(state) : null;
    if (!state || !running) return null;
    const preview = allocationPreview(state, running.id);
    return {
      id: preview.allocation,
      label: preview.label,
      description: preview.description,
      workPointsPerDay: preview.workPointsPerDay,
      qualityPercent: Math.round(preview.projectedQualityBps / 100),
      deadlineRiskLabel: preview.deadlineRiskLabel,
    };
  });
  const exportAvailable = $derived(
    Boolean(
      currentVersion?.id ??
      project?.approvedVersionId ??
      project?.candidateVersionId,
    ),
  );

  function sceneState(state: StudioState): LegacyState {
    const running = activeProject(state);
    const done = state.projects.filter((item) =>
      ["delivered", "cancelled"].includes(item.status),
    );
    return {
      day: state.day,
      cents: cashCents(state),
      seed: state.seed,
      rngState: state.rngState,
      completed: done.map((item) => item.id),
      active: running
        ? {
            id: running.id,
            left: Math.ceil(running.remainingWorkPoints / 10),
          }
        : null,
    };
  }

  function sceneCatalog(state: StudioState): ReadonlyMap<string, Idea> {
    const catalog = new Map<string, Idea>();
    for (const item of state.projects) {
      catalog.set(item.id, {
        id: item.id,
        kind: item.kind,
        title: item.title,
        client: item.clientName,
        audience: item.audience,
        goal: item.need,
        tests: [...item.requiredTestIds],
        days: Math.max(1, item.deadlineDay - item.acceptedDay),
        fee: item.feeCents,
      });
    }
    return catalog;
  }

  /**
   * Room props shown by renderers: structural furniture always, growth props
   * only once bought in this save (no placement step).
   */
  function sceneProps(state: StudioState): readonly RoomProp[] {
    return ROOM_PROPS.filter((prop) => {
      if (prop !== "plant") return true;
      const growth = STUDIO_ROOM_PROPS.find((item) => item.id === prop);
      return growth !== undefined && state.ownedRoomProps.includes(growth.id);
    });
  }

  $effect(() => {
    const reducedMotion = settings.reducedMotion;
    if (!sceneEl) return;
    const current = createStageRenderer({ reducedMotion });
    stageInstance = current;
    current.mount(sceneEl);
    sceneMounted = true;
    return () => {
      sceneMounted = false;
      if (stageInstance === current) stageInstance = null;
      current.dispose();
    };
  });

  $effect(() => {
    const current = stageInstance;
    const state = studio;
    if (!current || !sceneMounted || !sceneEl || !state) return;
    current.render(
      projectScene(
        sceneState(state),
        sceneCatalog(state),
        undefined,
        sceneAllocation,
        sceneProps(state),
      ),
    );
  });

  // Synthesized ship cues play once per distinct feedback moment, only after
  // the player opted in via the mute toggle. Silent and unmuted-default otherwise.
  $effect(() => {
    const view = feedback;
    const muted = settings.muted;
    const visible = showFeedback;
    if (!view || !visible || muted) return;
    const key = feedbackCueKey(view);
    if (key === lastCueKey) return;
    if (!feedbackSound.enabled) return;
    lastCueKey = key;
    for (const timer of cueTimers) clearTimeout(timer);
    cueTimers = [];
    for (const cue of view.soundCues) {
      const delay = view.motion.reduced ? Math.min(cue.atMs, 60) : cue.atMs;
      if (delay <= 0) {
        feedbackSound.play(cue.cue, cue.volume);
      } else {
        cueTimers.push(
          setTimeout(() => feedbackSound.play(cue.cue, cue.volume), delay),
        );
      }
    }
  });

  onDestroy(() => {
    for (const timer of cueTimers) clearTimeout(timer);
    cueTimers = [];
    feedbackSound.dispose();
  });

  // Load the committed artifact version matching the selected project.
  $effect(() => {
    const versionId =
      project?.approvedVersionId ?? project?.candidateVersionId ?? null;
    if (!versionId) {
      currentVersion = null;
      return;
    }
    if (currentVersion?.id === versionId) return;
    const repo = portfolio;
    if (!repo) return;
    void repo
      .getVersion(versionId)
      .then((version) => {
        if (version) currentVersion = version;
      })
      .catch((reason) => {
        error = reason instanceof Error ? reason.message : String(reason);
      });
  });

  // Play mode advances days on a timer only while visible and actively working.
  $effect(() => {
    const state = studio;
    if (!state || state.paused || !activeDeveloping) return;
    const delay = state.speed === 4 ? 350 : 1200;
    const timer = setInterval(() => {
      if (!busy) void runAction({ type: "advance_day" });
    }, delay);
    return () => clearInterval(timer);
  });

  onMount(() => {
    let cancelled = false;
    const onVisibility = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden" &&
        studio &&
        !studio.paused &&
        !busy
      )
        void runAction({ type: "set_paused", paused: true });
    };
    document.addEventListener("visibilitychange", onVisibility);
    (async () => {
      try {
        db = new HardlyDatabase();
        studioRepo = new StudioRepository(db);
        portfolio = new PortfolioRepository(db);
        const saves = await studioRepo.listSaves();
        let snapshot = saves.length
          ? saves[saves.length - 1]
          : await studioRepo.createSave({ id: "save_main", seed: 42 });
        if (cancelled) return;
        saveId = snapshot.save.id;
        studio = snapshot.studio;
        revision = snapshot.revision;
        activePacks = snapshot.save.activePacks.map((pack) => ({
          id: pack.id,
          version: pack.version,
          stateVersion: pack.stateVersion,
        }));
        initialized = true;
      } catch (reason) {
        loadError = reason instanceof Error ? reason.message : String(reason);
      }
    })();
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      db?.close();
    };
  });

  function describeError(reason: unknown): string {
    return reason instanceof Error ? reason.message : String(reason);
  }

  function updateSettings(patch: Partial<DisplaySettings>) {
    settings = saveSettings({ ...settings, ...patch });
    if (patch.muted === false) {
      feedbackSound.enable();
    } else if (patch.muted === true) {
      feedbackSound.disable();
    }
  }

  function toggleDrawer() {
    if (!drawerOpen) {
      popup = null;
      cancelArmed = false;
    }
    drawerOpen = !drawerOpen;
  }

  function closeDrawer() {
    drawerOpen = false;
    drawerTrigger?.focus();
  }

  function handleDrawerAction(action: StudioAction) {
    cancelArmed = false;
    void runAction(action);
  }

  function handleDrawerStarter(projectId: string) {
    if (project?.id !== projectId) return;
    void createStarterAndReview();
  }

  function focusPopup() {
    void tick().then(() => {
      if (!popupEl) return;
      const first = popupEl.querySelector<HTMLElement>(
        POPUP_FOCUSABLE_SELECTOR,
      );
      (first ?? popupEl).focus();
    });
  }

  function openPopup(view: StagePopupView, trigger: EventTarget | null = null) {
    if (trigger instanceof HTMLElement) popupTrigger = trigger;
    popup = view;
    cancelArmed = false;
    focusPopup();
  }

  function switchPopup(view: StagePopupView) {
    popup = view;
    cancelArmed = false;
    focusPopup();
  }

  function closePopup() {
    if (!popup) return;
    popup = null;
    cancelArmed = false;
    const trigger = popupTrigger;
    popupTrigger = null;
    void tick().then(() => trigger?.focus());
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    if (drawerOpen || !popup) return;
    event.preventDefault();
    closePopup();
  }

  function handlePopupKeydown(event: KeyboardEvent) {
    if (event.key !== "Tab" || !popupEl) return;
    const items = Array.from(
      popupEl.querySelectorAll<HTMLElement>(POPUP_FOCUSABLE_SELECTOR),
    );
    if (!items.length) {
      event.preventDefault();
      popupEl.focus();
      return;
    }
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

  async function runAction(
    action: StudioAction,
    quiet = false,
  ): Promise<boolean> {
    if (!studioRepo || !studio || busy) return false;
    busy = true;
    if (!quiet) {
      error = "";
      notice = "";
    }
    try {
      const snapshot = await studioRepo.applyAction(saveId, action, offers);
      studio = snapshot.studio;
      revision = snapshot.revision;
      return true;
    } catch (reason) {
      error = describeError(reason);
      return false;
    } finally {
      busy = false;
    }
  }

  function toggleOptional(
    briefId: string,
    featureId: string,
    checked: boolean,
  ) {
    const current = selectedOptional[briefId] ?? [];
    selectedOptional = {
      ...selectedOptional,
      [briefId]: checked
        ? [featureId]
        : current.filter((id) => id !== featureId),
    };
  }

  async function acceptBriefPopup() {
    if (!briefPopup?.acceptAction) return;
    const ok = await runAction(briefPopup.acceptAction);
    if (!ok) return;
    const state = studio;
    if (!state) return;
    const running = activeProject(state);
    if (running && running.status === "developing") {
      switchPopup({ id: "allocation", projectId: running.id });
    }
  }

  async function createStarterAndReview() {
    const state = studio;
    const repo = studioRepo;
    const target = project;
    if (!state || !repo || !target || busy) return;
    if (target.status !== "review" || target.artifactId) return;
    const offer = offerById.get(target.briefId);
    if (!offer) {
      error = "This brief comes from a pack that is not loaded.";
      return;
    }
    busy = true;
    error = "";
    notice = "";
    try {
      const scoped: StudioOffer = {
        ...offer,
        optionalFeatures: target.optionalFeatures,
      };
      const files = starterForOffer(scoped);
      const testIds = [
        ...target.requiredTestIds,
        ...target.optionalFeatures.map((feature) => feature.testId),
      ];
      const checks = checkStarterFiles(files, testIds);
      const seq = target.id.replace(/^prj_/, "");
      const artifactId = `art_${saveId}_${seq}`;
      const versionId = `ver_${saveId}_${seq}-1`;
      const artifact = artifactInput({
        id: artifactId,
        title: target.title,
        profile: target.kind,
        createdAtDay: target.acceptedDay,
        ownerSaveId: saveId,
      });
      const version = artifactVersionInput({
        id: versionId,
        artifactId,
        parentVersionId: null,
        files,
        provenance: {
          source: "starter",
          recipeId: target.briefId,
          recipeVersion: "1.0.0",
          packVersions: {
            base: "1.0.0",
            weekend: market.version,
          },
          model: null,
          jobId: null,
        },
        editableFields: ["content.title", "content.group", "content.contact"],
        evidenceRefs: testIds,
      });
      const action: StudioAction = {
        type: "attach_artifact",
        projectId: target.id,
        artifactId,
        versionId,
        digest: version.digest,
        checks,
      };
      const snapshot = await repo.attachArtifact(
        saveId,
        artifact,
        version,
        action,
        offers,
      );
      studio = snapshot.studio;
      revision = snapshot.revision;
      currentVersion = version;
      notice = `Committed ${versionId} for review.`;
    } catch (reason) {
      error = describeError(reason);
    } finally {
      busy = false;
    }
  }

  function approveReview() {
    if (!workPopup?.approveAction) return;
    void runAction(workPopup.approveAction);
  }

  function deliverProject() {
    if (!workPopup?.deliverAction) return;
    void runAction(workPopup.deliverAction);
  }

  function armCancel() {
    cancelArmed = true;
  }

  function confirmCancel() {
    if (!workPopup?.cancelAction) return;
    cancelArmed = false;
    void runAction(workPopup.cancelAction);
  }

  async function exportZip() {
    const repo = portfolio;
    const versionId =
      currentVersion?.id ??
      project?.approvedVersionId ??
      project?.candidateVersionId;
    if (!repo || !versionId) return;
    error = "";
    notice = "";
    try {
      const version = await repo.getVersion(versionId);
      if (!version) throw Error(`Artifact version ${versionId} was not found`);
      const pkg = portablePackage(version);
      const blob = new Blob([new Uint8Array(pkg.zip)], {
        type: "application/zip",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${version.id}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      notice = `Exported ${version.id}.zip — extract and open index.html or serve the folder.`;
    } catch (reason) {
      error = describeError(reason);
    }
  }

  async function startNewGame() {
    const repo = studioRepo;
    if (!repo || busy) return;
    busy = true;
    error = "";
    notice = "";
    try {
      const saves = await repo.listSaves();
      let index = saves.length + 1;
      let nextId = `save_${index}`;
      while (saves.some((item) => item.save.id === nextId)) {
        index += 1;
        nextId = `save_${index}`;
      }
      const snapshot = await repo.createSave({
        id: nextId,
        seed: 42 + index,
      });
      saveId = snapshot.save.id;
      studio = snapshot.studio;
      revision = snapshot.revision;
      activePacks = snapshot.save.activePacks.map((pack) => ({
        id: pack.id,
        version: pack.version,
        stateVersion: pack.stateVersion,
      }));
      currentVersion = null;
      cancelArmed = false;
      popup = null;
      notice = "Started a new studio save. Your portfolio is kept.";
    } catch (reason) {
      error = describeError(reason);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<main
  data-theme={theme}
  data-reduced-motion={settings.reducedMotion}
  style={themeStyle}
>
  <div class="wrap">
    <header class="topbar">
      <div>
        <b class="brand">HardlyDeveloping</b>
        <span class="tag">Bedroom studio</span>
      </div>
      <div class="top-actions">
        <button
          class="ghost"
          type="button"
          bind:this={drawerTrigger}
          aria-expanded={drawerOpen}
          aria-controls="management-drawer"
          onclick={toggleDrawer}
        >
          {drawerOpen ? "Close menu" : "Menu"}
        </button>
        <button
          class="ghost"
          disabled={busy || !initialized}
          onclick={startNewGame}
        >
          New save
        </button>
      </div>
    </header>

    {#if loadError}
      <p class="error" role="alert">{loadError}</p>
    {:else if !initialized}
      <p class="loading" role="status">Opening the studio…</p>
    {:else if studio}
      <section class="hud" aria-label="Studio summary">
        <div class="stat">
          <span>Cash</span>
          <strong data-testid="cash">{formatCash(cash)}</strong>
          <small>
            Opening {formatCash(studio.openingCents)} · Week {studio.week} net {formatCash(
              weeklyNet,
            )}
          </small>
        </div>
        <div class="stat">
          <span>Day {studio.day} · Week {studio.week}</span>
          <strong>
            {studio.paused ? "Paused" : `Playing ${studio.speed}×`}
          </strong>
          <small>
            Bedroom cost {formatCash(-7500)} each week · Founder 10 work pts/day
          </small>
        </div>
      </section>

      {#if error}
        <p class="error" role="alert">{error}</p>
      {/if}
      {#if notice}
        <p class="notice" role="status">{notice}</p>
      {/if}

      <div class="layout">
        <div class="column">
          <section class="card scene-card" aria-label="Bedroom studio stage">
            <div class="stage-shell">
              <div
                class="scene"
                aria-label="Bedroom studio"
                bind:this={sceneEl}
              ></div>
              {#if feedback && showFeedback}
                <div
                  class="ship-feedback"
                  class:flop={feedback.outcome === "flop"}
                  class:reduced={feedback.motion.reduced}
                  data-testid="ship-feedback"
                  data-phase={feedback.phase}
                  data-outcome={feedback.outcome}
                  data-stamp={feedback.stamps
                    .map((stamp) => `${stamp.id}:${stamp.result}`)
                    .join(",")}
                  role="status"
                  aria-live="polite"
                >
                  <p class="ship-head">
                    <strong>{feedback.title}</strong>
                    <span>{feedback.clientName}</span>
                    {#if feedback.score}
                      <em>{feedback.score.label}</em>
                    {/if}
                  </p>
                  <p class="ship-summary">{feedback.summary}</p>
                  {#if feedback.stamps.length}
                    <ul class="ship-stamps" aria-label="Review checks">
                      {#each feedback.stamps as stamp (stamp.id)}
                        <li
                          data-result={stamp.result}
                          aria-label={stamp.ariaLabel}
                        >
                          {stamp.label}
                        </li>
                      {/each}
                    </ul>
                  {/if}
                  {#if feedback.critics.length}
                    <ul class="ship-critics" aria-label="Critic lines">
                      {#each feedback.critics as critic (critic.critic)}
                        <li data-tone={critic.tone}>
                          <strong>{critic.critic}</strong>
                          <span>{critic.line}</span>
                        </li>
                      {/each}
                    </ul>
                  {/if}
                  {#if feedback.delivery}
                    <p class="ship-delivery">
                      <span>{feedback.delivery.parcel.label}</span>
                      <span>
                        {feedback.delivery.clientBubble.speaker}:
                        {feedback.delivery.clientBubble.text}
                      </span>
                    </p>
                  {/if}
                  {#if feedback.coins.length}
                    <ul class="ship-coins" aria-label="Settled coins">
                      {#each feedback.coins as coin (coin.index)}
                        <li aria-label={coin.ariaLabel}>
                          {formatCash(coin.amountCents)}
                        </li>
                      {/each}
                    </ul>
                  {/if}
                  {#if feedback.rainCloud}
                    <p
                      class="ship-rain"
                      aria-label={feedback.rainCloud.ariaLabel}
                    >
                      <span>{feedback.rainCloud.label}</span>
                      {#each rainDrops as drop (drop)}
                        <i class="ship-drop" style={`--drop:${drop}`}></i>
                      {/each}
                    </p>
                  {/if}
                </div>
              {/if}
              <div class="stage-overlay">
                <div
                  class="stage-anchors"
                  role="group"
                  aria-label="Studio anchors"
                >
                  <button
                    class="stage-anchor"
                    type="button"
                    data-testid="stage-phone"
                    aria-haspopup="dialog"
                    aria-expanded={popup?.id === "offers"}
                    onclick={(event) =>
                      openPopup({ id: "offers" }, event.currentTarget)}
                  >
                    <small>Open</small>
                    <strong>{stageModel.phone.label}</strong>
                    <span>{stageModel.phone.sublabel}</span>
                  </button>
                  <button
                    class="stage-anchor"
                    type="button"
                    data-testid="stage-pinboard"
                    aria-haspopup="dialog"
                    aria-expanded={popup !== null &&
                      popup.id !== "offers" &&
                      popup.id !== "brief"}
                    onclick={(event) =>
                      openPopup({ id: "work" }, event.currentTarget)}
                  >
                    <small>Open</small>
                    <strong>{stageModel.pinboard.label}</strong>
                    <span>{stageModel.pinboard.sublabel}</span>
                  </button>
                </div>
                <div class="stage-time" role="group" aria-label="Time controls">
                  <button
                    class="chip"
                    type="button"
                    disabled={busy}
                    aria-pressed={timeControls?.pausePressed}
                    onclick={() => runAction(timeControls.pauseAction)}
                  >
                    {timeControls.pauseLabel}
                  </button>
                  {#each timeControls.speeds as option (option.speed)}
                    <button
                      class="chip"
                      class:selected={option.pressed}
                      type="button"
                      disabled={busy}
                      aria-pressed={option.pressed}
                      onclick={() => runAction(option.action)}
                    >
                      {option.label}
                    </button>
                  {/each}
                  <button
                    class="chip"
                    type="button"
                    disabled={busy}
                    onclick={() => runAction(timeControls.nextDayAction)}
                  >
                    Next day
                  </button>
                  <button
                    class="chip"
                    type="button"
                    disabled={busy}
                    onclick={() => runAction(timeControls.advanceWeekAction)}
                  >
                    Advance week
                  </button>
                </div>
              </div>
            </div>
            <p class="muted small">
              A small town studio. Take a contract, work its work points with
              explicit day ticks, review the real starter, then deliver and
              settle the balance once. Save revision {revision}.
            </p>
          </section>
        </div>

        <div class="column">
          <section class="card desk-card" aria-label="Next move">
            <small>Next move</small>
            <h2>{stageModel.guide.headline}</h2>
            <p>{stageModel.guide.detail}</p>
            <div class="actions">
              {#if stageModel.guide.actionTarget === "offers"}
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={popup?.id === "offers"}
                  onclick={(event) =>
                    openPopup({ id: "offers" }, event.currentTarget)}
                >
                  {stageModel.guide.actionLabel}
                </button>
              {:else}
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={popup?.id === "work" ||
                    popup?.id === "allocation"}
                  onclick={(event) =>
                    openPopup({ id: "work" }, event.currentTarget)}
                >
                  {stageModel.guide.actionLabel}
                </button>
              {/if}
            </div>
            <dl class="facts compact">
              <div>
                <dt>Phone</dt>
                <dd>{stageModel.phone.sublabel}</dd>
              </div>
              <div>
                <dt>Pinboard</dt>
                <dd>{stageModel.pinboard.sublabel}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    {/if}
  </div>

  {#if popup && studio}
    <div class="popup-layer">
      <button
        class="popup-backdrop"
        type="button"
        aria-label="Close popup"
        tabindex="-1"
        onclick={closePopup}
      ></button>
      <section
        class="stage-popup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stage-popup-title"
        data-testid="stage-popup"
        bind:this={popupEl}
        tabindex="-1"
        onkeydown={handlePopupKeydown}
      >
        {#if popup.id === "offers"}
          <header class="popup-head">
            <div>
              <small>Studio phone · {stageModel.phone.sublabel}</small>
              <h2 id="stage-popup-title">First commissions</h2>
            </div>
            <button class="ghost" type="button" onclick={closePopup}>
              Close
            </button>
          </header>
          <p class="muted small">
            Local catalog briefs. Read one, choose its scope and pace, then
            deliver it as a portable site.
          </p>
          <div class="popup-offers">
            {#each offerCards as card (card.briefId)}
              <article class="popup-offer" data-brief={card.briefId}>
                <div class="offer-head">
                  <div>
                    <small>{card.kindLabel} · {card.deadlineLabel}</small>
                    <h3>{card.title}</h3>
                  </div>
                  <span class="badge">{card.workDaysLabel}</span>
                </div>
                <p class="muted small">{card.client}</p>
                <dl class="facts compact">
                  <div>
                    <dt>Fee</dt>
                    <dd>{card.feeLabel}</dd>
                  </div>
                  {#if card.optionalLabel}
                    <div>
                      <dt>Optional</dt>
                      <dd>{card.optionalLabel}</dd>
                    </div>
                  {/if}
                </dl>
                {#if card.statusLabel}
                  <p><span class="badge">{card.statusLabel}</span></p>
                {/if}
                <div class="actions">
                  <button
                    type="button"
                    onclick={() =>
                      switchPopup({ id: "brief", briefId: card.briefId })}
                  >
                    Open brief
                  </button>
                </div>
              </article>
            {/each}
          </div>
        {:else if popup.id === "brief" && briefPopup}
          <header class="popup-head">
            <div>
              <small>Brief · {briefPopup.kindLabel}</small>
              <h2 id="stage-popup-title">{briefPopup.title}</h2>
            </div>
            <button class="ghost" type="button" onclick={closePopup}>
              Close
            </button>
          </header>
          <p>{briefPopup.client}. {briefPopup.clientPriority}</p>
          <dl class="facts">
            <div>
              <dt>Scope</dt>
              <dd>{briefPopup.audience}</dd>
            </div>
            <div>
              <dt>Need</dt>
              <dd>{briefPopup.need}</dd>
            </div>
            <div>
              <dt>Deadline</dt>
              <dd>{briefPopup.deadlineLabel}</dd>
            </div>
            <div>
              <dt>Fee</dt>
              <dd>{briefPopup.feeDetailLabel}</dd>
            </div>
            <div>
              <dt>Work</dt>
              <dd>{briefPopup.workDaysLabel}</dd>
            </div>
            <div>
              <dt>Constraints</dt>
              <dd>{briefPopup.constraintsLabel}</dd>
            </div>
          </dl>
          <div class="review-block">
            <h3>Required scope</h3>
            <ul class="checks">
              {#each briefPopup.requiredFeatures as feature (feature.id)}
                <li>
                  <strong>{feature.title}</strong>
                  <small>
                    {feature.workPoints} pts · test {feature.testId} ·
                    {feature.requirement}
                  </small>
                </li>
              {/each}
            </ul>
          </div>
          {#if briefPopup.optionalFeatures.length}
            <fieldset class="optional">
              <legend>Optional feature (at most one)</legend>
              {#each briefPopup.optionalFeatures as feature (feature.id)}
                <label>
                  <input
                    type="checkbox"
                    checked={feature.selected}
                    onchange={(event) =>
                      toggleOptional(
                        briefPopup.briefId,
                        feature.id,
                        (event.currentTarget as HTMLInputElement).checked,
                      )}
                  />
                  <span>
                    {feature.title} · {feature.workPoints} pts · test
                    {feature.testId}
                  </span>
                </label>
              {/each}
            </fieldset>
          {/if}
          <div class="actions">
            {#if briefPopup.canAccept && briefPopup.acceptAction}
              <button type="button" disabled={busy} onclick={acceptBriefPopup}>
                {briefPopup.acceptLabel}
              </button>
            {:else if briefPopup.blockedReason}
              <p class="muted small">{briefPopup.blockedReason}</p>
            {/if}
            <button
              class="secondary"
              type="button"
              onclick={() => switchPopup({ id: "offers" })}
            >
              Back to phone
            </button>
          </div>
        {:else if popup.id === "allocation" && allocationPopup}
          <header class="popup-head">
            <div>
              <small>Effort allocation · {allocationPopup.statusLabel}</small>
              <h2 id="stage-popup-title">{allocationPopup.projectTitle}</h2>
            </div>
            <button class="ghost" type="button" onclick={closePopup}>
              Close
            </button>
          </header>
          <p class="muted small">{allocationPopup.summaryLabel}</p>
          <p class="muted small">
            Each pace trades work points per day against quality and deadline
            risk. You can reallocate while a project is developing.
          </p>
          <div
            class="allocation-options"
            role="group"
            aria-label="Effort allocation"
          >
            {#each allocationPopup.options as option (option.id)}
              <button
                type="button"
                class="allocation-option"
                class:active={option.current}
                data-allocation={option.id}
                aria-pressed={option.current}
                disabled={busy || !option.action}
                onclick={() => {
                  if (option.action) void runAction(option.action);
                }}
              >
                <strong>{option.label}</strong>
                <span>{option.description}</span>
                <span>
                  {option.workPointsPerDay} pts/day · quality {option.qualityPercent}%
                  · deadline risk {option.deadlineRiskLabel}
                </span>
                <span>
                  Finish day {option.projectedFinishDay} · settles {option.projectedSettlementLabel}{option.projectedLateDays >
                  0
                    ? ` · ${option.projectedLateDays} late`
                    : ""}
                </span>
              </button>
            {/each}
          </div>
          {#if !allocationPopup.canChoose}
            <p class="muted small">
              Allocation is locked once work is ready for review.
            </p>
          {/if}
          <div class="actions">
            <button
              type="button"
              disabled={busy}
              onclick={() => switchPopup({ id: "work" })}
            >
              Open pinboard
            </button>
            <button class="secondary" type="button" onclick={closePopup}>
              Close
            </button>
          </div>
        {:else if popup.id === "work" && workPopup}
          <header class="popup-head">
            <div>
              <small>
                Pinboard{workPopup.project ? ` · ${workPopup.statusLabel}` : ""}
              </small>
              <h2 id="stage-popup-title">
                {workPopup.title ?? "Pinboard"}
              </h2>
            </div>
            <button class="ghost" type="button" onclick={closePopup}>
              Close
            </button>
          </header>

          {#if workPopup.project}
            {@const current = workPopup.project}
            <section class="card project-card" data-testid="project">
              <div class="section-head">
                <div>
                  <small>{workPopup.statusLabel} · {current.kind}</small>
                  <h3>{current.title}</h3>
                </div>
                <strong class="fee">{formatCash(current.feeCents)}</strong>
              </div>
              <p>{current.clientName}. {current.clientPriority}</p>
              <dl class="facts">
                <div>
                  <dt>Audience</dt>
                  <dd>{current.audience}</dd>
                </div>
                <div>
                  <dt>Need</dt>
                  <dd>{current.need}</dd>
                </div>
                <div>
                  <dt>Work</dt>
                  <dd>{workPopup.workLabel}</dd>
                </div>
                <div>
                  <dt>Remaining</dt>
                  <dd>{workPopup.remainingLabel}</dd>
                </div>
                <div>
                  <dt>Accepted day</dt>
                  <dd>Day {current.acceptedDay}</dd>
                </div>
                <div>
                  <dt>Deadline</dt>
                  <dd>{workPopup.deadlineLabel}</dd>
                </div>
                <div>
                  <dt>Deposit received</dt>
                  <dd>{formatCash(current.depositCents)}</dd>
                </div>
                <div>
                  <dt>Balance on delivery</dt>
                  <dd>{workPopup.balanceLabel}</dd>
                </div>
              </dl>
              {#if workPopup.allocationSummaryLabel}
                <p class="muted small">
                  Pace: {workPopup.allocationSummaryLabel}
                </p>
              {/if}
              <ul class="features">
                {#each current.requiredFeatures as feature}
                  <li>
                    <span>{feature.title}</span><small>
                      {feature.workPoints} pts · test {feature.testId}
                    </small>
                  </li>
                {/each}
                {#each current.optionalFeatures as feature}
                  <li>
                    <span>{feature.title} (optional)</span><small>
                      {feature.workPoints} pts · test {feature.testId}
                    </small>
                  </li>
                {/each}
              </ul>

              {#if current.status === "developing"}
                <div class="actions">
                  <button
                    class="secondary"
                    type="button"
                    disabled={busy}
                    onclick={() =>
                      switchPopup({
                        id: "allocation",
                        projectId: current.id,
                      })}
                  >
                    Change allocation
                  </button>
                  {#if cancelArmed}
                    <button
                      class="danger"
                      type="button"
                      disabled={busy}
                      onclick={confirmCancel}
                    >
                      Confirm cancel · refund {formatCash(current.depositCents)}
                    </button>
                    <button
                      class="secondary"
                      type="button"
                      onclick={() => (cancelArmed = false)}
                    >
                      Keep working
                    </button>
                  {:else}
                    <button
                      class="secondary"
                      type="button"
                      disabled={busy}
                      onclick={armCancel}
                    >
                      Cancel contract
                    </button>
                  {/if}
                </div>
                <p class="muted small">
                  Cancelling refunds the deposit in the ledger. Progress only
                  advances on explicit day ticks.
                </p>
              {:else if current.status === "review"}
                {#if !current.artifactId}
                  <div class="actions">
                    <button
                      type="button"
                      disabled={busy}
                      onclick={createStarterAndReview}
                    >
                      Create starter &amp; review
                    </button>
                  </div>
                  <p class="muted small">
                    Work is complete. Build the original local starter, run the
                    review checks and commit an immutable version.
                  </p>
                {:else}
                  <div class="review-block">
                    <h3>Review checks</h3>
                    {#if current.review}
                      <ul class="checks">
                        {#each current.review.checks as check}
                          <li data-result={check.result}>
                            <strong>{check.label}</strong>
                            <span class="badge" data-result={check.result}>
                              {check.result}
                            </span>
                            <small>{check.evidence}</small>
                          </li>
                        {/each}
                      </ul>
                    {/if}
                    <div class="actions">
                      <button
                        type="button"
                        disabled={busy || !workPopup.approveAction}
                        onclick={approveReview}
                      >
                        Approve {current.candidateVersionId}
                      </button>
                    </div>
                    {#if workPopup.failedChecks > 0}
                      <p class="error" role="alert">
                        {workPopup.failedChecksMessage}
                      </p>
                    {/if}
                  </div>
                {/if}
              {:else if current.status === "accepted"}
                <div class="review-block">
                  <h3>Approved {current.approvedVersionId}</h3>
                  <p class="muted small">
                    Version {current.approvedVersionId} is pinned. Deliver once to
                    post the remaining {formatCash(
                      current.feeCents - current.depositCents,
                    )}.
                  </p>
                  <div class="actions">
                    <button
                      type="button"
                      disabled={busy || !workPopup.deliverAction}
                      onclick={deliverProject}
                    >
                      Deliver &amp; settle {formatCash(
                        current.feeCents - current.depositCents,
                      )}
                    </button>
                  </div>
                </div>
              {:else if current.status === "delivered"}
                <div class="review-block">
                  <h3>Delivered &amp; settled</h3>
                  <p class="muted small">{workPopup.deliveredSettledLabel}</p>
                </div>
              {:else if current.status === "cancelled"}
                <p class="muted small">
                  Contract cancelled. The deposit was refunded in the ledger;
                  the portfolio copy is unchanged.
                </p>
              {/if}
            </section>

            {#if currentVersion}
              <section class="card preview-card" data-testid="preview">
                <div class="section-head">
                  <div>
                    <small>Sandboxed starter preview</small>
                    <h3>Version {currentVersion.id}</h3>
                  </div>
                  <div class="row" role="group" aria-label="Preview width">
                    <button
                      class="chip"
                      class:selected={previewMode === "phone"}
                      type="button"
                      aria-pressed={previewMode === "phone"}
                      onclick={() => (previewMode = "phone")}
                    >
                      Phone
                    </button>
                    <button
                      class="chip"
                      class:selected={previewMode === "desktop"}
                      type="button"
                      aria-pressed={previewMode === "desktop"}
                      onclick={() => (previewMode = "desktop")}
                    >
                      Desktop
                    </button>
                  </div>
                </div>
                <p class="version-line">
                  Digest <code data-testid="version-digest">
                    {currentVersion.digest}
                  </code>
                  · {currentVersion.manifest.totalBytes} bytes
                </p>
                <div
                  class="preview-stage"
                  class:phone={previewMode === "phone"}
                >
                  {#if previewDoc}
                    <iframe
                      title="Starter preview"
                      sandbox={PREVIEW_SANDBOX}
                      srcdoc={previewDoc}
                      referrerpolicy="no-referrer"
                    ></iframe>
                  {:else}
                    <p class="error">Preview document could not be built.</p>
                  {/if}
                </div>
                <p class="muted small">
                  Preview runs in a sandboxed frame without same-origin access,
                  top navigation, popups or network connections.
                </p>
              </section>
            {/if}

            <div
              class="popup-time"
              role="group"
              aria-label="Work time controls"
            >
              <button
                class="chip"
                type="button"
                disabled={busy}
                aria-pressed={timeControls?.pausePressed}
                onclick={() => runAction(timeControls.pauseAction)}
              >
                {timeControls.pauseLabel}
              </button>
              {#each timeControls.speeds as option (option.speed)}
                <button
                  class="chip"
                  class:selected={option.pressed}
                  type="button"
                  disabled={busy}
                  aria-pressed={option.pressed}
                  onclick={() => runAction(option.action)}
                >
                  {option.label}
                </button>
              {/each}
              <button
                class="chip"
                type="button"
                disabled={busy}
                onclick={() => runAction(timeControls.nextDayAction)}
              >
                Next day
              </button>
              <button
                class="chip"
                type="button"
                disabled={busy}
                onclick={() => runAction(timeControls.advanceWeekAction)}
              >
                Advance week
              </button>
            </div>
          {:else}
            <p class="muted">{workPopup.statusLabel}.</p>
            <p class="muted small">
              Pick up the phone to read a brief and pin it to the board.
            </p>
            <div class="actions">
              <button
                type="button"
                aria-haspopup="dialog"
                onclick={() => switchPopup({ id: "offers" })}
              >
                Open phone
              </button>
            </div>
          {/if}
        {:else}
          <header class="popup-head">
            <div>
              <small>Studio popup</small>
              <h2 id="stage-popup-title">Nothing on this board</h2>
            </div>
            <button class="ghost" type="button" onclick={closePopup}>
              Close
            </button>
          </header>
          <p class="muted small">This brief or project is not loaded.</p>
        {/if}
      </section>
    </div>
  {/if}

  {#if drawerOpen && studio}
    <!-- prettier-ignore -->
    <ManagementDrawer
      state={studio}
      {offers}
      {selectedOptional}
      {settings}
      {activePacks}
      {availablePacks}
      canExport={exportAvailable}
      {busy}
      onclose={closeDrawer}
      onaction={handleDrawerAction}
      onstarter={handleDrawerStarter}
      onexport={exportZip}
      onsettings={updateSettings}
      exportLabel={project?.status === "delivered" ? "Download ZIP again" : "Export ZIP"}
    />
  {/if}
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
    max-width: 1180px;
    margin: auto;
  }
  h1,
  h2,
  h3,
  p {
    margin: 0;
  }
  h1 {
    letter-spacing: -1.3px;
    font: var(--font-display);
  }
  h2 {
    font-size: 20px;
  }
  h3 {
    font-size: 16px;
  }
  p {
    color: var(--fg);
    max-width: 68ch;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 12px;
  }
  small {
    font-size: 11px;
    letter-spacing: 0.8px;
    text-transform: uppercase;
    font-weight: 700;
    color: var(--muted);
  }
  code {
    font-size: 11px;
    overflow-wrap: anywhere;
  }
  .topbar {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    align-items: center;
    padding: 18px 0 12px;
  }
  .brand {
    font: var(--font-display);
    letter-spacing: -1px;
    margin-right: 8px;
  }
  .tag {
    font-size: 12px;
    color: var(--muted);
  }
  .top-actions,
  .row,
  .actions,
  .popup-time {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
  }
  .hud {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-bottom: 14px;
  }
  .stat,
  .card {
    background: var(--panel);
    color: var(--panel-fg);
    border: 1px solid var(--line);
    border-radius: var(--radius-panel);
    padding: 14px;
    min-width: 0;
  }
  .stat {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .stat > span,
  .stat small {
    color: var(--muted);
    font-size: 12px;
  }
  .stat strong {
    font-size: 18px;
  }
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
    gap: 16px;
    align-items: start;
  }
  .column {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .ship-feedback {
    position: absolute;
    z-index: 2;
    top: 84px;
    left: 50%;
    transform: translateX(-50%);
    width: min(92%, 430px);
    max-height: calc(100% - 150px);
    overflow: auto;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--panel) 94%, transparent);
    color: var(--panel-fg);
    font: var(--font-body);
    font-size: 12px;
    line-height: 1.4;
    display: flex;
    flex-direction: column;
    gap: 6px;
    pointer-events: none;
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.18);
    animation: ship-in 220ms ease-out;
  }
  .ship-feedback.flop {
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
  }
  .ship-head {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: baseline;
    margin: 0;
  }
  .ship-head strong {
    font: var(--font-display);
    font-size: 15px;
  }
  .ship-head em {
    font-style: normal;
    font-weight: 700;
    color: var(--accent);
  }
  .ship-head span,
  .ship-summary,
  .ship-delivery,
  .ship-rain {
    color: var(--muted);
    margin: 0;
  }
  .ship-stamps,
  .ship-coins,
  .ship-critics {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ship-stamps li {
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--line);
    font-size: 11px;
  }
  .ship-stamps li[data-result="pass"] {
    border-color: color-mix(in srgb, #3f9d63 60%, var(--line));
  }
  .ship-stamps li[data-result="fail"] {
    border-color: color-mix(in srgb, #c74a4a 65%, var(--line));
  }
  .ship-critics {
    flex-direction: column;
    gap: 3px;
  }
  .ship-critics li {
    display: block;
  }
  .ship-critics strong {
    font-size: 11px;
    margin-right: 4px;
  }
  .ship-critics li[data-tone="critique"] strong {
    color: #c74a4a;
  }
  .ship-coins li {
    padding: 2px 7px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    font-weight: 700;
  }
  .ship-rain {
    position: relative;
    padding-bottom: 6px;
  }
  .ship-drop {
    position: relative;
    display: inline-block;
    width: 2px;
    height: 8px;
    margin-left: 2px;
    border-radius: 1px;
    background: #6fa4d8;
    animation: ship-drop 600ms ease-in infinite;
    animation-delay: calc(var(--drop) * 45ms);
  }
  @keyframes ship-in {
    from {
      opacity: 0;
      transform: translate(-50%, 8px);
    }
    to {
      opacity: 1;
      transform: translate(-50%, 0);
    }
  }
  @keyframes ship-drop {
    0% {
      transform: translateY(-2px);
      opacity: 0.4;
    }
    100% {
      transform: translateY(6px);
      opacity: 0.9;
    }
  }
  .scene-card {
    padding: 12px;
  }
  .stage-shell {
    position: relative;
    margin-bottom: 8px;
    border-radius: var(--radius-scene);
  }
  .scene {
    width: 100%;
    overflow: hidden;
    border-radius: var(--radius-scene);
  }
  .stage-overlay {
    position: absolute;
    inset: 8px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
    pointer-events: none;
  }
  .stage-anchors,
  .stage-time {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: flex-start;
  }
  .stage-anchors > *,
  .stage-time > * {
    pointer-events: auto;
  }
  .stage-anchor {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    padding: 7px 10px;
    min-height: 0;
    max-width: 100%;
    border: 1px solid var(--line);
    background: var(--panel);
    color: var(--panel-fg);
    text-align: left;
    font: inherit;
  }
  .stage-anchor small {
    font-size: 10px;
  }
  .stage-anchor strong {
    font: var(--font-display);
    font-size: 14px;
  }
  .stage-anchor span {
    color: var(--muted);
    font-size: 11px;
    overflow-wrap: anywhere;
  }
  .stage-time {
    background: color-mix(in srgb, var(--panel) 88%, transparent);
    border: 1px solid var(--line);
    border-radius: var(--radius-panel);
    padding: 6px;
  }
  .desk-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .section-head,
  .offer-head,
  .popup-head {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    align-items: flex-start;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }
  .facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px 14px;
    margin: 10px 0;
  }
  .facts.compact {
    grid-template-columns: 1fr;
  }
  .facts div {
    min-width: 0;
  }
  .facts dt {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: var(--muted);
  }
  .facts dd {
    margin: 2px 0 0;
    overflow-wrap: anywhere;
  }
  .features,
  .checks {
    list-style: none;
    margin: 8px 0;
    padding: 0;
  }
  .features li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
    padding: 6px 0;
    border-bottom: 1px solid var(--line);
  }
  .features small,
  .checks small {
    color: var(--muted);
    font-size: 12px;
  }
  .checks li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px 10px;
    padding: 7px 0;
    border-bottom: 1px solid var(--line);
  }
  .checks small {
    grid-column: 1 / -1;
  }
  .badge {
    display: inline-block;
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 2px 8px;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  .badge[data-result="fail"] {
    border-color: #b23f2a;
    color: #b23f2a;
  }
  .badge[data-result="pass"] {
    border-color: var(--accent);
    color: var(--accent);
  }
  .fee {
    font-size: 18px;
  }
  .review-block {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  .version-line {
    font-size: 12px;
    color: var(--muted);
    margin: 4px 0 10px;
  }
  .preview-stage {
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    background: #ffffff;
    padding: 8px;
    display: flex;
    justify-content: center;
    overflow: hidden;
  }
  .preview-stage iframe {
    border: 0;
    width: 100%;
    height: 460px;
    background: #ffffff;
    max-width: 100%;
  }
  .preview-stage.phone iframe {
    width: min(375px, 100%);
    height: 520px;
  }
  .optional {
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    padding: 8px 10px;
    margin: 8px 0;
  }
  .optional legend {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: var(--muted);
    padding: 0 4px;
  }
  .optional label {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 13px;
  }
  .popup-layer {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }
  .popup-backdrop {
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
  .stage-popup {
    position: relative;
    width: min(720px, calc(100vw - 24px));
    max-height: calc(100dvh - 32px);
    overflow-y: auto;
    background: var(--bg);
    color: var(--fg);
    border: 1px solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.3);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .stage-popup:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .popup-head h2 {
    font: var(--font-display);
    letter-spacing: -0.8px;
  }
  .popup-head small {
    display: block;
  }
  .popup-offers {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 10px;
  }
  .popup-offer {
    border: 1px solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--panel);
    color: var(--panel-fg);
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .allocation-options {
    display: grid;
    gap: 8px;
  }
  .allocation-option {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    text-align: left;
    background: var(--panel);
    color: var(--panel-fg);
    border: 1px solid var(--line);
    font: var(--font-body);
    padding: 10px 12px;
  }
  .allocation-option strong {
    font: var(--font-display);
    font-size: 16px;
  }
  .allocation-option span {
    font-size: 12px;
    color: var(--muted);
  }
  .allocation-option.active,
  .allocation-option[aria-pressed="true"] {
    border-color: var(--accent);
  }
  .stage-popup .card {
    background: var(--panel);
  }
  button {
    cursor: pointer;
    border: 0;
    border-radius: var(--radius-control);
    padding: 10px 14px;
    min-height: 40px;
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
  button.chip {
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
  button.danger {
    background: #a33828;
    color: #fff;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
  .error {
    margin: 8px 0;
    padding: 10px 12px;
    border: 1px solid #b23f2a;
    border-radius: var(--radius-control);
    color: #7c2418;
    background: #fff2ed;
  }
  .notice {
    margin: 8px 0;
    padding: 10px 12px;
    border: 1px solid var(--accent);
    border-radius: var(--radius-control);
    color: var(--fg);
  }
  .loading {
    padding: 30px 0;
    color: var(--muted);
  }
  @media (max-width: 900px) {
    .layout {
      grid-template-columns: 1fr;
    }
    .hud {
      grid-template-columns: 1fr 1fr;
    }
  }
  @media (max-width: 520px) {
    .hud {
      grid-template-columns: 1fr;
    }
    .facts {
      grid-template-columns: 1fr;
    }
    .preview-stage.phone iframe {
      height: 460px;
    }
    .popup-layer {
      align-items: flex-end;
      padding: 8px;
    }
    .stage-popup {
      width: 100%;
      max-height: 88dvh;
      border-radius: 16px 16px 0 0;
    }
    .popup-offers {
      grid-template-columns: 1fr;
    }
    .stage-anchor {
      padding: 6px 8px;
    }
  }
  main[data-reduced-motion="true"] * {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      scroll-behavior: auto !important;
      transition: none !important;
    }
  }
</style>
