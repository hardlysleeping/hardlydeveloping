import test from "node:test";
import assert from "node:assert/strict";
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
  parseChatInput,
  parseDialogueRequest,
  parseDialogueResponse,
  timelineSchedule,
  type DialogueCastMember,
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
      facts: { ...beatRequest().facts, project: { ...projectFacts, secret: 1 } },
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
      cast: [{ ...founder, id: "stf_founder" }, { ...dev, id: "stf_founder" }],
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
  assert.throws(() => parseDialogueResponse({ lines: [], extra: 1 }, staff, "beat"));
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
    parseDialogueResponse(
      { lines: [{ ...line, text: "   " }] },
      staff,
      "beat",
    ),
  );
  assert.throws(() =>
    parseDialogueResponse(
      { lines: [{ ...line, extra: true }] },
      staff,
      "beat",
    ),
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
    parseDialogueResponse({ lines: [dev(0), dev(MAX_AFTER_MS + 1)] }, staff, "beat"),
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
      { lines: [post("mara_quill"), post("ivo_glass", 200), post("june_harbor", 200)] },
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
          { speaker: "mara_quill", text: "World post", afterMs: 0, channel: "world" },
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
    lines: [{ speaker: "qa", text: "Only bystander", afterMs: 0, channel: "world" }],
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
  assert.equal(parseChatInput("x".repeat(MAX_PLAYER_LINE)), "x".repeat(MAX_PLAYER_LINE));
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
