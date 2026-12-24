/**
 * Shared dialogue contract for studio chatter and the Wailer town feed.
 *
 * One well-formed request covers a whole beat (cast, facts, target, recent
 * lines) and the provider replies with one ordered line timeline that the game
 * validates once and plays directly. Pure and deterministic: no DOM, fetch,
 * clocks, storage, randomness or StudioState mutation.
 */

export const MAX_CAST = 8;
export const MAX_LINES = 8;
export const MAX_SOCIAL_POSTS = 6;
export const MAX_TEXT = 180;
export const MAX_PLAYER_LINE = 240;
export const MAX_AFTER_MS = 8000;
export const MAX_TIMELINE_MS = 20000;
export const MAX_RECENT = 4;
export const MAX_FACTS_JSON = 1200;
export const MAX_PERSONA = 120;
export const MAX_REQUEST_BYTES = 4096;

export const DIALOGUE_CHANNELS = ["bubble", "world", "wailer"] as const;
export type DialogueChannel = (typeof DIALOGUE_CHANNELS)[number];

export type DialogueKind = "beat" | "chat" | "social";
export type DialogueTrigger =
  "requirements" | "review" | "delivery" | "release" | "chat";
export type DialogueOutcome = "hit" | "solid" | "miss";

export type DialogueCastMember = Readonly<{
  id: string;
  name: string;
  handle: string;
  role: string;
  persona: string;
  channels: readonly DialogueChannel[];
}>;

export type DialogueFactsProject = Readonly<{
  title: string;
  kind: string;
  client: string;
  need: string;
  constraints: readonly string[];
  requiredFeatures: readonly string[];
  deadlineDay: number;
  remainingWorkPoints: number;
  qualityPercent: number;
  staff: readonly string[];
}>;

export type DialogueFactsReception = Readonly<{
  outcome: DialogueOutcome;
  score: number | null;
  clientReply: string;
  failedChecks: readonly string[];
}>;

export type DialogueFacts = Readonly<{
  day: number;
  week: number;
  original?: true;
  title?: string;
  project?: DialogueFactsProject;
  reception?: DialogueFactsReception;
}>;

export type DialogueRecentLine = Readonly<{
  speaker: string;
  text: string;
}>;

export type DialogueRequest = Readonly<{
  id: string;
  kind: DialogueKind;
  trigger: DialogueTrigger;
  cast: readonly DialogueCastMember[];
  facts: DialogueFacts;
  recent?: readonly DialogueRecentLine[];
  targetId?: string;
  playerLine?: string;
}>;

export type DialogueLine = Readonly<{
  speaker: string;
  text: string;
  afterMs: number;
  channel: DialogueChannel;
}>;

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const JOB_ID = /^job_[a-f0-9-]{36}$/;
const CAST_ID = /^[a-z][a-z0-9_]{1,31}$/;
const HANDLE = /^[a-z0-9_]{2,18}$/;
const MAX_FACT_LIST = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, where: string): Record<string, unknown> {
  if (!isRecord(value)) throw Error(where + " must be an object");
  return value;
}

function assertKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  where: string,
) {
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw Error(`${where}: unknown key ${key}`);
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) throw Error(`${where}: missing key ${key}`);
  }
}

function plainString(value: unknown, where: string, maxLength: number): string {
  if (typeof value !== "string") throw Error(`${where} must be a string`);
  if (value.trim().length === 0) throw Error(`${where} must not be empty`);
  if (value.length > maxLength)
    throw Error(`${where} must be at most ${maxLength} characters`);
  if (CONTROL_CHARS.test(value))
    throw Error(`${where} must not contain control characters`);
  return value;
}

function stringList(
  value: unknown,
  where: string,
  maxItems: number,
  itemMax = MAX_TEXT,
): string[] {
  if (!Array.isArray(value)) throw Error(`${where} must be a list`);
  if (value.length > maxItems)
    throw Error(`${where} must have at most ${maxItems} items`);
  return value.map((item, index) =>
    plainString(item, `${where}[${index}]`, itemMax),
  );
}

function integer(
  value: unknown,
  where: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    throw Error(`${where} must be an integer from ${min} to ${max}`);
  return value;
}

function oneOf<T extends string>(
  value: unknown,
  options: readonly T[],
  where: string,
): T {
  if (typeof value !== "string" || !options.includes(value as T))
    throw Error(`${where} is not recognised`);
  return value as T;
}

/** UTF-8 byte length of a JSON string without relying on browser APIs. */
function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value as Record<string, unknown>))
      deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function parseCastMember(raw: unknown, where: string): DialogueCastMember {
  const value = requireRecord(raw, where);
  assertKeys(
    value,
    ["id", "name", "handle", "role", "persona", "channels"],
    [],
    where,
  );
  const id = value.id;
  if (typeof id !== "string" || !CAST_ID.test(id))
    throw Error(`${where}.id must be a lowercase cast id`);
  const handle = value.handle;
  if (typeof handle !== "string" || !HANDLE.test(handle))
    throw Error(`${where}.handle must match [a-z0-9_]{2,18}`);
  if (!Array.isArray(value.channels) || value.channels.length === 0)
    throw Error(`${where}.channels must list at least one channel`);
  const channels: DialogueChannel[] = [];
  for (const [index, channel] of value.channels.entries()) {
    const parsed = oneOf(
      channel,
      DIALOGUE_CHANNELS,
      `${where}.channels[${index}]`,
    );
    if (channels.includes(parsed))
      throw Error(`${where}.channels must not contain duplicates`);
    channels.push(parsed);
  }
  return {
    id,
    name: plainString(value.name, `${where}.name`, MAX_TEXT),
    handle,
    role: plainString(value.role, `${where}.role`, MAX_TEXT),
    persona: plainString(value.persona, `${where}.persona`, MAX_PERSONA),
    channels,
  };
}

function parseCast(raw: unknown): DialogueCastMember[] {
  if (!Array.isArray(raw)) throw Error("cast must be a list");
  if (raw.length === 0 || raw.length > MAX_CAST)
    throw Error(`cast must contain 1 to ${MAX_CAST} members`);
  const cast = raw.map((member, index) =>
    parseCastMember(member, `cast[${index}]`),
  );
  const ids = new Set<string>();
  const handles = new Set<string>();
  for (const member of cast) {
    if (ids.has(member.id)) throw Error("cast ids must be unique");
    if (handles.has(member.handle)) throw Error("cast handles must be unique");
    ids.add(member.id);
    handles.add(member.handle);
  }
  return cast;
}

function parseProjectFacts(raw: unknown): DialogueFactsProject {
  const value = requireRecord(raw, "facts.project");
  assertKeys(
    value,
    [
      "title",
      "kind",
      "client",
      "need",
      "constraints",
      "requiredFeatures",
      "deadlineDay",
      "remainingWorkPoints",
      "qualityPercent",
      "staff",
    ],
    [],
    "facts.project",
  );
  return {
    title: plainString(value.title, "facts.project.title", MAX_TEXT),
    kind: plainString(value.kind, "facts.project.kind", MAX_TEXT),
    client: plainString(value.client, "facts.project.client", MAX_TEXT),
    need: plainString(value.need, "facts.project.need", MAX_TEXT),
    constraints: stringList(
      value.constraints,
      "facts.project.constraints",
      MAX_FACT_LIST,
    ),
    requiredFeatures: stringList(
      value.requiredFeatures,
      "facts.project.requiredFeatures",
      MAX_FACT_LIST,
    ),
    deadlineDay: integer(value.deadlineDay, "facts.project.deadlineDay", 1),
    remainingWorkPoints: integer(
      value.remainingWorkPoints,
      "facts.project.remainingWorkPoints",
      0,
    ),
    qualityPercent: integer(
      value.qualityPercent,
      "facts.project.qualityPercent",
      0,
      100,
    ),
    staff: stringList(value.staff, "facts.project.staff", MAX_CAST),
  };
}

function parseReceptionFacts(raw: unknown): DialogueFactsReception {
  const value = requireRecord(raw, "facts.reception");
  assertKeys(
    value,
    ["outcome", "score", "clientReply", "failedChecks"],
    [],
    "facts.reception",
  );
  const score =
    value.score === null
      ? null
      : integer(value.score, "facts.reception.score", 0, 100);
  return {
    outcome: oneOf(
      value.outcome,
      ["hit", "solid", "miss"] as const,
      "facts.reception.outcome",
    ),
    score,
    clientReply: plainString(
      value.clientReply,
      "facts.reception.clientReply",
      MAX_TEXT,
    ),
    failedChecks: stringList(
      value.failedChecks,
      "facts.reception.failedChecks",
      MAX_FACT_LIST,
    ),
  };
}

function parseFacts(raw: unknown): DialogueFacts {
  const value = requireRecord(raw, "facts");
  assertKeys(
    value,
    ["day", "week"],
    ["original", "title", "project", "reception"],
    "facts",
  );
  const day = integer(value.day, "facts.day", 1);
  const week = integer(value.week, "facts.week", 1);
  const original = Object.hasOwn(value, "original")
    ? value.original
    : undefined;
  if (original !== undefined && original !== true)
    throw Error("facts.original must be true when present");
  if (
    original === true &&
    (Object.hasOwn(value, "project") || Object.hasOwn(value, "reception"))
  )
    throw Error("original release facts cannot carry project or reception");
  const facts: DialogueFacts = {
    day,
    week,
    ...(original === true ? { original: true as const } : {}),
    ...(Object.hasOwn(value, "title")
      ? { title: plainString(value.title, "facts.title", MAX_TEXT) }
      : {}),
    ...(Object.hasOwn(value, "project")
      ? { project: parseProjectFacts(value.project) }
      : {}),
    ...(Object.hasOwn(value, "reception")
      ? { reception: parseReceptionFacts(value.reception) }
      : {}),
  };
  if (utf8ByteLength(JSON.stringify(facts)) > MAX_FACTS_JSON)
    throw Error(`facts must serialize to at most ${MAX_FACTS_JSON} bytes`);
  return facts;
}

function parseRecent(
  raw: unknown,
  castIds: ReadonlySet<string>,
): DialogueRecentLine[] {
  if (!Array.isArray(raw)) throw Error("recent must be a list");
  if (raw.length > MAX_RECENT)
    throw Error(`recent must have at most ${MAX_RECENT} lines`);
  return raw.map((item, index) => {
    const where = `recent[${index}]`;
    const value = requireRecord(item, where);
    assertKeys(value, ["speaker", "text"], [], where);
    if (typeof value.speaker !== "string" || !castIds.has(value.speaker))
      throw Error(`${where}.speaker must be a cast id from this request`);
    return {
      speaker: value.speaker,
      text: plainString(value.text, `${where}.text`, MAX_TEXT),
    };
  });
}

const TRIGGER_KIND: Readonly<Record<DialogueTrigger, DialogueKind>> = {
  requirements: "beat",
  review: "beat",
  delivery: "beat",
  release: "social",
  chat: "chat",
};

export function parseDialogueRequest(raw: unknown): DialogueRequest {
  const value = requireRecord(raw, "request");
  assertKeys(
    value,
    ["id", "kind", "trigger", "cast", "facts"],
    ["recent", "targetId", "playerLine"],
    "request",
  );
  const id = value.id;
  if (typeof id !== "string" || !JOB_ID.test(id))
    throw Error("request.id must look like job_<uuid>");
  const kind = oneOf(
    value.kind,
    ["beat", "chat", "social"] as const,
    "request.kind",
  );
  const trigger = oneOf(
    value.trigger,
    ["requirements", "review", "delivery", "release", "chat"] as const,
    "request.trigger",
  );
  if (TRIGGER_KIND[trigger] !== kind)
    throw Error("request.kind does not match request.trigger");
  const cast = parseCast(value.cast);
  const facts = parseFacts(value.facts);
  const castIds = new Set(cast.map((member) => member.id));
  const recent = Object.hasOwn(value, "recent")
    ? parseRecent(value.recent, castIds)
    : undefined;

  if (kind === "chat") {
    if (!Object.hasOwn(value, "targetId"))
      throw Error("chat requests require targetId");
    if (typeof value.targetId !== "string" || !castIds.has(value.targetId))
      throw Error("request.targetId must be a cast id from this request");
    if (!Object.hasOwn(value, "playerLine"))
      throw Error("chat requests require playerLine");
    const playerLine = parseChatInput(value.playerLine);
    if (playerLine === null)
      throw Error("request.playerLine must be a valid one-line message");
    return deepFreeze({
      id,
      kind,
      trigger,
      cast,
      facts,
      ...(recent ? { recent } : {}),
      targetId: value.targetId,
      playerLine,
    });
  }

  if (Object.hasOwn(value, "targetId") || Object.hasOwn(value, "playerLine"))
    throw Error("targetId and playerLine are only valid for chat requests");
  return deepFreeze({
    id,
    kind,
    trigger,
    cast,
    facts,
    ...(recent ? { recent } : {}),
  });
}

export function parseDialogueResponse(
  raw: unknown,
  cast: readonly DialogueCastMember[],
  kind: DialogueKind,
  targetId?: string,
): readonly DialogueLine[] {
  oneOf(kind, ["beat", "chat", "social"] as const, "kind");
  const byId = new Map<string, DialogueCastMember>();
  for (const member of cast) {
    if (byId.has(member.id)) throw Error("cast ids must be unique");
    byId.set(member.id, member);
  }
  if (kind === "chat") {
    if (typeof targetId !== "string" || !byId.has(targetId))
      throw Error("chat responses need a targetId in the cast");
  }

  const value = requireRecord(raw, "response");
  assertKeys(value, ["lines"], [], "response");
  if (!Array.isArray(value.lines)) throw Error("response.lines must be a list");
  if (kind === "social") {
    if (value.lines.length < 2 || value.lines.length > MAX_SOCIAL_POSTS)
      throw Error(`social responses need 2 to ${MAX_SOCIAL_POSTS} lines`);
  } else if (value.lines.length < 1 || value.lines.length > MAX_LINES) {
    throw Error(`responses need 1 to ${MAX_LINES} lines`);
  }

  const lines: DialogueLine[] = [];
  let elapsed = 0;
  for (const [index, item] of value.lines.entries()) {
    const where = `lines[${index}]`;
    const entry = requireRecord(item, where);
    assertKeys(entry, ["speaker", "text", "afterMs", "channel"], [], where);
    const speaker = entry.speaker;
    if (typeof speaker !== "string" || !byId.has(speaker))
      throw Error(`${where}.speaker must be a cast id from this request`);
    const member = byId.get(speaker)!;
    const channel = oneOf(entry.channel, DIALOGUE_CHANNELS, `${where}.channel`);
    if (kind === "social" && channel !== "wailer")
      throw Error(`${where}.channel must be wailer for social posts`);
    if (kind !== "social" && channel === "wailer")
      throw Error(`${where}.channel must be bubble or world`);
    if (!member.channels.includes(channel))
      throw Error(`${where}.channel is not allowed for ${speaker}`);
    const afterMs = integer(entry.afterMs, `${where}.afterMs`, 0);
    if (index === 0 && afterMs !== 0)
      throw Error(`${where}.afterMs must be 0 for the first line`);
    if (index > 0 && afterMs > MAX_AFTER_MS)
      throw Error(`${where}.afterMs must be at most ${MAX_AFTER_MS}`);
    elapsed += afterMs;
    if (elapsed > MAX_TIMELINE_MS)
      throw Error(`timeline must stay within ${MAX_TIMELINE_MS} ms`);
    lines.push({
      speaker,
      text: plainString(entry.text, `${where}.text`, MAX_TEXT),
      afterMs,
      channel,
    });
  }
  if (kind === "chat" && !lines.some((line) => line.speaker === targetId))
    throw Error("chat responses must include a line from targetId");
  return deepFreeze(lines);
}

export function parseChatInput(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_PLAYER_LINE) return null;
  if (CONTROL_CHARS.test(trimmed)) return null;
  return trimmed;
}

export function timelineSchedule(
  lines: readonly Pick<DialogueLine, "afterMs">[],
): readonly number[] {
  let at = 0;
  const schedule: number[] = [];
  for (const line of lines) {
    if (!Number.isSafeInteger(line.afterMs) || line.afterMs < 0)
      throw Error("afterMs must be a non-negative integer");
    at += line.afterMs;
    schedule.push(at);
  }
  return Object.freeze(schedule);
}

// ---- Cast, facts, request building and local fallbacks ----

import { staffRoster } from "./staff.ts";
import { FICTIONAL_CRITICS, receptions } from "./reception.ts";
import {
  activeProject,
  currentProject,
  findProject,
  type StudioProject,
  type StudioState,
} from "./studio.ts";

export type DialogueBeat = Readonly<{
  key: string;
  kind: DialogueKind;
  trigger: DialogueTrigger;
  projectId: string | null;
  targetId?: string;
  playerLine?: string;
}>;

export type DialogueChatTarget = Readonly<{
  id: string;
  name: string;
  role: string;
  projectId: string | null;
}>;

const CLEAN_CONTROLS = /[\u0000-\u001f\u007f]+/g;
const MAX_PERSONA_TRIMMED = 80;

function cleanLine(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(CLEAN_CONTROLS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trimEnd();
}

function requiredLine(
  value: unknown,
  fallback: string,
  maxLength = MAX_TEXT,
): string {
  return cleanLine(value, maxLength) || fallback;
}

function cleanList(value: unknown, maxItems: number): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const raw of value) {
    const item = cleanLine(raw, MAX_TEXT);
    if (item) items.push(item);
    if (items.length >= maxItems) break;
  }
  return items;
}

const STAFF_PERSONA: Readonly<Record<string, string>> = Object.freeze({
  stf_founder:
    "Calm generalist who keeps handover clear and the team steady under deadlines.",
  dev: "Focused builder with clean estimates and steady, testable commits.",
  qa: "Careful tester who checks rough edges and names exact steps to reproduce.",
  lead: "Practical producer who protects the schedule and keeps scope honest.",
});

const STAFF_HANDLE: Readonly<Record<string, string>> = Object.freeze({
  stf_founder: "avery_chen",
  dev: "noor_vega",
  qa: "kit_ellis",
  lead: "rei_park",
});

function staffMember(person: {
  id: string;
  name: string;
  role: string;
}): DialogueCastMember {
  const id = person.id;
  const persona =
    STAFF_PERSONA[id] ??
    "Studio teammate who cares about clear handover and steady work.";
  return {
    id,
    name: cleanLine(person.name, MAX_TEXT) || "Studio teammate",
    handle: STAFF_HANDLE[id] ?? "studio_teammate",
    role: cleanLine(person.role, MAX_TEXT) || "Studio",
    persona,
    channels: ["bubble", "world"],
  };
}

const TOWN_PERSONA: readonly string[] = Object.freeze([
  "Reviews town launches closely and says what actually shipped.",
  "Skeptical critic who still gives careful work its due.",
  "Late-night critic watching small studios and plucky bets.",
  "Booth regular who likes a confident first impression.",
  "Follows town launches over coffee and tells the neighbours.",
  "Hears every commuter's take on the town's newest releases.",
]);

const TOWN_IDS = [
  "mara_quill",
  "ivo_glass",
  "noor_okafor",
  "anders_pike",
  "june_harbor",
  "theo_moss",
] as const;

function townCast(): DialogueCastMember[] {
  const cast: DialogueCastMember[] = FICTIONAL_CRITICS.map((critic, index) => {
    const [name, publication] = critic.split(" · ");
    const id = TOWN_IDS[index];
    return {
      id,
      name,
      handle: id,
      role: `Critic · ${publication}`,
      persona: TOWN_PERSONA[index],
      channels: ["wailer"],
    };
  });
  cast.push(
    {
      id: "june_harbor",
      name: "June Harbor",
      handle: "june_harbor",
      role: "Port Juniper regular",
      persona: TOWN_PERSONA[4],
      channels: ["wailer"],
    },
    {
      id: "theo_moss",
      name: "Theo Moss",
      handle: "theo_moss",
      role: "Station kiosk owner",
      persona: TOWN_PERSONA[5],
      channels: ["wailer"],
    },
  );
  return cast;
}

function clientMember(project: StudioProject): DialogueCastMember {
  const name = requiredLine(project.clientName, "Client");
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 11)
    .replace(/_+$/g, "");
  const candidate = slug.length >= 2 ? `client_${slug}` : "client";
  const handle = /^[a-z0-9_]{2,18}$/.test(candidate) ? candidate : "client";
  return {
    id: "client",
    name,
    handle,
    role: requiredLine(project.clientPriority, "Client"),
    persona: "Cares about the brief, the finish and a clear handover.",
    channels: ["bubble", "world"],
  };
}

function clientProject(state: StudioState): StudioProject | null {
  const active = activeProject(state);
  if (active && !active.original) return active;
  return (
    state.projects.findLast(
      (project) => project.status === "delivered" && !project.original,
    ) ??
    state.projects.findLast((project) => !project.original) ??
    null
  );
}

export function dialogueCast(
  state: StudioState,
  trigger: DialogueTrigger,
  project: StudioProject | null,
  targetId?: string,
): readonly DialogueCastMember[] {
  if (trigger === "release") return deepFreeze(townCast());
  const roster = staffRoster(state);
  if (trigger === "chat") {
    if (typeof targetId !== "string" || !targetId)
      throw Error("chat requests require a targetId");
    if (targetId === "client") {
      if (!project || project.original)
        throw Error("client chat requires a client project");
      const target = clientMember(project);
      const bystander = project.specialist
        ? roster.find((person) => person.id === project.specialist)
        : roster[0];
      return deepFreeze(
        bystander && bystander.id !== "client"
          ? [target, staffMember(bystander)]
          : [target],
      );
    }
    const index = roster.findIndex((person) => person.id === targetId);
    if (index < 0) throw Error("chat target is not on the roster");
    const target = staffMember(roster[index]);
    const next = roster.slice(index + 1).find((person) => person.specialist);
    return deepFreeze(next ? [target, staffMember(next)] : [target]);
  }
  const cast = roster.map(staffMember);
  if (project && !project.original) cast.push(clientMember(project));
  return deepFreeze(cast);
}

export function dialogueChatTargets(
  state: StudioState,
): readonly DialogueChatTarget[] {
  const targets: DialogueChatTarget[] = staffRoster(state).map((person) =>
    deepFreeze({
      id: person.id,
      name: cleanLine(person.name, MAX_TEXT) || "Studio teammate",
      role: cleanLine(person.role, MAX_TEXT) || "Studio",
      projectId: null,
    }),
  );
  const project = clientProject(state);
  if (project) {
    targets.push(
      deepFreeze({
        id: "client",
        name: requiredLine(project.clientName, "Client"),
        role: requiredLine(project.clientPriority, "Client"),
        projectId: project.id,
      }),
    );
  }
  return deepFreeze(targets);
}

export function chatBeat(
  id: string,
  target: DialogueChatTarget,
  playerLine: string,
): DialogueBeat {
  return deepFreeze({
    key: `chat:${id}`,
    kind: "chat",
    trigger: "chat",
    projectId: target.projectId,
    targetId: target.id,
    playerLine,
  });
}

type MutableProjectFacts = {
  title: string;
  kind: string;
  client: string;
  need: string;
  constraints: string[];
  requiredFeatures: string[];
  deadlineDay: number;
  remainingWorkPoints: number;
  qualityPercent: number;
  staff: string[];
};

type MutableReceptionFacts = {
  outcome: DialogueOutcome;
  score: number | null;
  clientReply: string;
  failedChecks: string[];
};

type MutableFacts = {
  day: number;
  week: number;
  original?: true;
  title?: string;
  project?: MutableProjectFacts;
  reception?: MutableReceptionFacts;
};

function safeInt(
  value: unknown,
  fallback: number,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function projectFacts(
  state: StudioState,
  project: StudioProject,
): MutableProjectFacts {
  const staff = staffRoster(state).map((person) =>
    requiredLine(person.name, "Studio teammate"),
  );
  return {
    title: requiredLine(project.title, "Untitled project"),
    kind: requiredLine(project.kind, "project"),
    client: requiredLine(project.clientName, "Client"),
    need: requiredLine(project.need, "The agreed project brief."),
    constraints: cleanList(project.constraints, MAX_FACT_LIST),
    requiredFeatures: cleanList(
      (project.requiredFeatures ?? [])
        .slice(0, MAX_FACT_LIST)
        .map((feature) => requiredLine(feature.title, "Feature")),
      MAX_FACT_LIST,
    ),
    deadlineDay: safeInt(project.deadlineDay, 1, 1),
    remainingWorkPoints: safeInt(project.remainingWorkPoints, 0, 0),
    qualityPercent: safeInt(
      Math.round((project.qualityBps ?? 0) / 100),
      0,
      0,
      100,
    ),
    staff: cleanList(staff, MAX_CAST),
  };
}

function receptionFacts(
  state: StudioState,
  project: StudioProject,
): MutableReceptionFacts | null {
  if (project.status !== "delivered" || project.original) return null;
  const reception = receptions(state).find(
    (item) => item.projectId === project.id,
  );
  if (!reception) return null;
  return {
    outcome: reception.outcome,
    score:
      reception.score === null ? null : safeInt(reception.score, 0, 0, 100),
    clientReply: requiredLine(
      reception.clientReply,
      "Thank you for the delivery.",
    ),
    failedChecks: cleanList(reception.failedChecks, MAX_FACT_LIST),
  };
}

function mutableFacts(
  state: StudioState,
  project: StudioProject | null,
  includeProject: boolean,
): MutableFacts {
  const facts: MutableFacts = {
    day: safeInt(state.day, 1, 1),
    week: safeInt(state.week, 1, 1),
  };
  if (!includeProject || !project) return facts;
  facts.project = projectFacts(state, project);
  const reception = receptionFacts(state, project);
  if (reception) facts.reception = reception;
  return facts;
}

function buildFactsPayload(facts: MutableFacts): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    day: facts.day,
    week: facts.week,
  };
  if (facts.original) payload.original = true;
  if (facts.title !== undefined) payload.title = facts.title;
  if (facts.project) {
    payload.project = {
      title: facts.project.title,
      kind: facts.project.kind,
      client: facts.project.client,
      need: facts.project.need,
      constraints: [...facts.project.constraints],
      requiredFeatures: [...facts.project.requiredFeatures],
      deadlineDay: facts.project.deadlineDay,
      remainingWorkPoints: facts.project.remainingWorkPoints,
      qualityPercent: facts.project.qualityPercent,
      staff: [...facts.project.staff],
    };
  }
  if (facts.reception) {
    payload.reception = {
      outcome: facts.reception.outcome,
      score: facts.reception.score,
      clientReply: facts.reception.clientReply,
      failedChecks: [...facts.reception.failedChecks],
    };
  }
  return payload;
}

export function buildDialogueRequest(
  state: StudioState,
  beat: DialogueBeat,
  input: Readonly<{ id: string; recent?: readonly DialogueRecentLine[] }>,
): DialogueRequest {
  const trigger = beat.trigger;
  const kind = beat.kind;
  const project = beat.projectId
    ? findProject(state, beat.projectId)
    : currentProject(state);
  const castSource =
    kind === "social" || trigger === "release"
      ? deepFreeze(townCast())
      : dialogueCast(
          state,
          trigger,
          project,
          trigger === "chat" ? beat.targetId : undefined,
        );
  const castList: Array<{
    id: string;
    name: string;
    handle: string;
    role: string;
    persona: string;
    channels: DialogueChannel[];
  }> = castSource.map((member) => ({
    id: member.id,
    name: member.name,
    handle: member.handle,
    role: member.role,
    persona: member.persona,
    channels: [...member.channels],
  }));

  const facts: MutableFacts =
    kind === "social" || trigger === "release"
      ? project && (project.original || project.path === "original")
        ? {
            day: safeInt(state.day, 1, 1),
            week: safeInt(state.week, 1, 1),
            original: true,
            title: requiredLine(project.title, "Arcade launch"),
          }
        : mutableFacts(state, project, true)
      : mutableFacts(state, project, true);

  const castIds = new Set(castList.map((member) => member.id));
  const recentList: Array<{ speaker: string; text: string }> = [];
  if (input.recent) {
    for (const item of input.recent) {
      if (!castIds.has(item.speaker)) continue;
      const text = cleanLine(item.text, MAX_TEXT);
      if (!text) continue;
      recentList.push({ speaker: item.speaker, text });
    }
  }
  let recent = recentList.slice(-MAX_RECENT);

  let targetId: string | undefined;
  let playerLine: string | undefined;
  if (kind === "chat") {
    if (typeof beat.targetId !== "string" || !castIds.has(beat.targetId))
      throw Error("chat targetId must be present in the request cast");
    const parsed = parseChatInput(beat.playerLine);
    if (parsed === null)
      throw Error("playerLine must be a one-line message of 1..240 characters");
    targetId = beat.targetId;
    playerLine = parsed;
  }

  const candidate = () => ({
    id: input.id,
    kind,
    trigger,
    cast: castList.map((member) => ({
      ...member,
      channels: [...member.channels],
    })),
    facts: buildFactsPayload(facts),
    ...(recent.length > 0
      ? { recent: recent.map((line) => ({ ...line })) }
      : {}),
    ...(kind === "chat" ? { targetId, playerLine } : {}),
  });
  const overLimit = (): boolean => {
    const raw = candidate();
    return (
      utf8ByteLength(JSON.stringify(raw)) > MAX_REQUEST_BYTES ||
      utf8ByteLength(JSON.stringify(raw.facts)) > MAX_FACTS_JSON
    );
  };

  // Deterministic trim order: oldest recent lines, personas to 80, list caps,
  // then need/clientReply shortening only if still over.
  while (overLimit() && recent.length > 0) recent.shift();
  if (overLimit()) {
    for (const member of castList) {
      if (member.persona.length > MAX_PERSONA_TRIMMED) {
        member.persona =
          member.persona.slice(0, MAX_PERSONA_TRIMMED).trimEnd() ||
          member.persona.slice(0, 1);
      }
    }
  }
  if (overLimit() && facts.project) {
    for (const cap of [2, 1, 0]) {
      facts.project.constraints = facts.project.constraints.slice(0, cap);
      facts.project.requiredFeatures = facts.project.requiredFeatures.slice(
        0,
        cap,
      );
      if (!overLimit()) break;
    }
  }
  while (overLimit()) {
    let shortened = false;
    if (facts.project && facts.project.need.length > 1) {
      facts.project.need = shortenText(facts.project.need);
      shortened = true;
    }
    if (facts.reception && facts.reception.clientReply.length > 1) {
      facts.reception.clientReply = shortenText(facts.reception.clientReply);
      shortened = true;
    }
    if (!shortened) break;
  }
  if (overLimit()) {
    // Emergency clamp for pathological state values; keeps the contract legal.
    if (facts.title !== undefined)
      facts.title = cleanLine(facts.title, 60) || "Launch";
    if (facts.project) {
      facts.project.title = cleanLine(facts.project.title, 60) || "Project";
      facts.project.kind = cleanLine(facts.project.kind, 40) || "project";
      facts.project.client = cleanLine(facts.project.client, 60) || "Client";
      facts.project.staff = facts.project.staff
        .slice(0, 2)
        .map((name) => cleanLine(name, 40) || "Studio teammate");
      facts.project.need = cleanLine(facts.project.need, 60) || "The brief.";
      facts.project.constraints = facts.project.constraints.map(
        (item) => cleanLine(item, 60) || "Keep it clear",
      );
      facts.project.requiredFeatures = facts.project.requiredFeatures.map(
        (item) => cleanLine(item, 60) || "Core feature",
      );
    }
    if (facts.reception) {
      facts.reception.clientReply =
        cleanLine(facts.reception.clientReply, 60) || "Thanks.";
      facts.reception.failedChecks = facts.reception.failedChecks.map(
        (item) => cleanLine(item, 60) || "Check",
      );
    }
    for (const member of castList) {
      member.name = cleanLine(member.name, 60) || "Speaker";
      member.role = cleanLine(member.role, 40) || "Studio";
      member.persona = cleanLine(member.persona, 40) || "Studio voice.";
    }
  }
  return parseDialogueRequest(candidate());
}

function shortenText(value: string): string {
  const length = Math.max(1, Math.floor(value.length / 2));
  const trimmed = value.slice(0, length).trimEnd();
  return trimmed || value.slice(0, 1);
}

function channelFor(
  member: DialogueCastMember,
  preferred: DialogueChannel,
): DialogueChannel {
  if (member.channels.includes(preferred)) return preferred;
  const fallback = preferred === "bubble" ? "world" : "bubble";
  if (member.channels.includes(fallback)) return fallback;
  return member.channels[0];
}

function shortTitle(facts: DialogueFacts): string {
  const raw = requiredLine(
    facts.title ?? facts.project?.title,
    "the new project",
  );
  return raw.length > 52 ? raw.slice(0, 49).trimEnd() + "..." : raw;
}

function shortNeed(facts: DialogueFacts): string {
  const raw = cleanLine(facts.project?.need, 72);
  return raw.length > 48
    ? raw.slice(0, 45).trimEnd() + "..."
    : raw || "the brief";
}

export function fallbackDialogue(
  request: DialogueRequest,
): readonly DialogueLine[] {
  const cast = request.cast;
  if (cast.length === 0) throw Error("request cast must not be empty");
  const title = shortTitle(request.facts);
  const client = requiredLine(request.facts.project?.client, "the client");
  const lines: DialogueLine[] = [];

  if (request.kind === "social") {
    const outcome = request.facts.reception?.outcome ?? null;
    const texts: Record<"hit" | "solid" | "miss" | "neutral", string[]> = {
      hit: [
        `${title} just launched and the finish is genuinely sharp. Port Juniper noticed.`,
        `I went in skeptical, but ${title} earns its polish. Credit where it is due.`,
        `Two coffees and one more look at ${title}. This town needed that one.`,
      ],
      solid: [
        `${title} is out. Steady work with a few edges still showing.`,
        `Not a headline grabber, but ${title} does the basics right.`,
        `I would call ${title} a sensible launch. Worth a look around town.`,
      ],
      miss: [
        `${title} launched rough. The finish does not match the pitch yet.`,
        `I wanted ${title} to land. Too many loose ends this time.`,
        `Rough launch for ${title}. Next release needs a tighter handover.`,
      ],
      neutral: [
        `Port Juniper has a new arcade game: ${title}. Curious how it plays.`,
        `Spotted ${title} at the Arcade. A local studio release is worth a look.`,
        `Anyone tried ${title} yet? I like that the studio bets on its own idea.`,
      ],
    };
    const chosen = texts[outcome ?? "neutral"];
    const gaps = [0, 500, 900];
    const count = Math.min(3, Math.max(2, cast.length));
    for (let index = 0; index < count; index += 1) {
      const member = cast[index % cast.length];
      lines.push({
        speaker: member.id,
        text: cleanLine(chosen[index], MAX_TEXT),
        afterMs: gaps[index] ?? 0,
        channel: "wailer",
      });
    }
    return parseDialogueResponse({ lines }, cast, request.kind);
  }

  if (request.kind === "chat") {
    const target =
      cast.find((member) => member.id === request.targetId) ?? cast[0];
    const targetLine =
      request.facts.project || request.facts.title
        ? `Thanks for checking in. ${title} is still my focus, and I will flag anything that changes.`
        : `Thanks for checking in. I am keeping an eye on the studio and will let you know.`;
    lines.push({
      speaker: target.id,
      text: cleanLine(targetLine, MAX_TEXT),
      afterMs: 0,
      channel: channelFor(target, "bubble"),
    });
    const bystander = cast.find((member) => member.id !== target.id);
    if (bystander) {
      lines.push({
        speaker: bystander.id,
        text: cleanLine(
          `${target.name} has the details. I am listening in on ${title} too.`,
          MAX_TEXT,
        ),
        afterMs: 700,
        channel: channelFor(bystander, "world"),
      });
    }
    return parseDialogueResponse(
      { lines },
      cast,
      request.kind,
      request.targetId,
    );
  }

  const first = cast[0];
  const second =
    cast.find((member) => member.id === "client" && member.id !== first.id) ??
    cast.find((member) => member.id !== first.id) ??
    null;
  const outcome = request.facts.reception?.outcome ?? null;
  let firstText: string;
  let secondText: string;
  if (request.trigger === "requirements") {
    firstText = `${title} brief is in. I have the priorities and the deadline in view.`;
    secondText = `Good. Keep ${shortNeed(request.facts)} front and centre.`;
  } else if (request.trigger === "review") {
    firstText = `The ${title} build is ready for review.`;
    secondText = `I checked the rough edges. Tell me what you want tightened.`;
  } else if (request.trigger === "delivery") {
    if (outcome === "hit") {
      firstText = `The ${title} handover landed cleanly. ${client} is pleased.`;
      secondText =
        cleanLine(request.facts.reception?.clientReply, MAX_TEXT) ||
        `Thanks. That is exactly what we briefed.`;
    } else if (outcome === "miss") {
      firstText = `The ${title} handover is in, and ${client}'s notes are sharp.`;
      secondText =
        cleanLine(request.facts.reception?.clientReply, MAX_TEXT) ||
        `This is not what we agreed, and the delay hurts.`;
    } else {
      firstText = `The ${title} handover is in. ${client} sees a steady result.`;
      secondText =
        cleanLine(request.facts.reception?.clientReply, MAX_TEXT) ||
        `It works. A few things we could sharpen next time.`;
    }
  } else {
    firstText = `We are moving on ${title} now.`;
    secondText = `Keep ${shortNeed(request.facts)} in view as we go.`;
  }
  lines.push({
    speaker: first.id,
    text: cleanLine(firstText, MAX_TEXT),
    afterMs: 0,
    channel: channelFor(first, "bubble"),
  });
  if (second) {
    lines.push({
      speaker: second.id,
      text: cleanLine(secondText, MAX_TEXT),
      afterMs: 600,
      channel: channelFor(second, "world"),
    });
  }
  return parseDialogueResponse({ lines }, cast, request.kind);
}

// ---- Pure transition beat detection ----

function isOriginalProject(
  project: Pick<StudioProject, "original" | "path">,
): boolean {
  return Boolean(project.original) || project.path === "original";
}

export function dialogueBeats(
  before: StudioState,
  after: StudioState,
): readonly DialogueBeat[] {
  const beforeById = new Map(
    before.projects.map((project) => [project.id, project]),
  );
  const beats: DialogueBeat[] = [];

  // First pass in stable after-project order: requirements, reviews, deliveries.
  for (const project of after.projects) {
    const prior = beforeById.get(project.id);
    if (!prior && project.path === "contract" && !isOriginalProject(project)) {
      beats.push({
        key: `requirements:${project.id}`,
        kind: "beat",
        trigger: "requirements",
        projectId: project.id,
      });
    }
    const wasFounderReviewable =
      prior?.status === "review" && !prior.specialist;
    if (
      project.status === "review" &&
      !project.specialist &&
      !wasFounderReviewable
    ) {
      beats.push({
        key: `review:${project.id}`,
        kind: "beat",
        trigger: "review",
        projectId: project.id,
      });
    }
    if (
      project.status === "delivered" &&
      prior?.status !== "delivered" &&
      !isOriginalProject(project)
    ) {
      beats.push({
        key: `delivery:${project.id}`,
        kind: "beat",
        trigger: "delivery",
        projectId: project.id,
      });
    }
  }

  // Second pass: all releases after every delivery beat in project order.
  for (const project of after.projects) {
    const prior = beforeById.get(project.id);
    if (project.status === "delivered" && prior?.status !== "delivered") {
      beats.push({
        key: `release:${project.id}`,
        kind: "social",
        trigger: "release",
        projectId: project.id,
      });
    }
  }

  return deepFreeze(beats);
}
