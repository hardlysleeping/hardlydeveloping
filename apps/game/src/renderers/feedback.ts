/**
 * Pure, deterministic ship-feedback view model for the stage overlay.
 *
 * Everything here is derived from the real studio state: review checks supply
 * the stamps and critic lines, quality basis points and check results produce
 * the score, and the posted settlement ledger entry supplies the real coins.
 * No clocks, timers, DOM, randomness or network are touched; timing values are
 * fixed milliseconds so a renderer can animate or place cues statically.
 */

import {
  currentProject,
  findProject,
  type StudioCheck,
  type StudioProject,
  type StudioProjectStatus,
  type StudioState,
} from "../../../../packages/core/src/studio.ts";
import type { SoundCue } from "../lib/sound.ts";
import { formatCash } from "./readout.ts";

export const POOR_SCORE_THRESHOLD = 60;
export const COIN_CHUNK_CENTS = 10000;
export const MAX_COIN_CUES = 6;
export const RAIN_DROP_COUNT = 18;

/** Deterministic millisecond timing shared by the stage overlay and sound cues. */
export const FEEDBACK_TIMINGS = Object.freeze({
  stampRollMs: 520,
  stampStaggerMs: 260,
  criticStaggerMs: 180,
  coinArcMs: 700,
  coinStaggerMs: 140,
  parcelDropMs: 900,
  clientBubbleMs: 4200,
  rainCloudMs: 3600,
  maxCritics: 4,
});

export const FICTIONAL_CRITICS: readonly string[] = Object.freeze([
  "Mara Quill · Bedroom Review",
  "Ivo Glass · Pixel Ledger",
  "Noor Okafor · Night Shift Critics",
  "Anders Pike · Booth Weekly",
]);

export type FeedbackPhase = "idle" | StudioProjectStatus;
export type FeedbackOutcome = "idle" | "pending" | "success" | "flop";
export type FeedbackTone = "success" | "flop";
export type CriticTone = "praise" | "critique";

export type FeedbackStamp = Readonly<{
  id: string;
  label: string;
  result: "pass" | "fail";
  rollStartMs: number;
  settleAtMs: number;
  rollDurationMs: number;
  animated: boolean;
  ariaLabel: string;
}>;

export type FeedbackScore = Readonly<{
  value: number;
  max: number;
  tone: FeedbackTone;
  label: string;
}>;

export type FeedbackCriticLine = Readonly<{
  critic: string;
  line: string;
  atMs: number;
  tone: CriticTone;
}>;

export type FeedbackCoin = Readonly<{
  index: number;
  amountCents: number;
  launchAtMs: number;
  landAtMs: number;
  tickAtMs: number;
  arcHeight: number;
  animated: boolean;
  from: "parcel";
  to: "cashJar";
  ariaLabel: string;
}>;

export type FeedbackParcel = Readonly<{
  label: string;
  dropAtMs: number;
  landAtMs: number;
  durationMs: number;
  animated: boolean;
  from: "window";
  to: "client";
}>;

export type FeedbackClientBubble = Readonly<{
  speaker: string;
  text: string;
  showAtMs: number;
  hideAtMs: number;
}>;

export type FeedbackDelivery = Readonly<{
  parcel: FeedbackParcel;
  clientBubble: FeedbackClientBubble;
  settlementCents: number;
  lateDays: number;
}>;

export type FeedbackRainCloud = Readonly<{
  label: string;
  startAtMs: number;
  endAtMs: number;
  durationMs: number;
  loop: boolean;
  dropCount: number;
  static: boolean;
  ariaLabel: string;
}>;

export type FeedbackSoundCue = Readonly<{
  cue: SoundCue;
  atMs: number;
  volume: number;
}>;

export type FeedbackMotion = Readonly<{
  reduced: boolean;
  animated: boolean;
  loops: boolean;
}>;

export type ShipFeedbackView = Readonly<{
  projectId: string | null;
  title: string;
  clientName: string;
  phase: FeedbackPhase;
  outcome: FeedbackOutcome;
  score: FeedbackScore | null;
  stamps: readonly FeedbackStamp[];
  critics: readonly FeedbackCriticLine[];
  coins: readonly FeedbackCoin[];
  coinTotalCents: number;
  delivery: FeedbackDelivery | null;
  rainCloud: FeedbackRainCloud | null;
  soundCues: readonly FeedbackSoundCue[];
  motion: FeedbackMotion;
  summary: string;
  lines: readonly string[];
}>;

export type ShipFeedbackOptions = Readonly<{
  reducedMotion?: boolean;
  projectId?: string;
}>;

type Settlement = Readonly<{ cents: number; day: number | null }>;

function settlementFor(state: StudioState, project: StudioProject): Settlement {
  const sourceKey = project.original
    ? `arcade:${project.id}:${project.original.launchDay}`
    : `company:${state.companyId}:contract:${project.contractId}:settlement`;
  const entry = state.ledger.find(
    (item) =>
      item.sourceKey === sourceKey &&
      item.type === (project.original ? "product_sale" : "settlement"),
  );
  if (!entry) return Object.freeze({ cents: 0, day: null });
  return Object.freeze({
    cents: Number.isSafeInteger(entry.cents) ? entry.cents : 0,
    day: Number.isSafeInteger(entry.day) ? entry.day : null,
  });
}

function failedRequiredChecks(project: StudioProject): number {
  if (!project.review) return 0;
  return project.review.checks.filter(
    (check) =>
      project.requiredTestIds.includes(check.id) && check.result !== "pass",
  ).length;
}

function reviewScore(
  checks: readonly StudioCheck[],
  qualityBps: number,
): number {
  if (checks.length === 0) return 0;
  const passed = checks.filter((check) => check.result === "pass").length;
  return Math.round((passed / checks.length) * (qualityBps / 10000) * 100);
}

function outcomeFor(
  project: StudioProject,
  scoreValue: number | null,
  failedRequired: number,
  lateDays: number,
  settlementCents: number,
): FeedbackOutcome {
  if (project.status === "cancelled") return "flop";
  if (project.status === "developing") return "pending";
  if (failedRequired > 0) return "flop";
  if (scoreValue !== null && scoreValue < POOR_SCORE_THRESHOLD) return "flop";
  if (project.status === "delivered") {
    if (lateDays > 0 || settlementCents <= 0) return "flop";
  }
  return "success";
}

function buildStamps(
  checks: readonly StudioCheck[],
  animated: boolean,
): readonly FeedbackStamp[] {
  return Object.freeze(
    checks.map((check, index) => {
      const rollStartMs = animated
        ? index * FEEDBACK_TIMINGS.stampStaggerMs
        : 0;
      const settleAtMs = animated
        ? rollStartMs + FEEDBACK_TIMINGS.stampRollMs
        : 0;
      return Object.freeze({
        id: check.id,
        label: check.label,
        result: check.result,
        rollStartMs,
        settleAtMs,
        rollDurationMs: animated ? FEEDBACK_TIMINGS.stampRollMs : 0,
        animated,
        ariaLabel: `${check.result === "pass" ? "Pass" : "Fail"} stamp: ${check.label}`,
      });
    }),
  );
}

function overallCritic(
  cancelled: boolean,
  failedRequired: number,
  lateDays: number,
  outcome: FeedbackOutcome,
  scoreValue: number | null,
): Readonly<{ line: string; tone: CriticTone }> {
  if (cancelled)
    return Object.freeze({
      line: "The contract was cancelled before it could ship.",
      tone: "critique" as const,
    });
  if (failedRequired > 0)
    return Object.freeze({
      line: "Required checks failed — this build is not ready to ship.",
      tone: "critique" as const,
    });
  if (lateDays > 0)
    return Object.freeze({
      line: "A late ship takes the shine off — the client noticed the delay.",
      tone: "critique" as const,
    });
  if (scoreValue !== null && scoreValue < POOR_SCORE_THRESHOLD)
    return Object.freeze({
      line: "The build ships, but the polish is not there yet.",
      tone: "critique" as const,
    });
  if (outcome === "flop")
    return Object.freeze({
      line: "The build arrived, but the settlement did not land.",
      tone: "critique" as const,
    });
  if (scoreValue !== null && scoreValue >= 85)
    return Object.freeze({
      line: "A confident ship — the kind of polish clients frame on the wall.",
      tone: "praise" as const,
    });
  return Object.freeze({
    line: "Solid work with a little room left for the next pass.",
    tone: "praise" as const,
  });
}

function buildCritics(
  checks: readonly StudioCheck[],
  animated: boolean,
  cancelled: boolean,
  failedRequired: number,
  lateDays: number,
  outcome: FeedbackOutcome,
  scoreValue: number | null,
): readonly FeedbackCriticLine[] {
  if (checks.length === 0) return Object.freeze([]);
  const checkLines = Math.min(checks.length, FEEDBACK_TIMINGS.maxCritics - 1);
  const criticBaseMs = animated
    ? (checks.length - 1) * FEEDBACK_TIMINGS.stampStaggerMs +
      FEEDBACK_TIMINGS.stampRollMs
    : 0;
  const lines: FeedbackCriticLine[] = [];
  for (let index = 0; index < checkLines; index++) {
    const check = checks[index];
    const critic = FICTIONAL_CRITICS[index % FICTIONAL_CRITICS.length];
    const atMs = animated
      ? criticBaseMs + (index + 1) * FEEDBACK_TIMINGS.criticStaggerMs
      : 0;
    lines.push(
      Object.freeze({
        critic,
        line:
          check.result === "pass"
            ? `${check.label} lands clean on the first look.`
            : `${check.label} still fails under the lights.`,
        atMs,
        tone:
          check.result === "pass" ? ("praise" as const) : ("critique" as const),
      }),
    );
  }
  const overall = overallCritic(
    cancelled,
    failedRequired,
    lateDays,
    outcome,
    scoreValue,
  );
  const overallIndex = checkLines;
  lines.push(
    Object.freeze({
      critic: FICTIONAL_CRITICS[overallIndex % FICTIONAL_CRITICS.length],
      line: overall.line,
      atMs: animated
        ? criticBaseMs + (overallIndex + 1) * FEEDBACK_TIMINGS.criticStaggerMs
        : 0,
      tone: overall.tone,
    }),
  );
  return Object.freeze(lines);
}

function buildCoins(
  settlementCents: number,
  baseLaunchMs: number,
  animated: boolean,
): Readonly<{ coins: readonly FeedbackCoin[]; totalCents: number }> {
  if (!Number.isSafeInteger(settlementCents) || settlementCents <= 0)
    return Object.freeze({ coins: Object.freeze([]), totalCents: 0 });
  const count = Math.min(
    MAX_COIN_CUES,
    Math.max(1, Math.ceil(settlementCents / COIN_CHUNK_CENTS)),
  );
  const base = Math.floor(settlementCents / count);
  const remainder = settlementCents - base * count;
  const coins: FeedbackCoin[] = [];
  for (let index = 0; index < count; index++) {
    const amountCents = base + (index < remainder ? 1 : 0);
    const launchAtMs = animated
      ? baseLaunchMs + index * FEEDBACK_TIMINGS.coinStaggerMs
      : 0;
    const landAtMs = animated ? launchAtMs + FEEDBACK_TIMINGS.coinArcMs : 0;
    const arcHeight = animated ? 0.32 + (index % 3) * 0.05 : 0;
    coins.push(
      Object.freeze({
        index,
        amountCents,
        launchAtMs,
        landAtMs,
        tickAtMs: landAtMs,
        arcHeight,
        animated,
        from: "parcel" as const,
        to: "cashJar" as const,
        ariaLabel: `Coin ${index + 1} of ${count}: ${formatCash(amountCents)} into the cash jar`,
      }),
    );
  }
  return Object.freeze({
    coins: Object.freeze(coins),
    totalCents: settlementCents,
  });
}

function buildDelivery(
  project: StudioProject,
  settlementCents: number,
  lateDays: number,
  outcome: FeedbackOutcome,
  animated: boolean,
): Readonly<{ delivery: FeedbackDelivery; parcelLandMs: number }> {
  const parcelLandMs = animated ? FEEDBACK_TIMINGS.parcelDropMs : 0;
  const parcel: FeedbackParcel = Object.freeze({
    label: `Parcel for ${project.clientName}`,
    dropAtMs: 0,
    landAtMs: parcelLandMs,
    durationMs: animated ? FEEDBACK_TIMINGS.parcelDropMs : 0,
    animated,
    from: "window" as const,
    to: "client" as const,
  });
  let text: string;
  if (outcome === "success")
    text = `“${project.title}” landed just as briefed — thank you!`;
  else if (lateDays > 0)
    text = `“${project.title}” arrived late — the wait hurt us.`;
  else
    text = `“${project.title}” arrived, but it is not the polish we hoped for.`;
  const showAtMs = parcelLandMs;
  const clientBubble: FeedbackClientBubble = Object.freeze({
    speaker: project.clientName,
    text,
    showAtMs,
    hideAtMs: showAtMs + FEEDBACK_TIMINGS.clientBubbleMs,
  });
  return Object.freeze({
    delivery: Object.freeze({
      parcel,
      clientBubble,
      settlementCents,
      lateDays,
    }),
    parcelLandMs,
  });
}

function buildRainCloud(
  project: StudioProject,
  animated: boolean,
): FeedbackRainCloud {
  return Object.freeze({
    label: "Flop rain cloud",
    startAtMs: 0,
    endAtMs: animated ? FEEDBACK_TIMINGS.rainCloudMs : 0,
    durationMs: animated ? FEEDBACK_TIMINGS.rainCloudMs : 0,
    loop: animated,
    dropCount: animated ? RAIN_DROP_COUNT : 0,
    static: !animated,
    ariaLabel: `Flop rain cloud over ${project.title}`,
  });
}

function sortCues(
  cues: readonly FeedbackSoundCue[],
): readonly FeedbackSoundCue[] {
  return Object.freeze(
    [...cues]
      .map((cue, order) => ({ cue, order }))
      .sort(
        (left, right) =>
          left.cue.atMs - right.cue.atMs || left.order - right.order,
      )
      .map((entry) => entry.cue),
  );
}

function flopReason(
  cancelled: boolean,
  failedRequired: number,
  lateDays: number,
  scoreValue: number | null,
  settlementCents: number,
): string {
  if (cancelled) return "contract cancelled";
  if (failedRequired > 0) return `${failedRequired} required check(s) failed`;
  if (lateDays > 0) return `delivered ${lateDays} day(s) late`;
  if (scoreValue !== null && scoreValue < POOR_SCORE_THRESHOLD)
    return `score ${scoreValue} below ${POOR_SCORE_THRESHOLD}`;
  if (settlementCents <= 0) return "settlement did not land";
  return "poor outcome";
}

/**
 * Build the frozen stage feedback view from real studio state. `reducedMotion`
 * collapses every animation to time zero and removes loops/drop motion while
 * keeping the same accessible text and sound cue list.
 */
export function shipFeedback(
  state: StudioState,
  options: ShipFeedbackOptions = {},
): ShipFeedbackView {
  const reduced = options.reducedMotion === true;
  const animated = !reduced;
  const project =
    (options.projectId ? findProject(state, options.projectId) : null) ??
    currentProject(state);
  const motion: FeedbackMotion = Object.freeze({
    reduced,
    animated,
    loops: false,
  });

  if (!project) {
    const summary =
      "No project in the studio yet — ship feedback arrives with a review.";
    return Object.freeze({
      projectId: null,
      title: "",
      clientName: "",
      phase: "idle" as const,
      outcome: "idle" as const,
      score: null,
      stamps: Object.freeze([]),
      critics: Object.freeze([]),
      coins: Object.freeze([]),
      coinTotalCents: 0,
      delivery: null,
      rainCloud: null,
      soundCues: Object.freeze([]),
      motion,
      summary,
      lines: Object.freeze(["No project in the studio yet."]),
    });
  }

  const phase: FeedbackPhase = project.status;
  const cancelled = phase === "cancelled";
  const checks = project.review?.checks ?? [];
  const failedRequired = failedRequiredChecks(project);
  const settlement =
    phase === "delivered"
      ? settlementFor(state, project)
      : Object.freeze({ cents: 0, day: null as number | null });
  const lateDays =
    phase === "delivered" && !project.original && settlement.day !== null
      ? Math.max(0, settlement.day - project.deadlineDay)
      : 0;
  const scoreValue =
    project.review !== null && checks.length > 0
      ? reviewScore(checks, project.qualityBps)
      : null;
  const outcome = outcomeFor(
    project,
    scoreValue,
    failedRequired,
    lateDays,
    settlement.cents,
  );
  const score: FeedbackScore | null =
    scoreValue === null
      ? null
      : Object.freeze({
          value: scoreValue,
          max: 100,
          tone: (outcome === "flop" ? "flop" : "success") as FeedbackTone,
          label: `Score ${scoreValue} / 100`,
        });

  const stamps =
    checks.length > 0 ? buildStamps(checks, animated) : Object.freeze([]);
  const critics =
    checks.length > 0
      ? buildCritics(
          checks,
          animated,
          cancelled,
          failedRequired,
          lateDays,
          outcome,
          scoreValue,
        )
      : Object.freeze([]);

  let delivery: FeedbackDelivery | null = null;
  let coins: readonly FeedbackCoin[] = Object.freeze([]);
  let coinTotalCents = 0;
  let deliveryChimeMs: number | null = null;
  if (phase === "delivered") {
    const built = buildDelivery(
      project,
      settlement.cents,
      lateDays,
      outcome,
      animated,
    );
    delivery = built.delivery;
    deliveryChimeMs = built.parcelLandMs;
    const builtCoins = buildCoins(
      settlement.cents,
      built.parcelLandMs,
      animated,
    );
    coins = builtCoins.coins;
    coinTotalCents = builtCoins.totalCents;
  }

  const rainCloud =
    outcome === "flop" ? buildRainCloud(project, animated) : null;
  const loops = animated && rainCloud !== null && rainCloud.loop;
  const finalMotion: FeedbackMotion = Object.freeze({
    reduced,
    animated,
    loops,
  });

  const cueDrafts: FeedbackSoundCue[] = [];
  for (const stamp of stamps)
    cueDrafts.push(
      Object.freeze({
        cue: "stamp_tick" as const,
        atMs: stamp.settleAtMs,
        volume: 0.8,
      }),
    );
  if (delivery && deliveryChimeMs !== null)
    cueDrafts.push(
      Object.freeze({
        cue: "delivery_chime" as const,
        atMs: deliveryChimeMs,
        volume: 1,
      }),
    );
  for (const coin of coins)
    cueDrafts.push(
      Object.freeze({
        cue: "coin_tick" as const,
        atMs: coin.tickAtMs,
        volume: 0.7,
      }),
    );
  if (outcome === "flop")
    cueDrafts.push(
      Object.freeze({ cue: "flop_tone" as const, atMs: 0, volume: 0.9 }),
    );
  const soundCues = sortCues(cueDrafts);

  const lines: string[] = [];
  if (phase === "developing") {
    lines.push(`${project.title} is in development for ${project.clientName}.`);
  }
  if (score) lines.push(score.label);
  for (const stamp of stamps)
    lines.push(
      `${stamp.result === "pass" ? "Passed" : "Failed"}: ${stamp.label}`,
    );
  for (const critic of critics) lines.push(`${critic.critic}: ${critic.line}`);
  if (delivery) {
    lines.push(`Parcel delivered to ${project.clientName}.`);
    lines.push(`${project.clientName}: ${delivery.clientBubble.text}`);
    if (coins.length > 0)
      lines.push(
        `${coins.length} coins into the cash jar: ${formatCash(coinTotalCents)}.`,
      );
    else lines.push("No coins settled on delivery.");
  }
  if (rainCloud)
    lines.push(
      `Flop rain cloud: ${flopReason(cancelled, failedRequired, lateDays, scoreValue, settlement.cents)}.`,
    );

  let summary: string;
  if (cancelled) {
    summary = `${project.title} was cancelled for ${project.clientName}; deposit refunded.`;
  } else if (phase === "developing") {
    summary = `${project.title} is in development for ${project.clientName}; review stamps, critics and coins arrive once it ships.`;
  } else if (phase === "review") {
    summary =
      failedRequired > 0
        ? `Review failed for ${project.title}: ${failedRequired} required check(s) failed, score ${scoreValue ?? 0}/100.`
        : `Review passed for ${project.title}: all required checks green, score ${scoreValue ?? 0}/100.`;
  } else if (phase === "accepted") {
    summary = `${project.title} approved on day ${project.review?.approvedDay ?? state.day} for ${project.clientName}; score ${scoreValue ?? 0}/100, ready to deliver.`;
  } else {
    summary = `${project.title} delivered${lateDays > 0 ? ` ${lateDays} day(s) late` : ""} to ${project.clientName}; ${formatCash(settlement.cents)} settled, score ${scoreValue ?? 0}/100.`;
  }

  return Object.freeze({
    projectId: project.id,
    title: project.title,
    clientName: project.clientName,
    phase,
    outcome,
    score,
    stamps,
    critics,
    coins,
    coinTotalCents,
    delivery,
    rainCloud,
    soundCues,
    motion: finalMotion,
    summary,
    lines: Object.freeze(lines),
  });
}

/**
 * Stable key identifying one distinct ship-feedback moment so a renderer plays
 * its sound cues once per arrival instead of on every state tick.
 */
export function feedbackCueKey(view: ShipFeedbackView): string {
  const stamps = view.stamps
    .map((stamp) => `${stamp.id}:${stamp.result}`)
    .join(",");
  return [
    view.projectId ?? "",
    view.phase,
    view.outcome,
    view.score?.value ?? "",
    view.coinTotalCents,
    view.stamps.length,
    stamps,
  ].join("|");
}
