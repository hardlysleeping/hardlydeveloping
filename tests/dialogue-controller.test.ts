import test from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  artifactInput,
  artifactVersionInput,
  checkStarterFiles,
  starterForOffer,
} from "../packages/artifacts/src/index.ts";
import {
  STUDIO_SCHEMA_VERSION,
  activeProject,
  newStudio,
  reduceStudio,
  type StudioAction,
  type StudioOffer,
  type StudioProject,
  type StudioState,
} from "../packages/core/src/studio.ts";
import {
  dialogueChatTargets,
  parseDialogueRequest,
  type DialogueCastMember,
  type DialogueLine,
  type DialogueRequest,
} from "../packages/core/src/dialogue.ts";
import {
  DialogueController,
  dialogueStorageKey,
  type DialogueSnapshot,
  type DialogueStoredLine,
} from "../apps/game/src/lib/dialogue.ts";
import {
  wailerPostMeta,
  wailerSeedPosts,
  wailerShowsLocalFooter,
} from "../apps/game/src/lib/wailer.ts";

// ---- Test helpers ----

const catalog = studioOffers();
const cafeOffer = catalog.find((offer) => offer.briefId === "base.cafe")!;
const jobUuid = (n: number) =>
  `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;

class ManualTimers {
  private nextId = 1;
  private now = 0;
  private entries: Array<{ id: number; at: number; fn: () => void }> = [];

  setTimeout = (fn: () => void, ms: number): unknown => {
    const id = this.nextId++;
    this.entries.push({ id, at: this.now + Math.max(0, ms), fn });
    return id;
  };

  clearTimeout = (id: unknown): void => {
    const index = this.entries.findIndex((entry) => entry.id === id);
    if (index >= 0) this.entries.splice(index, 1);
  };

  advance(ms: number): void {
    const target = this.now + Math.max(0, ms);
    for (;;) {
      this.entries.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.entries[0];
      if (!next || next.at > target) break;
      this.entries.shift();
      this.now = next.at;
      next.fn();
    }
    this.now = target;
  }

  get pendingCount(): number {
    return this.entries.length;
  }
}

type FakeStorage = {
  map: Map<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function fakeStorage(
  initial: Record<string, string> = {},
  failures: { get?: boolean; set?: boolean } = {},
): FakeStorage {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem(key: string) {
      if (failures.get) throw Error("storage get failed");
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (failures.set) throw Error("storage set failed");
      map.set(key, value);
    },
  };
}

type FetchCall = {
  url: string;
  init: RequestInit;
  body: DialogueRequest;
  headers: Record<string, string>;
};

function fakeFetch(
  handler: (
    request: DialogueRequest,
    call: FetchCall,
  ) => Response | Promise<Response>,
) {
  const calls: FetchCall[] = [];
  const fetchImpl = ((input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as DialogueRequest;
    const call: FetchCall = {
      url: String(input),
      init: init ?? {},
      body,
      headers: (init?.headers ?? {}) as Record<string, string>,
    };
    calls.push(call);
    return Promise.resolve(handler(body, call));
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 2; i += 1) {
    await Promise.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

function beatStep(state: StudioState, action: StudioAction): StudioState {
  const result = reduceStudio(state, action, catalog);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
}

function acceptedCafe(state = newStudio(42)): StudioState {
  return beatStep(state, {
    type: "accept_contract",
    briefId: cafeOffer.briefId,
    optionalFeatureIds: [],
  });
}

function attachFor(offer: StudioOffer, projectId: string): StudioAction {
  const files = starterForOffer(offer);
  const checks = checkStarterFiles(files, offer.tests);
  const safeId = offer.briefId.replace(/[^a-zA-Z0-9]+/g, "-");
  const artifactId = "art_" + safeId;
  const versionId = "ver_" + safeId + "-1";
  const version = artifactVersionInput({
    id: versionId,
    artifactId,
    files,
    provenance: {
      source: "starter",
      recipeId: offer.briefId,
      recipeVersion: "1.0.0",
      packVersions: { base: "1.0.0" },
      model: null,
      jobId: null,
    },
    evidenceRefs: offer.tests,
  });
  artifactInput({
    id: artifactId,
    title: offer.title,
    profile: offer.kind,
    createdAtDay: 1,
    ownerSaveId: "save_main",
  });
  return {
    type: "attach_artifact",
    projectId,
    artifactId,
    versionId,
    digest: version.digest,
    checks,
  };
}

function deliveredCafe(): StudioState {
  let next = acceptedCafe();
  let project = activeProject(next)!;
  let guard = 0;
  while (project.status === "developing" && guard++ < 60) {
    next = beatStep(next, { type: "advance_day" });
    project = activeProject(next)!;
  }
  assert.equal(project.status, "review");
  next = beatStep(next, attachFor(cafeOffer, project.id));
  next = beatStep(next, { type: "approve_review", projectId: project.id });
  project = activeProject(next)!;
  return beatStep(next, {
    type: "deliver",
    projectId: project.id,
    versionId: project.approvedVersionId!,
  });
}

const baseState = acceptedCafe();
const projectTemplate = baseState.projects[0];

function cloneProject(
  id: string,
  overrides: Partial<StudioProject> = {},
): StudioProject {
  return {
    ...projectTemplate,
    id,
    contractId: "contract_" + id,
    title: "Project " + id,
    path: "contract",
    status: "accepted",
    ...overrides,
  };
}

function stateWith(projects: StudioProject[]): StudioState {
  return { ...baseState, projects };
}

function statesFor(...ids: string[]): StudioState[] {
  const states: StudioState[] = [stateWith([])];
  for (let index = 0; index < ids.length; index += 1) {
    states.push(
      stateWith(ids.slice(0, index + 1).map((id) => cloneProject(id))),
    );
  }
  return states;
}

function ambientLines(
  request: DialogueRequest,
  label = "Provider",
  secondAfterMs = 100,
): DialogueLine[] {
  const first = request.cast[0];
  const lines: DialogueLine[] = [
    {
      speaker: first.id,
      text: `${label} ${first.name} opens ${request.facts.project?.title ?? request.facts.title ?? "the beat"}`,
      afterMs: 0,
      channel: "bubble",
    },
  ];
  const second = request.cast[1];
  if (second) {
    lines.push({
      speaker: second.id,
      text: `${label} ${second.name} follows`,
      afterMs: secondAfterMs,
      channel: "world",
    });
  }
  return lines;
}

function chatLines(
  request: DialogueRequest,
  replyAfterMs = 300,
): DialogueLine[] {
  const target = request.cast.find((member) => member.id === request.targetId)!;
  return [
    {
      speaker: target.id,
      text: "Chat reply from " + target.name,
      afterMs: 0,
      channel: "bubble",
    },
    {
      speaker: target.id,
      text: "Chat follow-up",
      afterMs: replyAfterMs,
      channel: "world",
    },
  ];
}

function providerResponse(
  request: DialogueRequest,
  lines: readonly DialogueLine[],
): Response {
  return Response.json({ id: request.id, model: "deepseek-flash", lines });
}

function makeController(options: {
  fetch: typeof fetch;
  storage?: FakeStorage | null;
  timers: ManualTimers;
  bubbleMs?: number;
  uuidStart?: number;
  randomUUID?: () => string;
}) {
  const uuid = options.randomUUID;
  let counter = options.uuidStart ?? 0;
  return new DialogueController({
    fetch: options.fetch,
    storage: options.storage,
    timers: options.timers,
    bubbleMs: options.bubbleMs,
    randomUUID: uuid ?? (() => jobUuid(++counter)),
  });
}

function storedLine(
  id: string,
  text: string,
  overrides: Partial<DialogueStoredLine> = {},
): DialogueStoredLine {
  return {
    id,
    speaker: "stf_founder",
    text,
    afterMs: 0,
    channel: "world",
    name: "Avery Chen",
    handle: "avery_chen",
    role: "generalist",
    source: "local",
    atDay: 1,
    ...overrides,
  };
}

// ---- Task 5 tests ----

test("dialogue controller sends valid provider requests and plays provider lines on the timeline", async () => {
  const timers = new ManualTimers();
  const storage = fakeStorage();
  const before = newStudio(42);
  const after = acceptedCafe();
  const fake = fakeFetch((request) =>
    providerResponse(request, ambientLines(request, "Provider", 150)),
  );
  const controller = makeController({
    fetch: fake.fetch,
    storage,
    timers,
  });
  const snapshots: DialogueSnapshot[] = [];
  const unsubscribe = controller.subscribe((snapshot) =>
    snapshots.push(snapshot),
  );
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].world.length, 0);

  controller.setSave("save_a", before, "session-abc");
  assert.equal(snapshots.at(-1)!.world.length, 0);
  assert.equal(snapshots.at(-1)!.posts.length, 2);
  assert.equal(snapshots.at(-1)!.unread, false);
  assert.equal(snapshots.at(-1)!.chatBusy, false);

  controller.transition(before, after);
  await flush();
  assert.equal(fake.calls.length, 1);
  const call = fake.calls[0];
  assert.equal(call.url, "/api/dialogue");
  assert.equal(call.init.method, "POST");
  assert.equal(call.headers["X-Studio-Session"], "session-abc");
  assert.equal(call.headers["Content-Type"], "application/json");
  assert.equal(call.init.redirect, undefined);
  const body = parseDialogueRequest(call.body);
  assert.deepEqual(body, call.body);
  assert.ok(call.body.id.startsWith("job_"));
  assert.equal(call.body.kind, "beat");
  assert.equal(call.body.trigger, "requirements");
  assert.equal(call.body.facts.project?.title, after.projects[0].title);
  assert.ok(call.init.signal instanceof AbortSignal);

  // Playback happens through timers, not synchronously during fetch.
  assert.equal(controller.snapshot.world.length, 0);
  assert.equal(controller.snapshot.bubbles.length, 0);

  timers.advance(0);
  const first = controller.snapshot.world[0];
  const firstCast = call.body.cast[0];
  assert.equal(controller.snapshot.world.length, 1);
  assert.equal(first.speaker, firstCast.id);
  assert.equal(first.text, ambientLines(call.body)[0].text);
  assert.equal(first.channel, "bubble");
  assert.equal(first.afterMs, 0);
  assert.equal(first.id, call.body.id);
  assert.equal(first.name, firstCast.name);
  assert.equal(first.handle, firstCast.handle);
  assert.equal(first.role, firstCast.role);
  assert.equal(first.source, "provider");
  assert.equal(first.atDay, after.day);
  assert.deepEqual(
    controller.snapshot.bubbles.map((bubble) => ({
      speaker: bubble.speaker,
      name: bubble.name,
      text: bubble.text,
      source: bubble.source,
    })),
    [
      {
        speaker: firstCast.id,
        name: firstCast.name,
        text: first.text,
        source: "provider",
      },
    ],
  );

  timers.advance(150);
  const second = controller.snapshot.world[1];
  const secondCast = call.body.cast[1];
  assert.equal(controller.snapshot.world.length, 2);
  assert.equal(second.speaker, secondCast.id);
  assert.equal(second.channel, "world");
  assert.equal(second.source, "provider");
  assert.equal(second.name, secondCast.name);
  assert.equal(second.role, secondCast.role);
  assert.equal(controller.snapshot.bubbles.length, 1);
  assert.equal(controller.snapshot.bubbles[0].speaker, firstCast.id);
  assert.equal(controller.snapshot, snapshots.at(-1));
  assert.deepEqual(controller.snapshot, snapshots.at(-1));
  assert.ok(Object.isFrozen(controller.snapshot));

  // A repeated transition is skipped because the beat key is already seen.
  controller.transition(before, after);
  await flush();
  timers.advance(1000);
  assert.equal(fake.calls.length, 1);
  assert.equal(controller.snapshot.world.length, 2);
  unsubscribe();
});

test("dialogue controller uses local fallback without a session, on fetch failure and on invalid provider responses", async () => {
  const before = newStudio(42);
  const after = acceptedCafe();

  // No session: no network call, fallback playback.
  const offlineTimers = new ManualTimers();
  const offlineFake = fakeFetch(() => providerResponse(before as never, []));
  const offline = makeController({
    fetch: offlineFake.fetch,
    storage: fakeStorage(),
    timers: offlineTimers,
  });
  offline.setSave("save_offline", before, "");
  offline.transition(before, after);
  await flush();
  assert.equal(offlineFake.calls.length, 0);
  offlineTimers.advance(0);
  assert.equal(offline.snapshot.world.length, 1);
  assert.equal(offline.snapshot.world[0].source, "local");
  assert.equal(offline.snapshot.world[0].channel, "bubble");
  assert.equal(offline.snapshot.bubbles.length, 1);
  assert.equal(offline.snapshot.bubbles[0].source, "local");
  offlineTimers.advance(600);
  assert.equal(offline.snapshot.world.length, 2);
  assert.ok(offline.snapshot.world.every((line) => line.source === "local"));
  assert.equal(offline.snapshot.world[1].channel, "world");

  // Rejected fetch: fallback playback, never an error.
  const rejectTimers = new ManualTimers();
  const rejectFake = fakeFetch(() => {
    throw Error("network down");
  });
  const rejected = makeController({
    fetch: rejectFake.fetch,
    storage: fakeStorage(),
    timers: rejectTimers,
  });
  rejected.setSave("save_reject", before, "session");
  rejected.transition(before, after);
  await flush();
  assert.equal(rejectFake.calls.length, 1);
  rejectTimers.advance(0);
  assert.equal(rejected.snapshot.world.length, 1);
  assert.equal(rejected.snapshot.world[0].source, "local");
  rejectTimers.advance(600);
  assert.equal(rejected.snapshot.world.length, 2);
  assert.ok(rejected.snapshot.world.every((line) => line.source === "local"));

  // Invalid provider envelope (id mismatch and bad speaker) falls back.
  for (const variant of ["id", "speaker"] as const) {
    const timers = new ManualTimers();
    const fake = fakeFetch((request) => {
      if (variant === "id") {
        return Response.json({
          id: "job_00000000-0000-4000-8000-000000000000",
          model: "deepseek-flash",
          lines: ambientLines(request, "Should not show"),
        });
      }
      return Response.json({
        id: request.id,
        model: "deepseek-flash",
        lines: [
          {
            speaker: "ghost",
            text: "Should not show",
            afterMs: 0,
            channel: "bubble",
          },
        ],
      });
    });
    const controller = makeController({
      fetch: fake.fetch,
      storage: fakeStorage(),
      timers,
    });
    controller.setSave("save_invalid_" + variant, before, "session");
    controller.transition(before, after);
    await flush();
    timers.advance(600);
    assert.equal(controller.snapshot.world.length, 2);
    assert.ok(
      controller.snapshot.world.every(
        (line) =>
          line.source === "local" && !line.text.includes("Should not show"),
      ),
    );
  }
});

test("ambient beat queue keeps the newest three and drops the oldest as seen", async () => {
  const timers = new ManualTimers();
  const storage = fakeStorage();
  const [s0, s1, s2, s3, s4, s5] = statesFor("p0", "p1", "p2", "p3", "p4");
  let releaseFirst!: () => void;
  let firstRequest: DialogueRequest | null = null;
  const fake = fakeFetch((request) => {
    if (request.facts.project?.title === "Project p0") {
      firstRequest = request;
      return new Promise<Response>((resolve) => {
        releaseFirst = () =>
          resolve(providerResponse(request, ambientLines(request)));
      });
    }
    return providerResponse(request, ambientLines(request));
  });
  const controller = makeController({
    fetch: fake.fetch,
    storage,
    timers,
  });
  controller.setSave("save_q", s0, "session");
  controller.transition(s0, s1);
  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0].headers["X-Studio-Session"], "session");
  assert.ok(firstRequest);

  // Enqueue four ambient beats while the first fetch is still pending.
  controller.transition(s1, s2);
  controller.transition(s2, s3);
  controller.transition(s3, s4);
  controller.transition(s4, s5);
  assert.equal(fake.calls.length, 1);
  assert.equal(controller.snapshot.world.length, 0);

  releaseFirst();
  await flush();
  // Still serial: playback of p0 has not finished, so p2 is not requested yet.
  assert.equal(fake.calls.length, 1);
  timers.advance(0);
  assert.equal(fake.calls.length, 1);
  timers.advance(100);
  assert.equal(fake.calls.length, 2);
  assert.equal(fake.calls[1].body.facts.project?.title, "Project p2");

  for (const expected of ["Project p3", "Project p4"]) {
    await flush();
    timers.advance(100);
    assert.equal(fake.calls.at(-1)!.body.facts.project?.title, expected);
  }
  await flush();
  timers.advance(100);
  assert.deepEqual(
    fake.calls.map((call) => call.body.facts.project?.title),
    ["Project p0", "Project p2", "Project p3", "Project p4"],
  );
  assert.equal(fake.calls.length, 4);
  assert.equal(controller.snapshot.world.length, 8);

  const stored = JSON.parse(storage.getItem(dialogueStorageKey("save_q"))!) as {
    seen: string[];
  };
  for (const key of [
    "requirements:p0",
    "requirements:p1",
    "requirements:p2",
    "requirements:p3",
    "requirements:p4",
  ]) {
    assert.ok(stored.seen.includes(key), "missing seen key " + key);
  }
});

test("chat waits for in-flight playback, jumps ahead of ambient queue, resists cap and holds chatBusy until playback ends", async () => {
  const timers = new ManualTimers();
  const storage = fakeStorage();
  const [s0, s1, s2, s3, s4, s5] = statesFor("p0", "p1", "p2", "p3", "p4");
  let releaseFirst!: () => void;
  const fake = fakeFetch((request) => {
    if (request.kind === "chat") {
      return providerResponse(request, chatLines(request));
    }
    if (request.facts.project?.title === "Project p0") {
      return new Promise<Response>((resolve) => {
        releaseFirst = () =>
          resolve(providerResponse(request, ambientLines(request)));
      });
    }
    return providerResponse(request, ambientLines(request));
  });
  const controller = makeController({
    fetch: fake.fetch,
    storage,
    timers,
  });
  controller.setSave("save_chat", s0, "session");
  controller.transition(s0, s1);
  assert.equal(fake.calls.length, 1);
  const target = dialogueChatTargets(s1).find(
    (entry) => entry.id === "stf_founder",
  )!;
  assert.equal(controller.sendChat(target, "   "), false);
  assert.equal(controller.sendChat(target, "x".repeat(241)), false);
  assert.equal(controller.snapshot.chatBusy, false);

  assert.equal(controller.sendChat(target, "Status check?"), true);
  assert.equal(controller.snapshot.chatBusy, true);
  assert.equal(controller.sendChat(target, "Again?"), false);
  assert.equal(fake.calls.length, 1);

  // Four ambient beats arrive while chat is pending; oldest ambient drops,
  // chat stays at the front and is not counted toward the ambient cap.
  controller.transition(s1, s2);
  controller.transition(s2, s3);
  controller.transition(s3, s4);
  controller.transition(s4, s5);
  assert.equal(fake.calls.length, 1);
  assert.equal(controller.snapshot.chatBusy, true);

  releaseFirst();
  await flush();
  assert.equal(fake.calls.length, 1);
  timers.advance(0);
  assert.equal(controller.snapshot.chatBusy, true);
  assert.equal(fake.calls.length, 1);
  timers.advance(100);
  assert.equal(controller.snapshot.chatBusy, true);
  assert.equal(fake.calls.length, 2);
  const chatCall = fake.calls[1];
  assert.equal(chatCall.body.kind, "chat");
  assert.equal(chatCall.body.trigger, "chat");
  assert.equal(chatCall.body.targetId, "stf_founder");
  assert.equal(chatCall.body.playerLine, "Status check?");
  assert.deepEqual(parseDialogueRequest(chatCall.body), chatCall.body);
  assert.match(chatCall.body.id, /^job_[a-f0-9-]{36}$/);
  assert.equal(chatCall.body.recent?.length, 1);
  assert.equal(chatCall.body.recent?.[0].speaker, "stf_founder");
  assert.equal(
    chatCall.body.recent?.[0].text,
    ambientLines(fake.calls[0].body)[0].text,
  );

  await flush();
  assert.equal(controller.snapshot.chatBusy, true);
  timers.advance(0);
  assert.equal(controller.snapshot.world.length, 3);
  assert.equal(controller.snapshot.world[2].text, "Chat reply from Avery Chen");
  assert.equal(controller.snapshot.chatBusy, true);
  assert.equal(fake.calls.length, 2);
  timers.advance(300);
  assert.equal(controller.snapshot.chatBusy, false);
  assert.equal(controller.snapshot.world.length, 4);
  assert.equal(controller.snapshot.world[3].text, "Chat follow-up");
  assert.ok(
    controller.snapshot.world
      .slice(2)
      .every((line) => line.source === "provider"),
  );
  assert.equal(fake.calls.length, 3);
  assert.equal(fake.calls[2].body.facts.project?.title, "Project p2");

  for (const expected of ["Project p3", "Project p4"]) {
    await flush();
    timers.advance(100);
    assert.equal(fake.calls.at(-1)!.body.facts.project?.title, expected);
  }
  await flush();
  timers.advance(100);
  assert.equal(fake.calls.length, 5);
  assert.deepEqual(
    fake.calls.map((call) =>
      call.body.kind === "chat" ? "chat" : call.body.facts.project?.title,
    ),
    ["Project p0", "chat", "Project p2", "Project p3", "Project p4"],
  );
  assert.equal(controller.snapshot.chatBusy, false);
  const stored = JSON.parse(
    storage.getItem(dialogueStorageKey("save_chat"))!,
  ) as { seen: string[] };
  assert.ok(stored.seen.includes("requirements:p1"));
  assert.ok(stored.seen.includes("chat:" + chatCall.body.id));
});

test("bubbles cap at two, replace same speaker, expire after bubbleMs and world lines never bubble", async () => {
  const timers = new ManualTimers();
  const storage = fakeStorage();
  const recruit: StudioState = {
    ...acceptedCafe(),
    ledger: [
      ...acceptedCafe().ledger,
      {
        schemaVersion: STUDIO_SCHEMA_VERSION,
        id: "led_hire_dev",
        companyId: baseState.companyId,
        day: 1,
        week: 1,
        type: "operating",
        cents: -500,
        sourceKey: `company:${baseState.companyId}:team:dev:hire`,
        memo: "hire dev",
      },
    ],
  };
  const before = recruit;
  const after: StudioState = {
    ...recruit,
    projects: [...recruit.projects, cloneProject("p_bubble")],
  };
  const fake = fakeFetch((request) => {
    const ids = request.cast.map((member) => member.id);
    assert.deepEqual(ids.slice(0, 2), ["stf_founder", "dev"]);
    assert.ok(ids.includes("client"));
    const [founder, dev, client] = request.cast;
    return providerResponse(request, [
      {
        speaker: founder.id,
        text: "Founder first bubble",
        afterMs: 0,
        channel: "bubble",
      },
      {
        speaker: dev.id,
        text: "Dev first bubble",
        afterMs: 100,
        channel: "bubble",
      },
      {
        speaker: client.id,
        text: "Client first bubble",
        afterMs: 100,
        channel: "bubble",
      },
      {
        speaker: founder.id,
        text: "Founder world only",
        afterMs: 100,
        channel: "world",
      },
      {
        speaker: dev.id,
        text: "Dev updated bubble",
        afterMs: 100,
        channel: "bubble",
      },
    ]);
  });
  const controller = makeController({
    fetch: fake.fetch,
    storage,
    timers,
    bubbleMs: 1000,
  });
  controller.setSave("save_bubble", before, "session");
  controller.transition(before, after);
  await flush();

  timers.advance(0);
  assert.equal(controller.snapshot.world.length, 1);
  assert.equal(controller.snapshot.world[0].channel, "bubble");
  assert.equal(controller.snapshot.world[0].text, "Founder first bubble");
  assert.deepEqual(
    controller.snapshot.bubbles.map((bubble) => bubble.text),
    ["Founder first bubble"],
  );

  timers.advance(100);
  assert.deepEqual(
    controller.snapshot.bubbles.map((bubble) => bubble.speaker),
    ["stf_founder", "dev"],
  );

  timers.advance(100);
  assert.equal(controller.snapshot.world.length, 3);
  assert.equal(controller.snapshot.bubbles.length, 2);
  assert.deepEqual(
    controller.snapshot.bubbles.map((bubble) => bubble.speaker),
    ["dev", "client"],
  );

  timers.advance(100);
  assert.equal(controller.snapshot.world.length, 4);
  assert.equal(controller.snapshot.world[3].channel, "world");
  assert.equal(controller.snapshot.bubbles.length, 2);
  assert.deepEqual(
    controller.snapshot.bubbles.map((bubble) => bubble.speaker),
    ["dev", "client"],
  );
  assert.ok(
    !controller.snapshot.bubbles.some(
      (bubble) => bubble.speaker === "stf_founder",
    ),
  );

  timers.advance(100);
  assert.equal(controller.snapshot.world.length, 5);
  assert.equal(controller.snapshot.world[4].channel, "bubble");
  assert.equal(controller.snapshot.bubbles.length, 2);
  assert.deepEqual(
    [...controller.snapshot.bubbles]
      .map((bubble) => ({ speaker: bubble.speaker, text: bubble.text }))
      .sort((a, b) => a.speaker.localeCompare(b.speaker)),
    [
      { speaker: "client", text: "Client first bubble" },
      { speaker: "dev", text: "Dev updated bubble" },
    ],
  );

  // Old dev expiry at t=1100 must not remove the replacement bubble.
  timers.advance(700);
  assert.deepEqual(
    controller.snapshot.bubbles.map((bubble) => bubble.text).sort(),
    ["Client first bubble", "Dev updated bubble"],
  );
  // Client expires at t=1200, replacement dev at t=1400.
  timers.advance(100);
  assert.deepEqual(
    controller.snapshot.bubbles.map((bubble) => bubble.speaker),
    ["dev"],
  );
  timers.advance(200);
  assert.equal(controller.snapshot.bubbles.length, 0);
  assert.equal(timers.pendingCount, 0);
  controller.dispose();
});

test("social release posts arrive newest-first, mark unread only while closed and seed local posts", async () => {
  const timers = new ManualTimers();
  const storage = fakeStorage();
  const after = deliveredCafe();
  const delivered = after.projects[0];
  const before: StudioState = {
    ...after,
    projects: after.projects.map((project) =>
      project.id === delivered.id
        ? { ...project, status: "developing" as const }
        : project,
    ),
  };
  const fake = fakeFetch((request) => {
    if (request.kind === "social") {
      const cast = request.cast;
      return providerResponse(request, [
        {
          speaker: cast[0].id,
          text: "Post one",
          afterMs: 0,
          channel: "wailer",
        },
        {
          speaker: cast[1].id,
          text: "Post two",
          afterMs: 500,
          channel: "wailer",
        },
        {
          speaker: cast[2].id,
          text: "Post three",
          afterMs: 500,
          channel: "wailer",
        },
      ]);
    }
    return providerResponse(request, ambientLines(request));
  });
  const controller = makeController({
    fetch: fake.fetch,
    storage,
    timers,
  });
  controller.setSave("save_social", before, "session");
  const seeded = controller.snapshot;
  assert.equal(seeded.world.length, 0);
  assert.equal(seeded.posts.length, 2);
  assert.equal(seeded.unread, false);
  assert.deepEqual(
    seeded.posts.map((post) => post.name),
    ["June Harbor", "Theo Moss"],
  );
  for (const post of seeded.posts) {
    assert.equal(post.source, "local");
    assert.equal(post.channel, "wailer");
    assert.match(post.handle, /^[a-z0-9_]{2,18}$/);
    assert.ok(!post.text.toLowerCase().includes("offline"));
  }

  controller.transition(before, after);
  await flush();
  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0].body.trigger, "delivery");
  timers.advance(100);
  assert.equal(fake.calls.length, 2);
  const socialCall = fake.calls[1];
  assert.equal(socialCall.body.kind, "social");
  assert.equal(socialCall.body.trigger, "release");
  assert.deepEqual(parseDialogueRequest(socialCall.body), socialCall.body);
  await flush();

  // Posts are not added until their timeline timers fire.
  assert.equal(controller.snapshot.posts.length, 2);
  timers.advance(0);
  assert.equal(controller.snapshot.posts.length, 3);
  assert.equal(controller.snapshot.posts[0].text, "Post one");
  const firstPost = controller.snapshot.posts[0];
  const firstCast = socialCall.body.cast[0];
  assert.equal(firstPost.id, socialCall.body.id);
  assert.equal(firstPost.speaker, firstCast.id);
  assert.equal(firstPost.name, firstCast.name);
  assert.equal(firstPost.handle, firstCast.handle);
  assert.equal(firstPost.role, firstCast.role);
  assert.equal(firstPost.source, "provider");
  assert.equal(firstPost.channel, "wailer");
  assert.equal(firstPost.atDay, after.day);
  assert.equal(controller.snapshot.unread, true);
  assert.equal(controller.snapshot.world.length, 2);

  controller.setWailerOpen(true);
  assert.equal(controller.snapshot.unread, false);
  timers.advance(500);
  assert.equal(controller.snapshot.posts.length, 4);
  assert.equal(controller.snapshot.posts[0].text, "Post two");
  assert.equal(controller.snapshot.unread, false);

  controller.setWailerOpen(false);
  timers.advance(500);
  assert.equal(controller.snapshot.posts.length, 5);
  assert.equal(
    new Set(controller.snapshot.posts.slice(0, 3).map((post) => post.id)).size,
    3,
  );
  assert.deepEqual(
    controller.snapshot.posts.slice(0, 4).map((post) => post.text),
    [
      "Post three",
      "Post two",
      "Post one",
      "Port Juniper is quiet this morning. I will share what I hear around town as the studios get going.",
    ],
  );
  assert.ok(
    controller.snapshot.posts
      .slice(0, 3)
      .every((post) => post.source === "provider"),
  );
  assert.equal(controller.snapshot.unread, true);
  assert.equal(controller.snapshot.world.length, 2);
  controller.setWailerOpen(true);
  assert.equal(controller.snapshot.unread, false);
});

test("per-save persistence preserves provenance, isolates saves and ignores corrupt JSON", async () => {
  const timers = new ManualTimers();
  const storage = fakeStorage();
  const [s0, s1, s2] = statesFor("p0", "p1");
  const providerFake = fakeFetch((request) =>
    providerResponse(request, ambientLines(request, "Provider")),
  );
  const first = makeController({
    fetch: providerFake.fetch,
    storage,
    timers,
  });
  first.setSave("saveA", s0, "session");
  first.transition(s0, s1);
  await flush();
  timers.advance(100);
  assert.equal(first.snapshot.world.length, 2);
  assert.ok(first.snapshot.world.every((line) => line.source === "provider"));
  assert.equal(first.snapshot.posts.length, 2);
  first.dispose();

  const secondTimers = new ManualTimers();
  const secondFake = fakeFetch((request) =>
    providerResponse(request, ambientLines(request, "Provider")),
  );
  const second = makeController({
    fetch: secondFake.fetch,
    storage,
    timers: secondTimers,
  });
  second.setSave("saveA", s1, "");
  assert.equal(second.snapshot.world.length, 2);
  assert.ok(second.snapshot.world.every((line) => line.source === "provider"));
  assert.equal(second.snapshot.posts.length, 2);
  assert.equal(second.snapshot.posts[0].source, "local");
  // Same transition is seen even on reload; no call is attempted.
  second.transition(s0, s1);
  await flush();
  assert.equal(secondFake.calls.length, 0);
  assert.equal(second.snapshot.world.length, 2);

  // A fresh beat offline adds local lines alongside persisted provider lines.
  second.transition(s1, s2);
  await flush();
  assert.equal(secondFake.calls.length, 0);
  secondTimers.advance(0);
  secondTimers.advance(600);
  assert.equal(second.snapshot.world.length, 4);
  assert.deepEqual(
    second.snapshot.world.map((line) => line.source),
    ["provider", "provider", "local", "local"],
  );
  second.dispose();

  const third = makeController({
    fetch: secondFake.fetch,
    storage,
    timers: new ManualTimers(),
  });
  third.setSave("saveA", s2, "");
  assert.equal(third.snapshot.world.length, 4);
  assert.deepEqual(
    third.snapshot.world.map((line) => line.source),
    ["provider", "provider", "local", "local"],
  );
  assert.equal(
    third.snapshot.world[0].id,
    first.snapshot.world[0].id ?? third.snapshot.world[0].id,
  );
  assert.equal(third.snapshot.posts.length, 2);
  third.dispose();

  // Different saveId does not see saveA; switching back still does.
  const other = makeController({
    fetch: secondFake.fetch,
    storage,
    timers: new ManualTimers(),
  });
  other.setSave("saveOther", s0, "");
  assert.equal(other.snapshot.world.length, 0);
  assert.equal(other.snapshot.posts.length, 2);
  other.setSave("saveA", s2, "");
  assert.equal(other.snapshot.world.length, 4);
  other.dispose();

  // Corrupt JSON is ignored and falls back to seeds.
  storage.setItem(dialogueStorageKey("saveBad"), "{definitely not json");
  const corruptTimers = new ManualTimers();
  const corrupt = makeController({
    fetch: secondFake.fetch,
    storage,
    timers: corruptTimers,
  });
  assert.doesNotThrow(() => corrupt.setSave("saveBad", s0, ""));
  assert.equal(corrupt.snapshot.world.length, 0);
  assert.equal(corrupt.snapshot.posts.length, 2);
  assert.ok(corrupt.snapshot.posts.every((post) => post.source === "local"));
  corrupt.transition(s0, s1);
  await flush();
  corruptTimers.advance(600);
  assert.equal(corrupt.snapshot.world.length, 2);
  assert.ok(corrupt.snapshot.world.every((line) => line.source === "local"));
});

test("stored history respects world, post and seen caps", async () => {
  const [s0, s1, s2] = statesFor("p0", "p100");
  const oldWorld = Array.from({ length: 45 }, (_, i) =>
    storedLine("wold_" + i, "Old world " + i),
  );
  const oldSeen = Array.from({ length: 250 }, (_, i) => "requirements:p" + i);
  const storage = fakeStorage({
    [dialogueStorageKey("save_caps")]: JSON.stringify({
      version: 1,
      world: oldWorld,
      posts: [],
      seen: oldSeen,
    }),
  });
  const timers = new ManualTimers();
  const fake = fakeFetch((request) =>
    providerResponse(request, ambientLines(request)),
  );
  const controller = makeController({
    fetch: fake.fetch,
    storage,
    timers,
  });
  controller.setSave("save_caps", s0, "session");
  assert.equal(controller.snapshot.world.length, 40);
  assert.equal(controller.snapshot.world[0].id, "wold_5");
  assert.equal(controller.snapshot.world.at(-1)!.id, "wold_44");
  assert.equal(controller.snapshot.posts.length, 2);

  controller.transition(s0, s1);
  await flush();
  assert.equal(fake.calls.length, 1);
  timers.advance(100);
  assert.equal(controller.snapshot.world.length, 40);
  assert.equal(controller.snapshot.world[0].id, "wold_7");
  assert.equal(
    controller.snapshot.world.at(-1)!.id,
    fake.calls[0].body.id + ":1",
  );
  const storedAfter = JSON.parse(
    storage.getItem(dialogueStorageKey("save_caps"))!,
  ) as { seen: string[]; world: unknown[] };
  assert.equal(storedAfter.seen.length, 200);
  assert.ok(storedAfter.seen.includes("requirements:p0"));
  assert.ok(storedAfter.seen.includes("requirements:p100"));
  assert.ok(!storedAfter.seen.includes("requirements:p50"));
  assert.equal(storedAfter.world.length, 40);

  // requirements:p100 survived the cap, so no request or local playback.
  controller.transition(s1, s2);
  await flush();
  assert.equal(fake.calls.length, 1);
  timers.advance(1000);
  assert.equal(controller.snapshot.world.length, 40);
  controller.dispose();

  // Posts: preload 48, append 6 from one social release, keep newest 50.
  const oldPosts = Array.from({ length: 48 }, (_, i) =>
    storedLine("old_" + i, "Old post " + i, {
      speaker: "june_harbor",
      name: "June Harbor",
      handle: "june_harbor",
      role: "Port Juniper regular",
      channel: "wailer",
      source: "local",
    }),
  );
  const postStorage = fakeStorage({
    [dialogueStorageKey("save_posts")]: JSON.stringify({
      version: 1,
      world: [],
      posts: oldPosts,
      seen: [],
    }),
  });
  const dBase = deliveredCafe();
  const deliveredTemplate = dBase.projects[0];
  const devClone = cloneProject("p_deliver", {
    status: "developing",
    title: "Delivery Cap",
    ...(() => {
      const clone = cloneProject("p_deliver");
      return {
        briefId: deliveredTemplate.briefId,
        categoryId: deliveredTemplate.categoryId,
        kind: deliveredTemplate.kind,
        clientName: deliveredTemplate.clientName,
        clientPriority: deliveredTemplate.clientPriority,
        audience: deliveredTemplate.audience,
        need: deliveredTemplate.need,
        constraints: deliveredTemplate.constraints,
        review: deliveredTemplate.review,
        approvedVersionId: deliveredTemplate.approvedVersionId,
        artifactId: deliveredTemplate.artifactId,
        artifactDigest: deliveredTemplate.artifactDigest,
        settlementKey: deliveredTemplate.settlementKey,
        contractStatus: deliveredTemplate.contractStatus,
        reviewGenerated: deliveredTemplate.reviewGenerated,
        requiredFeatures: deliveredTemplate.requiredFeatures,
        requiredTestIds: deliveredTemplate.requiredTestIds,
      } as Partial<StudioProject>;
    })(),
  });
  const deliveredClone: StudioProject = { ...devClone, status: "delivered" };
  const postBefore: StudioState = { ...dBase, projects: [devClone] };
  const postAfter: StudioState = { ...dBase, projects: [deliveredClone] };
  const postTimers = new ManualTimers();
  const postFake = fakeFetch((request) => {
    if (request.kind === "social") {
      return providerResponse(
        request,
        request.cast.slice(0, 6).map((member, index) => ({
          speaker: member.id,
          text: `New post ${index + 1}`,
          afterMs: 0,
          channel: "wailer" as const,
        })),
      );
    }
    return providerResponse(request, ambientLines(request));
  });
  const social = makeController({
    fetch: postFake.fetch,
    storage: postStorage,
    timers: postTimers,
  });
  social.setSave("save_posts", postBefore, "session");
  assert.equal(social.snapshot.posts.length, 48);
  assert.equal(social.snapshot.posts[0].text, "Old post 0");
  social.transition(postBefore, postAfter);
  await flush();
  assert.equal(postFake.calls.length, 1);
  postTimers.advance(100);
  await flush();
  assert.equal(postFake.calls.length, 2);
  postTimers.advance(0);
  assert.equal(social.snapshot.posts.length, 50);
  assert.deepEqual(
    social.snapshot.posts.slice(0, 7).map((post) => post.text),
    [
      "New post 6",
      "New post 5",
      "New post 4",
      "New post 3",
      "New post 2",
      "New post 1",
      "Old post 0",
    ],
  );
  assert.ok(
    social.snapshot.posts
      .slice(0, 6)
      .every((post) => post.source === "provider"),
  );
  assert.equal(social.snapshot.posts.at(-1)!.id, "old_43");
  assert.ok(!social.snapshot.posts.some((post) => post.id === "old_47"));
  social.dispose();
});

test("stale save results and timers are discarded and dispose stops playback", async () => {
  const [s0, s1] = statesFor("p0");
  const storage = fakeStorage();
  let releasePending!: (response: Response) => void;
  const captured: { request?: DialogueRequest; signal?: AbortSignal } = {};
  const fake = fakeFetch((request, call) => {
    captured.request = request;
    captured.signal = call.init.signal ?? undefined;
    return new Promise<Response>((resolve) => {
      releasePending = resolve;
    });
  });
  const timers = new ManualTimers();
  const controller = makeController({
    fetch: fake.fetch,
    storage,
    timers,
  });
  controller.setSave("saveA", s0, "session");
  controller.transition(s0, s1);
  assert.ok(captured.request);
  assert.ok(captured.signal);
  const staleRequest = captured.request;
  const staleSignal = captured.signal;
  const storedABefore = storage.getItem(dialogueStorageKey("saveA"));

  controller.setSave("saveB", s0, "");
  assert.equal(staleSignal.aborted, true);
  assert.equal(controller.snapshot.world.length, 0);
  assert.equal(controller.snapshot.posts.length, 2);

  const staleLines: DialogueLine[] = [
    {
      speaker: staleRequest.cast[0].id,
      text: "Stale A line",
      afterMs: 0,
      channel: "bubble",
    },
    {
      speaker: (staleRequest.cast[1] ?? staleRequest.cast[0]).id,
      text: "Stale A line two",
      afterMs: 100,
      channel: "world",
    },
  ];
  releasePending(providerResponse(staleRequest, staleLines));
  await flush();
  timers.advance(10000);
  await flush();
  assert.equal(controller.snapshot.world.length, 0);
  assert.equal(controller.snapshot.bubbles.length, 0);
  assert.equal(controller.snapshot.posts.length, 2);
  assert.ok(!JSON.stringify(controller.snapshot).includes("Stale A line"));
  assert.equal(storage.getItem(dialogueStorageKey("saveA")), storedABefore);
  assert.ok(
    !(storage.getItem(dialogueStorageKey("saveA")) ?? "").includes(
      "Stale A line",
    ),
  );
  assert.ok(
    !(storage.getItem(dialogueStorageKey("saveB")) ?? "").includes(
      "Stale A line",
    ),
  );
  controller.dispose();

  // Dispose mid-timeline clears pending line and bubble timers.
  const disposeTimers = new ManualTimers();
  const disposeFake = fakeFetch(() => {
    throw Error("should not fetch offline");
  });
  const disposable = makeController({
    fetch: disposeFake.fetch,
    storage: fakeStorage(),
    timers: disposeTimers,
  });
  disposable.setSave("saveDispose", s0, "");
  disposable.transition(s0, s1);
  await flush();
  assert.equal(disposeFake.calls.length, 0);
  disposeTimers.advance(0);
  assert.equal(disposable.snapshot.world.length, 1);
  assert.equal(disposable.snapshot.bubbles.length, 1);
  assert.ok(disposeTimers.pendingCount > 0);
  disposable.dispose();
  assert.equal(disposeTimers.pendingCount, 0);
  disposeTimers.advance(10000);
  assert.equal(disposable.snapshot.world.length, 1);
  assert.ok(!disposable.snapshot.world.some((line) => line.afterMs === 600));
});

test("throwing storage does not break dialogue playback", async () => {
  const [s0, s1] = statesFor("p0");
  const timers = new ManualTimers();
  const storage = fakeStorage({}, { get: true, set: true });
  const fake = fakeFetch(() => {
    throw Error("should not fetch");
  });
  const controller = makeController({
    fetch: fake.fetch,
    storage,
    timers,
  });
  assert.doesNotThrow(() => controller.setSave("saveThrow", s0, ""));
  assert.equal(controller.snapshot.posts.length, 2);
  assert.doesNotThrow(() => controller.transition(s0, s1));
  await flush();
  assert.equal(fake.calls.length, 0);
  timers.advance(0);
  timers.advance(600);
  assert.equal(controller.snapshot.world.length, 2);
  assert.ok(controller.snapshot.world.every((line) => line.source === "local"));
  controller.dispose();
});

test("wailer meta is deterministic and footer reflects the newest post source", () => {
  assert.equal(wailerSeedPosts.length, 2);
  assert.deepEqual(
    wailerSeedPosts.map((post) => post.name),
    ["June Harbor", "Theo Moss"],
  );
  assert.equal(
    new Set(wailerSeedPosts.map((post) => post.id)).size,
    wailerSeedPosts.length,
  );
  for (const post of wailerSeedPosts) {
    assert.equal(post.channel, "wailer");
    assert.equal(post.source, "local");
    assert.match(post.handle, /^[a-z0-9_]{2,18}$/);
    assert.ok(post.text.length > 0 && !/offline/i.test(post.text));
    assert.ok(Object.isFrozen(post));
  }

  const post = wailerSeedPosts[0];
  const metaA = wailerPostMeta(post, post.atDay, 120);
  const metaB = wailerPostMeta(post, post.atDay, 120);
  assert.deepEqual(metaA, metaB);
  assert.match(metaA.initials, /^[A-Z]{2}$/);
  assert.ok(Number.isInteger(metaA.hue));
  assert.ok(metaA.hue >= 0 && metaA.hue <= 359);
  assert.match(metaA.label, /^Today · \d{2}:\d{2}$/);
  assert.deepEqual(Object.keys(metaA).sort(), [
    "hue",
    "initials",
    "label",
    "likes",
    "replies",
    "reposts",
  ]);
  for (const count of [metaA.replies, metaA.reposts, metaA.likes]) {
    assert.ok(Number.isInteger(count) && count >= 0);
  }
  const older = wailerPostMeta(post, post.atDay + 2, 120);
  assert.match(older.label, /^Day \d+ · \d{2}:\d{2}$/);
  const popular = wailerPostMeta(post, post.atDay, 5000);
  assert.ok(popular.likes >= metaA.likes);
  assert.ok(popular.replies >= metaA.replies);
  assert.ok(popular.reposts >= metaA.reposts);

  assert.equal(wailerShowsLocalFooter(wailerSeedPosts), true);
  assert.equal(
    wailerShowsLocalFooter([
      { ...post, source: "provider" },
      { ...wailerSeedPosts[1], source: "local" },
    ]),
    false,
  );
  assert.equal(
    wailerShowsLocalFooter([
      { ...post, source: "local" },
      { ...wailerSeedPosts[1], source: "provider" },
    ]),
    true,
  );
  assert.equal(wailerShowsLocalFooter([]), false);
});
