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
  | "requirements"
  | "review"
  | "delivery"
  | "release"
  | "chat";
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

function plainString(
  value: unknown,
  where: string,
  maxLength: number,
): string {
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
    else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      index + 1 < value.length
    ) {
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

function parseCastMember(
  raw: unknown,
  where: string,
): DialogueCastMember {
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
    const parsed = oneOf(channel, DIALOGUE_CHANNELS, `${where}.channels[${index}]`);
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
    outcome: oneOf(value.outcome, ["hit", "solid", "miss"] as const, "facts.reception.outcome"),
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
  const original = Object.hasOwn(value, "original") ? value.original : undefined;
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
  if (
    kind === "chat" &&
    !lines.some((line) => line.speaker === targetId)
  )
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
