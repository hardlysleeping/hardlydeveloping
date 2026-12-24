/**
 * Save-scoped dialogue controller for the studio and Wailer.
 *
 * The game owns the beat queue and timing; the gateway is stateless. One
 * request covers a whole beat with the full cast, the response is validated
 * once by the core parsers, and lines are emitted through the timeline. Any
 * missing provider, rejected request or invalid response falls back to the
 * deterministic local dialogue so the game never waits on the network.
 */

import {
  buildDialogueRequest,
  chatBeat,
  dialogueBeats,
  fallbackDialogue,
  parseChatInput,
  parseDialogueResponse,
  timelineSchedule,
  type DialogueBeat,
  type DialogueChatTarget,
  type DialogueLine,
  type DialogueRequest,
} from "../../../../packages/core/src/dialogue.ts";
import type { StudioState } from "../../../../packages/core/src/studio.ts";
import { wailerSeedPosts } from "./wailer.ts";

export type DialogueSource = "provider" | "local";

export type DialogueStoredLine = Readonly<
  DialogueLine & {
    id: string;
    name: string;
    handle: string;
    role: string;
    source: DialogueSource;
    atDay: number;
  }
>;

export type DialogueBubble = Readonly<{
  speaker: string;
  name: string;
  text: string;
  source: DialogueSource;
}>;

export type DialogueSnapshot = Readonly<{
  world: readonly DialogueStoredLine[];
  posts: readonly DialogueStoredLine[];
  bubbles: readonly DialogueBubble[];
  unread: boolean;
  chatBusy: boolean;
}>;

export type DialogueStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type DialogueTimers = {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
};

export type DialogueControllerOptions = {
  fetch?: typeof fetch;
  storage?: DialogueStorage | null;
  timers?: DialogueTimers;
  randomUUID?: () => string;
  bubbleMs?: number;
};

const MAX_WORLD = 40;
const MAX_POSTS = 50;
const MAX_SEEN = 200;
const MAX_AMBIENT_PENDING = 3;
const MAX_BUBBLES = 2;
const DEFAULT_BUBBLE_MS = 4500;
const STORAGE_PREFIX = "hd-dialogue-v1:";

export function dialogueStorageKey(saveId: string): string {
  return STORAGE_PREFIX + saveId;
}

type QueueEntry = {
  beat: DialogueBeat;
  requestId?: string;
};

type LoadedHistory = {
  world: DialogueStoredLine[];
  posts: DialogueStoredLine[];
  seen: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSource(value: unknown): value is DialogueSource {
  return value === "provider" || value === "local";
}

function sanitizeLine(value: unknown): DialogueStoredLine | null {
  if (!isRecord(value)) return null;
  const {
    id,
    speaker,
    text,
    afterMs,
    channel,
    name,
    handle,
    role,
    source,
    atDay,
  } = value;
  if (
    typeof id !== "string" ||
    typeof speaker !== "string" ||
    typeof text !== "string" ||
    typeof afterMs !== "number" ||
    !Number.isFinite(afterMs) ||
    afterMs < 0 ||
    (channel !== "bubble" && channel !== "world" && channel !== "wailer") ||
    typeof name !== "string" ||
    typeof handle !== "string" ||
    typeof role !== "string" ||
    !isSource(source) ||
    typeof atDay !== "number" ||
    !Number.isFinite(atDay)
  ) {
    return null;
  }
  return Object.freeze({
    id,
    speaker,
    text,
    afterMs,
    channel,
    name,
    handle,
    role,
    source,
    atDay,
  });
}

function sanitizeLines(
  value: unknown,
  cap: number,
  keep: "newest" | "oldest",
): DialogueStoredLine[] {
  if (!Array.isArray(value)) return [];
  const lines: DialogueStoredLine[] = [];
  for (const item of value) {
    const line = sanitizeLine(item);
    if (line) lines.push(line);
  }
  if (lines.length <= cap) return lines;
  return keep === "newest"
    ? lines.slice(lines.length - cap)
    : lines.slice(0, cap);
}

function defaultStorage(): DialogueStorage | null {
  try {
    if (typeof globalThis.localStorage === "undefined") return null;
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function defaultTimers(): DialogueTimers {
  return {
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id) => {
      globalThis.clearTimeout(id as ReturnType<typeof setTimeout>);
    },
  };
}

function defaultRandomUUID(): string {
  try {
    if (
      typeof globalThis.crypto !== "undefined" &&
      typeof globalThis.crypto.randomUUID === "function"
    ) {
      return globalThis.crypto.randomUUID();
    }
  } catch {
    // fall through to the manual formatter
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function defaultFetch(): typeof fetch {
  if (typeof globalThis.fetch === "function") {
    return globalThis.fetch.bind(globalThis);
  }
  return (() =>
    Promise.reject(Error("fetch is not available"))) as typeof fetch;
}

function snapshotOf(
  world: readonly DialogueStoredLine[],
  posts: readonly DialogueStoredLine[],
  bubbles: readonly DialogueBubble[],
  unread: boolean,
  chatBusy: boolean,
): DialogueSnapshot {
  return Object.freeze({
    world: Object.freeze([...world]),
    posts: Object.freeze([...posts]),
    bubbles: Object.freeze([...bubbles]),
    unread,
    chatBusy,
  });
}

export class DialogueController {
  private readonly fetchImpl: typeof fetch;
  private readonly storage: DialogueStorage | null;
  private readonly timers: DialogueTimers;
  private readonly randomUUIDImpl: () => string;
  private readonly bubbleMs: number;
  private readonly listeners = new Set<(snapshot: DialogueSnapshot) => void>();

  private snapshotValue: DialogueSnapshot = snapshotOf(
    [],
    [],
    [],
    false,
    false,
  );
  private saveId: string | null = null;
  private session = "";
  private currentState: StudioState | null = null;
  private generation = 0;

  private world: DialogueStoredLine[] = [];
  private posts: DialogueStoredLine[] = [];
  private seen = new Set<string>();
  private bubbles = new Map<
    string,
    { bubble: DialogueBubble; timer: unknown }
  >();
  private timeoutIds = new Set<unknown>();
  private abort: AbortController | null = null;

  private pending: QueueEntry[] = [];
  private chatEntry: QueueEntry | null = null;
  private inFlight: { beat: DialogueBeat; requestId: string } | null = null;
  private chatBusy = false;
  private unread = false;
  private wailerOpen = false;

  constructor(options: DialogueControllerOptions = {}) {
    this.fetchImpl = options.fetch ?? defaultFetch();
    this.storage =
      options.storage === undefined ? defaultStorage() : options.storage;
    this.timers = options.timers ?? defaultTimers();
    this.randomUUIDImpl = options.randomUUID ?? defaultRandomUUID;
    this.bubbleMs =
      typeof options.bubbleMs === "number" && Number.isFinite(options.bubbleMs)
        ? Math.max(0, options.bubbleMs)
        : DEFAULT_BUBBLE_MS;
  }

  get snapshot(): DialogueSnapshot {
    return this.snapshotValue;
  }

  subscribe(listener: (snapshot: DialogueSnapshot) => void): () => void {
    this.listeners.add(listener);
    try {
      listener(this.snapshotValue);
    } catch {
      // A listener error must never break another subscriber or playback.
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Switch or reload the save: discards live playback and loads its history. */
  setSave(saveId: string, state: StudioState, session: string): void {
    this.invalidateRuntime();
    this.saveId = saveId;
    this.session = typeof session === "string" ? session : "";
    this.currentState = state;
    this.wailerOpen = false;
    this.unread = false;
    this.chatBusy = false;
    this.pending = [];
    this.chatEntry = null;
    this.inFlight = null;
    this.bubbles.clear();

    const loaded = this.load(saveId);
    this.world = loaded.world;
    this.posts = loaded.posts;
    this.seen = new Set(loaded.seen);
    if (this.posts.length === 0) {
      this.posts = [...wailerSeedPosts];
    }
    this.persist();
    this.publish();
  }

  /** Derive dialogue beats from a successful studio state transition. */
  transition(before: StudioState, after: StudioState): void {
    if (!this.saveId) {
      this.currentState = after;
      return;
    }
    this.currentState = after;
    const beats = dialogueBeats(before, after);
    if (beats.length === 0) return;
    let enqueued = false;
    for (const beat of beats) {
      if (this.seen.has(beat.key)) continue;
      this.markSeen(beat.key);
      if (this.pending.length >= MAX_AMBIENT_PENDING) {
        this.pending.shift();
      }
      this.pending.push({ beat });
      enqueued = true;
    }
    if (enqueued) {
      this.persist();
    }
    this.pump();
  }

  /** Queue the player's chat line with a target; false when not accepted. */
  sendChat(target: DialogueChatTarget, playerLine: string): boolean {
    if (!this.saveId || !this.currentState || this.chatBusy) return false;
    const trimmed = parseChatInput(playerLine);
    if (trimmed === null) return false;
    const requestId = this.makeJobId();
    const beat = chatBeat(requestId, target, trimmed);
    if (this.seen.has(beat.key)) return false;
    this.markSeen(beat.key);
    this.chatEntry = { beat, requestId };
    this.chatBusy = true;
    this.publish();
    this.persist();
    this.pump();
    return true;
  }

  setWailerOpen(open: boolean): void {
    this.wailerOpen = Boolean(open);
    if (this.wailerOpen && this.unread) {
      this.unread = false;
      this.publish();
    }
  }

  dispose(): void {
    this.invalidateRuntime();
    this.pending = [];
    this.chatEntry = null;
    this.inFlight = null;
    this.listeners.clear();
  }

  // ---- Runtime lifecycle ----

  private invalidateRuntime(): void {
    this.generation += 1;
    if (this.abort) {
      try {
        this.abort.abort();
      } catch {
        // ignore abort failures
      }
      this.abort = null;
    }
    for (const id of [...this.timeoutIds]) {
      this.clearTimer(id);
    }
    this.timeoutIds.clear();
  }

  private scheduleTimeout(fn: () => void, ms: number): unknown {
    const id = this.timers.setTimeout(
      () => {
        this.timeoutIds.delete(id);
        fn();
      },
      Math.max(0, ms),
    );
    this.timeoutIds.add(id);
    return id;
  }

  private clearTimer(id: unknown): void {
    this.timeoutIds.delete(id);
    try {
      this.timers.clearTimeout(id);
    } catch {
      // ignore timer cancellation failures
    }
  }

  private makeJobId(): string {
    return "job_" + this.randomUUIDImpl();
  }

  private markSeen(key: string): void {
    this.seen.add(key);
    while (this.seen.size > MAX_SEEN) {
      const oldest = this.seen.values().next().value;
      if (oldest === undefined) break;
      this.seen.delete(oldest);
    }
  }

  // ---- Persistence ----

  private load(saveId: string): LoadedHistory {
    const empty: LoadedHistory = { world: [], posts: [], seen: [] };
    if (!this.storage || !saveId) return empty;
    let raw: string | null;
    try {
      raw = this.storage.getItem(dialogueStorageKey(saveId));
    } catch {
      return empty;
    }
    if (!raw) return empty;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return empty;
    }
    if (!isRecord(parsed) || parsed.version !== 1) return empty;
    const world = sanitizeLines(parsed.world, MAX_WORLD, "newest");
    const posts = sanitizeLines(parsed.posts, MAX_POSTS, "oldest");
    const seen: string[] = [];
    if (Array.isArray(parsed.seen)) {
      for (const item of parsed.seen) {
        if (typeof item === "string") seen.push(item);
      }
    }
    return {
      world,
      posts,
      seen: seen.slice(Math.max(0, seen.length - MAX_SEEN)),
    };
  }

  private persist(): void {
    if (!this.storage || !this.saveId) return;
    const payload = JSON.stringify({
      version: 1,
      world: this.world,
      posts: this.posts,
      seen: [...this.seen],
    });
    try {
      this.storage.setItem(dialogueStorageKey(this.saveId), payload);
    } catch {
      // Persistence is best-effort; storage errors must not stop playback.
    }
  }

  private publish(): void {
    this.snapshotValue = snapshotOf(
      this.world,
      this.posts,
      Array.from(this.bubbles.values(), (entry) => entry.bubble),
      this.unread,
      this.chatBusy,
    );
    for (const listener of [...this.listeners]) {
      try {
        listener(this.snapshotValue);
      } catch {
        // listener errors are isolated
      }
    }
  }

  // ---- Queue and provider request ----

  private pump(): void {
    if (!this.saveId || this.inFlight) return;
    let entry: QueueEntry | undefined;
    if (this.chatEntry) {
      entry = this.chatEntry;
      this.chatEntry = null;
    } else {
      entry = this.pending.shift();
    }
    if (!entry || !this.currentState) return;

    const state = this.currentState;
    const requestId = entry.requestId ?? this.makeJobId();
    const run = this.generation;
    let request: DialogueRequest;
    try {
      request = buildDialogueRequest(state, entry.beat, {
        id: requestId,
        recent: this.world.map((line) => ({
          speaker: line.speaker,
          text: line.text,
        })),
      });
    } catch {
      this.failWithoutLines(entry.beat, run);
      return;
    }

    this.inFlight = { beat: entry.beat, requestId };

    if (!this.session) {
      let lines: readonly DialogueLine[] | null = null;
      try {
        lines = fallbackDialogue(request);
      } catch {
        lines = null;
      }
      if (!lines || lines.length === 0) {
        this.failWithoutLines(entry.beat, run);
        return;
      }
      this.play(request, lines, "local", run);
      return;
    }

    const abort = new AbortController();
    this.abort = abort;
    let fetchPromise: Promise<Response>;
    try {
      fetchPromise = this.fetchImpl("/api/dialogue", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Session": this.session,
        },
        body: JSON.stringify(request),
        signal: abort.signal,
      });
    } catch (error) {
      fetchPromise = Promise.reject(error);
    }

    fetchPromise
      .then(async (response) => {
        if (run !== this.generation) return null;
        if (!response.ok) return null;
        const envelope: unknown = await response.json();
        if (run !== this.generation) return null;
        if (!isRecord(envelope) || envelope.id !== request.id) return null;
        try {
          return parseDialogueResponse(
            { lines: envelope.lines },
            request.cast,
            request.kind,
            request.targetId,
          );
        } catch {
          return null;
        }
      })
      .catch(() => null)
      .then((parsed) => {
        if (run !== this.generation) return;
        if (this.abort === abort) this.abort = null;
        let lines: readonly DialogueLine[] | null = parsed;
        let source: DialogueSource = "provider";
        if (!lines) {
          source = "local";
          try {
            lines = fallbackDialogue(request);
          } catch {
            lines = null;
          }
        }
        if (!lines || lines.length === 0) {
          this.failWithoutLines(entry!.beat, run);
          return;
        }
        this.play(request, lines, source, run);
      });
  }

  private failWithoutLines(beat: DialogueBeat, run: number): void {
    if (run !== this.generation) return;
    this.inFlight = null;
    if (beat.kind === "chat") {
      this.chatBusy = false;
      this.publish();
      this.persist();
    }
    this.pump();
  }

  // ---- Playback ----

  private play(
    request: DialogueRequest,
    lines: readonly DialogueLine[],
    source: DialogueSource,
    run: number,
  ): void {
    let offsets: readonly number[];
    try {
      offsets = timelineSchedule(lines);
    } catch {
      this.failWithoutLines(
        {
          key: request.id,
          kind: request.kind,
          trigger: request.trigger,
          projectId: null,
        },
        run,
      );
      return;
    }
    lines.forEach((line, index) => {
      const at = offsets[index] ?? 0;
      const storedId = index === 0 ? request.id : `${request.id}:${index}`;
      this.scheduleTimeout(() => {
        if (run !== this.generation) return;
        this.emitLine(request, line, source, run, storedId);
        const last = index === lines.length - 1;
        if (last) {
          this.inFlight = null;
          if (request.kind === "chat") this.chatBusy = false;
        }
        this.publish();
        this.persist();
        if (last) {
          this.pump();
        }
      }, at);
    });
  }

  private emitLine(
    request: DialogueRequest,
    line: DialogueLine,
    source: DialogueSource,
    run: number,
    storedId: string,
  ): void {
    const member = request.cast.find((entry) => entry.id === line.speaker);
    const stored: DialogueStoredLine = Object.freeze({
      id: storedId,
      speaker: line.speaker,
      text: line.text,
      afterMs: line.afterMs,
      channel: line.channel,
      name: member?.name ?? "Port Juniper",
      handle: member?.handle ?? "port_juniper",
      role: member?.role ?? "Port Juniper",
      source,
      atDay: this.currentState?.day ?? 1,
    });

    if (line.channel === "wailer") {
      this.posts.unshift(stored);
      if (this.posts.length > MAX_POSTS) this.posts.length = MAX_POSTS;
      if (!this.wailerOpen) this.unread = true;
      return;
    }

    this.world.push(stored);
    if (this.world.length > MAX_WORLD) {
      this.world.splice(0, this.world.length - MAX_WORLD);
    }
    if (line.channel === "bubble") {
      this.addBubble(stored, run);
    }
  }

  private addBubble(line: DialogueStoredLine, run: number): void {
    const bubble: DialogueBubble = Object.freeze({
      speaker: line.speaker,
      name: line.name,
      text: line.text,
      source: line.source,
    });
    const existing = this.bubbles.get(line.speaker);
    if (existing) {
      this.clearTimer(existing.timer);
      this.bubbles.delete(line.speaker);
    }
    while (this.bubbles.size >= MAX_BUBBLES) {
      const firstKey = this.bubbles.keys().next().value;
      if (firstKey === undefined) break;
      const first = this.bubbles.get(firstKey);
      if (first) this.clearTimer(first.timer);
      this.bubbles.delete(firstKey);
    }
    const timer = this.scheduleTimeout(() => {
      if (run !== this.generation) return;
      const current = this.bubbles.get(line.speaker);
      if (!current || current.bubble !== bubble) return;
      this.bubbles.delete(line.speaker);
      this.publish();
    }, this.bubbleMs);
    this.bubbles.set(line.speaker, { bubble, timer });
  }
}
