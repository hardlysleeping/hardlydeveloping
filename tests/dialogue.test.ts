import test from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import { arcadeOffer } from "../packages/core/src/arcade.ts";
import { marketOffers } from "../packages/core/src/career.ts";
import {
  activeProject,
  newStudio,
  reduceStudio,
  studioSnapshot,
  type StudioAction,
  type StudioOffer,
  type StudioState,
} from "../packages/core/src/studio.ts";
import {
  FICTIONAL_CRITICS,
  receptions,
} from "../packages/core/src/reception.ts";
import {
  artifactInput,
  artifactVersionInput,
  checkStarterFiles,
  starterForOffer,
} from "../packages/artifacts/src/index.ts";
import {
  MAX_AFTER_MS,
  MAX_CAST,
  MAX_FACTS_JSON,
  MAX_LINES,
  MAX_PERSONA,
  MAX_PLAYER_LINE,
  MAX_REQUEST_BYTES,
  MAX_SOCIAL_POSTS,
  MAX_TEXT,
  MAX_TIMELINE_MS,
  buildDialogueRequest,
  chatBeat,
  dialogueBeats,
  dialogueCast,
  dialogueChatTargets,
  fallbackDialogue,
  parseChatInput,
  parseDialogueRequest,
  parseDialogueResponse,
  timelineSchedule,
  type DialogueBeat,
  type DialogueCastMember,
  type DialogueRequest,
} from "../packages/core/src/dialogue.ts";

const founder: DialogueCastMember = {
  id: "stf_founder",
  name: "Avery Chen",
  handle: "avery_chen",
  role: "Founder",
  persona: "Calm generalist who keeps handover tidy.",
  channels: ["bubble", "world"],
};
const dev: DialogueCastMember = {
  id: "dev",
  name: "Noor Vega",
  handle: "noor_vega",
  role: "Developer",
  persona: "Focused builder with clean estimates.",
  channels: ["bubble", "world"],
};
const qa: DialogueCastMember = {
  id: "qa",
  name: "Kit Ellis",
  handle: "kit_ellis",
  role: "Tester",
  persona: "Checks rough edges and logs the exact steps.",
  channels: ["bubble", "world"],
};
const client: DialogueCastMember = {
  id: "client",
  name: "Marta Voss",
  handle: "client_marta",
  role: "Client",
  persona: "Cares about the brief and the finish.",
  channels: ["bubble", "world"],
};
const town: DialogueCastMember[] = [
  {
    id: "mara_quill",
    name: "Mara Quill",
    handle: "mara_quill",
    role: "Critic · Bedroom Review",
    persona: "Reads every launch closely.",
    channels: ["wailer"],
  },
  {
    id: "ivo_glass",
    name: "Ivo Glass",
    handle: "ivo_glass",
    role: "Critic · Pixel Ledger",
    persona: "Skeptical but fair.",
    channels: ["wailer"],
  },
  {
    id: "june_harbor",
    name: "June Harbor",
    handle: "june_harbor",
    role: "Port Juniper regular",
    persona: "Follows town launches over coffee.",
    channels: ["wailer"],
  },
];
const staff = [founder, dev, qa, client];
const projectFacts = {
  title: "Early Bird Cafe",
  kind: "cafe",
  client: "Marta Voss",
  need: "A simple ordering flow.",
  constraints: ["No dark patterns"],
  requiredFeatures: ["Morning menu"],
  deadlineDay: 5,
  remainingWorkPoints: 30,
  qualityPercent: 90,
  staff: ["Avery Chen", "Noor Vega"],
};
const beatRequest = () => ({
  id: "job_11111111-1111-4111-8111-111111111111",
  kind: "beat" as const,
  trigger: "requirements" as const,
  cast: staff,
  facts: { day: 2, week: 1, project: projectFacts },
});
const socialRequest = () => ({
  id: "job_22222222-2222-4222-8222-222222222222",
  kind: "social" as const,
  trigger: "release" as const,
  cast: town,
  facts: { day: 8, week: 2, title: "Arcade launch" },
});
const chatRequest = () => ({
  id: "job_33333333-3333-4333-8333-333333333333",
  kind: "chat" as const,
  trigger: "chat" as const,
  cast: [dev, qa],
  targetId: "dev",
  playerLine: "How is the build?",
  facts: { day: 2, week: 1, project: projectFacts },
});

test("dialogue caps are fixed contract values", () => {
  assert.equal(MAX_CAST, 8);
  assert.equal(MAX_LINES, 8);
  assert.equal(MAX_SOCIAL_POSTS, 6);
  assert.equal(MAX_TEXT, 180);
  assert.equal(MAX_PLAYER_LINE, 240);
  assert.equal(MAX_AFTER_MS, 8000);
  assert.equal(MAX_TIMELINE_MS, 20000);
  assert.equal(MAX_PERSONA, 120);
  assert.equal(MAX_REQUEST_BYTES, 4096);
  assert.equal(MAX_FACTS_JSON, 1200);
});

test("parseDialogueRequest accepts valid beat, social and chat requests", () => {
  const beat = parseDialogueRequest(beatRequest());
  assert.equal(beat.kind, "beat");
  assert.equal(beat.cast.length, staff.length);
  assert.ok(Object.isFrozen(beat));
  assert.ok(Object.isFrozen(beat.cast));
  assert.ok(Object.isFrozen(beat.cast[0]));
  assert.ok(Object.isFrozen(beat.facts));
  assert.ok(Object.isFrozen(beat.facts.project));

  const social = parseDialogueRequest(socialRequest());
  assert.equal(social.kind, "social");
  assert.ok(Object.isFrozen(social.facts));

  const chat = parseDialogueRequest(chatRequest());
  assert.equal(chat.targetId, "dev");
  assert.equal(chat.playerLine, "How is the build?");
});

test("parseDialogueRequest rejects unknown or missing keys", () => {
  assert.throws(() => parseDialogueRequest({ ...beatRequest(), extra: 1 }));
  const missing = beatRequest();
  delete (missing as Record<string, unknown>).facts;
  assert.throws(() => parseDialogueRequest(missing));
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      facts: { ...beatRequest().facts, secret: "nope" },
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      facts: {
        ...beatRequest().facts,
        project: { ...projectFacts, secret: 1 },
      },
    }),
  );
});

test("parseDialogueRequest enforces trigger and kind pairing", () => {
  assert.throws(() =>
    parseDialogueRequest({ ...socialRequest(), kind: "beat" }),
  );
  assert.throws(() =>
    parseDialogueRequest({ ...beatRequest(), trigger: "chat" }),
  );
  assert.throws(() =>
    parseDialogueRequest({ ...chatRequest(), trigger: "release" }),
  );
  assert.throws(() =>
    parseDialogueRequest({ ...beatRequest(), trigger: "release" }),
  );
  assert.throws(() =>
    parseDialogueRequest({ ...socialRequest(), trigger: "delivery" }),
  );
});

test("parseDialogueRequest enforces job ids, cast and handles", () => {
  assert.throws(() =>
    parseDialogueRequest({ ...beatRequest(), id: "job_not-a-uuid" }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      cast: [founder, { ...founder, handle: "avery_chen" }],
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      cast: [
        { ...founder, id: "stf_founder" },
        { ...dev, id: "stf_founder" },
      ],
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      cast: [{ ...founder, handle: "Bad Handle" }],
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      cast: [{ ...founder, handle: "A" }],
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      cast: [{ ...founder, channels: ["wailer", "bogus"] }],
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      cast: [{ ...founder, persona: "x".repeat(MAX_PERSONA + 1) }],
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      cast: [{ ...founder, name: "Avery\nChen" }],
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      cast: Array.from({ length: MAX_CAST + 1 }, (_, i) => ({
        ...founder,
        id: "staff_" + i,
        handle: "staff_" + i,
      })),
    }),
  );
});

test("parseDialogueRequest enforces recent, target and player line rules", () => {
  const withRecent = parseDialogueRequest({
    ...beatRequest(),
    recent: [{ speaker: "dev", text: "I can start on the menu." }],
  });
  assert.equal(withRecent.recent?.length, 1);
  assert.ok(Object.isFrozen(withRecent.recent));
  assert.ok(Object.isFrozen(withRecent.recent?.[0]));

  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      recent: [{ speaker: "stranger", text: "I am not in the cast." }],
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      recent: Array.from({ length: 5 }, () => ({
        speaker: "dev",
        text: "Again.",
      })),
    }),
  );

  assert.throws(() =>
    parseDialogueRequest({ ...chatRequest(), targetId: "stranger" }),
  );
  assert.throws(() =>
    parseDialogueRequest({ ...chatRequest(), playerLine: "   " }),
  );
  assert.throws(() =>
    parseDialogueRequest({ ...chatRequest(), playerLine: "x".repeat(241) }),
  );
  assert.throws(() =>
    parseDialogueRequest({ ...chatRequest(), playerLine: "a\nb" }),
  );
  const noTarget = chatRequest();
  delete (noTarget as Record<string, unknown>).targetId;
  assert.throws(() => parseDialogueRequest(noTarget));
  const noLine = chatRequest();
  delete (noLine as Record<string, unknown>).playerLine;
  assert.throws(() => parseDialogueRequest(noLine));

  assert.throws(() =>
    parseDialogueRequest({ ...beatRequest(), targetId: "dev" }),
  );
  assert.throws(() =>
    parseDialogueRequest({ ...beatRequest(), playerLine: "Hi" }),
  );
  assert.throws(() =>
    parseDialogueRequest({ ...socialRequest(), targetId: "june_harbor" }),
  );
});

test("parseDialogueRequest enforces facts bounds", () => {
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      facts: { ...beatRequest().facts, day: 0 },
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      facts: { ...beatRequest().facts, week: 1.5 },
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      facts: {
        ...beatRequest().facts,
        project: { ...projectFacts, qualityPercent: 101 },
      },
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      facts: {
        ...beatRequest().facts,
        project: { ...projectFacts, constraints: ["x".repeat(MAX_TEXT + 1)] },
      },
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      facts: {
        ...beatRequest().facts,
        project: {
          ...projectFacts,
          constraints: Array.from({ length: 8 }, () => "c".repeat(170)),
        },
      },
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      facts: { ...beatRequest().facts, title: "bad\u0007title" },
    }),
  );
  assert.throws(() =>
    parseDialogueRequest({
      ...beatRequest(),
      facts: {
        ...beatRequest().facts,
        project: { ...projectFacts, title: "x".repeat(200) },
      },
    }),
  );
});

test("parseDialogueResponse accepts ordered valid lines and freezes them", () => {
  const lines = parseDialogueResponse(
    {
      lines: [
        { speaker: "dev", text: "Hello", afterMs: 0, channel: "bubble" },
        { speaker: "qa", text: "Ready", afterMs: 600, channel: "world" },
      ],
    },
    staff,
    "beat",
  );
  assert.deepEqual(
    lines.map((line) => line.afterMs),
    [0, 600],
  );
  assert.ok(Object.isFrozen(lines));
  assert.ok(Object.isFrozen(lines[0]));
});

test("parseDialogueResponse rejects malformed envelopes, speakers, channels and text", () => {
  const line = {
    speaker: "dev",
    text: "hi",
    afterMs: 0,
    channel: "world",
  };
  assert.throws(() =>
    parseDialogueResponse({ lines: [], extra: 1 }, staff, "beat"),
  );
  assert.throws(() => parseDialogueResponse({ lines: [] }, staff, "beat"));
  assert.throws(() =>
    parseDialogueResponse(
      { lines: [{ ...line, speaker: "stranger" }] },
      staff,
      "beat",
    ),
  );
  assert.throws(() =>
    parseDialogueResponse(
      { lines: [{ ...line, speaker: "dev", channel: "wailer" }] },
      staff,
      "beat",
    ),
  );
  assert.throws(() =>
    parseDialogueResponse(
      { lines: [{ ...line, speaker: "mara_quill", channel: "wailer" }] },
      staff,
      "beat",
    ),
  );
  assert.throws(() =>
    parseDialogueResponse(
      { lines: [{ ...line, text: "a\nb" }] },
      staff,
      "beat",
    ),
  );
  assert.throws(() =>
    parseDialogueResponse(
      { lines: [{ ...line, text: "x".repeat(MAX_TEXT + 1) }] },
      staff,
      "beat",
    ),
  );
  assert.throws(() =>
    parseDialogueResponse({ lines: [{ ...line, text: "   " }] }, staff, "beat"),
  );
  assert.throws(() =>
    parseDialogueResponse({ lines: [{ ...line, extra: true }] }, staff, "beat"),
  );
  assert.throws(() =>
    parseDialogueResponse(
      { lines: [{ ...line, channel: "wailer" }] },
      staff,
      "beat",
    ),
  );
  assert.throws(() =>
    parseDialogueResponse(
      {
        lines: Array.from({ length: MAX_LINES + 1 }, (_, i) => ({
          ...line,
          text: "Line " + i,
        })),
      },
      staff,
      "beat",
    ),
  );
});

test("parseDialogueResponse validates timing and social rules", () => {
  const dev = (afterMs: number) => ({
    speaker: "dev",
    text: "ok",
    afterMs,
    channel: "bubble",
  });
  assert.throws(() =>
    parseDialogueResponse({ lines: [dev(10)] }, staff, "beat"),
  );
  assert.throws(() =>
    parseDialogueResponse(
      { lines: [dev(0), dev(MAX_AFTER_MS + 1)] },
      staff,
      "beat",
    ),
  );
  assert.throws(() =>
    parseDialogueResponse(
      { lines: [dev(0), dev(8000), dev(8000), dev(5000)] },
      staff,
      "beat",
    ),
  );
  assert.ok(
    parseDialogueResponse(
      { lines: [dev(0), dev(MAX_AFTER_MS), dev(MAX_AFTER_MS), dev(4000)] },
      staff,
      "beat",
    ).length === 4,
  );
  const post = (speaker: string, afterMs = 0) => ({
    speaker,
    text: "Town post",
    afterMs,
    channel: "wailer",
  });
  assert.throws(() =>
    parseDialogueResponse({ lines: [post("mara_quill")] }, town, "social"),
  );
  assert.ok(
    parseDialogueResponse(
      {
        lines: [
          post("mara_quill"),
          post("ivo_glass", 200),
          post("june_harbor", 200),
        ],
      },
      town,
      "social",
    ).length === 3,
  );
  assert.throws(() =>
    parseDialogueResponse(
      {
        lines: Array.from({ length: MAX_SOCIAL_POSTS + 1 }, (_, i) =>
          post(i % 2 ? "mara_quill" : "ivo_glass", i ? 100 : 0),
        ),
      },
      town,
      "social",
    ),
  );
  assert.throws(() =>
    parseDialogueResponse(
      {
        lines: [
          {
            speaker: "mara_quill",
            text: "World post",
            afterMs: 0,
            channel: "world",
          },
          post("ivo_glass", 100),
        ],
      },
      town,
      "social",
    ),
  );
});

test("parseDialogueResponse requires the chat target to reply", () => {
  const bystanderOnly = {
    lines: [
      { speaker: "qa", text: "Only bystander", afterMs: 0, channel: "world" },
    ],
  };
  assert.throws(() =>
    parseDialogueResponse(bystanderOnly, [dev, qa], "chat", "dev"),
  );
  assert.throws(() =>
    parseDialogueResponse(
      {
        lines: [
          { speaker: "dev", text: "Reply", afterMs: 0, channel: "bubble" },
        ],
      },
      [dev, qa],
      "chat",
      "stranger",
    ),
  );
  const reply = parseDialogueResponse(
    {
      lines: [
        { speaker: "dev", text: "Reply", afterMs: 0, channel: "bubble" },
        { speaker: "qa", text: "Aside", afterMs: 600, channel: "world" },
      ],
    },
    [dev, qa],
    "chat",
    "dev",
  );
  assert.equal(reply.length, 2);
});

test("parseChatInput trims and enforces one-line bounded input", () => {
  assert.equal(parseChatInput("  hello  "), "hello");
  assert.equal(parseChatInput("   "), null);
  assert.equal(parseChatInput(42), null);
  assert.equal(
    parseChatInput("x".repeat(MAX_PLAYER_LINE)),
    "x".repeat(MAX_PLAYER_LINE),
  );
  assert.equal(parseChatInput("x".repeat(MAX_PLAYER_LINE + 1)), null);
  assert.equal(parseChatInput("a\nb"), null);
  assert.equal(parseChatInput("a\tb"), null);
  assert.equal(parseChatInput("hey\u0000"), null);
});

test("timelineSchedule accumulates gaps as start offsets", () => {
  assert.deepEqual(
    timelineSchedule([{ afterMs: 0 }, { afterMs: 600 }, { afterMs: 250 }]),
    [0, 600, 850],
  );
  assert.deepEqual(timelineSchedule([]), []);
});

// ---- Task 2: cast, facts, builder, chat targets, fallback ----

const catalog = studioOffers();
const cafeOffer = catalog.find((offer) => offer.briefId === "base.cafe")!;

function beatStep(state: StudioState, action: StudioAction): StudioState {
  const result = reduceStudio(state, action, catalog);
  if (!result.ok) throw Error(result.error.message);
  return result.state;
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

function deliverOffer(
  state: StudioState,
  offer: StudioOffer,
  lateDays = 0,
): StudioState {
  let next = beatStep(state, {
    type: "accept_contract",
    briefId: offer.briefId,
    optionalFeatureIds: [],
  });
  let project = activeProject(next)!;
  let guard = 0;
  while (project.status === "developing" && guard++ < 60) {
    next = beatStep(next, { type: "advance_day" });
    project = activeProject(next)!;
  }
  assert.equal(project.status, "review");
  next = beatStep(next, attachFor(offer, project.id));
  next = beatStep(next, { type: "approve_review", projectId: project.id });
  project = activeProject(next)!;
  if (lateDays) {
    while (next.day <= project.deadlineDay + lateDays) {
      next = beatStep(next, { type: "advance_day" });
      project = activeProject(next)!;
    }
  }
  return beatStep(next, {
    type: "deliver",
    projectId: project.id,
    versionId: project.approvedVersionId!,
  });
}

function shipOffer(
  state: StudioState,
  offer: StudioOffer,
  originalTitle?: string,
): StudioState {
  let next = beatStep(state, {
    type: "accept_contract",
    briefId: offer.briefId,
    ...(originalTitle ? { originalTitle } : {}),
  });
  const projectId = activeProject(next)!.id;
  next = beatStep(next, { type: "advance_day" });
  let guard = 0;
  while (activeProject(next)?.status === "developing" && guard++ < 60)
    next = beatStep(next, { type: "advance_day" });
  const project = activeProject(next)!;
  const files = starterForOffer({
    ...offer,
    requiredFeatures: project.requiredFeatures,
    optionalFeatures: [],
  });
  const checks = checkStarterFiles(files, project.requiredTestIds);
  assert.ok(checks.every((check) => check.result === "pass"));
  const versionId = "ver_job" + next.nextId;
  next = beatStep(next, {
    type: "attach_artifact",
    artifactId: "art_job" + next.nextId,
    versionId,
    projectId,
    digest: "a".repeat(64),
    checks,
  });
  next = beatStep(next, { type: "approve_review", projectId });
  return beatStep(next, { type: "deliver", projectId, versionId });
}

function acceptedCafe(state = newStudio(42)): StudioState {
  return beatStep(state, {
    type: "accept_contract",
    briefId: cafeOffer.briefId,
    optionalFeatureIds: [],
  });
}

function deliveredCafe(): StudioState {
  return deliverOffer(newStudio(42), cafeOffer);
}

const jobId = (n: number) =>
  `job_${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;

test("buildDialogueRequest builds the requirements cast and real project facts", () => {
  let state = deliveredCafe();
  state = beatStep(state, {
    type: "recruit",
    specialist: "dev",
    level: 1,
  });
  const nextOffer = catalog.find((offer) => offer.briefId === "base.tasks")!;
  state = beatStep(state, {
    type: "accept_contract",
    briefId: nextOffer.briefId,
    optionalFeatureIds: [],
  });
  const project = activeProject(state)!;
  const before = studioSnapshot(state);
  const beat: DialogueBeat = {
    key: "requirements:" + project.id,
    kind: "beat",
    trigger: "requirements",
    projectId: project.id,
  };
  const request = buildDialogueRequest(state, beat, { id: jobId(1) });
  assert.equal(studioSnapshot(state), before);
  assert.deepEqual(parseDialogueRequest(request), request);

  assert.equal(request.kind, "beat");
  assert.equal(request.trigger, "requirements");
  assert.deepEqual(
    request.cast.map((member) => member.id),
    ["stf_founder", "dev", "client"],
  );
  for (const member of request.cast) {
    assert.match(member.handle, /^[a-z0-9_]{2,18}$/);
    assert.ok(
      member.persona.length > 0 && member.persona.length <= MAX_PERSONA,
    );
    assert.deepEqual(member.channels, ["bubble", "world"]);
  }
  assert.equal(request.cast[0].name, "Avery Chen");
  assert.equal(request.cast[0].handle, "avery_chen");
  assert.equal(request.cast[1].name, "Noor Vega");
  assert.equal(request.cast[1].handle, "noor_vega");
  const clientMember = request.cast.find((member) => member.id === "client")!;
  assert.equal(clientMember.name, project.clientName);
  assert.equal(clientMember.role, project.clientPriority);
  assert.match(clientMember.handle, /^client_[a-z0-9_]{2,}$/);

  const facts = request.facts;
  assert.equal(facts.day, state.day);
  assert.equal(facts.week, state.week);
  assert.equal(facts.original, undefined);
  assert.equal(facts.reception, undefined);
  assert.deepEqual(Object.keys(request).sort(), [
    "cast",
    "facts",
    "id",
    "kind",
    "trigger",
  ]);
  assert.ok(
    request.cast.every(
      (member) =>
        Object.keys(member).sort().join(",") ===
        "channels,handle,id,name,persona,role",
    ),
  );
  assert.ok(!JSON.stringify(request).includes("specialist"));
  assert.ok(!JSON.stringify(request).includes("clientPriority"));
  assert.ok(!JSON.stringify(request).includes("apiKey"));
  const pf = facts.project!;
  assert.deepEqual(Object.keys(pf).sort(), [
    "client",
    "constraints",
    "deadlineDay",
    "kind",
    "need",
    "qualityPercent",
    "remainingWorkPoints",
    "requiredFeatures",
    "staff",
    "title",
  ]);
  assert.equal(pf.title, project.title);
  assert.equal(pf.kind, project.kind);
  assert.equal(pf.client, project.clientName);
  assert.equal(pf.need, project.need);
  assert.deepEqual(pf.constraints, project.constraints);
  assert.deepEqual(
    pf.requiredFeatures,
    project.requiredFeatures.map((feature) => feature.title),
  );
  assert.equal(pf.deadlineDay, project.deadlineDay);
  assert.equal(pf.remainingWorkPoints, project.remainingWorkPoints);
  assert.equal(pf.qualityPercent, Math.round(project.qualityBps / 100));
  assert.deepEqual(pf.staff, ["Avery Chen", "Noor Vega"]);
});

test("original Arcade releases use the six town voices and neutral original facts", () => {
  let state = newStudio(42);
  for (const offer of catalog) state = shipOffer(state, offer);
  const arcade = arcadeOffer(state, catalog, "puzzle");
  state = shipOffer(state, arcade, "Logic Pond");
  const project = state.projects.at(-1)!;
  assert.equal(project.path, "original");
  assert.equal(project.status, "delivered");
  const beat: DialogueBeat = {
    key: "release:" + project.id,
    kind: "social",
    trigger: "release",
    projectId: project.id,
  };
  const before = studioSnapshot(state);
  const request = buildDialogueRequest(state, beat, { id: jobId(2) });
  assert.equal(studioSnapshot(state), before);
  assert.equal(request.kind, "social");
  assert.equal(request.cast.length, 6);
  assert.deepEqual(
    request.cast.map((member) => member.id),
    [
      "mara_quill",
      "ivo_glass",
      "noor_okafor",
      "anders_pike",
      "june_harbor",
      "theo_moss",
    ],
  );
  for (const member of request.cast) {
    assert.deepEqual(member.channels, ["wailer"]);
    assert.match(member.handle, /^[a-z0-9_]{2,18}$/);
    assert.ok(
      member.persona.length > 0 && member.persona.length <= MAX_PERSONA,
    );
  }
  assert.deepEqual(
    request.cast.slice(0, 4).map((member) => member.name),
    FICTIONAL_CRITICS.map((critic) => critic.split(" · ")[0]),
  );
  assert.deepEqual(request.facts, {
    day: state.day,
    week: state.week,
    original: true,
    title: "Logic Pond",
  });
  assert.equal("project" in request.facts, false);
  assert.equal("reception" in request.facts, false);
  assert.deepEqual(parseDialogueRequest(request), request);
});

test("non-original delivered releases carry project and reception facts", () => {
  const state = deliveredCafe();
  const project = state.projects[0];
  const reception = receptions(state)[0];
  const request = buildDialogueRequest(
    state,
    {
      key: "release:" + project.id,
      kind: "social",
      trigger: "release",
      projectId: project.id,
    },
    { id: jobId(3) },
  );
  assert.equal(request.cast.length, 6);
  assert.ok(
    request.cast.every((member) => member.channels.join() === "wailer"),
  );
  const facts = request.facts;
  assert.equal(facts.original, undefined);
  assert.equal(facts.title, undefined);
  assert.equal(facts.project?.title, project.title);
  assert.equal(facts.project?.client, project.clientName);
  assert.equal(facts.reception?.outcome, reception.outcome);
  assert.equal(facts.reception?.score, reception.score);
  assert.equal(facts.reception?.clientReply, reception.clientReply);
  assert.deepEqual(facts.reception?.failedChecks, reception.failedChecks);
  assert.deepEqual(parseDialogueRequest(request), request);
});

test("dialogueChatTargets lists roster staff and the client of the active or last client project", () => {
  const fresh = newStudio(42);
  assert.deepEqual(
    dialogueChatTargets(fresh).map((target) => ({
      id: target.id,
      name: target.name,
      role: target.role,
      projectId: target.projectId,
    })),
    [
      {
        id: "stf_founder",
        name: "Avery Chen",
        role: "generalist",
        projectId: null,
      },
    ],
  );
  assert.ok(Object.isFrozen(dialogueChatTargets(fresh)));

  let state = deliveredCafe();
  state = beatStep(state, { type: "recruit", specialist: "dev", level: 1 });
  const targets = dialogueChatTargets(state);
  assert.deepEqual(
    targets.map((target) => target.id),
    ["stf_founder", "dev", "client"],
  );
  assert.deepEqual(
    targets.map((target) => target.projectId),
    [null, null, state.projects[0].id],
  );
  const client = targets.find((target) => target.id === "client")!;
  assert.equal(client.name, state.projects[0].clientName);
  assert.equal(client.role, state.projects[0].clientPriority);
  assert.ok(targets.every((target) => Object.isFrozen(target)));
});

test("chat beats bind a target, validate the player line and pick a deterministic bystander", () => {
  let state = deliveredCafe();
  state = beatStep(state, { type: "recruit", specialist: "dev", level: 1 });
  const target = dialogueChatTargets(state).find(
    (entry) => entry.id === "stf_founder",
  )!;
  const beat = chatBeat(jobId(4), target, "  How is the build?  ");
  assert.deepEqual(beat, {
    key: "chat:" + jobId(4),
    kind: "chat",
    trigger: "chat",
    projectId: null,
    targetId: "stf_founder",
    playerLine: "  How is the build?  ",
  });
  const request = buildDialogueRequest(state, beat, { id: jobId(4) });
  assert.deepEqual(
    request.cast.map((member) => member.id),
    ["stf_founder", "dev"],
  );
  assert.equal(request.targetId, "stf_founder");
  assert.equal(request.playerLine, "How is the build?");
  assert.equal(request.kind, "chat");
  assert.equal(request.trigger, "chat");
  assert.deepEqual(parseDialogueRequest(request), request);

  assert.throws(() =>
    buildDialogueRequest(state, chatBeat(jobId(5), target, "x".repeat(241)), {
      id: jobId(5),
    }),
  );
  assert.throws(() =>
    buildDialogueRequest(state, chatBeat(jobId(6), target, "   "), {
      id: jobId(6),
    }),
  );

  const clientTarget = dialogueChatTargets(state).find(
    (entry) => entry.id === "client",
  )!;
  const clientProject = state.projects[0];
  const withSpecialist = { ...clientProject, specialist: "dev" as const };
  assert.deepEqual(
    dialogueCast(state, "chat", withSpecialist, "client").map((m) => m.id),
    ["client", "dev"],
  );
  assert.deepEqual(
    dialogueCast(state, "chat", clientProject, "client").map((m) => m.id),
    ["client", "stf_founder"],
  );
  const devTarget = dialogueChatTargets(state).find(
    (entry) => entry.id === "dev",
  )!;
  assert.deepEqual(
    dialogueCast(state, "chat", clientProject, "dev").map((m) => m.id),
    ["dev"],
  );
  assert.equal(
    buildDialogueRequest(state, chatBeat(jobId(7), clientTarget, "Thanks"), {
      id: jobId(7),
    }).targetId,
    "client",
  );
  const fakeStaff = { ...devTarget, id: "nobody" };
  assert.throws(() => dialogueCast(state, "chat", clientProject, fakeStaff.id));
});

test("buildDialogueRequest filters recent lines and stays under the hard byte cap", () => {
  const accepted = acceptedCafe();
  const project = activeProject(accepted)!;
  const beat: DialogueBeat = {
    key: "requirements:" + project.id,
    kind: "beat",
    trigger: "requirements",
    projectId: project.id,
  };
  const recent = [
    { speaker: "stf_founder", text: "one" },
    { speaker: "client", text: "two" },
    { speaker: "stranger", text: "skip" },
    { speaker: "stf_founder", text: "three" },
    { speaker: "client", text: "four" },
    { speaker: "stf_founder", text: "five" },
  ];
  const trimmedRecent = buildDialogueRequest(accepted, beat, {
    id: jobId(8),
    recent,
  });
  assert.deepEqual(
    trimmedRecent.recent?.map((line) => line.text),
    ["two", "three", "four", "five"],
  );
  assert.ok(trimmedRecent.recent?.every((line) => line.speaker !== "stranger"));

  const longState = structuredClone(deliveredCafe());
  const longProject = longState.projects[0];
  longProject.title = "X".repeat(400);
  longProject.clientName = "Extremely Long Client Name ".repeat(12);
  longProject.need = "Need ".repeat(250);
  longProject.constraints = Array.from(
    { length: 12 },
    (_, index) => `Constraint ${index} ` + "c".repeat(250),
  );
  longProject.requiredFeatures = Array.from({ length: 12 }, (_, index) => ({
    ...longProject.requiredFeatures[0],
    id: "feature_" + index,
    title: `Feature ${index} ` + "f".repeat(250),
  }));
  const longRecent = Array.from({ length: 4 }, (_, index) => ({
    speaker: index % 2 ? "client" : "stf_founder",
    text: "recent ".repeat(30).trim().slice(0, MAX_TEXT),
  }));
  const longReq = buildDialogueRequest(
    longState,
    {
      key: "delivery:" + longProject.id,
      kind: "beat",
      trigger: "delivery",
      projectId: longProject.id,
    },
    { id: jobId(9), recent: longRecent },
  );
  const bytes = Buffer.byteLength(JSON.stringify(longReq), "utf8");
  assert.ok(bytes <= MAX_REQUEST_BYTES, `request was ${bytes} bytes`);
  assert.ok(
    Buffer.byteLength(JSON.stringify(longReq.facts), "utf8") <= MAX_FACTS_JSON,
  );
  assert.deepEqual(parseDialogueRequest(longReq), longReq);
  assert.equal(longReq.recent?.length ?? 0, 0);
  for (const member of longReq.cast) {
    assert.ok(member.persona.length <= 80);
    assert.ok(member.name.length <= MAX_TEXT);
    assert.ok(member.role.length <= MAX_TEXT);
    assert.match(member.handle, /^[a-z0-9_]{2,18}$/);
  }
  const facts = longReq.facts.project!;
  assert.ok(facts.title.length <= MAX_TEXT);
  assert.ok(facts.client.length <= MAX_TEXT);
  assert.ok(facts.need.length >= 1 && facts.need.length <= MAX_TEXT);
  assert.ok(facts.constraints.length <= 2);
  assert.ok(facts.requiredFeatures.length <= 2);
  assert.ok(facts.constraints.every((item) => item.length <= MAX_TEXT));
  assert.ok(facts.requiredFeatures.every((item) => item.length <= MAX_TEXT));
  assert.ok(facts.need.length < longProject.need.length);
});

function assertFallback(request: DialogueRequest) {
  const lines = fallbackDialogue(request);
  assert.deepEqual(fallbackDialogue(request), lines);
  assert.deepEqual(
    parseDialogueResponse(
      { lines },
      request.cast,
      request.kind,
      request.targetId,
    ),
    lines,
  );
  assert.ok(Object.isFrozen(lines));
  assert.ok(lines.length >= 1);
  if (request.kind === "social") {
    assert.ok(lines.length >= 2 && lines.length <= MAX_SOCIAL_POSTS);
    assert.ok(lines.every((line) => line.channel === "wailer"));
  } else {
    assert.ok(lines.length <= MAX_LINES);
    assert.ok(lines.every((line) => line.channel !== "wailer"));
  }
  assert.equal(lines[0].afterMs, 0);
  let elapsed = 0;
  for (const [index, line] of lines.entries()) {
    assert.ok(line.text.length >= 1 && line.text.length <= MAX_TEXT);
    assert.ok(!/[\u0000-\u001f\u007f]/.test(line.text));
    if (index > 0) assert.ok(line.afterMs >= 0 && line.afterMs <= MAX_AFTER_MS);
    elapsed += line.afterMs;
    assert.ok(elapsed <= MAX_TIMELINE_MS);
  }
  if (request.kind === "chat") {
    assert.ok(lines.some((line) => line.speaker === request.targetId));
  }
  return lines;
}

test("fallbackDialogue is deterministic, valid for every kind and keeps state untouched", () => {
  const accepted = acceptedCafe();
  const project = activeProject(accepted)!;
  const beforeAccepted = studioSnapshot(accepted);
  const requirementRequest = buildDialogueRequest(
    accepted,
    {
      key: "requirements:" + project.id,
      kind: "beat",
      trigger: "requirements",
      projectId: project.id,
    },
    { id: jobId(10) },
  );
  const requirementLines = assertFallback(requirementRequest);
  assert.equal(studioSnapshot(accepted), beforeAccepted);
  assert.equal(requirementLines.length, 2);
  assert.equal(requirementLines[0].speaker, "stf_founder");
  assert.equal(requirementLines[0].channel, "bubble");
  assert.equal(requirementLines[1].afterMs, 600);

  const reviewRequest = buildDialogueRequest(
    accepted,
    {
      key: "review:" + project.id,
      kind: "beat",
      trigger: "review",
      projectId: project.id,
    },
    { id: jobId(11) },
  );
  const reviewLines = assertFallback(reviewRequest);
  assert.equal(reviewLines.length, 2);

  const hitState = deliveredCafe();
  const hitProject = hitState.projects[0];
  const beforeHit = studioSnapshot(hitState);
  const hitRequest = buildDialogueRequest(
    hitState,
    {
      key: "delivery:" + hitProject.id,
      kind: "beat",
      trigger: "delivery",
      projectId: hitProject.id,
    },
    { id: jobId(12) },
  );
  const hitLines = assertFallback(hitRequest);
  assert.equal(studioSnapshot(hitState), beforeHit);

  const missState = deliverOffer(newStudio(42), cafeOffer, 2);
  const missProject = missState.projects[0];
  assert.equal(receptions(missState)[0].outcome, "miss");
  const missRequest = buildDialogueRequest(
    missState,
    {
      key: "delivery:" + missProject.id,
      kind: "beat",
      trigger: "delivery",
      projectId: missProject.id,
    },
    { id: jobId(13) },
  );
  const missLines = assertFallback(missRequest);
  assert.notDeepEqual(
    missLines.map((line) => line.text),
    hitLines.map((line) => line.text),
  );

  const hitSocial = assertFallback(
    buildDialogueRequest(
      hitState,
      {
        key: "release:" + hitProject.id,
        kind: "social",
        trigger: "release",
        projectId: hitProject.id,
      },
      { id: jobId(14) },
    ),
  );
  assert.ok(hitSocial.length >= 2 && hitSocial.length <= 4);
  const missSocial = assertFallback(
    buildDialogueRequest(
      missState,
      {
        key: "release:" + missProject.id,
        kind: "social",
        trigger: "release",
        projectId: missProject.id,
      },
      { id: jobId(15) },
    ),
  );
  assert.notDeepEqual(
    hitSocial.map((line) => line.text),
    missSocial.map((line) => line.text),
  );

  let originalState = newStudio(42);
  for (const offer of catalog) originalState = shipOffer(originalState, offer);
  originalState = shipOffer(
    originalState,
    arcadeOffer(originalState, catalog, "puzzle"),
    "Logic Pond",
  );
  const originalProject = originalState.projects.at(-1)!;
  const originalSocial = assertFallback(
    buildDialogueRequest(
      originalState,
      {
        key: "release:" + originalProject.id,
        kind: "social",
        trigger: "release",
        projectId: originalProject.id,
      },
      { id: jobId(16) },
    ),
  );
  assert.ok(originalSocial.every((line) => line.channel === "wailer"));
  assert.ok(originalSocial.some((line) => line.text.includes("Logic Pond")));

  let chatState = deliveredCafe();
  chatState = beatStep(chatState, {
    type: "recruit",
    specialist: "dev",
    level: 1,
  });
  const targets = dialogueChatTargets(chatState);
  const chatRequest = buildDialogueRequest(
    chatState,
    chatBeat(jobId(17), targets[0], "How is the build?"),
    { id: jobId(17) },
  );
  assert.deepEqual(
    chatRequest.cast.map((member) => member.id),
    ["stf_founder", "dev"],
  );
  const chatLines = assertFallback(chatRequest);
  assert.equal(chatLines[0].speaker, "stf_founder");
  assert.equal(chatLines[0].channel, "bubble");
  assert.equal(chatLines[1].speaker, "dev");
  assert.equal(chatLines[1].afterMs, 700);

  const soloChat = buildDialogueRequest(
    chatState,
    chatBeat(
      jobId(18),
      targets.find((target) => target.id === "dev")!,
      "Still there?",
    ),
    { id: jobId(18) },
  );
  const soloLines = assertFallback(soloChat);
  assert.equal(soloLines.length, 1);
  assert.equal(soloLines[0].speaker, "dev");
});

// ---- Task 3: pure transition beat detector ----

function catalogShipped(): StudioState {
  let state = newStudio(42);
  for (const offer of catalog) state = shipOffer(state, offer);
  return state;
}

function specialistReviewTransition(): {
  before: StudioState;
  after: StudioState;
  projectId: string;
} {
  let state = catalogShipped();
  state = beatStep(state, { type: "acquire", building: "social" });
  state = beatStep(state, { type: "recruit", specialist: "dev", level: 1 });
  const offer = marketOffers(state, catalog).find((entry) =>
    entry.briefId.startsWith("city.social-"),
  )!;
  assert.ok(offer);
  state = beatStep(state, {
    type: "accept_contract",
    briefId: offer.briefId,
    specialist: "dev",
    allocation: "balanced",
  });
  const project = state.projects.find((entry) => entry.specialist === "dev")!;
  assert.equal(project.status, "developing");
  let before = state;
  let guard = 0;
  while (project.status === "developing" && guard++ < 40) {
    const after = beatStep(before, { type: "advance_day" });
    const updated = after.projects.find((entry) => entry.id === project.id)!;
    if (updated.status === "review") {
      return { before, after, projectId: project.id };
    }
    before = after;
  }
  throw Error("specialist project never reached review");
}

test("dialogueBeats reports requirements on client contracts but not original arcade games", () => {
  const fresh = newStudio(42);
  const accepted = acceptedCafe();
  const projectId = activeProject(accepted)!.id;
  const beforeSnapshot = studioSnapshot(fresh);
  const beats = dialogueBeats(fresh, accepted);
  assert.deepEqual(beats, [
    {
      key: "requirements:" + projectId,
      kind: "beat",
      trigger: "requirements",
      projectId,
    },
  ]);
  assert.equal(studioSnapshot(fresh), beforeSnapshot);
  assert.deepEqual(dialogueBeats(fresh, accepted), beats);
  assert.ok(Object.isFrozen(beats));
  assert.ok(Object.isFrozen(beats[0]));

  let market = catalogShipped();
  const arcade = arcadeOffer(market, catalog, "puzzle");
  const acceptedOriginal = beatStep(market, {
    type: "accept_contract",
    briefId: arcade.briefId,
    originalTitle: "Logic Pond",
  });
  assert.deepEqual(dialogueBeats(market, acceptedOriginal), []);
});

test("dialogueBeats reports a founder review once and stays silent for specialist-owned reviews until handoff", () => {
  let state = acceptedCafe();
  let project = activeProject(state)!;
  let before = state;
  let guard = 0;
  let reachedReview = false;
  while (project.status === "developing" && guard++ < 60) {
    const after = beatStep(before, { type: "advance_day" });
    const updated = activeProject(after)!;
    if (updated.status === "review") {
      const reviewBeat = {
        key: "review:" + project.id,
        kind: "beat" as const,
        trigger: "review" as const,
        projectId: project.id,
      };
      assert.deepEqual(dialogueBeats(before, after), [reviewBeat]);
      // Already founder-reviewable before the transition: no second beat.
      assert.deepEqual(dialogueBeats(after, after), []);
      assert.deepEqual(
        dialogueBeats(after, beatStep(after, { type: "advance_day" })),
        [],
      );
      reachedReview = true;
      break;
    }
    before = after;
  }
  assert.ok(reachedReview, "project never reached review");

  const delegation = specialistReviewTransition();
  assert.deepEqual(dialogueBeats(delegation.before, delegation.after), []);
  const handoff = beatStep(delegation.after, {
    type: "take_review",
    projectId: delegation.projectId,
  });
  assert.deepEqual(dialogueBeats(delegation.after, handoff), [
    {
      key: "review:" + delegation.projectId,
      kind: "beat",
      trigger: "review",
      projectId: delegation.projectId,
    },
  ]);
});

test("dialogueBeats emits delivery then release for client work and only release for original arcade launches", () => {
  let state = acceptedCafe();
  const projectId = activeProject(state)!.id;
  let guard = 0;
  while (activeProject(state)!.status === "developing" && guard++ < 60)
    state = beatStep(state, { type: "advance_day" });
  assert.equal(activeProject(state)!.status, "review");
  state = beatStep(state, attachFor(cafeOffer, projectId));
  state = beatStep(state, { type: "approve_review", projectId });
  const before = state;
  const after = beatStep(state, {
    type: "deliver",
    projectId,
    versionId: activeProject(state)!.approvedVersionId!,
  });
  const beforeSnapshot = studioSnapshot(before);
  const afterSnapshot = studioSnapshot(after);
  const beats = dialogueBeats(before, after);
  assert.deepEqual(beats, [
    {
      key: "delivery:" + projectId,
      kind: "beat",
      trigger: "delivery",
      projectId,
    },
    {
      key: "release:" + projectId,
      kind: "social",
      trigger: "release",
      projectId,
    },
  ]);
  assert.equal(studioSnapshot(before), beforeSnapshot);
  assert.equal(studioSnapshot(after), afterSnapshot);
  assert.deepEqual(dialogueBeats(before, after), beats);
  // Same transition repeated or a legacy state already mid-status: no beats.
  assert.deepEqual(dialogueBeats(after, after), []);
  assert.deepEqual(
    dialogueBeats(after, beatStep(after, { type: "advance_day" })),
    [],
  );

  let market = catalogShipped();
  const arcade = arcadeOffer(market, catalog, "puzzle");
  market = beatStep(market, {
    type: "accept_contract",
    briefId: arcade.briefId,
    originalTitle: "Logic Pond",
  });
  const originalId = activeProject(market)!.id;
  market = beatStep(market, { type: "advance_day" });
  guard = 0;
  while (activeProject(market)!.status === "developing" && guard++ < 60)
    market = beatStep(market, { type: "advance_day" });
  const originalProject = activeProject(market)!;
  const originalOffer = arcadeOffer(market, catalog, "puzzle");
  const files = starterForOffer({
    ...originalOffer,
    requiredFeatures: originalProject.requiredFeatures,
    optionalFeatures: [],
  });
  const checks = checkStarterFiles(files, originalProject.requiredTestIds);
  const versionId = "ver_original_" + market.nextId;
  market = beatStep(market, {
    type: "attach_artifact",
    artifactId: "art_original_" + market.nextId,
    versionId,
    projectId: originalId,
    digest: "b".repeat(64),
    checks,
  });
  market = beatStep(market, { type: "approve_review", projectId: originalId });
  const originalBefore = market;
  const originalAfter = beatStep(market, {
    type: "deliver",
    projectId: originalId,
    versionId,
  });
  assert.deepEqual(dialogueBeats(originalBefore, originalAfter), [
    {
      key: "release:" + originalId,
      kind: "social",
      trigger: "release",
      projectId: originalId,
    },
  ]);
});

test("dialogueBeats orders multiple reviews and deliveries deterministically without mutating state", () => {
  const template = deliveredCafe().projects[0];
  const first = {
    ...template,
    id: "prj_first",
    contractId: "ctr_first",
    status: "developing" as const,
  };
  const second = {
    ...template,
    id: "prj_second",
    contractId: "ctr_second",
    status: "developing" as const,
  };
  const base = { ...newStudio(42) };
  const reviewBefore = { ...base, projects: [first, second] };
  const reviewAfter = {
    ...base,
    projects: [
      { ...first, status: "review" as const },
      { ...second, status: "review" as const },
    ],
  };
  assert.deepEqual(
    dialogueBeats(reviewBefore, reviewAfter).map((beat) => beat.key),
    ["review:prj_first", "review:prj_second"],
  );

  const acceptedBefore = {
    ...base,
    projects: [
      {
        ...template,
        id: "prj_a",
        contractId: "ctr_a",
        status: "accepted" as const,
      },
      {
        ...template,
        id: "prj_b",
        contractId: "ctr_b",
        status: "accepted" as const,
      },
    ],
  };
  const deliveredAfter = {
    ...base,
    projects: [
      {
        ...template,
        id: "prj_a",
        contractId: "ctr_a",
        status: "delivered" as const,
      },
      {
        ...template,
        id: "prj_b",
        contractId: "ctr_b",
        status: "delivered" as const,
      },
    ],
  };
  const beforeCopy = structuredClone(acceptedBefore);
  const afterCopy = structuredClone(deliveredAfter);
  const beats = dialogueBeats(acceptedBefore, deliveredAfter);
  assert.deepEqual(
    beats.map((beat) => `${beat.kind}:${beat.trigger}:${beat.projectId}`),
    [
      "beat:delivery:prj_a",
      "beat:delivery:prj_b",
      "social:release:prj_a",
      "social:release:prj_b",
    ],
  );
  assert.deepEqual(dialogueBeats(acceptedBefore, deliveredAfter), beats);
  assert.deepEqual(acceptedBefore, beforeCopy);
  assert.deepEqual(deliveredAfter, afterCopy);
  assert.deepEqual(dialogueBeats(deliveredAfter, deliveredAfter), []);
});
