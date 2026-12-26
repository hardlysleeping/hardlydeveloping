<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import { base } from "../../../../extensions/base/index.ts";
  import { market } from "../../../../extensions/weekend-market/index.ts";
  import { studioOffers } from "../../../../extensions/base/offers.ts";
  import {
    includedRevisions,
    validDraft,
    sameDesign,
    type DesignDraft,
  } from "../../../../packages/core/src/design.ts";
  import {
    research,
    tierCosts,
  } from "../../../../packages/core/src/research.ts";
  import Skyline from "./Skyline.svelte";
  import Arcade from "./Arcade.svelte";
  import {
    genres,
    launchForecast,
    results as gameResults,
  } from "../../../../packages/core/src/arcade.ts";
  import City from "./City.svelte";
  import DialogueDock from "./DialogueDock.svelte";
  import Wailer from "./Wailer.svelte";
  import { DialogueController, type DialogueSnapshot } from "./dialogue.ts";
  import { dialogueChatTargets } from "../../../../packages/core/src/dialogue.ts";
  import { STARTER_STAFF } from "../renderers/scene.ts";
  import {
    latestReception,
    receptionSummary,
  } from "../../../../packages/core/src/reception.ts";
  import { properties } from "../../../../packages/core/src/city.ts";
  import {
    marketOffers,
    branchJobs,
    officeId,
    season,
    changeRequest,
    team,
  } from "../../../../packages/core/src/career.ts";
  import Campaign from "./Campaign.svelte";
  import { campaign } from "./campaign.ts";
  import {
    productFiles,
    directions,
    parseDesign,
    enhancements,
  } from "../../../../packages/artifacts/src/directions.ts";
  import ManagementDrawer from "./ManagementDrawer.svelte";
  import type { DrawerPanelId, PackInput } from "./drawer.ts";
  import {
    readActiveProfileId,
    readCachedAuthUser,
    writeActiveProfileId,
    writeCachedAuthUser,
  } from "./profiles.ts";
  import {
    openProfileSaves,
    openWorkspace,
    renameSave,
    switchWorkspace,
  } from "./workspace.ts";
  import {
    SYNC_PERIOD_MS,
    SyncEngine,
    SyncError,
    clearCloudCache,
    createFreshCloudProfile,
    createHttpTransport,
    dirtyCloudProfiles,
    promoteProfileToCloud,
    reconcileOnLogin,
    type AuthUser,
    type SyncOutcome,
    type SyncStatus,
  } from "./sync.ts";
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
  import { studioMoment } from "./moment.ts";
  import { createFeedbackSound } from "./sound.ts";
  import { feedbackCueKey, shipFeedback } from "../renderers/feedback.ts";
  import {
    activeProject,
    allocationPreview,
    canDebug,
    midbuildDecision,
    reduceStudio,
    type StudioAllocationId,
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
    ProfileRepository,
    StudioRepository,
    type SaveSlotSummary,
    type StoredProfile,
    type StudioSnapshot,
  } from "../../../../packages/persistence/src/index.ts";
  import {
    artifactInput,
    artifactVersionInput,
  } from "../../../../packages/artifacts/src/manifest.ts";
  import { checkStarterFiles } from "../../../../packages/artifacts/src/starter.ts";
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

  const catalog = studioOffers();
  const availablePacks: readonly PackInput[] = [
    { id: base.id, version: base.version, stateVersion: 1 },
    { id: market.id, version: market.version, stateVersion: 1 },
  ];
  const fallbackState = newStudio(42);
  const feedbackSound = createFeedbackSound();

  let db = $state.raw<HardlyDatabase | null>(null);
  let studioRepo: StudioRepository | null = null;
  let portfolio: PortfolioRepository | null = null;
  let profilesRepo: ProfileRepository | null = null;
  let profiles = $state.raw<StoredProfile[]>([]);
  let activeProfileId = $state("");
  let saves = $state.raw<SaveSlotSummary[]>([]);
  let lastSavedAt = $state<number | null>(null);
  const activeProfile = $derived(
    profiles.find((item) => item.id === activeProfileId) ?? null,
  );
  const transport = createHttpTransport();
  let syncEngine: SyncEngine | null = null;
  let syncTimer: ReturnType<typeof setInterval> | null = null;
  let user = $state<AuthUser | null>(null);
  let pendingSignup = $state(false);
  let syncStatus = $state<SyncStatus | null>(null);
  let syncConflictName = $state<string | null>(null);

  const dialogue = new DialogueController();
  let dialogueSnapshot = $state<DialogueSnapshot>(dialogue.snapshot);
  const unsubscribeDialogue = dialogue.subscribe((next) => {
    dialogueSnapshot = next;
  });
  const chatTargets = $derived(dialogueChatTargets(studio ?? fallbackState));

  let saveId = $state("save_main");
  let studio = $state<StudioState | null>(null);
  let cityOpen = $state(false);
  let wailerOpen = $state(false);
  let wailerReturnFocus = $state<"topbar" | "city">("topbar");
  function openWailer(source: "topbar" | "city" = "topbar") {
    wailerReturnFocus = source;
    wailerOpen = true;
    dialogue.setWailerOpen(true);
  }
  function closeWailer() {
    if (!wailerOpen) return;
    wailerOpen = false;
    dialogue.setWailerOpen(false);
    const source = wailerReturnFocus;
    void tick().then(() => {
      const city = document.querySelector<HTMLElement>(
        '[data-testid="wailer-toggle-city"]',
      );
      const topbar = document.querySelector<HTMLElement>(
        '[data-testid="wailer-toggle"]',
      );
      const target = source === "city" ? (city ?? topbar) : (topbar ?? city);
      target?.focus();
    });
  }
  let arcade = $state<"launch" | "browse" | null>(null);
  async function loadRelease(id: string) {
    const saved = await portfolio?.getVersion(id);
    if (!saved) throw Error("Release missing");
    return buildPreviewDocument(saved.files);
  }
  function openArcade() {
    journal?.close();
    error = "";
    arcade = "browse";
  }
  let labDialog = $state<HTMLDialogElement>();
  let labOpen = $state(false);
  const lab = $derived(research(studio ?? fallbackState));
  function showLab() {
    labOpen = true;
    labDialog?.showModal();
  }
  let journal = $state<HTMLDialogElement>();
  let journalOpen = $state(false);
  const branches = $derived(studio ? branchJobs(studio) : []);
  const branchBuilding = $derived(
    branches.some((j) => j.status === "developing"),
  );
  const branchReady = $derived(branches.find((j) => j.status === "review"));
  function showJournal() {
    journalOpen = true;
    journal?.showModal();
  }
  async function takeReview(id: string) {
    if (await runAction({ type: "take_review", projectId: id })) {
      journal?.close();
      cityOpen = false;
    }
  }
  const offers = $derived(marketOffers(studio ?? fallbackState, catalog));
  const staff = $derived(team(studio ?? fallbackState));
  const seasonInfo = $derived(season(studio ?? fallbackState));
  const expenses = $derived(
    7500 +
      staff.payroll +
      properties(studio ?? fallbackState).reduce((n, p) => n + p.weekly, 0),
  );
  function acceptedOffer(
    p: StudioState["projects"][number],
  ): StudioOffer | undefined {
    const source =
      catalog.find((o) => o.briefId === p.briefId) ??
      catalog.find((o) => o.kind === p.kind);
    return (
      source && {
        ...source,
        briefId: p.briefId,
        title: p.title,
        client: p.clientName,
        need: p.need,
        audience: p.audience,
        requiredFeatures: p.requiredFeatures,
        optionalFeatures: p.optionalFeatures,
        tests: p.requiredTestIds,
      }
    );
  }
  function publicBrief(id: string) {
    if (id.startsWith("arcade.")) return "city." + id.slice(7).split("-")[0];
    if (id.startsWith("city.")) return id.split("-")[0];
    if (id.startsWith("circuit."))
      return catalog[Number(id.split("-")[2])]?.briefId;
    return id;
  }
  let revision = $state(0);
  let loadedVersion = $state.raw<ArtifactVersionRecord | null>(null);
  let viewer = $state<HTMLDialogElement>();
  let viewing = $state(false);
  let expanded = $state(false);
  let monitorX = $state(0.5);
  let monitorY = $state(0.5);
  let versionError = $state("");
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
  let moment = $state<ReturnType<typeof studioMoment> | null>(null);
  let momentTimer: ReturnType<typeof setTimeout> | undefined;

  function showMoment(
    before: StudioState,
    after: StudioState,
    action: StudioAction,
  ) {
    clearTimeout(momentTimer);
    moment = studioMoment(before, after, action);
    momentTimer = setTimeout(() => {
      moment = null;
    }, 2400);
  }

  const theme = $derived(settings.theme);
  const themeStyle = $derived(cssVarsText(theme));
  const project = $derived(studio ? currentProject(studio) : null);
  const versionId = $derived(
    project?.approvedVersionId ?? project?.candidateVersionId,
  );
  const currentVersion = $derived(
    loadedVersion?.id === versionId ? loadedVersion : null,
  );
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
  const staffReception = $derived(studio ? latestReception(studio) : null);
  const receptionStats = $derived(studio ? receptionSummary(studio) : null);
  const roomReaction = $derived(
    staffReception &&
      project &&
      !project.original &&
      project.status === "delivered" &&
      staffReception.projectId === project.id
      ? (staffReception.staffReactions[0] ?? null)
      : null,
  );
  const receptionFeeLabel = $derived.by(() => {
    if (!receptionStats) return "";
    const pct = (receptionStats.feeBps - 10000) / 100;
    return `${pct >= 0 ? "+" : ""}${pct}% fees`;
  });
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
  const run = $derived(campaign(studio ?? fallbackState, catalog));
  let results = $state<ReturnType<typeof Campaign>>();
  let direction = $state<"A" | "B">("A");
  let alternate = $state.raw<ArtifactVersionRecord | null>(null);
  let comparing = $state(false);
  let session = $state("");
  let provider = $state("DeepSeek");
  let quickPace = $state<StudioAllocationId>("balanced");
  let pick = $state(0);
  const fresh = $derived(
    offers.filter(
      (o) => !run.jobs.some((j) => j.id === o.briefId && j.version),
    ),
  );
  const nextBrief = $derived(fresh[pick % fresh.length]);
  const shortcuts = $derived.by(() => {
    if (!studio || active || !nextBrief) return [];
    const result = reduceStudio(
      studio,
      { type: "accept_contract", briefId: nextBrief.briefId },
      catalog,
    );
    if (!result.ok) return [];
    const running = activeProject(result.state)!;
    return (["rush", "balanced", "craft"] as const).map((id) => {
      const view = allocationPreview(result.state, running.id, id);
      return {
        id,
        label: view.label,
        days: view.projectedFinishDay - result.state.day,
        late: view.projectedLateDays,
        quality: Math.round(view.projectedQualityBps / 100),
        pay: running.depositCents + view.projectedSettlementCents,
      };
    });
  });
  const quickWork = $derived(studio && active ? buildWorkPopup(studio) : null);
  async function quickStart() {
    if (!nextBrief || active) return;
    if (
      !(await runAction({
        type: "accept_contract",
        briefId: nextBrief.briefId,
        allocation: quickPace,
      }))
    )
      return;
    pick = 0;
    quickPace = "balanced";
    if (studio?.paused)
      await runAction({ type: "set_paused", paused: false }, true);
  }
  async function shipChecked() {
    if (!studio || !active || request || busy) return;
    const id = active.id;
    const approval = quickWork?.approveAction;
    if (approval && !(await runAction(approval))) return;
    const job = activeProject(studio);
    if (job?.id === id && job.approvedVersionId && job.status === "accepted") {
      await runAction({
        type: "deliver",
        projectId: id,
        versionId: job.approvedVersionId,
      });
    }
  }
  let request = $state.raw<AbortController | null>(null);
  let design = $state.raw<DesignDraft | null>(null);
  let editText = $state("");
  const revisionCount = $derived(project?.creative?.edits ?? 0);
  const editing = $derived(!!design || !!project?.creative);
  const timeCost = $derived(editing && revisionCount >= includedRevisions);
  let designStatus = $state("");
  let archive = $state<HTMLDialogElement>();
  let entries = $state.raw<
    { id: string; title: string; source: string; chosen: boolean }[]
  >([]);
  async function openArchive() {
    if (!portfolio || !db) return;
    try {
      const versions = await portfolio.listVersions();
      const records = new Map(
        (await db.artifacts.toArray()).map((item) => [item.id, item]),
      );
      entries = versions.map((v) => ({
        id: v.id,
        title: records.get(v.artifactId)?.title ?? v.artifactId,
        source: v.provenance.source,
        chosen: records.get(v.artifactId)?.latestVersionId === v.id,
      }));
      archive?.showModal();
    } catch (reason) {
      error = describeError(reason);
    }
  }

  // Older saves used a separate local draft. New designs, edit counts and
  // any time cost now commit together in the studio transaction.
  function clearLegacyDraft() {
    if (project)
      try {
        localStorage.removeItem("hd.design." + saveId + "." + project.id);
      } catch {
        /* Browser storage may be disabled. */
      }
  }
  function restoreDraft() {
    if (!project || project.status !== "review" || versionId) return;
    try {
      const raw = project.creative
        ? project.creative.draft
        : JSON.parse(
            localStorage.getItem("hd.design." + saveId + "." + project.id) ??
              "null",
          );
      if (!validDraft(raw, project.kind)) return;
      design = raw;
      direction = raw.direction;
      designStatus =
        "Recovered design " + direction + " · " + raw.design.feature;
    } catch {
      designStatus = "Saved draft unavailable. Both starters are available.";
    }
  }
  async function discardDraft() {
    if (!project || request || !design || busy) return;
    if (
      await runAction({
        type: "save_design",
        projectId: project.id,
        serial: project.creative?.serial ?? 0,
        draft: null,
        revision: false,
      })
    ) {
      design = null;
      editText = "";
      designStatus = "Back to the starter. Revision count kept.";
      clearLegacyDraft();
    }
  }
  const viewerVersion = $derived(
    viewing && comparing && alternate?.artifactId === currentVersion?.artifactId
      ? alternate
      : currentVersion,
  );
  const previewDoc = $derived.by(() => {
    try {
      if (viewerVersion) return buildPreviewDocument(viewerVersion.files);
      if (
        !project ||
        (!viewing && project.status !== "review") ||
        versionId ||
        project.status === "cancelled"
      )
        return "";
      const offer = acceptedOffer(project);
      if (!offer) return "";
      return buildPreviewDocument(
        productFiles(
          { ...offer, optionalFeatures: project.optionalFeatures },
          direction,
          design?.direction === direction ? design.design : undefined,
        ),
      );
    } catch {
      return "";
    }
  });

  function resetChoice() {
    request?.abort();
    request = null;
    design = null;
    designStatus = "";
    editText = "";
    direction = "A";
    alternate = null;
    comparing = false;
  }

  async function generateDesign() {
    if (
      !session ||
      !project ||
      request ||
      versionId ||
      busy ||
      project.status !== "review"
    )
      return;
    const edit = editText.trim();
    if (editing && !edit) return;
    const serial = project.creative?.serial ?? 0;
    const revision = editing;
    const paysDay = timeCost;
    const source = design?.direction === direction ? design.design : undefined;
    const controller = new AbortController();
    request = controller;
    const id = "job_" + crypto.randomUUID();
    const target = project.id;
    const choice = direction;
    designStatus = provider + " is designing your product…";
    try {
      const response = await fetch("/api/design", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Session": session,
        },
        body: JSON.stringify({
          id,
          briefId: publicBrief(project.briefId),
          direction: choice,
          ...(edit ? { edit, ...(source ? { current: source } : {}) } : {}),
          approve: true,
        }),
        signal: controller.signal,
      });
      if (!response.ok)
        throw Error(
          response.status === 429
            ? "Request limit reached."
            : "No usable design returned.",
        );
      const result = await response.json();
      if (
        controller.signal.aborted ||
        project?.id !== target ||
        versionId ||
        result.id !== id ||
        direction !== choice ||
        (project.creative?.serial ?? 0) !== serial
      )
        return;
      const value = parseDesign(result.design, project.kind);
      if (source && sameDesign(source, value)) {
        designStatus = "No changes returned. Your revision and time are safe.";
        return;
      }
      const draft = {
        direction: choice,
        design: value,
        id,
        model: result.model,
      };
      if (!validDraft(draft, project.kind)) throw Error("Invalid draft");
      const offer = acceptedOffer(project);
      if (!offer) throw Error("Missing brief");
      const candidate = productFiles(offer, choice, value);
      buildPreviewDocument(candidate);
      if (
        checkStarterFiles(candidate, project.requiredTestIds).some(
          (c) => c.result !== "pass",
        )
      )
        throw Error("Checks failed");
      if (
        !(await runAction({
          type: "save_design",
          projectId: target,
          serial,
          draft,
          revision,
        }))
      ) {
        designStatus =
          "Couldn’t save this revision. Your previous design is unchanged.";
        return;
      }
      design = draft;
      editText = "";
      designStatus = `Design ${choice} · ${value.feature} · ${result.tokens ?? "unknown"} tokens${paysDay ? " · 1 day spent" : ""}`;
      clearLegacyDraft();
    } catch (e) {
      if (request === controller)
        designStatus = controller.signal.aborted
          ? "Cancelled. Provider charges may still apply."
          : e instanceof Error && e.message === "Request limit reached."
            ? "Wait a few seconds before another request. The server allows 20 designs per session."
            : provider +
              " couldn’t return a usable design. Your current design and revision count are unchanged.";
    } finally {
      if (request === controller) request = null;
    }
  }

  $effect(() => {
    const version = currentVersion;
    if (!version || !portfolio) return;
    let stale = false;
    const sibling = version.id.replace(/-(1|2)$/, (_, n) =>
      n === "1" ? "-2" : "-1",
    );
    if (sibling === version.id) return;
    void portfolio
      .getVersion(sibling)
      .then((other) => {
        if (!stale)
          alternate = other?.artifactId === version.artifactId ? other : null;
      })
      .catch(() => {
        if (!stale) alternate = null;
      });
    return () => {
      stale = true;
    };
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
  const exportAvailable = $derived(Boolean(versionId));

  function sceneState(state: StudioState): LegacyState {
    const running = activeProject(state);
    const done = state.projects.filter((item) => item.status === "delivered");
    return {
      day: state.day,
      cents: cashCents(state),
      seed: state.seed,
      rngState: state.rngState,
      completed: done.map((item) => item.id),
      active: running
        ? {
            id: running.id,
            left: Math.ceil(
              running.remainingWorkPoints /
                allocationPreview(state, running.id).workPointsPerDay,
            ),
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
    const current = createStageRenderer({
      reducedMotion,
      transparent: true,
      onMonitorPosition(x, y) {
        monitorX = x;
        monitorY = y;
      },
    });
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
        [
          ...STARTER_STAFF,
          ...team(state).roster.filter((h) => h.level > 0 && !h.assignment),
        ],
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
    if (syncTimer !== null) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
    syncEngine?.dispose();
    syncEngine = null;
    unsubscribeDialogue();
    dialogue.dispose();
    request?.abort();
    clearTimeout(momentTimer);
    for (const timer of cueTimers) clearTimeout(timer);
    cueTimers = [];
    feedbackSound.dispose();
  });

  // Load the committed artifact version matching the selected project.
  $effect(() => {
    const id = versionId;
    versionError = "";
    if (!id) {
      loadedVersion = null;
      return;
    }
    if (loadedVersion?.id === id || !portfolio) return;
    let stale = false;
    void portfolio
      .getVersion(id)
      .then((version) => {
        if (stale) return;
        if (!version) throw Error("The saved product version is unavailable.");
        loadedVersion = version;
      })
      .catch((reason) => {
        if (!stale)
          versionError =
            reason instanceof Error ? reason.message : String(reason);
      });
    return () => {
      stale = true;
    };
  });

  // Play mode advances days on a timer only while visible and actively working.
  $effect(() => {
    const state = studio;
    if (
      !state ||
      cityOpen ||
      labOpen ||
      arcade ||
      journalOpen ||
      state.paused ||
      (!activeDeveloping && (active || !branchBuilding || branchReady))
    )
      return;
    const delay = state.speed === 4 ? 500 : 2100;
    const timer = setInterval(() => {
      if (!busy) void runAction({ type: "advance_day" });
    }, delay);
    return () => clearInterval(timer);
  });

  onMount(() => {
    if (import.meta.env.PROD && "serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    provider =
      document.querySelector<HTMLMetaElement>('meta[name="studio-provider"]')
        ?.content === "Manifest"
        ? "Manifest"
        : "DeepSeek";
    session =
      document.querySelector<HTMLMetaElement>('meta[name="studio-session"]')
        ?.content ?? "";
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
    const onOnline = () => {
      if (user) void triggerSyncAll();
    };
    const onFocus = () => {
      if (user) void triggerSyncAll();
    };
    const onAccountVisibility = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        user
      )
        void triggerSyncAll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("visibilitychange", onAccountVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onFocus);
    syncTimer = setInterval(() => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        user
      )
        void triggerSyncAll();
    }, SYNC_PERIOD_MS);
    (async () => {
      try {
        const instance = new HardlyDatabase();
        db = instance;
        profilesRepo = new ProfileRepository(instance);
        const workspace = await openWorkspace(instance, readActiveProfileId());
        if (cancelled) return;
        studioRepo = workspace.studioRepo;
        portfolio = workspace.portfolio;
        profiles = workspace.profiles;
        activeProfileId = workspace.profile.id;
        writeActiveProfileId(workspace.profile.id);
        saves = await openProfileSaves(instance, workspace.profile.id);
        if (cancelled) return;
        activateSnapshot(workspace.snapshot);
        syncEngine = new SyncEngine(instance, transport, {
          onSyncing: handleEngineSyncing,
          onOutcome: handleSyncOutcome,
        });
        initialized = true;
        void initializeAccount(instance, () => cancelled);
      } catch (reason) {
        loadError = reason instanceof Error ? reason.message : String(reason);
      }
    })();
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("visibilitychange", onAccountVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", onFocus);
      if (syncTimer !== null) {
        clearInterval(syncTimer);
        syncTimer = null;
      }
      syncEngine?.dispose();
      syncEngine = null;
      db?.close();
    };
  });

  function describeError(reason: unknown): string {
    return reason instanceof Error ? reason.message : String(reason);
  }

  function activateSnapshot(snapshot: StudioSnapshot, message = "") {
    saveId = snapshot.save.id;
    studio = snapshot.studio;
    dialogue.setSave(saveId, snapshot.studio, session);
    revision = snapshot.revision;
    activePacks = snapshot.save.activePacks.map((pack) => ({
      id: pack.id,
      version: pack.version,
      stateVersion: pack.stateVersion,
    }));
    resetChoice();
    cityOpen = false;
    pick = 0;
    quickPace = "balanced";
    selectedOptional = {};
    moment = null;
    loadedVersion = null;
    cancelArmed = false;
    popup = null;
    design = null;
    editText = "";
    designStatus = "";
    restoreDraft();
    if (message) notice = message;
  }

  async function refreshDataLists() {
    const instance = db;
    const repo = profilesRepo;
    const profileId = activeProfileId;
    if (!instance || !repo || !profileId) return;
    profiles = await repo.list();
    saves = await openProfileSaves(instance, profileId);
  }

  function handleDrawerPanelChange(panel: DrawerPanelId) {
    if (panel !== "data") return;
    void refreshDataLists().catch((reason) => {
      error = describeError(reason);
    });
  }

  async function handleSwitchProfile(profileId: string) {
    const instance = db;
    if (!instance) throw Error("Data storage is not ready yet.");
    const workspace = await switchWorkspace(instance, profileId);
    studioRepo = workspace.studioRepo;
    portfolio = workspace.portfolio;
    profiles = workspace.profiles;
    activeProfileId = workspace.profile.id;
    writeActiveProfileId(workspace.profile.id);
    syncStatus = null;
    syncConflictName = null;
    activateSnapshot(
      workspace.snapshot,
      `Switched to ${workspace.profile.name}.`,
    );
    await refreshDataLists();
    if (
      user &&
      workspace.profile.kind === "cloud" &&
      workspace.profile.cloudId &&
      syncEngine
    )
      void syncProfileNow(workspace.profile.id);
  }

  async function handleSwitchSave(targetSaveId: string) {
    const repo = studioRepo;
    const profilesRepoInstance = profilesRepo;
    const profileId = activeProfileId;
    if (!repo || !profilesRepoInstance || !profileId)
      throw Error("No active workspace is open.");
    const snapshot = await repo.getSave(targetSaveId);
    if (!snapshot) throw Error(`Save ${targetSaveId} not found`);
    await profilesRepoInstance.setActiveSave(profileId, targetSaveId);
    const label =
      saves.find((save) => save.id === targetSaveId)?.name ?? targetSaveId;
    activateSnapshot(snapshot, `Switched to ${label}.`);
    await markCloudDirtyForActive();
    await refreshDataLists();
  }

  async function handleReloadWorkspace() {
    const instance = db;
    if (!instance) throw Error("Data storage is not ready yet.");
    const preferred = readActiveProfileId() ?? activeProfileId ?? null;
    const workspace = await openWorkspace(instance, preferred);
    studioRepo = workspace.studioRepo;
    portfolio = workspace.portfolio;
    profiles = workspace.profiles;
    activeProfileId = workspace.profile.id;
    writeActiveProfileId(workspace.profile.id);
    activateSnapshot(workspace.snapshot);
    await refreshDataLists();
  }

  function handleEngineSyncing(profileId: string) {
    if (!user || profileId !== activeProfileId) return;
    syncStatus = "syncing";
    syncConflictName = null;
  }

  async function handleSyncOutcome(outcome: SyncOutcome): Promise<void> {
    const instance = db;
    if (!instance || !user) return;
    const active = outcome.profile.id === activeProfileId;
    if (active) {
      if (outcome.status === "conflict") {
        syncStatus = "conflict";
        syncConflictName = outcome.conflictName;
      } else if (outcome.status === "synced") {
        if (outcome.profile.conflictNotice) {
          const prefix = "Conflict copy created — ";
          syncStatus = "conflict";
          syncConflictName = outcome.profile.conflictNotice.startsWith(prefix)
            ? outcome.profile.conflictNotice.slice(prefix.length)
            : null;
        } else {
          syncStatus = "synced";
          syncConflictName = null;
        }
      } else if (outcome.status === "offline") {
        syncStatus = "offline";
        syncConflictName = null;
      } else {
        syncStatus = "saved_locally";
        syncConflictName = null;
      }
    }
    if (outcome.status === "conflict") notice = outcome.message;
    else if (
      outcome.status === "offline" &&
      outcome.message &&
      outcome.message !== "Offline — saved locally"
    )
      notice = outcome.message;
    if (outcome.remoteChanged && active && db === instance) {
      await handleReloadWorkspace();
      if (outcome.status === "conflict") notice = outcome.message;
    } else {
      await refreshDataLists();
    }
  }

  async function syncProfileNow(
    profileId: string,
  ): Promise<SyncOutcome | null> {
    const instance = db;
    const engine = syncEngine;
    if (!instance || !engine || !user) return null;
    if (profileId === activeProfileId) {
      syncStatus = "syncing";
      syncConflictName = null;
    }
    try {
      const outcome = await engine.syncProfile(profileId);
      await handleSyncOutcome(outcome);
      return outcome;
    } catch (reason) {
      if (db !== instance || !user) return null;
      if (profileId === activeProfileId) syncStatus = "offline";
      error = describeError(reason);
      return null;
    }
  }

  async function triggerSyncAll(): Promise<void> {
    const instance = db;
    const engine = syncEngine;
    if (!instance || !engine || !user) return;
    let rows: StoredProfile[];
    try {
      rows = await new ProfileRepository(instance).list();
    } catch {
      return;
    }
    const targets = rows.filter(
      (item) => item.kind === "cloud" && item.cloudId !== null,
    );
    for (const target of targets) {
      if (db !== instance || !user) return;
      await syncProfileNow(target.id);
    }
  }

  async function markCloudDirty(
    profileId: string,
    schedule = true,
  ): Promise<boolean> {
    const instance = db;
    const repo = profilesRepo;
    if (!instance || !repo || !profileId) return false;
    const existing = await repo.get(profileId);
    if (!existing || existing.kind !== "cloud") return false;
    await repo.markDirty(profileId, Date.now());
    if (profileId === activeProfileId) {
      profiles = await repo.list();
      if (user) {
        syncStatus = "saved_locally";
        syncConflictName = null;
      }
    }
    if (schedule && syncEngine) syncEngine.schedule(profileId);
    return true;
  }

  async function markCloudDirtyForActive(): Promise<boolean> {
    if (!activeProfileId) return false;
    return markCloudDirty(activeProfileId, true);
  }

  async function initializeAccount(
    instance: HardlyDatabase,
    isCancelled: () => boolean,
  ): Promise<void> {
    try {
      const current = await transport.me();
      if (isCancelled() || db !== instance) return;
      if (!current) {
        writeCachedAuthUser(null);
        return;
      }
      user = current;
      writeCachedAuthUser(current);
      await reconcileOnLogin(instance, transport);
      if (isCancelled() || db !== instance) return;
      await handleReloadWorkspace();
      if (isCancelled() || db !== instance) return;
      syncStatus = null;
      syncConflictName = null;
      await triggerSyncAll();
    } catch (reason) {
      if (isCancelled() || db !== instance) return;
      if (
        reason instanceof SyncError &&
        (reason.code === "offline" || reason.status === 429)
      ) {
        const cached = readCachedAuthUser();
        if (cached) {
          user = cached;
          syncStatus = "offline";
          syncConflictName = null;
        }
        return;
      }
      if (reason instanceof SyncError && reason.status === 401) {
        user = null;
        writeCachedAuthUser(null);
      }
    }
  }

  async function handleSignUp(email: string, password: string) {
    if (!transport) throw Error("Account service is not ready.");
    const created = await transport.signup(email, password);
    user = created;
    writeCachedAuthUser(created);
    pendingSignup = true;
    syncStatus = "saved_locally";
    syncConflictName = null;
  }

  async function handleSignIn(email: string, password: string) {
    const instance = db;
    if (!instance) throw Error("Data storage is not ready yet.");
    const signedIn = await transport.login(email, password);
    user = signedIn;
    writeCachedAuthUser(signedIn);
    pendingSignup = false;
    await reconcileOnLogin(instance, transport);
    if (db !== instance) return;
    syncStatus = null;
    syncConflictName = null;
    await handleReloadWorkspace();
    await triggerSyncAll();
  }

  async function handleUploadActive() {
    const instance = db;
    if (!instance) throw Error("Data storage is not ready yet.");
    if (!user) throw Error("Sign in to sync profiles.");
    const profileId = activeProfileId;
    if (!profileId) throw Error("No active profile is open.");
    const repo = profilesRepo ?? new ProfileRepository(instance);
    const current = await repo.get(profileId);
    if (!current) throw Error("No active profile is open.");
    if (current.kind === "local")
      await promoteProfileToCloud(instance, transport, current.id);
    pendingSignup = false;
    await refreshDataLists();
    await syncProfileNow(profileId);
  }

  async function handleStartFresh() {
    const instance = db;
    if (!instance) throw Error("Data storage is not ready yet.");
    if (!user) throw Error("Sign in to sync profiles.");
    const created = await createFreshCloudProfile(
      instance,
      transport,
      "Cloud profile",
    );
    pendingSignup = false;
    await markCloudDirty(created.id, false);
    await handleSwitchProfile(created.id);
    await triggerSyncAll();
  }

  async function handleSyncLocalProfile(profileId: string) {
    const instance = db;
    if (!instance) throw Error("Data storage is not ready yet.");
    if (!user) throw Error("Sign in to sync a profile.");
    const promoted = await promoteProfileToCloud(
      instance,
      transport,
      profileId,
    );
    pendingSignup = false;
    await refreshDataLists();
    if (promoted.id === activeProfileId) {
      syncStatus = "synced";
      syncConflictName = null;
    }
    notice = `Synced "${promoted.name}" to your account.`;
  }

  async function handleSyncNow() {
    if (!user) throw Error("Sign in to sync profiles.");
    if (activeProfile?.kind === "local") {
      await triggerSyncAll();
      syncStatus = "saved_locally";
      notice = "Saved locally.";
      return;
    }
    await triggerSyncAll();
  }

  async function handleSignOut() {
    const instance = db;
    const engine = syncEngine;
    if (!instance || !engine) throw Error("Data storage is not ready yet.");
    await engine.flush();
    const dirty = await dirtyCloudProfiles(instance);
    if (dirty.length > 0) {
      if (
        !confirm(
          `${dirty.length} cloud profiles have unsynced changes. Signing out removes them from this device.`,
        )
      )
        return;
    }
    await clearCloudCache(instance);
    try {
      await transport.logout();
    } catch (reason) {
      if (!(reason instanceof SyncError && reason.code === "offline"))
        throw reason;
    }
    user = null;
    writeCachedAuthUser(null);
    pendingSignup = false;
    syncStatus = null;
    syncConflictName = null;
    await handleReloadWorkspace();
    notice = "Signed out.";
  }

  async function handleDeleteAccount(password: string) {
    const instance = db;
    if (!instance) throw Error("Data storage is not ready yet.");
    await transport.deleteAccount(password);
    await clearCloudCache(instance);
    user = null;
    writeCachedAuthUser(null);
    pendingSignup = false;
    syncStatus = null;
    syncConflictName = null;
    await handleReloadWorkspace();
    notice = "Account deleted. Local profiles are kept.";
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
    closeDrawer();
    openPopup({ id: "work" }, drawerTrigger);
  }

  const BUBBLE_POSITIONS: Record<string, readonly [string, string]> = {
    stf_founder: ["22%", "20%"],
    dev: ["64%", "24%"],
    qa: ["56%", "56%"],
    lead: ["34%", "44%"],
  };
  function bubblePosition(speaker: string): string {
    const pos = BUBBLE_POSITIONS[speaker];
    return pos ? `left:${pos[0]};top:${pos[1]}` : "";
  }
  function sendChat(targetId: string, text: string): boolean {
    const target = chatTargets.find((item) => item.id === targetId);
    if (!target) return false;
    return dialogue.sendChat(target, text);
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
    journal?.close();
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
    if (event.key === "Escape" && wailerOpen) {
      event.preventDefault();
      closeWailer();
      return;
    }
    if (
      labOpen ||
      arcade ||
      viewer?.open ||
      journalOpen ||
      event.key !== "Escape"
    )
      return;
    if (cityOpen && !drawerOpen) {
      cityOpen = false;
      return;
    }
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
      const snapshot = await studioRepo.applyAction(saveId, action, catalog);
      dialogue.transition(studio, snapshot.studio);
      const won =
        action.type === "deliver" &&
        !run.complete &&
        campaign(snapshot.studio, catalog).complete;
      if (
        (action.type === "accept_contract" && !action.specialist) ||
        action.type === "take_review" ||
        action.type === "cancel_contract"
      )
        resetChoice();
      if (!quiet) showMoment(studio, snapshot.studio, action);
      studio = snapshot.studio;
      revision = snapshot.revision;
      lastSavedAt = Date.now();
      if (profilesRepo && activeProfileId)
        await profilesRepo.setActiveSave(activeProfileId, saveId);
      await markCloudDirtyForActive();
      if (action.type === "accept_contract" && action.originalTitle)
        cityOpen = false;
      if (
        action.type === "deliver" &&
        snapshot.studio.projects.find((p) => p.id === action.projectId)
          ?.original
      ) {
        closePopup();
        arcade = "launch";
      }
      if (won) {
        closePopup();
        drawerOpen = false;
        await tick();
        showJournal();
        results?.show();
      }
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
    if (!state || !repo || !target || busy || request) return;
    if (target.status !== "review" || target.artifactId) return;
    const offer = acceptedOffer(target);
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
      const chosen = direction;
      const files = productFiles(
        scoped,
        chosen,
        design?.direction === chosen ? design.design : undefined,
      );
      const testIds = [
        ...target.requiredTestIds,
        ...target.optionalFeatures.map((feature) => feature.testId),
      ];
      const checks = checkStarterFiles(files, testIds);
      const seq = target.id.replace(/^prj_/, "");
      const artifactId = `art_${saveId}_${seq}`;
      const versionBase = `ver_${saveId}_${seq}`;
      const versionId = versionBase + (chosen === "A" ? "-1" : "-2");
      const artifact = artifactInput({
        id: artifactId,
        title: target.title,
        profile: target.kind,
        createdAtDay: target.acceptedDay,
        ownerSaveId: saveId,
      });
      const makeVersion = (which: "A" | "B") => {
        const applied = design?.direction === which ? design : null;
        return artifactVersionInput({
          id: versionBase + (which === "A" ? "-1" : "-2"),
          artifactId,
          parentVersionId: null,
          files:
            which === chosen
              ? files
              : productFiles(scoped, which, applied?.design),
          provenance: {
            source: applied ? "ai-assisted" : "starter",
            recipeId: target.briefId,
            recipeVersion: "1.0.0",
            packVersions: {
              base: "1.0.0",
              weekend: market.version,
            },
            model: applied?.model ?? null,
            jobId: applied?.id ?? null,
          },
          editableFields: ["content.title", "content.group", "content.contact"],
          evidenceRefs: testIds,
        });
      };
      const version = makeVersion(chosen);
      const other = makeVersion(chosen === "A" ? "B" : "A");
      const action: StudioAction = {
        type: "attach_artifact",
        projectId: target.id,
        artifactId,
        versionId,
        ...(target.original ? { arcadeDirection: chosen } : {}),
        ...(target.creative ? { designSerial: target.creative.serial } : {}),
        digest: version.digest,
        checks,
      };
      const snapshot = await repo.attachArtifact(
        saveId,
        artifact,
        version,
        action,
        catalog,
        other,
      );
      dialogue.transition(state, snapshot.studio);
      studio = snapshot.studio;
      revision = snapshot.revision;
      showMoment(state, snapshot.studio, action);
      loadedVersion = version;
      alternate = other;
      design = null;
      clearLegacyDraft();
      notice = "";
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

  async function exportZip(exportId = versionId) {
    const repo = portfolio;
    if (!repo || !exportId) return;
    error = "";
    notice = "";
    try {
      const version = await repo.getVersion(exportId);
      if (!version) throw Error(`Artifact version ${exportId} was not found`);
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
    journal?.close();
    const instance = db;
    const repo = studioRepo;
    const profilesRepoInstance = profilesRepo;
    const profileId = activeProfileId;
    if (!instance || !repo || !profilesRepoInstance || !profileId || busy)
      return;
    busy = true;
    error = "";
    notice = "";
    try {
      const allRows = await instance.studioSaves.toArray();
      const profileSaves = await repo.listSaves();
      let index = profileSaves.length + 1;
      let nextId = `save_${index}`;
      while (allRows.some((row) => row.id === nextId)) {
        index += 1;
        nextId = `save_${index}`;
      }
      const snapshot = await repo.createSave({
        id: nextId,
        seed: 42 + index,
      });
      await renameSave(instance, profileId, nextId, `Save ${index}`);
      await profilesRepoInstance.setActiveSave(profileId, nextId);
      activateSnapshot(
        snapshot,
        "Started a new studio save. Your portfolio is kept.",
      );
      lastSavedAt = Date.now();
      await markCloudDirtyForActive();
      await refreshDataLists();
    } catch (reason) {
      error = describeError(reason);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<main
  class:playing={!cityOpen}
  class:mapview={cityOpen}
  data-theme={theme}
  data-reduced-motion={settings.reducedMotion}
  style={themeStyle}
>
  {#if studio && !cityOpen}<div class="skyline-slot" inert={wailerOpen}>
      <Skyline day={studio.day} />
    </div>{/if}
  <div class="wrap" inert={wailerOpen}>
    <header class="topbar">
      <div>
        <b class="brand">Hardly<span>Developing</span></b>
        <span class="tag">{cityOpen ? "Port Juniper" : "Bedroom studio"}</span>
        {#if session}<span class="connected">
            ● {provider}{provider === "Manifest" ? " / auto" : ""}
          </span>{/if}
      </div>
      <div class="top-actions">
        {#if !cityOpen}
          <button
            class="wailer-toggle"
            type="button"
            data-testid="wailer-toggle"
            aria-pressed={wailerOpen}
            aria-expanded={wailerOpen}
            aria-label={dialogueSnapshot.unread
              ? "Wailer feed, unread posts"
              : "Wailer feed"}
            onclick={() => (wailerOpen ? closeWailer() : openWailer("topbar"))}
          >
            Wailer
            {#if dialogueSnapshot.unread && !wailerOpen}
              <span
                class="unread-dot"
                data-testid="wailer-unread"
                aria-hidden="true"
              ></span>
            {/if}
          </button>
        {/if}
        {#if !cityOpen && studio}
          <button
            class="journal-button"
            onclick={showJournal}
            aria-label="Studio journal"
          >
            ★ {run.complete ? "S" + seasonInfo.number : run.count + "/4"}
            <span>Journal</span>
          </button>
        {/if}
        <button
          disabled={!initialized || busy}
          aria-pressed={cityOpen}
          onclick={() => {
            cityOpen = !cityOpen;
            closePopup();
            drawerOpen = false;
          }}
        >
          {cityOpen ? "Back to studio" : "City"}
        </button>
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
      </div>
    </header>

    {#if loadError}
      <p class="error" role="alert">{loadError}</p>
    {:else if !initialized}
      <p class="loading" role="status">Opening the studio…</p>
    {:else if studio}
      <section class="hud" aria-label="Studio summary">
        <div class="stat">
          <span>Studio cash</span>
          {#key cash}<strong
              data-testid="cash"
              class:earned={moment && moment.cash > 0}
            >
              {formatCash(cash)}
            </strong>{/key}
          <small>
            Week {studio.week} net {formatCash(weeklyNet)}
          </small>
        </div>
        <div class="stat">
          <span>Day {studio.day} · Week {studio.week}</span>
          <strong>
            {cityOpen
              ? "City map"
              : !active
                ? "Open for work"
                : active.status !== "developing"
                  ? "Build ready"
                  : studio.paused
                    ? "Paused"
                    : `Building ${studio.speed}×`}
          </strong>
          <small>
            {activeDeveloping
              ? `${sceneAllocation?.workPointsPerDay} pts/day`
              : expenses === 7500
                ? "Rent $75/week"
                : "Costs " + formatCash(expenses) + "/week"}
          </small>
        </div>
      </section>

      {#if error}
        <p class="error" role="alert">{error}</p>
      {/if}
      {#if notice}
        <p class="notice" role="status">{notice}</p>
      {/if}

      {#if arcade}
        <Arcade
          {studio}
          {catalog}
          {busy}
          {error}
          act={runAction}
          close={() => (arcade = null)}
          load={loadRelease}
          launch={arcade === "launch"}
          reduced={settings.reducedMotion}
        />
      {/if}
      {#if cityOpen}
        <City
          {openArcade}
          reduced={settings.reducedMotion}
          {studio}
          {catalog}
          {session}
          {provider}
          {busy}
          unlocked={run.complete}
          {wailerOpen}
          unread={dialogueSnapshot.unread}
          openWailer={() => openWailer("city")}
          {closeWailer}
          act={runAction}
          leave={(id) => {
            cityOpen = false;
            if (id) openPopup({ id: "brief", briefId: id });
          }}
        />
      {/if}
      <div class="layout" class:concealed={cityOpen}>
        <div class="column">
          <section class="card scene-card" aria-label="Bedroom studio stage">
            <div class="stage-shell">
              <div class="scene-heading">
                <strong>Bedroom studio</strong>
                <span>
                  {activeDeveloping
                    ? sceneAllocation?.label
                    : (stageModel.pinboard.statusLabel ?? "Open for work")}
                </span>
              </div>
              <div
                class="workstation"
                style:--screen-x={monitorX * 100 + "%"}
                style:--screen-y={monitorY * 100 + "%"}
              >
                <div
                  class="scene"
                  aria-label="Bedroom studio"
                  bind:this={sceneEl}
                ></div>
                {#if dialogueSnapshot.bubbles.length && !popup && !drawerOpen && !viewing && !cityOpen}
                  <div class="studio-bubbles" aria-label="Studio chatter">
                    {#each dialogueSnapshot.bubbles as bubble (bubble.speaker)}
                      <div
                        class="speech-bubble"
                        class:side-note={bubble.speaker === "client"}
                        data-testid={`speech-bubble-${bubble.speaker}`}
                        data-source={bubble.source}
                        role="status"
                        style={bubblePosition(bubble.speaker)}
                      >
                        <strong>{bubble.name}</strong>
                        <span>{bubble.text}</span>
                        {#if bubble.source === "local"}
                          <span class="local-tag">local</span>
                        {/if}
                      </div>
                    {/each}
                  </div>
                {/if}
                {#if !popup && !drawerOpen && !viewing}{@render eventCue()}{/if}
                {#if roomReaction && !popup && !drawerOpen && !viewing}
                  <div
                    class="room-reaction"
                    data-testid="room-reaction"
                    role="status"
                  >
                    <strong>{roomReaction.name}</strong>
                    <span>{roomReaction.line}</span>
                  </div>
                {/if}
                {#if active && canDebug(studio, active)}
                  {@const day = studio.day}
                  {@const target = active.id}
                  {#key day}
                    <button
                      class="bug"
                      aria-label="Catch bug for a quality boost"
                      disabled={busy}
                      style:left={(day % 2 ? 35 : 61) + "%"}
                      style:top={35 + ((day * 17) % 35) + "%"}
                      onclick={() =>
                        runAction({
                          type: "squash_bug",
                          projectId: target,
                          day,
                        })}
                    >
                      <svg
                        viewBox="0 0 24 22"
                        aria-hidden="true"
                        shape-rendering="crispEdges"
                      >
                        <path
                          fill="#291e41"
                          d="M4 0h3v3h3v2h4V3h3V0h3v4h-3v2h3v4h4v3h-4v3h3v3h-5v-2h-2v4H8v-4H6v2H1v-3h3v-3H0v-3h4V6h3V4H4Z"
                        /><path
                          fill="#ff4771"
                          d="M7 7h10v3h1v5h-4v3h-4v-3H6v-5h1Z"
                        /><path fill="#fff" d="M8 9h3v4H8zm6 0h3v4h-3z" />
                      </svg>
                      <b>Catch!</b>
                    </button>
                  {/key}
                {/if}
                {#if moment?.kind === "deliver"}
                  <div class="victory" role="status">
                    <strong>★ SHIPPED ★</strong><b>
                      +{formatCash(moment.cash)}
                    </b>
                    {#each Array(22) as _, i (i)}<i
                        style:--dx={(i % 2 ? -1 : 1) * (20 + i * 9) + "px"}
                        style:--dy={((i * 97) % 230) - 110 + "px"}
                        style:--h={i * 43}
                      ></i>{/each}
                  </div>
                {/if}
                <button
                  class="monitor"
                  data-testid="stage-monitor"
                  type="button"
                  aria-haspopup="dialog"
                  aria-label="Open product monitor"
                  onclick={() => {
                    viewing = true;
                    viewer?.showModal();
                  }}
                >
                  <span>Preview</span>
                </button>
              </div>
              {#if activeDeveloping}{@render workMeter()}{/if}
              {#if run.complete && !active}
                <button class="arcade-sign" onclick={openArcade}>
                  ★ Arcade
                </button>
              {/if}
              {#if branches.length}
                <button class="branch-alert" onclick={showJournal}>
                  {branchReady
                    ? "✓ Review ready"
                    : branches.length + " branch jobs"} · Team
                </button>
              {/if}
              <dialog
                bind:this={viewer}
                class="viewer"
                class:expanded
                aria-labelledby="monitor-title"
                onclose={() => {
                  viewing = false;
                  comparing = false;
                  expanded = false;
                  viewer?.removeAttribute("style");
                }}
                oncancel={(event) => {
                  if (expanded) {
                    event.preventDefault();
                    expanded = false;
                  }
                }}
              >
                <header class="popup-head">
                  <h2 id="monitor-title">
                    {project?.title ?? "Product monitor"}
                  </h2>
                  <button
                    type="button"
                    class="chip"
                    onclick={() => viewer?.close()}
                  >
                    Close
                  </button>
                </header>
                {#if viewing}
                  {#if !project || project.status === "cancelled"}
                    <p>
                      Choose a commission on the phone to preview its starter.
                    </p>
                  {:else if versionError}
                    <p role="alert">{versionError}</p>
                  {:else if versionId && !currentVersion}
                    <p role="status">Loading saved version…</p>
                  {:else}
                    <p class="small" data-testid="monitor-status">
                      {#if viewerVersion}
                        {comparing
                          ? "Unselected alternative"
                          : project.status === "delivered"
                            ? "Delivered"
                            : project.status === "accepted"
                              ? "Approved"
                              : "In review"} · {viewerVersion.id}
                      {:else}
                        {design?.direction === direction
                          ? "AI-assisted"
                          : "Starter"} · {project.work.spent} / {project.workPoints}
                        work points · Awaiting checks
                      {/if}
                    </p>
                    {#if !currentVersion}
                      {@render choices()}
                    {:else if alternate?.artifactId === currentVersion.artifactId}
                      <button
                        class="chip"
                        aria-pressed={comparing}
                        onclick={() => (comparing = !comparing)}
                      >
                        {comparing
                          ? "Return to selected design"
                          : "View other design"}
                      </button>
                    {/if}
                    <div class="row">
                      <button
                        class="chip"
                        type="button"
                        aria-pressed={previewMode === "phone"}
                        onclick={() => (previewMode = "phone")}
                      >
                        Phone
                      </button>
                      <button
                        class="chip"
                        type="button"
                        aria-pressed={previewMode === "desktop"}
                        onclick={() => (previewMode = "desktop")}
                      >
                        Desktop
                      </button>
                      <button
                        class="chip"
                        type="button"
                        aria-pressed={expanded}
                        onclick={() => (expanded = !expanded)}
                      >
                        {expanded ? "Restore" : "Fullscreen"}
                      </button>
                    </div>
                    <div
                      class="preview-stage"
                      class:phone={previewMode === "phone"}
                    >
                      {@render productFrame()}
                    </div>
                  {/if}
                {/if}
              </dialog>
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
                    <svg
                      class:ring={!active}
                      aria-hidden="true"
                      width="23"
                      height="23"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <path
                        d="M3 3h5l2 5-3 2q2 5 7 7l2-3 5 2v5C11 23 1 13 3 3Z"
                      /><path d="M14 3q6 1 7 7m-7-3q2 0 3 3" />
                    </svg>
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
                    <svg
                      aria-hidden="true"
                      width="23"
                      height="23"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <rect x="4" y="4" width="16" height="17" rx="2" /><path
                        d="M9 2h6v5H9zM8 12h8m-8 4h5"
                      />
                    </svg>
                    <strong>{stageModel.pinboard.label}</strong>
                    <span>{stageModel.pinboard.sublabel}</span>
                  </button>
                </div>
                {#if activeDeveloping || (!active && branchBuilding && !branchReady)}<div
                    class="stage-time"
                    role="group"
                    aria-label="Time controls"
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
                  </div>{/if}
              </div>
            </div>
          </section>
          <DialogueDock
            world={dialogueSnapshot.world}
            targets={chatTargets}
            busy={dialogueSnapshot.chatBusy}
            onsend={sendChat}
          />
        </div>

        <div class="column">
          <section
            class:offer-mode={!active}
            class:build-mode={activeDeveloping}
            class:review-mode={active && !activeDeveloping}
            class="card desk-card"
            aria-label="Play project"
            data-testid="play-project"
          >
            {#if !active && nextBrief}
              {@const selected = shortcuts.find((o) => o.id === quickPace)}
              {#if project?.status === "delivered"}
                <div class="receipt">
                  <strong>✓ {project.title} shipped</strong> · {Math.round(
                    project.qualityBps / 100,
                  )}% quality
                  <button class="research-key" onclick={showLab}>
                    ✦ {lab.available} RP · Research
                  </button>
                  <p>
                    {project.original
                      ? gameResults(studio, project).fans +
                        " fans · " +
                        formatCash(gameResults(studio, project).gross) +
                        " sales"
                      : (feedback?.delivery?.clientBubble.text ??
                        "Your product is in the portfolio.")}
                  </p>
                  {#if !project.original && staffReception && staffReception.projectId === project.id}
                    <p class="small" data-testid="receipt-reception">
                      ★ {staffReception.fanGain} fans · reputation {staffReception.reputationGain >=
                      0
                        ? "+"
                        : ""}{staffReception.reputationGain}
                      {#if receptionStats}
                        · offers {receptionStats.demandBoost >= 0
                          ? "+"
                          : ""}{receptionStats.demandBoost}% demand · {receptionFeeLabel}
                      {/if}
                    </p>
                    {#if staffReception.staffReactions[0]}
                      <p
                        class="small staff-reaction"
                        data-testid="receipt-reaction"
                      >
                        {staffReception.staffReactions[0].name}:
                        {staffReception.staffReactions[0].line}
                      </p>
                    {/if}
                  {/if}
                </div>
              {/if}
              <div class="caller">
                <svg
                  class="portrait"
                  viewBox="0 0 32 32"
                  aria-hidden="true"
                  shape-rendering="crispEdges"
                >
                  <rect
                    width="32"
                    height="32"
                    fill={nextBrief.kind === "game"
                      ? "#b398ee"
                      : nextBrief.kind === "app"
                        ? "#66cdbe"
                        : "#ffb775"}
                  />
                  <path
                    fill="#372640"
                    d="M4 28v-15h2V8h3V5h5V3h7v2h4v3h2v19z"
                  />
                  <path
                    fill={nextBrief.kind === "app" ? "#cc8057" : "#ffcd99"}
                    d="M9 12h7V9h3v3h5v3h2v4h-3v4h-4v4h-7v-4H9v-4H7v-4h2z"
                  />
                  <path
                    fill="#31253c"
                    d="M12 14h2v3h-2zm8 0h2v3h-2zm-5 6h5v1h-5z"
                  />
                  <path fill="#f58978" d="M10 18h4v1h-4zm10 0h3v1h-3z" />
                  <path
                    fill={nextBrief.kind === "game" ? "#f26387" : "#2f887f"}
                    d="M3 32v-4h4v-3h5v2h8v-2h5v3h4v4z"
                  />
                  {#if nextBrief.kind === "site"}<path
                      fill="#fff3cf"
                      d="M6 10V8H4V4h4V2h5V0h6v2h5v2h3v4h-2v2Z"
                    />{:else if nextBrief.kind === "game"}<path
                      fill="#fed551"
                      d="M3 17V9h2V5h5V3h13v3h4v5h2v8h-4v-8h-1V7h-3V6H11v2H8v4H7v7H3z"
                    />{:else}<path
                      fill="#4d3047"
                      d="M9 13h7v1h2v-1h6v5h-6v-3h-2v3H9zm1 1v3h5v-3zm9 0v3h4v-3z"
                      fill-rule="evenodd"
                    />{/if}
                </svg>
                <div class="call-text">
                  <div class="job-head">
                    <small>
                      {!run.count
                        ? "First job"
                        : run.complete
                          ? "New offer"
                          : "Next job"} · {nextBrief.kind === "site"
                        ? "Website"
                        : nextBrief.kind === "game"
                          ? "Game"
                          : "App"}
                    </small><button
                      class="ghost"
                      disabled={busy}
                      onclick={() => (pick = (pick + 1) % fresh.length)}
                    >
                      Switch job →
                    </button>
                  </div>
                  {#key nextBrief.briefId}
                    <div class="job-copy">
                      <h2>{nextBrief.title}</h2>
                      <p>{nextBrief.need}</p>
                    </div>
                  {/key}
                </div>
              </div>
              <div class="terms">
                <strong>Pick a pace · Due in {nextBrief.days} days</strong>
                <div class="pace-picks">
                  {#each shortcuts as option (option.id)}
                    <button
                      class="chip"
                      aria-pressed={quickPace === option.id}
                      onclick={() => (quickPace = option.id)}
                    >
                      <b>{option.label}</b>
                      <span>{option.days}d · {option.quality}%</span>
                      <b>{formatCash(option.pay)}</b>
                    </button>
                  {/each}
                </div>

                {#if selected}<p class="pace-note">
                    {selected.late
                      ? selected.late + " days late. Pay includes the penalty."
                      : quickPace === "rush"
                        ? "Finish sooner for less pay and lower quality."
                        : quickPace === "craft"
                          ? "Extra polish earns a bigger payout."
                          : "On time at full pay. You’ll pick the design next."}
                  </p>{/if}
              </div>
              <div class="start-job">
                <button class="go" disabled={busy} onclick={quickStart}>
                  Build {nextBrief.title} · {formatCash(
                    selected?.pay ?? nextBrief.feeCents,
                  )}
                </button>
                <p class="hint">
                  Includes a {formatCash(Math.floor(nextBrief.feeCents / 5))} deposit
                  now. The rest comes when you ship.
                </p>
              </div>
            {:else if active && quickWork}
              <small>
                {active.status === "developing"
                  ? "Building"
                  : !active.artifactId
                    ? "Choose a design"
                    : "Ready to ship"} · {active.original
                  ? "Juniper Arcade"
                  : "Due day " + active.deadlineDay}
              </small>
              <h2>{active.title}</h2>
              {#if active.status === "developing"}
                {@const change = changeRequest(active)}
                {@const forecast = allocationPreview(studio, active.id)}
                {@const decision = midbuildDecision(studio, active.id)}
                <p>
                  {canDebug(studio, active)
                    ? "Tap the bug in the room for up to +2% quality!"
                    : active.catches?.length
                      ? active.catches.length +
                        " bugs caught · " +
                        Math.round(forecast.projectedQualityBps / 100) +
                        "% quality"
                      : active.need}
                </p>
                <strong>
                  {forecast.projectedFinishDay - studio.day} days left to build ·
                  {active.original
                    ? "Your own release"
                    : formatCash(forecast.projectedSettlementCents) +
                      " on delivery"}
                </strong>
                {#if decision && decision.chosen === null}
                  <section
                    class="receipt midbuild"
                    data-testid="midbuild-decision"
                    aria-label="Mid-build decision"
                  >
                    <strong>Mid-build call · {active.title}</strong>
                    <p>Pick one before the build finishes:</p>
                    {#each decision.options as option (option.id)}
                      <button
                        class="chip midbuild-option"
                        disabled={busy}
                        onclick={() =>
                          runAction({
                            type: "decide_midbuild",
                            projectId: active.id,
                            option: option.id,
                          })}
                      >
                        <strong>{option.label}</strong>
                        <span>
                          Fee {option.feeDeltaCents > 0
                            ? "+" + formatCash(option.feeDeltaCents)
                            : "same"} ({formatCash(option.feeCents)})
                        </span>
                        <span>{option.detail}</span>
                      </button>
                    {/each}
                    <p class="small" data-testid="midbuild-ignore">
                      {decision.undecided.detail}
                    </p>
                  </section>
                {:else if decision?.chosenLabel}
                  <p class="small" data-testid="midbuild-chosen">
                    Mid-build call · {decision.chosenLabel}
                  </p>
                {/if}
                {#if change}
                  <div class="receipt">
                    <strong>Client request · +{formatCash(change.fee)}</strong>
                    <p>{change.feature.requirement}</p>
                    <p>
                      With this change you’ll finish on day {studio.day +
                        Math.ceil(
                          (active.remainingWorkPoints +
                            change.feature.workPoints) /
                            forecast.workPointsPerDay,
                        )}.
                    </p>
                  </div>
                  <button
                    disabled={busy}
                    onclick={async () => {
                      if (
                        (await runAction({
                          type: "accept_change",
                          projectId: active.id,
                        })) &&
                        studio?.paused
                      )
                        await runAction({ type: "set_paused", paused: false });
                    }}
                  >
                    Accept extra work
                  </button>
                {/if}
                <button
                  class="go"
                  disabled={busy}
                  onclick={() => runAction(timeControls.pauseAction)}
                >
                  {studio.paused
                    ? change
                      ? "Keep original plan"
                      : "Resume building"
                    : "Pause building"}
                </button>
              {:else if !active.artifactId}
                {#if active.original}
                  {@const prediction = launchForecast(
                    studio.seed,
                    studio.week,
                    active.original.genre,
                    direction,
                    active.qualityBps,
                    active.original.returning,
                  )}
                  <div class="crowd-call" aria-live="polite">
                    <strong>★ {prediction.event.name}</strong>
                    <span>{prediction.event.tip}</span>
                    {#key direction}
                      <b>
                        {direction === "A"
                          ? "Pick up & play · Bigger debut"
                          : "Hard mode · More loyal fans"}
                      </b>
                      <span>Opening forecast · {prediction.copies} copies</span>
                    {/key}
                  </div>
                {:else}<p>Switch between A and B to see what changes.</p>{/if}
                {#if !popup && !viewing && !cityOpen && previewDoc}
                  <div class="sample">
                    <iframe
                      sandbox={PREVIEW_SANDBOX}
                      srcdoc={previewDoc}
                      tabindex="-1"
                      title="Design thumbnail"
                      referrerpolicy="no-referrer"
                    ></iframe>
                    <button
                      aria-label="Open interactive design"
                      onclick={() => {
                        viewing = true;
                        viewer?.showModal();
                      }}
                    >
                      <span>Play {direction} ↗</span>
                    </button>
                  </div>
                {/if}
                {@render choices()}
                <button
                  class="go"
                  disabled={busy || !!request}
                  onclick={createStarterAndReview}
                >
                  Check design {direction} →
                </button>
              {:else}
                <p>
                  {active.review?.checks.filter((c) => c.result === "pass")
                    .length} of {active.review?.checks.length} checks passed · {Math.round(
                    active.qualityBps / 100,
                  )}% quality
                </p>
                {#if active.original?.direction}
                  {@const opening = launchForecast(
                    studio.seed,
                    studio.week,
                    active.original.genre,
                    active.original.direction,
                    active.qualityBps,
                    active.original.returning,
                  )}
                  {@const next = launchForecast(
                    studio.seed,
                    studio.week + 1,
                    active.original.genre,
                    active.original.direction,
                    active.qualityBps,
                    active.original.returning,
                  )}
                  {@const leader = opening.event.chart[0]}
                  <div class="crowd-call">
                    <strong>★ {opening.event.name} · Week {studio.week}</strong>
                    <span>
                      {leader.studio} leads the rivals with {leader.copies} copies.
                      Beat them on opening day for 25 fans.
                    </span>
                    <b>
                      Today · {opening.copies} copies · {formatCash(
                        opening.gross,
                      )}
                    </b>
                    <span>
                      Next week · {next.event.name} · {next.copies} copies
                    </span>
                    <button
                      class="chip"
                      disabled={busy}
                      onclick={() => runAction({ type: "advance_day" })}
                    >
                      Wait one day{studio.day % 7 === 0
                        ? " · " + formatCash(expenses) + " costs"
                        : ""}
                    </button>
                  </div>
                {:else}
                  <div class="passed">
                    {#each active.review?.checks ?? [] as check (check.id)}<span>
                        {check.result === "pass" ? "✓" : "×"}
                        {check.label}
                      </span>{/each}
                  </div>
                {/if}
                <button
                  class="ghost"
                  onclick={() => {
                    viewing = true;
                    viewer?.showModal();
                  }}
                >
                  Play finished product
                </button>
                <button
                  class="go"
                  disabled={busy ||
                    (!quickWork.approveAction && !quickWork.deliverAction)}
                  onclick={shipChecked}
                >
                  {active.original
                    ? "Launch " + active.title
                    : "Ship " +
                      active.title +
                      " · Collect " +
                      quickWork.balanceLabel}
                </button>
              {/if}
            {/if}
          </section>
          <dialog
            bind:this={labDialog}
            class="lab"
            aria-label="Studio research"
            onclose={() => (labOpen = false)}
          >
            <header class="popup-head">
              <h2>Studio research</h2>
              <button onclick={() => labDialog?.close()}>Close</button>
            </header>
            <div class="lab-balance" role="status">
              {#key lab.available}<b>✦ {lab.available} RP</b>{/key} · {lab.earned}
              earned
            </div>
            <p>
              Each shipment earns one research point. Hit 95% quality to earn
              two. Each upgrade is permanent.
            </p>
            {#each lab.tracks as track (track.id)}
              <div class="tech" class:reached={track.level > 0}>
                <div class="tech-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" shape-rendering="crispEdges">
                    {#if track.id === "tools"}
                      <path
                        fill="#413463"
                        d="M1 3h22v15H14v2h5v2H5v-2h5v-2H1z"
                      />
                      <path fill="#85ebc1" d="M3 5h18v11H3z" />
                      <path fill="#282143" d="M12 6h5l-5 4h4l-7 5 2-4H7z" />
                    {:else if track.id === "craft"}
                      <path fill="#b9564c" d="M2 17h3v-6h7v7H9v3H2z" />
                      <path
                        fill="#452954"
                        d="M7 10h3V7h3V4h3V1h5v5h-3v3h-3v3h-3v3H9z"
                      />
                      <path
                        fill="#ffdd6a"
                        d="M9 8h3v2h2v3h-3v-2H9zM2 2h2v6H2zM0 4h6v2H0z"
                      />
                    {:else}
                      <path
                        fill="#452954"
                        d="M1 8h9V6h4V4h5v15h-5v-2h-4v-2H9v7H5v-7H1z"
                      />
                      <path
                        fill="#ffca55"
                        d="M4 10h8V8h4v7h-4v-2H4zM21 8h2v7h-2z"
                      />
                    {/if}
                  </svg>
                </div>
                <div>
                  <strong>{track.name} · Lv {track.level}</strong>
                  <div class="tiers" aria-hidden="true">
                    {#each tierCosts as cost, i (cost)}<i
                        class:lit={track.level > i}
                      ></i>{/each}
                  </div>
                  <span>{track.benefit} per level</span>
                </div>
                <button
                  aria-label={track.name +
                    " " +
                    (track.cost
                      ? "upgrade for " + track.cost + " RP"
                      : "maxed out")}
                  disabled={busy || !track.cost || lab.available < track.cost}
                  onclick={() =>
                    runAction({
                      type: "research",
                      discipline: track.id,
                      level: track.level + 1,
                    })}
                >
                  {track.cost ? "↑ " + track.cost + " RP" : "MAX"}
                </button>
              </div>
            {/each}
            {#if error}<p role="alert">{error}</p>{/if}
          </dialog>
          <dialog
            class="journal"
            aria-label="Studio journal"
            bind:this={journal}
            onclose={() => (journalOpen = false)}
          >
            <header class="popup-head">
              <h2>Studio journal</h2>
              <button onclick={() => journal?.close()}>Back to room</button>
            </header>
            {#if lab.earned}<button onclick={showLab}>
                ✦ Research · {lab.available} RP available
              </button>{/if}
            {#if run.complete}<button onclick={openArcade}>
                ★ Juniper Arcade · Fund or play a game
              </button>{/if}
            {#if feedback && showFeedback && journalOpen && !project?.original}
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
                      <li
                        style:animation-delay={coin.index * 90 + "ms"}
                        aria-label={coin.ariaLabel}
                      >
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
                {#if staffReception && staffReception.projectId === feedback.projectId}
                  <div
                    class="ship-reception"
                    data-testid="reception"
                    data-outcome={staffReception.outcome}
                  >
                    <p class="small">
                      Reception · {staffReception.outcome} · ★ {staffReception.fanGain}
                      fans · reputation {staffReception.reputationGain >= 0
                        ? "+"
                        : ""}{staffReception.reputationGain}
                    </p>
                    <p>
                      <strong>{staffReception.clientName}</strong>:
                      {staffReception.clientReply}
                    </p>
                    {#if staffReception.critics.length}
                      <ul class="ship-critics" aria-label="Release critics">
                        {#each staffReception.critics as critic (critic.critic)}
                          <li data-tone={critic.tone}>
                            <strong>{critic.critic}</strong>
                            <span>{critic.line}</span>
                          </li>
                        {/each}
                      </ul>
                    {/if}
                    <ul
                      class="staff-reactions"
                      aria-label="Staff reactions"
                      data-testid="staff-reactions"
                    >
                      {#each staffReception.staffReactions as reaction (reaction.id)}
                        <li data-tone={reaction.tone}>
                          <strong>{reaction.name} · {reaction.role}</strong>
                          <span>{reaction.line}</span>
                        </li>
                      {/each}
                    </ul>
                    {#if receptionStats}
                      <p class="small">
                        Next offers: {receptionStats.demandBoost >= 0
                          ? "+"
                          : ""}{receptionStats.demandBoost}% demand · {receptionFeeLabel}
                        ({receptionStats.label})
                      </p>
                    {/if}
                  </div>
                {/if}
              </div>
            {/if}
            {#if branches.length}
              <section class="card growth" aria-label="Branch jobs">
                <strong>Branch jobs</strong>
                {#each branches as job (job.id)}
                  {@const person = staff.roster.find(
                    (h) => h.id === job.specialist,
                  )}
                  {@const office = properties(studio).find(
                    (p) => p.id === officeId(job.briefId),
                  )}
                  {@const decision = midbuildDecision(studio, job.id)}
                  <div class="growth">
                    <b>{office?.name} · {person?.name}</b>
                    <span>
                      {job.title} · {job.status === "review"
                        ? "Ready"
                        : job.work.spent + " / " + job.workPoints + " pts"}
                    </span>
                    <progress
                      aria-label={job.title}
                      value={job.work.spent}
                      max={job.workPoints}
                    ></progress>
                    {#if job.status === "developing" && decision && decision.chosen === null}
                      <div
                        class="midbuild"
                        data-testid="branch-midbuild"
                        aria-label="Mid-build decision"
                      >
                        <strong>Mid-build call · {job.title}</strong>
                        {#each decision.options as option (option.id)}
                          <button
                            class="chip midbuild-option"
                            disabled={busy}
                            onclick={() =>
                              runAction({
                                type: "decide_midbuild",
                                projectId: job.id,
                                option: option.id,
                              })}
                          >
                            <strong>{option.label}</strong>
                            <span>
                              Fee {option.feeDeltaCents > 0
                                ? "+" + formatCash(option.feeDeltaCents)
                                : "same"} ({formatCash(option.feeCents)})
                            </span>
                            <span>{option.detail}</span>
                          </button>
                        {/each}
                        <p class="small">{decision.undecided.detail}</p>
                      </div>
                    {:else if decision?.chosenLabel}
                      <p class="small" data-testid="branch-midbuild-chosen">
                        Mid-build call · {decision.chosenLabel}
                      </p>
                    {/if}
                    {#if job.status === "review"}<button
                        disabled={busy || !!active}
                        onclick={() => takeReview(job.id)}
                      >
                        {active
                          ? "Finish studio job first"
                          : "Review " + job.title}
                      </button>{/if}
                  </div>
                {/each}
                {#if !active && branchBuilding && !branchReady}<button
                    disabled={busy}
                    onclick={async () => {
                      if (studio?.paused)
                        await runAction({ type: "set_paused", paused: false });
                      journal?.close();
                    }}
                  >
                    Run branch jobs
                  </button>{/if}
              </section>
            {/if}
            {#if run.complete}
              <section class="card growth" aria-label="Season">
                <small>
                  {seasonInfo.rankName} · Season {seasonInfo.number} · {seasonInfo
                    .jobs.length}/3 shipped
                </small>
                <h2>
                  {seasonInfo.objective.title} · +{formatCash(seasonInfo.bonus)}
                </h2>
                <p>
                  {seasonInfo.objective.detail}
                  {seasonInfo.progress}/{seasonInfo.objective.goal}
                </p>
                <progress
                  max={seasonInfo.objective.goal}
                  value={seasonInfo.progress}
                  aria-label="Season goal"
                ></progress>
                <button
                  onclick={(e) => openPopup({ id: "offers" }, e.currentTarget)}
                >
                  Browse {offers.length} contracts
                </button>
              </section>
            {/if}
            <Campaign
              bind:this={results}
              {run}
              {busy}
              onresume={() => journal?.close()}
              onrestart={startNewGame}
              ondownload={(id) => exportZip(id)}
              onbrief={(id) =>
                openPopup({ id: "brief", briefId: id }, document.activeElement)}
            />
            <details class="card growth">
              <summary>
                Team · {1 + staff.roster.filter((h) => h.level).length} staff · {formatCash(
                  staff.payroll,
                )}/wk
              </summary>
              <p class="small">
                Hire between jobs. Each level adds a permanent weekly wage.
              </p>
              {#each staff.roster as h (h.id)}
                <div class="growth">
                  <strong>
                    {h.name} · {h.role}
                    {h.level ? "Lv " + h.level : ""}
                  </strong>
                  <span>{h.benefit} · +{formatCash(h.wage)}/wk</span>
                  <button
                    disabled={busy ||
                      !!h.assignment ||
                      !h.available ||
                      cash < h.price ||
                      !!activeProject(studio)}
                    onclick={() =>
                      runAction({
                        type: "recruit",
                        specialist: h.id,
                        level: h.level + 1,
                      })}
                  >
                    {h.assignment
                      ? "At " + h.assignment.title
                      : h.level >= h.max
                        ? "Max level"
                        : !h.available
                          ? "Unlock at " + h.nextAt + " shipments"
                          : (h.level ? "Promote" : "Hire") +
                            " · " +
                            formatCash(h.price)}
                  </button>
                </div>
              {/each}
            </details>
            <button
              class="ghost"
              onclick={() => {
                journal?.close();
                void openArchive();
              }}
            >
              Portfolio · All saved designs
            </button>
            <button class="ghost" onclick={startNewGame}>New save</button>
          </dialog>
          <dialog bind:this={archive} class="archive" aria-label="Portfolio">
            <header class="popup-head">
              <h2>Portfolio</h2>
              <button class="chip" onclick={() => archive?.close()}>
                Close
              </button>
            </header>
            <p class="muted small">
              Download either design from any run. Only the reviewed version can
              ship.
            </p>
            {#each entries as entry (entry.id)}
              <button
                class="archive-item ghost"
                onclick={() => exportZip(entry.id)}
              >
                <strong>
                  {entry.title} · {entry.chosen ? "Selected" : "Alternative"} · {entry.source}
                </strong>
                <span>{entry.id} · ZIP ↓</span>
              </button>
            {:else}
              <p>Your first pair of designs will appear here after review.</p>
            {/each}
          </dialog>
        </div>
      </div>
    {/if}
  </div>

  {#snippet choices()}
    {#if project}
      <div class="directions" role="group" aria-label="Product direction">
        {#each ["A", "B"] as choice, i (choice)}
          <button
            class="chip"
            aria-pressed={direction === choice}
            disabled={busy || !!request}
            onclick={() => (direction = i === 0 ? "A" : "B")}
          >
            {choice} · {(project.briefId.startsWith("city.puzzle-") ||
            project.original?.genre === "puzzle"
              ? ["Number steps", "Quadratic steps"]
              : directions[project.kind])[i]}
          </button>
        {/each}
        {#if !viewing}
          <button
            class="chip"
            onclick={() => {
              viewing = true;
              viewer?.showModal();
            }}
          >
            Try on monitor
          </button>
        {/if}
      </div>
      {#if !viewing && (session || design)}
        <details class="ai" open={provider === "Manifest" && !project.original}>
          <summary>
            {design
              ? "Design " + design.direction + " ready · Request changes"
              : "Ask the team for a design"} · {provider}
          </summary>
          {#if session}
            <div class="edit-desk">
              {#if design && design.direction !== direction}
                <p>
                  Editing {direction} replaces the draft for {design.direction}.
                  Switch back to keep working on it.
                </p>
              {/if}
              <label>
                Design notes {editing ? "" : "(optional)"}
                <input
                  bind:value={editText}
                  maxlength="240"
                  disabled={busy || !!request}
                  placeholder={project.kind === "game"
                    ? "Ocean colors and a progress bar"
                    : project.kind === "site"
                      ? "Warmer colors and a budget filter"
                      : "Hide completed tasks"}
                />
              </label>
              <div class="edit-tickets" class:day-cost={timeCost}>
                {#each Array(includedRevisions) as _, i (i)}<i
                    class:spent={i < revisionCount}
                    aria-hidden="true"
                  >
                    ★
                  </i>{/each}
                {#if timeCost}
                  +1 workday if changed{!project.original &&
                  studio &&
                  studio.day >= project.deadlineDay
                    ? " · late fee risk"
                    : ""}
                {:else}
                  {includedRevisions - revisionCount}
                  {revisionCount === 1 ? "revision" : "revisions"} left before edits
                  cost a day
                {/if}
              </div>
              <p class="small">
                Sends your notes, public brief and current {direction} design to {provider}.
                Edit the tagline, palette or feature ({enhancements[
                  project.kind
                ].join(" or ")}). Provider charges may apply.
              </p>
              <div class="edit-actions">
                {#if request}
                  <button disabled={busy} onclick={() => request?.abort()}>
                    Cancel request
                  </button>
                {:else}
                  <button
                    disabled={busy || (editing && !editText.trim())}
                    onclick={generateDesign}
                  >
                    {editing
                      ? "Approve one paid " +
                        provider +
                        " edit" +
                        (timeCost ? " · 1 day" : "")
                      : "Approve one paid " + provider + " call"}
                  </button>
                {/if}
                {#if design}<button
                    class="chip"
                    disabled={busy || !!request}
                    onclick={discardDraft}
                  >
                    Discard AI design
                  </button>{/if}
              </div>
            </div>
          {/if}
          <p role="status">{designStatus}</p>
        </details>
      {/if}
    {/if}
  {/snippet}

  {#snippet workMeter()}
    {#if project}
      {@const percent = Math.floor(
        (project.work.spent * 100) / project.workPoints,
      )}
      <div class="meter" data-testid="work-meter">
        <div class="meter-label">
          <strong>
            {project.status === "developing"
              ? project.title
              : stageModel.pinboard.statusLabel}
          </strong><span>
            {project.work.spent} / {project.workPoints} pts · {percent}%
          </span>
        </div>
        <div
          class="track"
          role="progressbar"
          aria-label="Development progress"
          aria-valuenow={percent}
        >
          <div class="fill" style:transform={`scaleX(${percent / 100})`}></div>
        </div>
      </div>
    {/if}
  {/snippet}

  {#snippet eventCue()}
    <div class="cue-space" role="status" aria-live="polite">
      {#if !moment && popup && activeDeveloping && project && studio}
        <span class="muted small">
          Day {studio.day} · {project.original
            ? "Self-funded"
            : "Due day " + project.deadlineDay} · {sceneAllocation?.workPointsPerDay}
          pts/day
        </span>
      {/if}
      {#if moment?.label}
        {#key revision}
          <div
            class="cue"
            data-testid="action-feedback"
            class:gain={moment.cash > 0}
            class:loss={moment.cash < 0}
          >
            {moment.label}
            {#if moment.cash > 0}
              {#each [0, 1, 2, 3, 4] as i (i)}
                <i
                  aria-hidden="true"
                  style:--x={`${(i - 2) * 32}px`}
                  style:--delay={`${i * 55}ms`}
                >
                  $
                </i>
              {/each}
            {/if}
          </div>
        {/key}
      {/if}
    </div>
  {/snippet}

  {#snippet productFrame()}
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
  {/snippet}
  {#if popup && studio}
    <div class="popup-layer" inert={wailerOpen}>
      <button
        class="popup-backdrop"
        type="button"
        aria-label="Close popup"
        tabindex="-1"
        onclick={closePopup}
      ></button>
      <div
        class="stage-popup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stage-popup-title"
        data-testid="stage-popup"
        bind:this={popupEl}
        tabindex="-1"
        onkeydown={handlePopupKeydown}
      >
        {#if popup.id === "work" || popup.id === "allocation"}
          <div class="popup-live">
            {#if popup.id === "work"}{@render workMeter()}{/if}
            {@render eventCue()}
            {#if error}<p class="error" role="alert">{error}</p>{/if}
          </div>
        {/if}
        {#if popup.id === "offers"}
          <header class="popup-head">
            <div>
              <small>Studio phone · {stageModel.phone.sublabel}</small>
              <h2 id="stage-popup-title">
                {run.complete ? "Contract market" : "First commissions"}
              </h2>
            </div>
            <button class="ghost" type="button" onclick={closePopup}>
              Close
            </button>
          </header>
          <p class="muted small">
            {run.complete
              ? "Demand changes weekly. Sign to lock a fee, then check the pinboard for paid extras."
              : "Ship all four starter products to unlock city businesses and seasonal bonuses."}
          </p>
          <div class="popup-offers">
            {#each offerCards as card (card.briefId)}
              <article class="popup-offer" data-brief={card.briefId}>
                <div class="offer-head">
                  <div>
                    <small>{card.kindLabel} · {card.deadlineLabel}</small>
                    <h3>{card.title}</h3>
                    {#if run.jobs.some((job) => job.id === card.briefId && job.version)}<small>
                        ✓ Shipped · Replay
                      </small>{/if}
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
            You can change pace during development. Faster builds trade quality
            for an earlier release.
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
                {#if option.arcadeDemand === undefined}<span>
                    {option.description}
                  </span>{/if}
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
            {#if current.status === "developing"}
              {@const change = changeRequest(current)}
              {@const decision = midbuildDecision(studio, current.id)}
              {#if decision && decision.chosen === null}
                <section
                  class="card growth midbuild"
                  data-testid="midbuild-decision-popup"
                  aria-label="Mid-build decision"
                >
                  <strong>Mid-build call · {current.title}</strong>
                  <p>Pick one before the build finishes:</p>
                  {#each decision.options as option (option.id)}
                    <button
                      class="chip midbuild-option"
                      disabled={busy}
                      onclick={() =>
                        runAction({
                          type: "decide_midbuild",
                          projectId: current.id,
                          option: option.id,
                        })}
                    >
                      <strong>{option.label}</strong>
                      <span>
                        Fee {option.feeDeltaCents > 0
                          ? "+" + formatCash(option.feeDeltaCents)
                          : "same"} ({formatCash(option.feeCents)})
                      </span>
                      <span>{option.detail}</span>
                    </button>
                  {/each}
                  <p class="small">{decision.undecided.detail}</p>
                </section>
              {:else if decision?.chosenLabel}
                <p class="small" data-testid="midbuild-chosen-popup">
                  Mid-build call · {decision.chosenLabel}
                </p>
              {/if}
              {#if change}
                <section class="card growth">
                  <strong>Client request · {change.feature.title}</strong>
                  <p>{change.feature.requirement}</p>
                  <span>
                    +{change.feature.workPoints} pts · Finish day {studio.day +
                      Math.ceil(
                        (current.remainingWorkPoints +
                          change.feature.workPoints) /
                          (sceneAllocation?.workPointsPerDay ?? 10),
                      )} · Due {current.deadlineDay}
                  </span>
                  <button
                    disabled={busy}
                    onclick={() =>
                      runAction({
                        type: "accept_change",
                        projectId: current.id,
                      })}
                  >
                    Add to scope · +{formatCash(change.fee)}
                  </button>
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
            {/if}
            <section class="card project-card" data-testid="project">
              <div class="section-head">
                <div>
                  <small>{workPopup.statusLabel} · {current.kind}</small>
                  <h3>{current.title}</h3>
                </div>
                <strong class="fee">
                  {current.original
                    ? "Self-funded"
                    : formatCash(current.feeCents)}
                </strong>
              </div>
              <p>{current.clientName}. {current.clientPriority}</p>
              <details class="scope" open={current.status === "developing"}>
                <summary>
                  {current.original
                    ? "Release plan"
                    : "Brief & scope · Due day " + current.deadlineDay}
                </summary>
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
                  {#if current.original}
                    <div>
                      <dt>Funded</dt>
                      <dd>
                        {formatCash(genres[current.original.genre].budget)}
                      </dd>
                    </div>
                  {:else}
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
                  {/if}
                </dl>
                {#if workPopup.allocationSummaryLabel}
                  <p class="muted small">
                    Pace: {workPopup.allocationSummaryLabel}
                  </p>
                {/if}
                <ul class="features">
                  {#each current.requiredFeatures as feature (feature.testId)}
                    <li>
                      <span>{feature.title}</span><small>
                        {feature.workPoints} pts · test {feature.testId}
                      </small>
                    </li>
                  {/each}
                  {#each current.optionalFeatures as feature (feature.testId)}
                    <li>
                      <span>{feature.title} (optional)</span><small>
                        {feature.workPoints} pts · test {feature.testId}
                      </small>
                    </li>
                  {/each}
                </ul>
              </details>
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
                      {current.original
                        ? "Confirm cancellation · lose budget"
                        : "Confirm cancel · refund " +
                          formatCash(current.depositCents)}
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
                      {current.original ? "Cancel game" : "Cancel contract"}
                    </button>
                  {/if}
                </div>
                <p class="muted small">
                  {current.original
                    ? "Cancelling forfeits your budget."
                    : "Cancelling refunds the deposit."} Resume to work automatically,
                  or step through one day at a time.
                </p>
              {:else if current.status === "review"}
                {#if !current.artifactId}
                  <h3>Pick a direction</h3>
                  <p class="muted small">
                    Try both versions. Review locks your pick and saves the
                    other on the monitor.
                  </p>
                  {@render choices()}
                  <div class="actions">
                    <button
                      type="button"
                      disabled={busy || !!request}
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
                        {#each current.review.checks as check, i (check.id)}
                          <li data-result={check.result}>
                            <strong>{check.label}</strong>
                            <span
                              class="badge"
                              style:animation-delay={i * 120 + "ms"}
                              data-result={check.result}
                            >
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
                    {current.original
                      ? "Launch this version in Juniper Arcade."
                      : "Deliver this version to receive " +
                        workPopup.balanceLabel +
                        "."}
                  </p>
                  <div class="actions">
                    <button
                      type="button"
                      disabled={busy || !workPopup.deliverAction}
                      onclick={deliverProject}
                    >
                      {#if current.original}Launch in arcade{:else}Deliver &amp;
                        settle {workPopup.balanceLabel}{/if}
                    </button>
                  </div>
                </div>
              {:else if current.status === "delivered"}
                <div class="review-block">
                  <h3>
                    {current.original
                      ? "Live at Juniper Arcade"
                      : "Delivered & settled"}
                  </h3>
                  <button onclick={() => switchPopup({ id: "offers" })}>
                    Choose next commission
                  </button>
                  {#if feedback?.delivery && !current.original}
                    <div class="receipt">
                      <strong>{feedback.score?.label}</strong>
                      <p>{feedback.delivery.clientBubble.text}</p>
                      {#if staffReception && staffReception.projectId === current.id}
                        <p class="small" data-testid="delivery-reception">
                          ★ {staffReception.fanGain} fans · reputation {staffReception.reputationGain >=
                          0
                            ? "+"
                            : ""}{staffReception.reputationGain}
                          {#if staffReception.staffReactions[0]}
                            · {staffReception.staffReactions[0].name}:
                            {staffReception.staffReactions[0].line}
                          {/if}
                        </p>
                      {/if}
                    </div>
                  {/if}
                  <p class="muted small">{workPopup.deliveredSettledLabel}</p>
                </div>
              {:else if current.status === "cancelled"}
                <p class="muted small">
                  {current.original
                    ? "Game cancelled. The production budget was spent."
                    : "Contract cancelled. The deposit was refunded in the ledger. The portfolio copy is unchanged."}
                </p>
              {/if}
            </section>

            {#if currentVersion}
              <section class="card preview-card" data-testid="preview">
                <div class="section-head">
                  <div>
                    <small>
                      {currentVersion.provenance.source === "ai-assisted"
                        ? "AI-assisted"
                        : "Starter"} · Design {currentVersion.id.endsWith("-2")
                        ? "B"
                        : "A"}
                    </small>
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
                  {@render productFrame()}
                </div>
                <p class="muted small">
                  Preview runs in a sandboxed frame without same-origin access,
                  top navigation, popups or network connections.
                </p>
              </section>
            {/if}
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
      </div>
    </div>
  {/if}

  <Wailer
    open={wailerOpen}
    posts={dialogueSnapshot.posts}
    currentDay={studio?.day ?? 1}
    fans={receptionStats?.fans ?? 0}
    onclose={closeWailer}
  />

  {#if drawerOpen && studio}
    <div inert={wailerOpen}>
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
        onexport={()=>exportZip()}
        onsettings={updateSettings}
        exportLabel={project?.status === "delivered" ? "Download ZIP again" : "Export ZIP"}
        onpanelchange={handleDrawerPanelChange}
        data={{
          db,
          profile: activeProfile,
          profiles,
          saves,
          lastSavedAt,
          busy,
          error,
          notice,
          onerror: (message: string) => {
            error = message;
          },
          onnotice: (message: string) => {
            notice = message;
          },
          onswitchprofile: handleSwitchProfile,
          onswitchsave: handleSwitchSave,
          onnewsave: startNewGame,
          onchanged: refreshDataLists,
          onreload: handleReloadWorkspace,
          onsyncprofile: handleSyncLocalProfile,
          onlocalmutated: markCloudDirtyForActive,
          user,
          transport,
          syncStatus,
          syncConflictName,
          pendingSignup,
          onsignup: handleSignUp,
          onsignin: handleSignIn,
          onsignout: handleSignOut,
          ondeleteaccount: handleDeleteAccount,
          onuploadactive: handleUploadActive,
          onstartfresh: handleStartFresh,
          onsyncnow: handleSyncNow,
        }}
      />
    </div>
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
  h2,
  h3,
  p {
    margin: 0;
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
  .layout.concealed {
    display: none;
  }
  .growth {
    display: grid;
    gap: 8px;
    font-size: 14px;
  }
  .growth summary {
    cursor: pointer;
    font-weight: 700;
  }
  .growth > div,
  .growth > summary + p {
    margin-top: 12px;
  }
  .growth progress {
    width: 100%;
    accent-color: var(--accent);
  }
  .midbuild {
    display: grid;
    gap: 8px;
  }
  .midbuild-option {
    display: grid;
    gap: 2px;
    justify-items: start;
    text-align: left;
    white-space: normal;
    width: 100%;
    padding: 8px 10px;
  }
  .midbuild-option span {
    font-size: 11px;
    opacity: 0.85;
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
    grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr);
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
    margin-top: 8px;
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
  .ship-reception {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding-top: 6px;
    border-top: 1px solid var(--line);
  }
  .ship-reception p {
    margin: 0;
  }
  .staff-reactions {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .staff-reactions li {
    display: block;
  }
  .staff-reactions strong {
    font-size: 11px;
    margin-right: 4px;
  }
  .staff-reactions li[data-tone="critique"] strong {
    color: #c74a4a;
  }
  .room-reaction {
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 10px;
    display: flex;
    gap: 6px;
    align-items: baseline;
    flex-wrap: wrap;
    padding: 5px 9px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--panel) 92%, transparent);
    border: 1px solid var(--line);
    color: var(--panel-fg);
    font-size: 11px;
    line-height: 1.3;
    pointer-events: none;
    box-shadow: 0 6px 14px #0002;
  }
  .room-reaction strong {
    font-size: 11px;
  }
  @keyframes ship-in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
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
  .workstation {
    position: relative;
  }
  .studio-bubbles {
    position: absolute;
    inset: 0;
    z-index: 3;
    pointer-events: none;
  }
  .speech-bubble {
    position: absolute;
    left: 26%;
    top: 28%;
    max-width: min(210px, 46%);
    padding: 7px 10px;
    display: grid;
    gap: 2px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: color-mix(in srgb, var(--panel) 96%, transparent);
    color: var(--panel-fg);
    font: var(--font-body);
    font-size: 12px;
    line-height: 1.3;
    overflow-wrap: anywhere;
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.18);
    animation: bubble-in 0.18s ease-out;
  }
  .speech-bubble strong {
    font-size: 11px;
    letter-spacing: 0.2px;
  }
  .speech-bubble.side-note {
    left: auto;
    right: 10px;
    top: 10px;
    max-width: min(200px, 44%);
    border-left: 3px solid var(--accent);
  }
  .speech-bubble .local-tag {
    justify-self: start;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--muted);
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 0 5px;
    opacity: 0.85;
  }
  @keyframes bubble-in {
    from {
      opacity: 0;
      transform: translateY(4px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  main[data-reduced-motion="true"] .speech-bubble {
    animation: none;
  }
  .monitor {
    position: absolute;
    left: var(--screen-x);
    top: var(--screen-y);
    transform: translate(-50%, -50%);
    width: 48px;
    height: 44px;
    padding: 0;
    background: transparent;
    border: 0;
    cursor: pointer;
  }
  .workstation:has(:global([data-renderer="text"])) .monitor {
    position: static;
    transform: none;
    width: auto;
  }
  .workstation:has(:global([data-renderer="text"])) .monitor span {
    position: static;
    display: block;
    transform: none;
  }
  .workstation:has(:global([data-renderer="room"])) .monitor {
    left: calc(88% - 142px);
    top: calc(100% - 124px);
    width: 108px;
    height: 80px;
  }
  .monitor span {
    position: absolute;
    top: 100%;
    left: 50%;
    transform: translateX(-50%);
    background: var(--accent);
    color: var(--on-accent);
    border-radius: var(--radius-control);
    padding: 4px 8px;
    font-size: 12px;
  }
  .archive {
    background: var(--panel);
    color: var(--panel-fg);
    border: 1px solid var(--line);
    border-radius: var(--radius-panel);
    max-width: min(94vw, 510px);
    max-height: 84dvh;
  }
  .archive::backdrop {
    background: #111a21b8;
  }
  .archive-item {
    display: grid;
    gap: 6px;
    width: 100%;
    margin-top: 10px;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .archive-item span {
    font-size: 12px;
  }
  .directions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    margin-block: 6px;
  }
  .lab {
    color: var(--ink);
    background: var(--panel);
    margin: auto;
    border: 4px solid var(--ink);
    box-shadow: 0 7px var(--ink);
    border-radius: 20px;
    width: min(94vw, 510px);
    max-height: 92dvh;
    padding: 18px;
  }
  .lab::backdrop {
    background: #151033b0;
    backdrop-filter: blur(4px);
  }
  .lab h2 {
    margin: 0;
    font-size: 23px;
  }
  .lab p {
    margin: 10px 0;
    font-size: 14px;
    line-height: 1.35;
  }
  .lab-balance {
    margin-top: 12px;
    background: #372e58;
    border-radius: 12px;
    padding: 10px 13px;
    color: #fff3dc;
  }
  .lab-balance b {
    display: inline-block;
    font-size: 21px;
    color: #ffdb70;
    animation: pop-in 0.32s ease-out;
  }
  .tech {
    display: grid;
    grid-template-columns: 48px 1fr auto;
    gap: 12px;
    align-items: center;
    padding: 13px 0;
    border-top: 2px solid #49446939;
  }
  .tech span {
    font-size: 13px;
    display: block;
  }
  .tech .tech-icon {
    border-radius: 10px;
    background: #fed982;
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    border: 2px solid #372e58;
    box-shadow: 0 3px #372e58;
  }
  .tech:nth-of-type(3) .tech-icon {
    background: #f59eb0;
  }
  .tech:nth-of-type(4) .tech-icon {
    background: #90e7ca;
  }
  .tech-icon svg {
    width: 74%;
  }
  .tech button,
  .playing .research-key {
    background: #ffdd73;
    color: #2c2345;
    font-weight: 900;
    border: 2px solid #2c2345;
    box-shadow: 0 3px #2c2345;
    font-size: 13px;
    padding: 9px;
  }
  .tech button:disabled {
    opacity: 0.65;
    background: #eae0cc;
  }
  .tech.reached strong {
    color: var(--accent);
  }
  .tiers {
    display: flex;
    gap: 4px;
    margin: 5px 0;
  }
  .tiers i {
    width: 20%;
    height: 7px;
    border-radius: 2px;
    background: #aca6af;
  }
  .tiers .lit {
    background: #16a47c;
    animation: pop-in 0.25s ease-out;
  }
  .playing .research-key {
    padding: 4px 8px;
    font-size: 12px;
    margin-left: 6px;
    min-height: 29px;
  }
  @media (max-width: 500px) {
    .tech {
      grid-template-columns: 38px 1fr auto;
      gap: 8px;
    }
    .tech strong {
      font-size: 14px;
    }
    .lab {
      padding: 12px;
    }
    .playing .research-key {
      margin: 4px 0;
    }
  }
  .crowd-call {
    display: grid;
    gap: 4px;
    border-radius: 12px;
    background: #302749;
    color: #fff8dd;
    font-size: 13px;
    line-height: 1.3;
    padding: 10px 12px;
  }
  .crowd-call strong {
    color: #ffda7c;
  }
  .crowd-call b {
    color: #93f2d0;
    animation: pop-in 0.22s ease-out;
  }
  .crowd-call .chip {
    justify-self: start;
    background: #fff4db;
    color: #302749;
  }
  .edit-desk {
    display: grid;
    gap: 6px;
    margin-top: 6px;
  }
  .edit-desk label {
    font-weight: 800;
  }
  .edit-desk input {
    margin-top: 4px;
    width: 100%;
    min-height: 40px;
    padding: 7px 10px;
    background: white;
    border-radius: 8px;
    border: 2px solid var(--ink);
    color: #292343;
    font: inherit;
    font-size: 16px;
  }
  .edit-actions,
  .edit-tickets {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
  }
  .edit-tickets {
    font-size: 12px;
    font-weight: 800;
  }
  .edit-tickets i {
    background: #ffce55;
    border: 1px solid #322947;
    color: #30264b;
    border-radius: 5px;
    padding: 0 4px;
    font-style: normal;
  }
  .edit-tickets .spent {
    background: transparent;
    color: var(--muted);
  }
  .day-cost {
    color: #a43733;
  }
  .ai .edit-desk p {
    font-size: 12px;
    line-height: 1.3;
    margin: 0;
  }
  .edit-actions button {
    padding: 7px;
    font-size: 12px;
  }
  .ai {
    padding: 10px 0;
  }
  .ai summary {
    cursor: pointer;
    font-weight: 700;
  }
  .ai p {
    margin: 8px 0;
  }
  .viewer {
    width: min(92vw, 960px);
    max-width: 100vw;
    max-height: 100dvh;
    min-width: min(300px, 100vw);
    min-height: min(180px, 100dvh);
    padding: 14px;
    background: var(--bg);
    color: var(--fg);
    border: 1px solid var(--line);
    border-radius: var(--radius-panel);
    overflow: auto;
    overflow-wrap: anywhere;
  }
  .viewer[open] {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .viewer:has(.preview-stage) {
    height: 85dvh;
    resize: both;
  }
  .viewer.expanded {
    width: 100vw !important;
    height: 100dvh !important;
    margin: 0;
    border-radius: 0;
    resize: none;
  }
  .viewer::backdrop {
    background: rgb(16 12 20 / 60%);
  }
  .viewer .preview-stage {
    flex: 1;
    min-height: 120px;
  }
  .viewer .preview-stage iframe {
    height: 100%;
  }
  .stage-overlay {
    margin-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .stage-anchors,
  .stage-time {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: flex-start;
  }
  .stage-anchors {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: stretch;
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
  .stage-popup:has(.popup-live) {
    scroll-padding-top: 110px;
  }
  .stage-popup > * {
    flex-shrink: 0;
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
  @media (min-width: 760px) {
    .stat {
      display: grid;
      grid-template-columns: auto 1fr;
      column-gap: 14px;
      align-items: center;
    }
    .stat strong {
      grid-row: 1/3;
      font-size: 24px;
      letter-spacing: -0.6px;
    }
    .stat > span,
    .stat small {
      grid-column: 2;
    }
  }
  .scene-heading,
  .meter-label {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .scene-heading {
    margin-bottom: 10px;
  }
  .scene-heading span,
  .meter-label span {
    color: var(--muted);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .scene :global([data-renderer="stage"]) {
    height: clamp(260px, 44vw, 414px);
  }
  .scene :global(.hd-stage-readout),
  .scene :global(.hd-stats) {
    clip-path: inset(50%);
    width: 1px;
    height: 1px;
    overflow: hidden;
    padding: 0;
    border: 0;
  }
  .meter {
    padding: 10px 0 6px;
  }
  .meter-label {
    font-size: 14px;
    margin-bottom: 6px;
  }
  .track {
    height: 13px;
    border-radius: 6px;
    overflow: hidden;
    background: color-mix(in srgb, var(--accent) 14%, var(--bg));
    box-shadow: inset 0 2px 3px #0002;
  }
  .fill {
    height: 100%;
    background:
      repeating-linear-gradient(
        115deg,
        transparent 0 12px,
        #ffffff26 12px 18px
      ),
      var(--accent);
    transform-origin: left;
    transition: transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .popup-live {
    position: sticky;
    top: -16px;
    z-index: 3;
    background: var(--bg);
    margin: -16px -16px 0;
    padding: 4px 16px 0;
    box-shadow: 0 4px 8px #0001;
  }
  .popup-live .cue-space {
    min-height: 36px;
    display: grid;
    place-items: center;
  }
  .workstation .cue-space {
    position: absolute;
    inset: 10px 0 auto;
    display: flex;
    justify-content: center;
    pointer-events: none;
  }
  .cue {
    position: relative;
    border-radius: 10px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 14px;
    padding: 6px 12px;
    font-weight: 800;
    animation: pop-in 240ms ease-out;
    text-align: center;
  }
  .cue.gain {
    background: #ffcf54;
    color: #392809;
  }
  .cue.loss {
    background: #843321;
    color: white;
  }
  .cue i {
    position: absolute;
    left: calc(50% - 10px);
    top: 0;
    pointer-events: none;
    width: 22px;
    height: 22px;
    background: #ffce40;
    color: #604015;
    border: 2px solid #cc8812;
    border-radius: 50%;
    font-style: normal;
    animation: coin-flight 780ms ease-out var(--delay) both;
  }
  @keyframes coin-flight {
    0% {
      transform: translate(0, 10px);
      opacity: 0;
    }
    30% {
      opacity: 1;
    }
    65% {
      transform: translate(var(--x), -28px) rotate(25deg);
      opacity: 1;
    }
    100% {
      transform: translate(var(--x), 28px) rotate(90deg);
      opacity: 0;
    }
  }
  @keyframes pop-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.94);
    }
    70% {
      transform: scale(1.03);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
  @keyframes stamp-in {
    from {
      opacity: 0;
      transform: scale(1.6) rotate(-12deg);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
  @keyframes ring {
    0%,
    40%,
    100% {
      transform: none;
    }
    10%,
    30% {
      transform: rotate(14deg);
    }
    20% {
      transform: rotate(-14deg);
    }
  }
  .ring {
    animation: ring 1s ease-in-out 3;
  }
  .earned,
  .receipt,
  .ship-coins li {
    animation: pop-in 260ms ease-out both;
  }
  .checks .badge {
    animation: stamp-in 230ms ease-out both;
  }
  .receipt {
    padding: 12px;
    background: color-mix(in srgb, var(--accent) 12%, var(--panel));
    border-left: 4px solid var(--accent);
    border-radius: 8px;
  }
  .stage-anchor {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 10px;
    align-items: center;
    padding: 10px;
    box-shadow: 0 3px var(--line);
  }
  .stage-anchor svg {
    grid-row: span 2;
    color: var(--accent);
  }
  .stage-anchor span {
    grid-column: 2;
  }
  .stage-time,
  .popup-time {
    display: grid;
    grid-template-columns: 1fr auto auto 1fr 1fr;
    align-items: stretch;
  }
  .stage-time .chip,
  .popup-time .chip {
    padding: 6px;
    min-height: 42px;
  }
  .stage-time .chip:nth-last-child(2),
  .popup-time .chip:nth-last-child(2) {
    background: var(--accent);
    color: var(--on-accent);
    border-color: var(--accent);
  }
  button:not(.monitor, .popup-backdrop) {
    transition:
      transform 120ms ease-out,
      box-shadow 120ms ease-out;
  }
  button:not(.monitor, .popup-backdrop):active {
    transform: translateY(2px);
    box-shadow: none;
  }
  .monitor:hover span,
  .monitor:focus-visible span {
    outline: 2px solid var(--on-accent);
    box-shadow: 0 3px 10px #0004;
  }
  .desk-card h2 {
    font-size: clamp(22px, 2.3vw, 32px);
    line-height: 1.15;
  }
  .sample {
    height: 156px;
    position: relative;
    overflow: hidden;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--bg);
  }
  .sample iframe {
    width: 166.67%;
    max-width: none;
    height: 280px;
    border: none;
    transform-origin: top left;
    transform: scale(0.6);
    pointer-events: none;
  }
  .sample button {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: flex;
    justify-content: flex-end;
    align-items: flex-end;
    background: transparent;
    padding: 8px;
  }
  .sample button span {
    padding: 6px 12px;
    border-radius: 20px;
    background: var(--accent);
    color: var(--on-accent);
  }
  .connected {
    font-size: 12px;
    color: var(--accent);
    font-weight: 700;
    margin-left: 6px;
  }
  .job-head,
  .passed {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
  }
  .job-head button {
    font-size: 13px;
    padding: 6px 9px;
    min-height: 34px;
  }
  .desk-card {
    gap: 12px;
    padding: 18px;
    box-shadow: 0 4px 0 var(--line);
  }
  .job-copy {
    display: grid;
    gap: 6px;
    animation: pop-in 0.22s ease-out;
  }
  .pace-picks {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .pace-picks button {
    display: grid;
    gap: 5px;
    padding: 10px 2px;
    justify-items: center;
    font-size: 14px;
  }
  .pace-picks button[aria-pressed="true"] {
    background: color-mix(in srgb, var(--accent) 12%, var(--panel));
    color: var(--fg);
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .pace-picks span,
  .hint,
  .pace-note,
  .passed {
    font-size: 13px;
    color: var(--muted);
  }
  .passed {
    justify-content: flex-start;
  }
  .passed span {
    padding: 5px 9px;
    background: color-mix(in srgb, var(--accent) 12%, var(--panel));
    border-radius: 8px;
  }
  .desk-card .go {
    min-height: 50px;
    font-size: 16px;
    box-shadow: 0 4px 0 color-mix(in srgb, var(--accent) 62%, black);
  }
  .desk-card .receipt p {
    font-size: 14px;
  }
  @media (max-width: 900px) {
    .layout > .column {
      display: contents;
    }
    .desk-card {
      order: -1;
    }
    .layout {
      gap: 12px;
    }
    .desk-card {
      padding: 13px;
      gap: 9px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .job-copy {
      animation: none;
    }
  }
  main[data-reduced-motion="true"] .job-copy {
    animation: none;
  }
  .desk-card,
  .project-card,
  .preview-card,
  .popup-head {
    overflow-wrap: anywhere;
  }
  @media (max-width: 600px) {
    .brand {
      font-size: 20px;
    }
    .tag {
      display: none;
    }
    .layout.concealed {
      display: none;
    }
    .growth {
      display: grid;
      gap: 8px;
      font-size: 14px;
    }
    .growth summary {
      cursor: pointer;
      font-weight: 700;
    }
    .growth > div,
    .growth > summary + p {
      margin-top: 12px;
    }
    .growth progress {
      width: 100%;
      accent-color: var(--accent);
    }
    .topbar {
      gap: 6px;
      padding: 10px 0;
    }
    .top-actions {
      gap: 4px;
    }
    .top-actions button {
      padding: 6px;
      font-size: 12px;
      min-height: 36px;
    }
    .stat,
    .scene-card {
      padding: 10px;
    }
    .stat small {
      font-size: 10px;
      letter-spacing: 0;
    }
    .stage-time,
    .popup-time {
      gap: 4px;
      grid-template-columns: 1fr 36px 36px 1fr 1fr;
    }
    .stage-time .chip,
    .popup-time .chip {
      font-size: 12px;
      padding: 3px;
    }
    .stage-anchor {
      padding: 8px;
      column-gap: 5px;
    }
    .stage-anchor svg {
      width: 18px;
    }
    .stage-anchor span {
      font-size: 11px;
    }
    .scene :global([data-renderer="stage"]) {
      height: clamp(220px, 70vw, 350px);
    }
  }
  main[data-reduced-motion="true"] .cue i {
    display: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .cue i {
      display: none;
    }
  }

  main[data-reduced-motion="true"] * {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      animation: none !important;
      scroll-behavior: auto !important;
      transition: none !important;
    }
  }
  /* The shell is the playfield. Management windows float above it. */
  main {
    --ink: #252443;
    --gold: #ffce52;
    --paper: #fff3d4;
    --shell: 3px solid var(--ink);
    --lift: 0 5px 0 var(--ink);
    isolation: isolate;
    padding: 0;
    min-height: 100dvh;
  }
  main .wrap {
    position: relative;
    max-width: none;
  }
  .playing .wrap {
    height: 100dvh;
    min-height: 550px;
    display: grid;
    grid-template-rows: 70px minmax(0, 1fr);
  }
  .mapview .wrap {
    height: 100dvh;
    overflow: clip;
  }
  .mapview .topbar .brand,
  .mapview .topbar .connected {
    display: none;
  }
  .mapview .wrap > .topbar {
    align-items: flex-start;
  }
  .mapview .top-actions {
    flex-wrap: nowrap;
  }
  .mapview .hud {
    pointer-events: none;
  }
  @media (max-width: 760px) {
    .mapview .wrap .hud {
      top: 54px;
    }
  }
  .wrap > .topbar {
    padding: 12px 20px;
    gap: 8px;
    z-index: 4;
    position: relative;
    pointer-events: none;
  }
  .topbar > * {
    pointer-events: auto;
  }
  .topbar .brand {
    color: white;
    font: 1000 clamp(17px, 2.1vw, 32px)/1 system-ui;
    letter-spacing: -1.6px;
    -webkit-text-stroke: 4px var(--ink);
    paint-order: stroke fill;
    text-shadow: 0 4px var(--ink);
  }
  .brand span {
    color: var(--gold);
  }
  .topbar .tag {
    display: none;
  }
  .topbar .connected {
    display: block;
    margin: 6px 0 0 1px;
    font-size: 11px;
    color: white;
    text-shadow: 1px 1px 2px #2a2349;
    background: #242443c9;
    width: fit-content;
    padding: 2px 7px;
    border-radius: 6px;
  }
  .top-actions button,
  .top-actions button.ghost,
  .stage-anchors button,
  :is(.playing, .mapview) .hud .stat,
  .branch-alert {
    background: var(--paper);
    color: var(--ink);
    border: var(--shell);
    border-radius: 13px;
    box-shadow:
      var(--lift),
      inset 0 -4px #d8975955;
    font-weight: 850;
  }
  .top-actions .journal-button {
    background: var(--gold);
  }
  .top-actions .wailer-toggle {
    position: relative;
  }
  .unread-dot {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #e0483e;
    box-shadow: 0 0 0 2px var(--paper);
  }
  :is(.playing, .mapview) .hud {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 10px;
    z-index: 3;
    margin: 0;
  }
  :is(.playing, .mapview) .stat {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
    padding: 7px 13px;
    white-space: nowrap;
    height: 44px;
  }
  :is(.playing, .mapview) .stat:first-child:before {
    content: "$";
    display: grid;
    place-items: center;
    color: #85470e;
    border: 2px solid #995716;
    border-radius: 50%;
    background: var(--gold);
    width: 23px;
    height: 23px;
    box-shadow: inset 0 3px #fff2a5;
  }
  :is(.playing, .mapview) .stat strong {
    font-size: 19px;
  }
  :is(.playing, .mapview) .stat:first-child span,
  :is(.playing, .mapview) .stat small,
  :is(.playing, .mapview) .stat:nth-child(2) strong {
    display: none;
  }
  :is(.playing, .mapview) .stat:nth-child(2) span {
    color: inherit;
    font-size: 15px;
  }
  .playing .layout {
    display: grid;
    grid-row: 2;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
    align-items: stretch;
    gap: 4px;
    min-height: 0;
    padding: 0 0 20px;
  }
  .playing .layout > .column {
    display: contents;
  }
  .playing .scene-card,
  .playing .stage-shell,
  .playing .workstation,
  .playing .scene,
  .playing .scene :global([data-renderer="stage"]) {
    width: 100%;
    height: 100%;
    min-height: 0;
    margin: 0;
    padding: 0;
    border: none;
    box-shadow: none;
    background: transparent;
    border-radius: 0;
  }
  .playing .scene-card {
    grid-row: 1;
  }
  .playing .scene :global(canvas) {
    filter: drop-shadow(0 14px 1px #26234754);
  }
  .playing .scene-heading {
    display: none;
  }
  .playing .stage-overlay,
  .playing .stage-anchors {
    display: contents;
  }
  .playing .stage-anchor {
    position: absolute;
    top: 33%;
    width: fit-content;
    max-width: 165px;
    padding: 10px 13px;
    gap: 1px 8px;
  }
  .playing .stage-anchor:first-child {
    left: 6%;
  }
  .playing .stage-anchor:last-child {
    right: 6%;
  }
  .playing .stage-anchor span {
    color: #494261;
    font-size: 12px;
  }
  .playing .stage-anchor svg {
    color: #493853;
  }
  .playing .stage-anchor:first-child:after {
    content: "!";
    position: absolute;
    right: -9px;
    top: -15px;
    border: var(--shell);
    border-radius: 20px;
    background: #ff567b;
    color: white;
    width: 24px;
    height: 24px;
    font-weight: 900;
    text-align: center;
  }
  .playing .stage-anchor:first-child:not(:has(.ring)):after {
    display: none;
  }
  .playing .stage-time {
    position: absolute;
    bottom: 12px;
    right: 14px;
    width: min(32vw, 350px);
    background: #252443ed;
    padding: 5px;
    border: 0;
  }
  .playing .stage-time .chip {
    color: #fff7db;
    background: #43446a;
    border-color: #777497;
  }
  .playing .stage-time .chip[aria-pressed="true"],
  .playing .stage-time .chip:nth-last-child(2) {
    color: var(--ink);
    background: #8ceac5;
  }
  .playing .stage-time button {
    font-size: 11px;
    min-height: 35px;
  }
  .playing .stage-shell > .meter {
    position: absolute;
    bottom: 12px;
    left: 16px;
    width: min(29vw, 330px);
    color: white;
    background: var(--ink);
    padding: 9px 12px;
    border-radius: 14px;
  }
  .stage-shell .meter-label span {
    color: #f3dda5;
  }
  .stage-shell .fill {
    background-color: #48e6b0;
  }
  .playing .monitor span {
    background: #98f1ce;
    color: var(--ink);
    font-weight: 900;
    border: 2px solid var(--ink);
    box-shadow: 0 3px var(--ink);
    font-size: 12px;
    top: 85%;
  }
  .playing .desk-card {
    grid-row: 2;
    order: 0;
    justify-self: center;
    width: min(1080px, 95%);
    background: var(--panel);
    border: 4px solid var(--ink);
    box-shadow:
      0 7px var(--ink),
      inset 0 0 0 4px #d7945738,
      0 16px 30px #15132b40;
    padding: 18px 22px;
    gap: 12px;
    border-radius: 21px;
    position: relative;
    max-height: 50dvh;
    overflow: auto;
  }
  .playing .desk-card.offer-mode {
    display: grid;
    grid-template-columns: 1.15fr 1fr 0.82fr;
    align-items: center;
    gap: 18px;
  }
  .caller {
    display: flex;
    gap: 12px;
    align-items: center;
    min-width: 0;
  }
  .portrait {
    flex: 0 0 82px;
    width: 82px;
    height: 82px;
    border: var(--shell);
    border-radius: 14px;
    box-shadow: 0 4px var(--ink);
  }
  .call-text,
  .terms,
  .start-job {
    min-width: 0;
    display: grid;
    gap: 6px;
  }
  .caller .job-head button {
    padding: 2px 4px;
    border: 0;
    min-height: 28px;
    color: var(--accent);
    font-size: 12px;
  }
  .caller .job-copy h2 {
    font-size: 25px;
    font-weight: 900;
  }
  .caller .job-copy p,
  .terms > strong {
    font-size: 14px;
    line-height: 1.3;
  }
  .terms .pace-picks button {
    border: 2px solid var(--ink);
    box-shadow: 0 3px var(--ink);
    border-radius: 11px;
    gap: 3px;
    font-size: 13px;
  }
  .terms .pace-picks button[aria-pressed="true"] {
    background: var(--gold);
    color: var(--ink);
    box-shadow:
      0 3px var(--ink),
      inset 0 2px #fff5b0;
  }
  .terms .pace-picks button[aria-pressed="true"] span {
    color: inherit;
  }
  .terms .pace-note,
  .start-job .hint {
    font-size: 12px;
    line-height: 1.3;
    margin-top: 4px;
  }
  .playing .desk-card .go {
    background: #71e7ab;
    color: var(--ink);
    border: var(--shell);
    box-shadow:
      var(--lift),
      inset 0 -5px #14976450;
    font-weight: 900;
    border-radius: 14px;
  }
  .playing .desk-card > .receipt {
    grid-column: 1/-1;
    padding: 5px 9px;
    font-size: 13px;
  }
  .offer-mode > .receipt p {
    display: none;
  }
  .playing .build-mode {
    display: flex;
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    justify-content: center;
  }
  .build-mode p,
  .build-mode strong {
    font-size: 14px;
  }
  .playing .review-mode {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
    align-items: center;
  }
  @media (min-width: 761px) {
    .playing .review-mode:has(> .sample):has(> .ai[open]) {
      row-gap: 6px;
      padding-block: 12px;
    }
    .playing .review-mode:has(> .ai[open]) > .sample {
      grid-row: 2 / 5;
    }
    .playing .review-mode:has(> .sample) > .go {
      grid-row: 5;
      grid-column: 1;
      align-self: start;
      position: sticky;
      bottom: 0;
    }
    .playing .review-mode:has(> .sample) > .ai {
      grid-column: 2;
      grid-row: 4 / 6;
      align-self: start;
    }
  }
  .review-mode > .sample {
    grid-row: 2/4;
    grid-column: 1;
    height: 158px;
  }
  .review-mode > .ai {
    padding: 0;
    font-size: 13px;
  }
  .review-mode > .directions {
    margin: 0;
  }
  .review-mode > .go {
    grid-column: 2;
  }
  .review-mode > p {
    font-size: 14px;
  }
  .journal {
    width: min(470px, 94vw);
    max-height: 85dvh;
    background: var(--bg);
    color: var(--fg);
    border: var(--shell);
    box-shadow: var(--lift);
    border-radius: 18px;
    padding: 16px;
  }
  .journal[open] {
    display: grid;
    gap: 12px;
  }
  .journal::backdrop {
    background: #1617359c;
    backdrop-filter: blur(4px);
  }
  .arcade-sign {
    position: absolute;
    top: 53%;
    left: 3%;
    padding: 9px 11px;
    color: #ffe480;
    background: #392755;
    border: 3px solid #f290b1;
    border-radius: 12px;
    box-shadow: 0 4px 0 #201936;
    font-weight: 900;
  }
  @media (max-width: 640px) {
    .arcade-sign {
      top: 74%;
      left: 8px;
      font-size: 11px;
      padding: 7px;
    }
  }
  .branch-alert {
    position: absolute;
    top: 54%;
    right: 6%;
    background: #99e8cc;
  }
  .wrap > .notice,
  .wrap > .error {
    position: absolute;
    z-index: 8;
    top: 74px;
    left: 50%;
    transform: translateX(-50%);
    pointer-events: none;
    width: max-content;
    max-width: 92vw;
  }
  .journal .ship-feedback {
    order: 5;
  }
  .bug {
    position: absolute;
    background: none;
    width: 64px;
    height: 70px;
    padding: 0;
    transform: translate(-50%, -50%);
    z-index: 2;
  }
  .bug svg {
    animation: skitter 2s ease-in-out infinite;
    display: block;
    width: 48px;
    margin: auto;
    filter: drop-shadow(0 3px 0 white);
  }
  .bug b {
    background: var(--ink);
    color: #fff5c5;
    padding: 2px 6px;
    border-radius: 7px;
  }
  @keyframes skitter {
    0%,
    100% {
      transform: translate(8%, 0%) rotate(-6deg);
    }
    50% {
      transform: translate(-18%, -20%) rotate(6deg);
    }
  }
  .victory {
    position: absolute;
    top: 45%;
    left: 50%;
    transform: translate(-50%, -50%);
    display: grid;
    text-align: center;
    color: var(--gold);
    font-size: clamp(28px, 4vw, 60px);
    font-weight: 1000;
    -webkit-text-stroke: 6px var(--ink);
    paint-order: stroke fill;
    text-shadow: 0 6px var(--ink);
    pointer-events: none;
    white-space: nowrap;
    animation: cheer 0.35s ease-out;
  }
  .victory b {
    font-size: 0.7em;
    color: #acffcf;
  }
  .victory i {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 9px;
    height: 16px;
    background: hsl(var(--h) 95% 65%);
    animation: confetti 1.7s ease-out both;
  }
  @keyframes cheer {
    from {
      scale: 0.6;
      opacity: 0;
    }
  }
  @keyframes confetti {
    0% {
      opacity: 1;
    }
    60% {
      transform: translate(var(--dx), var(--dy)) rotate(330deg);
    }
    100% {
      opacity: 0;
      transform: translate(var(--dx), calc(var(--dy) + 130px)) rotate(670deg);
    }
  }
  main[data-reduced-motion="true"] :is(.bug, .victory, .victory i) {
    animation: none;
  }
  main[data-reduced-motion="true"] .victory i {
    display: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .bug,
    .victory {
      animation: none;
    }
    .victory i {
      display: none;
    }
  }
  @media (max-width: 1000px) {
    .playing .stage-anchor {
      max-width: 95px;
      top: 13%;
      padding: 8px;
      display: flex;
      align-items: center;
    }
    .playing .stage-anchor span,
    .playing .journal-button span {
      display: none;
    }
    .playing .stage-anchor:first-child {
      left: 12px;
    }
    .playing .stage-anchor:last-child {
      right: 12px;
    }
    .playing .desk-card.offer-mode {
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .start-job {
      grid-column: 1/-1;
      display: flex;
      gap: 15px;
      align-items: center;
      justify-content: center;
    }
    .start-job .hint {
      max-width: 200px;
    }
    .playing .desk-card {
      padding: 14px;
    }
    .playing .stage-time {
      width: 45vw;
    }
    .playing .stage-shell > .meter {
      width: 45vw;
    }
  }
  @media (max-width: 760px) {
    .wrap > .topbar {
      padding: 9px 10px;
      align-items: flex-start;
    }
    .topbar .brand {
      font-size: 17px;
      letter-spacing: -1px;
      margin: 0;
      -webkit-text-stroke: 3px var(--ink);
    }
    .topbar .connected {
      font-size: 9px;
    }
    .playing .wrap {
      grid-template-rows: 94px minmax(0, 1fr);
      min-height: 610px;
    }
    :is(.playing, .mapview) .hud {
      top: 54px;
      gap: 6px;
    }
    :is(.playing, .mapview) .hud .stat {
      height: 32px;
      padding: 3px 10px;
      border-width: 2px;
      box-shadow: 0 3px var(--ink);
    }
    :is(.playing, .mapview) .stat strong,
    :is(.playing, .mapview) .stat:nth-child(2) span {
      font-size: 14px;
    }
    :is(.playing, .mapview) .stat:first-child:before {
      height: 18px;
      width: 18px;
    }
    .playing .layout {
      padding-bottom: 13px;
    }
    .playing .desk-card.offer-mode,
    .playing .desk-card.review-mode {
      grid-template-columns: 1fr;
      gap: 7px;
    }
    .playing .desk-card.review-mode {
      display: flex;
      align-items: stretch;
      max-height: 56dvh;
    }
    .review-mode .sample {
      flex: 0 0 95px;
    }
    .playing .desk-card.offer-mode {
      max-height: 54dvh;
    }
    .playing .desk-card {
      padding: 12px;
      gap: 7px;
    }
    .playing .desk-card h2 {
      font-size: 20px;
    }
    .playing .desk-card .go {
      min-height: 42px;
      font-size: 14px;
      padding: 6px;
      width: 100%;
      margin-bottom: 5px;
    }
    .start-job .hint,
    .terms > strong {
      display: none;
    }
    .terms .pace-picks button {
      padding: 5px 1px;
      gap: 1px;
    }
    .caller .job-copy p,
    .terms .pace-note {
      font-size: 12px;
    }
    .call-text,
    .caller .job-copy {
      gap: 1px;
    }
    .portrait {
      flex-basis: 58px;
      width: 58px;
      height: 58px;
    }
    .playing .stage-anchor {
      top: 3%;
      padding: 5px;
      gap: 0;
      min-height: 36px;
    }
    .stage-anchor strong {
      font-size: 10px;
    }
    .playing .stage-time {
      bottom: 0;
      left: 50%;
      transform: translateX(-50%);
      width: 95%;
      padding: 3px;
    }
    .playing .stage-shell > .meter {
      top: 0;
      bottom: auto;
      width: 56%;
      left: 22%;
      padding: 5px;
    }
    .playing .meter-label {
      justify-content: center;
      margin: 0;
      font-size: 11px;
    }
    .playing .meter-label span {
      display: none;
    }
    .playing .stage-shell .track {
      height: 6px;
    }
    .branch-alert {
      font-size: 11px;
      padding: 3px;
      top: 76%;
      right: 8px;
    }
    .top-actions button,
    .top-actions button.ghost {
      font-size: 11px;
      padding: 5px;
      border-width: 2px;
      min-height: 32px;
    }
    .playing .workstation .cue-space {
      top: 16%;
      z-index: 3;
    }
    .playing .workstation .cue {
      font-size: 12px;
    }
  }
  @media (max-width: 760px) {
    .playing .desk-card.review-mode > .go {
      position: sticky;
      bottom: 0;
      flex-shrink: 0;
    }
    .review-mode > p {
      margin: 0;
      font-size: 12px;
    }
    .playing .desk-card.review-mode {
      gap: 5px;
    }
    .review-mode .ai p {
      margin: 4px 0;
    }
    .review-mode .directions {
      gap: 3px;
    }
  }

  /* Phone-comfort shell: scrollable studio composition, 44px touch targets, 16px inputs. */
  @media (max-width: 760px) {
    main.playing,
    main.mapview {
      --tap: 44px;
      --phone-gutter: 12px;
      --sheet-radius: 16px;
      --safe-bottom: env(safe-area-inset-bottom, 0px);
    }
    .playing .wrap {
      display: block;
      height: auto;
      min-height: 100dvh;
      padding: 0 var(--phone-gutter) calc(16px + var(--safe-bottom));
    }
    .wrap > .topbar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: calc(10px + env(safe-area-inset-top, 0px)) 0 6px;
      align-items: center;
    }
    .mapview .wrap > .topbar {
      padding-inline: var(--phone-gutter);
      align-items: center;
    }
    .mapview .wrap .hud {
      top: calc(68px + env(safe-area-inset-top, 0px));
    }
    .topbar .brand {
      font-size: 18px;
      letter-spacing: -1px;
    }
    .topbar .connected {
      display: inline-block;
      margin: 2px 0 0 1px;
      font-size: 10px;
      padding: 2px 6px;
      vertical-align: middle;
    }
    .playing .top-actions {
      width: 100%;
      gap: 6px;
      flex-wrap: wrap;
    }
    .playing .top-actions button,
    .playing .top-actions button.ghost,
    .mapview .top-actions button,
    .mapview .top-actions button.ghost {
      min-height: var(--tap);
      padding: 8px 10px;
      font-size: 12px;
      border-width: 2px;
    }
    .mapview .top-actions {
      gap: 6px;
    }
    .playing .hud {
      position: static;
      transform: none;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      width: 100%;
      margin: 0 0 10px;
    }
    .playing .hud .stat {
      height: auto;
      min-height: var(--tap);
      padding: 6px 10px;
      flex: 1 1 auto;
    }
    .playing .hud .stat strong,
    .playing .hud .stat:nth-child(2) span {
      font-size: 14px;
    }
    .wrap > .notice,
    .wrap > .error {
      position: static;
      transform: none;
      width: auto;
      max-width: 100%;
      margin: 0 0 8px;
      pointer-events: auto;
    }
    .playing .layout {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 0;
      min-height: 0;
    }
    .playing .scene-card,
    .playing .stage-shell,
    .playing .workstation,
    .playing .scene {
      height: auto;
      min-height: 0;
    }
    .playing .scene :global([data-renderer="stage"]) {
      height: clamp(230px, 38dvh, 280px);
    }
    .playing .stage-anchor {
      top: 8px;
      min-height: var(--tap);
      min-width: var(--tap);
      padding: 8px;
      gap: 0 4px;
    }
    .playing .stage-anchor:first-child {
      left: 10px;
    }
    .playing .stage-anchor:last-child {
      right: 10px;
    }
    .stage-anchor strong {
      font-size: 11px;
    }
    .playing .stage-time {
      bottom: 0;
      left: 50%;
      transform: translateX(-50%);
      width: calc(100% - 12px);
      padding: 4px;
      gap: 4px;
      grid-template-columns: minmax(0, 1fr) 44px 44px minmax(0, 1fr) minmax(
          0,
          1fr
        );
    }
    .playing .stage-time .chip,
    .playing .stage-time button {
      min-height: var(--tap);
      padding: 4px 5px;
      font-size: 11px;
      line-height: 1.15;
    }
    .playing .desk-card,
    .playing .desk-card.offer-mode,
    .playing .desk-card.review-mode {
      width: 100%;
      max-height: none;
      overflow: visible;
      padding: 14px 12px;
      gap: 10px;
    }
    .playing .desk-card.offer-mode,
    .playing .desk-card.review-mode {
      grid-template-columns: minmax(0, 1fr);
    }
    .playing .desk-card.review-mode {
      display: flex;
      align-items: stretch;
    }
    .review-mode > .sample {
      flex: 0 0 auto;
    }
    .playing .desk-card h2 {
      font-size: 21px;
    }
    .playing .desk-card p,
    .playing .desk-card .small,
    .review-mode > p {
      font-size: 13px;
    }
    .playing .desk-card .go {
      min-height: 48px;
      padding: 10px 12px;
      font-size: 15px;
      width: 100%;
    }
    .playing .desk-card.review-mode > .go {
      position: sticky;
      bottom: calc(8px + var(--safe-bottom));
      z-index: 2;
      flex-shrink: 0;
    }
    .playing .caller .job-head button {
      min-height: var(--tap);
      padding: 8px 10px;
      font-size: 13px;
    }
    .playing .terms .pace-picks button {
      min-height: var(--tap);
      padding: 8px 6px;
      gap: 2px;
    }
    .playing .terms .pace-note,
    .playing .caller .job-copy p,
    .playing .start-job .hint {
      font-size: 12px;
    }
    .playing input:not([type="checkbox"]):not([type="radio"]),
    .playing select,
    .playing textarea {
      font-size: 16px;
      min-height: var(--tap);
    }
    .playing .desk-card button:not(.go):not(.popup-backdrop) {
      min-height: var(--tap);
    }
  }

  /* Phone sheets: dialogs, popups and preview as contained bottom sheets. */
  @media (max-width: 760px) {
    .popup-layer {
      align-items: flex-end;
      justify-content: stretch;
      padding: 0;
    }
    .stage-popup,
    dialog.journal,
    dialog.lab,
    dialog.archive,
    dialog.viewer {
      position: fixed;
      inset: auto 0 0 0;
      margin: 0;
      width: 100%;
      max-width: 100vw;
      min-width: 0;
      max-height: min(92dvh, calc(100dvh - 8px));
      overflow-y: auto;
      border-radius: var(--sheet-radius) var(--sheet-radius) 0 0;
      padding: 14px 12px calc(16px + var(--safe-bottom));
    }
    .stage-popup {
      border-radius: var(--sheet-radius) var(--sheet-radius) 0 0;
      box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.3);
    }
    dialog.viewer {
      height: auto;
    }
    dialog.viewer:has(.preview-stage) {
      height: min(92dvh, calc(100dvh - 8px));
      resize: none;
    }
    dialog.viewer.expanded {
      inset: 0 0 0 0;
      width: 100vw !important;
      height: 100dvh !important;
      max-height: 100dvh;
      border-radius: 0;
      padding: 12px 12px calc(12px + var(--safe-bottom));
    }
    .stage-popup > .popup-head,
    dialog > .popup-head {
      position: sticky;
      top: 0;
      z-index: 3;
      align-items: center;
      margin: -14px -12px 0;
      padding: 10px 12px;
      background: inherit;
      border-bottom: 1px solid var(--line);
    }
    .stage-popup > .popup-live {
      top: 0;
      margin: -14px -12px 0;
      padding: 6px 12px 0;
    }
    .stage-popup:has(> .popup-live) > .popup-head {
      position: static;
      margin: 0;
      padding: 0;
      border-bottom: 0;
      background: transparent;
    }
    .stage-popup:has(.popup-live) {
      scroll-padding-top: 96px;
    }
    .popup-head h2 {
      font-size: 20px;
    }
    main dialog button,
    .stage-popup button,
    main dialog input:not([type="checkbox"]):not([type="radio"]),
    main dialog select,
    main dialog textarea {
      min-height: var(--tap);
    }
    main dialog input:not([type="checkbox"]):not([type="radio"]),
    main dialog select,
    main dialog textarea,
    .stage-popup input:not([type="checkbox"]):not([type="radio"]),
    .stage-popup select,
    .stage-popup textarea {
      font-size: 16px;
    }
    .popup-head button,
    dialog .popup-head button {
      min-height: var(--tap);
      padding: 8px 14px;
      font-size: 13px;
    }
    .stage-popup .chip,
    dialog .chip,
    dialog .ghost,
    .stage-popup .ghost {
      font-size: 13px;
      padding: 9px 12px;
    }
    .stage-popup p,
    dialog p,
    dialog li,
    .stage-popup .small,
    dialog .small {
      font-size: 13px;
      line-height: 1.4;
    }
    .optional label {
      min-height: var(--tap);
      font-size: 14px;
    }
    .lab {
      padding: 14px 12px calc(16px + var(--safe-bottom));
    }
    .journal[open] {
      display: block;
    }
    .journal[open] > * + * {
      margin-top: 10px;
    }
    .journal .popup-head {
      margin-bottom: 10px;
    }
  }
</style>
