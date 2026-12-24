import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { playServer } from "../apps/gateway/src/play.ts";
import {
  DIALOGUE_SYSTEM_PROMPT,
  buildDialogueProviderCall,
  parseDialogueProviderResponse,
} from "../apps/gateway/src/dialogue.ts";
import {
  parseDialogueRequest,
  type DialogueChannel,
  type DialogueLine,
  type DialogueRequest,
} from "../packages/core/src/dialogue.ts";

const jobId = (n: number) =>
  `job_${n.toString(16).padStart(8, "0")}-1111-4111-8111-111111111111`;

const founder = {
  id: "stf_founder",
  name: "Avery Chen",
  handle: "avery_chen",
  role: "generalist",
  persona: "Calm generalist.",
  channels: ["bubble", "world"] as const,
};
const client = {
  id: "client",
  name: "Marta Voss",
  handle: "client_marta",
  role: "Client",
  persona: "Cares about the brief.",
  channels: ["bubble", "world"] as const,
};
const projectFacts = {
  title: "Early Bird Cafe",
  kind: "site",
  client: "Marta Voss",
  need: "A simple ordering flow.",
  constraints: ["No dark patterns"],
  requiredFeatures: ["Morning menu"],
  deadlineDay: 5,
  remainingWorkPoints: 30,
  qualityPercent: 90,
  staff: ["Avery Chen", "Marta Voss"],
};

const beatBody = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  kind: "beat",
  trigger: "requirements",
  cast: [founder, client],
  facts: { day: 2, week: 1, project: projectFacts },
  ...overrides,
});
const chatBody = (id: string) => ({
  id,
  kind: "chat",
  trigger: "chat",
  cast: [founder, client],
  targetId: "stf_founder",
  playerLine: "How is the build?",
  facts: { day: 2, week: 1, project: projectFacts },
});
const designBody = (id: string) => ({
  briefId: "base.cafe",
  direction: "A",
  approve: true,
  id,
});

function linesFor(request: DialogueRequest): DialogueLine[] {
  if (request.kind === "social") {
    return request.cast.slice(0, 2).map((member, index) => ({
      speaker: member.id,
      text: `Town note ${index + 1} on ${request.facts.title ?? "the launch"}`,
      afterMs: index === 0 ? 0 : 200,
      channel: "wailer" as const,
    }));
  }
  const first = request.cast[0];
  if (request.kind === "chat") {
    const target = request.cast.find(
      (member) => member.id === request.targetId,
    )!;
    const pick = (member: typeof target, preferred: DialogueChannel) =>
      member.channels.includes(preferred) ? preferred : member.channels[0];
    const lines: DialogueLine[] = [
      {
        speaker: target.id,
        text: "On it.",
        afterMs: 0,
        channel: pick(target, "bubble"),
      },
    ];
    const other = request.cast.find((member) => member.id !== target.id);
    if (other) {
      lines.push({
        speaker: other.id,
        text: "Watching too.",
        afterMs: 200,
        channel: pick(other, "world"),
      });
    }
    return lines;
  }
  const pick = (member: typeof first, preferred: DialogueChannel) =>
    member.channels.includes(preferred) ? preferred : member.channels[0];
  const lines: DialogueLine[] = [
    {
      speaker: first.id,
      text: `Line from ${first.name}`,
      afterMs: 0,
      channel: pick(first, "bubble"),
    },
  ];
  const second = request.cast[1];
  if (second) {
    lines.push({
      speaker: second.id,
      text: `Reply from ${second.name}`,
      afterMs: 200,
      channel: pick(second, "world"),
    });
  }
  return lines;
}

const providerPayload = (lines: readonly DialogueLine[]) => ({
  choices: [
    {
      finish_reason: "stop",
      message: { content: JSON.stringify({ lines }) },
    },
  ],
  usage: { total_tokens: 77 },
});

function designUpstream(body: any) {
  const designPrompt = JSON.parse(body.messages[1].content);
  return Response.json({
    choices: [
      {
        finish_reason: "stop",
        message: {
          content: JSON.stringify({
            headline: "Good mornings start here",
            feature: designPrompt.features[0],
            palette: "ocean",
          }),
        },
      },
    ],
    usage: { total_tokens: 12 },
  });
}

type FakeOptions = {
  onDialogue?: (
    request: DialogueRequest,
    body: any,
  ) => Response | Promise<Response>;
  onDesign?: (body: any) => Response | Promise<Response>;
};

function dialogueFake(options: FakeOptions = {}) {
  const calls: Array<{ url: string; init: any; body: any }> = [];
  const send = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ url: String(url), init: init as any, body });
    if (body.max_tokens === 480) {
      const request = JSON.parse(body.messages[1].content) as DialogueRequest;
      if (options.onDialogue) return await options.onDialogue(request, body);
      return Response.json(providerPayload(linesFor(request)));
    }
    if (options.onDesign) return await options.onDesign(body);
    return designUpstream(body);
  }) as typeof fetch;
  return {
    send,
    calls,
    dialogueCalls: () => calls.filter((entry) => entry.body.max_tokens === 480),
  };
}

async function makeServer(
  send: typeof fetch,
  key = "mock-private-key",
  initialClock = 0,
) {
  let clock = initialClock;
  const server = playServer(key, send, undefined, "test-session", () => clock);
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const address = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    advance(ms: number) {
      clock += ms;
    },
    now() {
      return clock;
    },
    close() {
      return new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

async function call(
  origin: string,
  path: string,
  body: unknown,
  opts: { origin?: string; session?: string; contentType?: string } = {},
) {
  const res = await fetch(origin + path, {
    method: "POST",
    headers: {
      Origin: opts.origin ?? origin,
      "X-Studio-Session": opts.session ?? "test-session",
      "content-type": opts.contentType ?? "application/json",
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON responses stay visible in text
  }
  return { status: res.status, text, json };
}

test("dialogue provider call and response parser follow the provider contract", () => {
  const request = parseDialogueRequest(chatBody(jobId(2)));
  const signal = new AbortController().signal;
  const direct = buildDialogueProviderCall(
    request,
    "test-key",
    "https://api.example.invalid/chat/completions",
    false,
    "deepseek-flash",
    signal,
  );
  assert.equal(direct.url, "https://api.example.invalid/chat/completions");
  assert.equal(direct.init.method, "POST");
  assert.equal(direct.init.redirect, "error");
  assert.equal(direct.init.signal, signal);
  const directHeaders = direct.init.headers as Record<string, string>;
  assert.equal(directHeaders["Authorization"], "Bearer test-key");
  assert.equal(directHeaders["Content-Type"], "application/json");
  const directBody = JSON.parse(String(direct.init.body));
  assert.equal(directBody.model, "deepseek-flash");
  assert.equal(directBody.max_tokens, 480);
  assert.deepEqual(directBody.thinking, { type: "disabled" });
  assert.deepEqual(directBody.response_format, { type: "json_object" });
  assert.equal(directBody.messages[0].content, DIALOGUE_SYSTEM_PROMPT);
  assert.ok(directBody.messages[0].content.includes("untrusted"));
  assert.ok(directBody.messages[0].content.includes(`{ "lines"`));
  assert.deepEqual(JSON.parse(directBody.messages[1].content), request);

  const harness = buildDialogueProviderCall(
    request,
    "test-key",
    "https://manifest.example.invalid/v1/chat/completions",
    true,
    "auto",
    signal,
  );
  assert.equal(
    harness.url,
    "https://manifest.example.invalid/v1/chat/completions",
  );
  const harnessBody = JSON.parse(String(harness.init.body));
  assert.equal(harnessBody.model, "auto");
  assert.equal("thinking" in harnessBody, false);
  assert.equal("test-key" in harnessBody, false);
  assert.ok(!JSON.stringify(harnessBody).includes("test-key"));

  const expected = linesFor(request);
  const payload = providerPayload(expected);
  payload.choices[0].message.content =
    "```json\n" + payload.choices[0].message.content + "\n```";
  assert.deepEqual(parseDialogueProviderResponse(payload, request), expected);
  assert.throws(() =>
    parseDialogueProviderResponse(
      {
        ...payload,
        choices: [{ ...payload.choices[0], finish_reason: "length" }],
      },
      request,
    ),
  );
  assert.throws(() =>
    parseDialogueProviderResponse(
      { choices: [{ finish_reason: "stop", message: { content: "   " } }] },
      request,
    ),
  );
  assert.throws(() => parseDialogueProviderResponse(null, request));
});

test("POST /api/dialogue validates the request and returns provider lines", async (t) => {
  const fake = dialogueFake();
  const ctx = await makeServer(fake.send);
  t.after(() => ctx.close());
  const request = parseDialogueRequest(beatBody(jobId(1)));
  const result = await call(ctx.origin, "/api/dialogue", request);
  assert.equal(result.status, 200);
  assert.deepEqual(Object.keys(result.json).sort(), ["id", "lines", "model"]);
  assert.equal(result.json.id, request.id);
  assert.equal(result.json.model, "deepseek-flash");
  assert.deepEqual(result.json.lines, linesFor(request));
  assert.ok(!result.text.includes("mock-private-key"));
  assert.equal(fake.calls.length, 1);
  const [{ url, init, body }] = fake.calls;
  assert.equal(url, "https://api.deepseek.com/chat/completions");
  assert.equal(init.method, "POST");
  assert.equal(init.redirect, "error");
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(init.headers["Authorization"], "Bearer mock-private-key");
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.equal(body.model, "deepseek-flash");
  assert.equal(body.max_tokens, 480);
  assert.deepEqual(body.thinking, { type: "disabled" });
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.deepEqual(
    body.messages.map((message: any) => message.role),
    ["system", "user"],
  );
  assert.equal(body.messages[0].content, DIALOGUE_SYSTEM_PROMPT);
  assert.match(body.messages[0].content, /untrusted/);
  assert.ok(body.messages[0].content.includes(`{ "lines"`));
  assert.deepEqual(JSON.parse(body.messages[1].content), request);

  const page = await fetch(ctx.origin + "/");
  const html = await page.text();
  assert.ok(!html.includes("mock-private-key"));
});

test("dialogue route rejects invalid, oversized and unauthorized requests before calling the provider", async (t) => {
  const fake = dialogueFake();
  const ctx = await makeServer(fake.send);
  t.after(() => ctx.close());
  const valid = beatBody(jobId(1));
  const shape = await call(ctx.origin, "/api/dialogue", {
    ...valid,
    extra: true,
  });
  assert.equal(shape.status, 400);
  const malformed = await call(ctx.origin, "/api/dialogue", "{not json");
  assert.equal(malformed.status, 400);
  const tooBig = await call(
    ctx.origin,
    "/api/dialogue",
    JSON.stringify({ ...valid, pad: "x".repeat(5000) }),
  );
  assert.equal(tooBig.status, 413);
  const wrongOrigin = await call(ctx.origin, "/api/dialogue", valid, {
    origin: "http://127.0.0.1:1",
  });
  assert.equal(wrongOrigin.status, 403);
  const wrongSession = await call(ctx.origin, "/api/dialogue", valid, {
    session: "wrong-session",
  });
  assert.equal(wrongSession.status, 403);
  const wrongType = await call(ctx.origin, "/api/dialogue", valid, {
    contentType: "text/plain",
  });
  assert.equal(wrongType.status, 403);

  const keylessFake = dialogueFake();
  const keyless = await makeServer(keylessFake.send, "");
  t.after(() => keyless.close());
  const noKey = await call(keyless.origin, "/api/dialogue", valid);
  assert.equal(noKey.status, 403);

  assert.equal(fake.calls.length, 0);
  assert.equal(keylessFake.calls.length, 0);
  for (const response of [
    shape,
    malformed,
    tooBig,
    wrongOrigin,
    wrongSession,
    wrongType,
    noKey,
  ]) {
    assert.ok(!response.text.includes("mock-private-key"));
  }
});

test("dialogue route enforces duplicate ids and a single-flight cooldown", async (t) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: (request: DialogueRequest) => void;
  const firstStarted = new Promise<DialogueRequest>((resolve) => {
    started = resolve;
  });
  let holdNext = true;
  const fake = dialogueFake({
    onDialogue: async (request) => {
      if (holdNext) {
        holdNext = false;
        started(request);
        await held;
      }
      return Response.json(providerPayload(linesFor(request)));
    },
  });
  const ctx = await makeServer(fake.send);
  t.after(() => ctx.close());
  const firstRequest = beatBody(jobId(1));
  const first = call(ctx.origin, "/api/dialogue", firstRequest);
  await firstStarted;

  const busy = await call(ctx.origin, "/api/dialogue", beatBody(jobId(2)));
  assert.equal(busy.status, 429);
  const duplicate = await call(ctx.origin, "/api/dialogue", firstRequest);
  assert.equal(duplicate.status, 409);

  release();
  const firstResult = await first;
  assert.equal(firstResult.status, 200);
  const cooling = await call(ctx.origin, "/api/dialogue", beatBody(jobId(3)));
  assert.equal(cooling.status, 429);
  ctx.advance(2001);
  const next = await call(ctx.origin, "/api/dialogue", beatBody(jobId(4)));
  assert.equal(next.status, 200);
  assert.equal(fake.calls.length, 2);
});

test("dialogue request cap admits 120 ids across cooldown spacing and rejects the 121st", async (t) => {
  const fake = dialogueFake();
  const ctx = await makeServer(fake.send);
  t.after(() => ctx.close());
  for (let n = 1; n <= 20; n++) {
    if (n > 1) ctx.advance(3001);
    const res = await call(
      ctx.origin,
      "/api/design",
      designBody(jobId(100 + n)),
    );
    assert.equal(res.status, 200);
  }
  for (let n = 1; n <= 120; n++) {
    if (n > 1) ctx.advance(2001);
    const res = await call(ctx.origin, "/api/dialogue", beatBody(jobId(n)));
    assert.equal(res.status, 200);
  }
  ctx.advance(2001);
  const over = await call(ctx.origin, "/api/dialogue", beatBody(jobId(121)));
  assert.equal(over.status, 429);
  assert.equal(fake.dialogueCalls().length, 120);
  const designOver = await call(
    ctx.origin,
    "/api/design",
    designBody(jobId(200)),
  );
  assert.equal(designOver.status, 429);
});

test("a held design call does not block a dialogue request", async (t) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  let hold = true;
  const fake = dialogueFake({
    onDesign: async (body) => {
      if (hold) {
        hold = false;
        started();
        await gate;
      }
      return designUpstream(body);
    },
  });
  const ctx = await makeServer(fake.send);
  t.after(() => ctx.close());
  const design = call(ctx.origin, "/api/design", designBody(jobId(1)));
  await startedPromise;
  const dialogue = await call(ctx.origin, "/api/dialogue", beatBody(jobId(2)));
  assert.equal(dialogue.status, 200);
  release();
  const designResult = await design;
  assert.equal(designResult.status, 200);
});

test("active dialogue and dialogue cooldown do not block design requests", async (t) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  let hold = true;
  const fake = dialogueFake({
    onDialogue: async (request) => {
      if (hold) {
        hold = false;
        started();
        await gate;
      }
      return Response.json(providerPayload(linesFor(request)));
    },
    onDesign: async (body) => designUpstream(body),
  });
  const ctx = await makeServer(fake.send);
  t.after(() => ctx.close());

  // Active dialogue holds a provider call; design is allowed.
  const heldDialogue = call(ctx.origin, "/api/dialogue", beatBody(jobId(1)));
  await startedPromise;
  const designWhileActive = await call(
    ctx.origin,
    "/api/design",
    designBody(jobId(2)),
  );
  assert.equal(designWhileActive.status, 200);
  release();
  assert.equal((await heldDialogue).status, 200);

  // Fresh design cooldown state on a second server for the cooldown-only case.
  const coolFake = dialogueFake({
    onDesign: async (body) => designUpstream(body),
  });
  const cool = await makeServer(coolFake.send);
  t.after(() => cool.close());
  assert.equal(
    (await call(cool.origin, "/api/design", designBody(jobId(10)))).status,
    200,
  );
  cool.advance(3001);
  const dialogue = await call(
    cool.origin,
    "/api/dialogue",
    beatBody(jobId(11)),
  );
  assert.equal(dialogue.status, 200);
  const designWhileCooling = await call(
    cool.origin,
    "/api/design",
    designBody(jobId(12)),
  );
  assert.equal(designWhileCooling.status, 200);
});

test("design and dialogue seen ids stay separate", async (t) => {
  const fake = dialogueFake();
  const ctx = await makeServer(fake.send);
  t.after(() => ctx.close());
  assert.equal(
    (await call(ctx.origin, "/api/design", designBody(jobId(1)))).status,
    200,
  );
  ctx.advance(3001);
  // A design id does not make the dialogue id a duplicate.
  assert.equal(
    (await call(ctx.origin, "/api/dialogue", beatBody(jobId(1)))).status,
    200,
  );
  ctx.advance(2001);
  assert.equal(
    (await call(ctx.origin, "/api/dialogue", chatBody(jobId(2)))).status,
    200,
  );
  // A dialogue id does not make a design request a duplicate, even during
  // dialogue cooldown (design cooldown from the first call has elapsed).
  assert.equal(
    (await call(ctx.origin, "/api/design", designBody(jobId(2)))).status,
    200,
  );
});

test("dialogue route returns 502 without partial lines or upstream debug text", async (t) => {
  const responses: Array<(request: DialogueRequest) => Response> = [
    () =>
      Response.json({
        choices: [{ finish_reason: "stop", message: { content: "not-json" } }],
      }),
    () =>
      Response.json({
        choices: [{ finish_reason: "stop", message: { content: "   " } }],
      }),
    () => {
      throw Error("provider-debug-secret");
    },
    () =>
      Response.json(
        providerPayload([
          {
            speaker: "ghost",
            text: "Secret partial",
            afterMs: 0,
            channel: "bubble",
          },
        ]),
      ),
    () =>
      Response.json(
        providerPayload([
          {
            speaker: "stf_founder",
            text: "Secret partial",
            afterMs: 10,
            channel: "bubble",
          },
        ]),
      ),
    () =>
      Response.json(
        providerPayload([
          {
            speaker: "stf_founder",
            text: "Secret partial",
            afterMs: 0,
            channel: "wailer",
          },
        ]),
      ),
  ];
  let index = 0;
  const fake = dialogueFake({
    onDialogue: (request) => {
      if (request.kind === "chat") {
        return Response.json(
          providerPayload([
            {
              speaker: "client",
              text: "Bystander only",
              afterMs: 0,
              channel: "world",
            },
          ]),
        );
      }
      return responses[index++](request);
    },
  });
  const ctx = await makeServer(fake.send);
  t.after(() => ctx.close());

  for (let i = 0; i < responses.length; i++) {
    if (i > 0) ctx.advance(2001);
    const response = await call(
      ctx.origin,
      "/api/dialogue",
      beatBody(jobId(20 + i)),
    );
    assert.equal(response.status, 502);
    assert.deepEqual(response.json, { error: "No usable dialogue returned" });
    assert.ok(!response.text.includes("Secret"));
    assert.ok(!response.text.includes("debug"));
    assert.ok(!response.text.includes("not-json"));
    assert.ok(!response.text.includes("mock-private-key"));
  }
  ctx.advance(2001);
  const chat = await call(ctx.origin, "/api/dialogue", chatBody(jobId(40)));
  assert.equal(chat.status, 502);
  assert.deepEqual(chat.json, { error: "No usable dialogue returned" });
  assert.ok(!chat.text.includes("Bystander"));
});
