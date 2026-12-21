<script lang="ts">
  import { onMount } from "svelte";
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
    activeProject,
    allocationPreview,
    cashCents,
    currentProject,
    weeklyNetCents,
    type StudioAction,
    type StudioLedgerEntry,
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
    createStageRenderer,
    cssVarsText,
    formatCash,
    projectScene,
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
  let activePacks = $state<PackInput[]>([]);
  let stageInstance: ReturnType<typeof createStageRenderer> | null =
    $state.raw(null);
  let sceneEl = $state<HTMLElement | null>(null);
  let sceneMounted = $state(false);

  const theme = $derived(settings.theme);
  const themeStyle = $derived(cssVarsText(theme));
  const project = $derived(studio ? currentProject(studio) : null);
  const active = $derived(studio ? activeProject(studio) : null);
  const cash = $derived(studio ? cashCents(studio) : 0);
  const weeklyNet = $derived(studio ? weeklyNetCents(studio) : 0);
  const ledger = $derived(studio ? [...studio.ledger].reverse() : []);
  const previewDoc = $derived.by(() => {
    if (!currentVersion) return "";
    try {
      return buildPreviewDocument(currentVersion.files);
    } catch {
      return "";
    }
  });
  const currentOffer = $derived(
    project ? (offerById.get(project.briefId) ?? null) : null,
  );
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
  const failedChecks = $derived(
    project?.review
      ? project.review.checks.filter(
          (check) =>
            project.requiredTestIds.includes(check.id) &&
            check.result !== "pass",
        ).length
      : 0,
  );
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
      ),
    );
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
  }

  function toggleTheme() {
    updateSettings({ theme: theme === "mint" ? "night" : "mint" });
  }

  function toggleDrawer() {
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

  async function runAction(action: StudioAction, quiet = false) {
    if (!studioRepo || !studio || busy) return;
    busy = true;
    if (!quiet) {
      error = "";
      notice = "";
    }
    try {
      const snapshot = await studioRepo.applyAction(saveId, action, offers);
      studio = snapshot.studio;
      revision = snapshot.revision;
    } catch (reason) {
      error = describeError(reason);
    } finally {
      busy = false;
    }
  }

  function togglePlay() {
    if (!studio) return;
    void runAction({ type: "set_paused", paused: !studio.paused });
  }

  function setSpeed(speed: 1 | 4) {
    void runAction({ type: "set_speed", speed });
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

  function acceptOffer(offer: StudioOffer) {
    const optionalFeatureIds = selectedOptional[offer.briefId] ?? [];
    cancelArmed = false;
    void runAction({
      type: "accept_contract",
      briefId: offer.briefId,
      optionalFeatureIds,
    });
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
    if (!project) return;
    void runAction({ type: "approve_review", projectId: project.id });
  }

  function deliverProject() {
    if (!project || !project.approvedVersionId) return;
    void runAction({
      type: "deliver",
      projectId: project.id,
      versionId: project.approvedVersionId,
    });
  }

  function armCancel() {
    cancelArmed = true;
  }

  function confirmCancel() {
    if (!project) return;
    cancelArmed = false;
    void runAction({ type: "cancel_contract", projectId: project.id });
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
      notice = "Started a new studio save. Your portfolio is kept.";
    } catch (reason) {
      error = describeError(reason);
    } finally {
      busy = false;
    }
  }

  function statusLabel(status: string): string {
    return (
      {
        developing: "In development",
        review: "In review",
        accepted: "Approved",
        delivered: "Delivered",
        cancelled: "Cancelled",
      }[status] ?? status
    );
  }

  function entryLabel(entry: StudioLedgerEntry): string {
    return entry.type.replace(/_/g, " ");
  }
</script>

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
        <button class="ghost" type="button" onclick={toggleTheme}>
          {theme === "mint" ? "Night theme" : "Day theme"}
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
        <div class="stat time-controls">
          <span>Time controls</span>
          <div class="row">
            <button
              class="secondary"
              disabled={busy}
              onclick={togglePlay}
              aria-pressed={!studio.paused}
            >
              {studio.paused ? "Play" : "Pause"}
            </button>
            <button
              class="chip"
              class:selected={studio.speed === 1}
              aria-pressed={studio.speed === 1}
              disabled={busy}
              onclick={() => setSpeed(1)}
            >
              1×
            </button>
            <button
              class="chip"
              class:selected={studio.speed === 4}
              aria-pressed={studio.speed === 4}
              disabled={busy}
              onclick={() => setSpeed(4)}
            >
              4×
            </button>
          </div>
          <div class="row">
            <button
              disabled={busy}
              onclick={() => void runAction({ type: "advance_day" })}
            >
              Next day
            </button>
            <button
              class="secondary"
              disabled={busy}
              onclick={() => void runAction({ type: "advance_week" })}
            >
              Advance week
            </button>
          </div>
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
          <section class="card scene-card">
            <div
              class="scene"
              aria-label="Bedroom studio"
              bind:this={sceneEl}
            ></div>
            <p class="muted">
              A small town studio. Take a contract, work its work points with
              explicit day ticks, review the real starter, then deliver and
              settle the balance once. Save revision {revision}.
            </p>
          </section>

          {#if project}
            <section class="card project-card" data-testid="project">
              <div class="section-head">
                <div>
                  <small>{statusLabel(project.status)} · {project.kind}</small>
                  <h2>{project.title}</h2>
                </div>
                <strong class="fee">{formatCash(project.feeCents)}</strong>
              </div>
              <p>{project.clientName}. {project.clientPriority}</p>
              <dl class="facts">
                <div>
                  <dt>Audience</dt>
                  <dd>{project.audience}</dd>
                </div>
                <div>
                  <dt>Need</dt>
                  <dd>{project.need}</dd>
                </div>
                <div>
                  <dt>Work</dt>
                  <dd>
                    {project.work.spent} / {project.workPoints} points spent
                  </dd>
                </div>
                <div>
                  <dt>Remaining</dt>
                  <dd>{project.remainingWorkPoints} points</dd>
                </div>
                <div>
                  <dt>Accepted day</dt>
                  <dd>Day {project.acceptedDay}</dd>
                </div>
                <div>
                  <dt>Target day</dt>
                  <dd>Day {project.deadlineDay}</dd>
                </div>
                <div>
                  <dt>Deposit received</dt>
                  <dd>{formatCash(project.depositCents)}</dd>
                </div>
                <div>
                  <dt>Balance on delivery</dt>
                  <dd>{formatCash(project.feeCents - project.depositCents)}</dd>
                </div>
              </dl>
              <ul class="features">
                {#each project.requiredFeatures as feature}
                  <li>
                    <span>{feature.title}</span><small>
                      {feature.workPoints} pts · test {feature.testId}
                    </small>
                  </li>
                {/each}
                {#each project.optionalFeatures as feature}
                  <li>
                    <span>{feature.title} (optional)</span><small>
                      {feature.workPoints} pts · test {feature.testId}
                    </small>
                  </li>
                {/each}
              </ul>

              {#if project.status === "developing"}
                <div class="actions">
                  {#if cancelArmed}
                    <button
                      class="danger"
                      disabled={busy}
                      onclick={confirmCancel}
                    >
                      Confirm cancel · refund {formatCash(project.depositCents)}
                    </button>
                    <button
                      class="secondary"
                      onclick={() => (cancelArmed = false)}
                    >
                      Keep working
                    </button>
                  {:else}
                    <button
                      class="secondary"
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
              {:else if project.status === "review"}
                {#if !project.artifactId}
                  <div class="actions">
                    <button disabled={busy} onclick={createStarterAndReview}>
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
                    {#if project.review}
                      <ul class="checks">
                        {#each project.review.checks as check}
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
                        disabled={busy ||
                          !project.candidateVersionId ||
                          failedChecks > 0}
                        onclick={approveReview}
                      >
                        Approve {project.candidateVersionId}
                      </button>
                      <button
                        class="secondary"
                        disabled={busy}
                        onclick={exportZip}
                      >
                        Export ZIP
                      </button>
                    </div>
                    {#if failedChecks > 0}
                      <p class="error" role="alert">
                        {failedChecks} required check(s) failed; fix the starter before
                        approving.
                      </p>
                    {/if}
                  </div>
                {/if}
              {:else if project.status === "accepted"}
                <div class="review-block">
                  <h3>Approved {project.approvedVersionId}</h3>
                  <p class="muted small">
                    Version {project.approvedVersionId} is pinned. Deliver once to
                    post the remaining {formatCash(
                      project.feeCents - project.depositCents,
                    )}.
                  </p>
                  <div class="actions">
                    <button disabled={busy} onclick={deliverProject}>
                      Deliver &amp; settle {formatCash(
                        project.feeCents - project.depositCents,
                      )}
                    </button>
                    <button
                      class="secondary"
                      disabled={busy}
                      onclick={exportZip}
                    >
                      Export ZIP
                    </button>
                  </div>
                </div>
              {:else if project.status === "delivered"}
                <div class="review-block">
                  <h3>Delivered &amp; settled</h3>
                  <p class="muted small">
                    Settled {formatCash(project.feeCents)} against {project.contractId}.
                    Pinned version {project.approvedVersionId}.
                  </p>
                  <div class="actions">
                    <button
                      class="secondary"
                      disabled={busy}
                      onclick={exportZip}
                    >
                      Download ZIP again
                    </button>
                  </div>
                </div>
              {:else if project.status === "cancelled"}
                <p class="muted small">
                  Contract cancelled. The deposit was refunded in the ledger;
                  the portfolio copy is unchanged.
                </p>
              {/if}
            </section>
          {/if}

          {#if project && currentVersion}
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
                    aria-pressed={previewMode === "phone"}
                    onclick={() => (previewMode = "phone")}
                  >
                    Phone
                  </button>
                  <button
                    class="chip"
                    class:selected={previewMode === "desktop"}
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
              <div class="preview-stage" class:phone={previewMode === "phone"}>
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

          {#if ledger.length}
            <section class="card ledger-card">
              <h2>Cash ledger</h2>
              <p class="muted small">
                Opening {formatCash(studio.openingCents)} + ledger entries =
                {formatCash(cash)}
              </p>
              <ul class="ledger">
                {#each ledger as entry (entry.id)}
                  <li>
                    <span>Day {entry.day} · {entryLabel(entry)}</span>
                    <small>{entry.memo}</small>
                    <strong>{formatCash(entry.cents)}</strong>
                  </li>
                {/each}
              </ul>
            </section>
          {/if}
        </div>

        <div class="column">
          <section class="offers">
            <div class="section-head">
              <div>
                <h1>First commissions</h1>
                <p class="muted">
                  Local catalog briefs. Accept one, spend workdays, review a
                  real starter and deliver it as a portable site.
                </p>
              </div>
            </div>
            {#each offers as offer (offer.briefId)}
              {@const selected = selectedOptional[offer.briefId] ?? []}
              <article class="card offer" data-brief={offer.briefId}>
                <div class="offer-head">
                  <div>
                    <small>
                      {offer.kind} · {offer.days} target days · {formatCash(
                        offer.feeCents,
                      )}
                    </small>
                    <h2>{offer.title}</h2>
                  </div>
                  <span class="badge">
                    {Math.ceil(
                      (offer.baseWorkPoints +
                        offer.requiredFeatures.reduce(
                          (sum, feature) => sum + feature.workPoints,
                          0,
                        )) /
                        10,
                    )} work days
                  </span>
                </div>
                <p>{offer.client}. {offer.clientPriority}</p>
                <dl class="facts compact">
                  <div>
                    <dt>Audience</dt>
                    <dd>{offer.audience}</dd>
                  </div>
                  <div>
                    <dt>Need</dt>
                    <dd>{offer.need}</dd>
                  </div>
                  <div>
                    <dt>Constraints</dt>
                    <dd>{offer.constraints.join(" · ")}</dd>
                  </div>
                  <div>
                    <dt>Deposit</dt>
                    <dd>
                      {formatCash(Math.floor((offer.feeCents * 2000) / 10000))} ·
                      balance {formatCash(
                        offer.feeCents -
                          Math.floor((offer.feeCents * 2000) / 10000),
                      )}
                    </dd>
                  </div>
                </dl>
                {#if offer.optionalFeatures.length}
                  <fieldset class="optional">
                    <legend>Optional feature (at most one)</legend>
                    {#each offer.optionalFeatures as feature (feature.id)}
                      <label>
                        <input
                          type="checkbox"
                          checked={selected.includes(feature.id)}
                          onchange={(event) =>
                            toggleOptional(
                              offer.briefId,
                              feature.id,
                              (event.currentTarget as HTMLInputElement).checked,
                            )}
                        />
                        <span>
                          {feature.title} · {feature.workPoints} pts · test {feature.testId}
                        </span>
                      </label>
                    {/each}
                  </fieldset>
                {/if}
                <ul class="tests">
                  {#each offer.requiredFeatures as feature (feature.id)}
                    <li>
                      {feature.title}
                      <small>
                        ({feature.workPoints} pts · {feature.testId})
                      </small>
                    </li>
                  {/each}
                </ul>
                <div class="actions">
                  {#if active?.briefId === offer.briefId}
                    <span class="muted small">Current contract</span>
                  {:else if project?.status === "delivered" && project.briefId === offer.briefId}
                    <button
                      class="secondary"
                      disabled={busy}
                      onclick={() => acceptOffer(offer)}
                    >
                      Take another {offer.title} contract
                    </button>
                  {:else}
                    <button
                      disabled={busy || !!active}
                      onclick={() => acceptOffer(offer)}
                    >
                      Accept {offer.title}
                    </button>
                  {/if}
                </div>
              </article>
            {/each}
          </section>
        </div>
      </div>
    {/if}
  </div>

  {#if drawerOpen && studio}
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
  .actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
  }
  .hud {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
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
  .time-controls {
    gap: 8px;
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
  .scene-card {
    padding: 12px;
  }
  .scene {
    width: 100%;
    overflow: hidden;
    border-radius: var(--radius-scene);
    margin-bottom: 8px;
  }
  .section-head,
  .offer-head {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    align-items: flex-start;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }
  .section-head small,
  .offer small {
    font-size: 11px;
    letter-spacing: 0.8px;
    text-transform: uppercase;
    font-weight: 700;
    color: var(--muted);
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
  .tests,
  .checks,
  .ledger {
    list-style: none;
    margin: 8px 0;
    padding: 0;
  }
  .features li,
  .ledger li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
    padding: 6px 0;
    border-bottom: 1px solid var(--line);
  }
  .features small,
  .tests small,
  .ledger small {
    color: var(--muted);
    font-size: 12px;
  }
  .tests {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .tests li {
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 4px 9px;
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
    color: var(--muted);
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
  .offer {
    margin-bottom: 12px;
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
    .time-controls {
      grid-column: 1 / -1;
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
