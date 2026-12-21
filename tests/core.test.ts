import test from "node:test";
import assert from "node:assert/strict";
import { base } from "../extensions/base/index.ts";
import { market } from "../extensions/weekend-market/index.ts";
import { initial, step, register, ideas } from "../packages/core/src/game.ts";
import {
  score,
  packet,
  type Observation,
} from "../packages/core/src/rating.ts";
import { archive, starter, validate } from "../packages/core/src/artifacts.ts";
import { generate } from "../apps/gateway/src/deepseek.ts";
import { unzipSync } from "fflate";
const catalog = register(base, market);
test("content extension and reproducible order", () => {
  assert.equal(catalog.size, 4);
  assert.deepEqual(ideas(catalog, 23), ideas(catalog, 23));
  assert.throws(() => register(base, base));
});
test("work and settlement are immutable, no early or duplicate delivery", () => {
  const s = initial(),
    id = "base.cafe",
    a = step(s, { type: "pick", id }, catalog);
  const deliver = { type: "deliver" as const, id, version: "1" };
  assert.throws(() => step(a, deliver, catalog));
  const done = step(
    step(step(a, { type: "day" }, catalog), { type: "day" }, catalog),
    deliver,
    catalog,
  );
  assert.equal(done.cents, 335000);
  assert.equal(s.cents, 250000);
  assert.throws(() => step(done, deliver, catalog));
});
test("portable zip contains only expected files", () => {
  for (const i of catalog.values()) {
    const f = starter(i);
    assert.deepEqual(
      Object.keys(unzipSync(archive(f))).sort(),
      Object.keys(f).sort(),
    );
    assert.throws(() => validate({ ...f, "../bad.js": "x" }));
  }
});
const checks: Observation[] = [
  { group: "feature", id: "filter", result: "pass", critical: true },
  { group: "usability", id: "mobile", result: "pass" },
  { group: "reliability", id: "loads", result: "pass" },
  { group: "fit", id: "price", result: "fail" },
];
test("score and persona impact bounded by ten points", () => {
  const review = {
    client: 100,
    audience: 100,
    evidence: ["filter"],
    fix: "Show prices.",
  };
  assert.equal(score(checks).value, 80);
  assert.equal(score(checks, review).value, 90);
  assert.equal(
    score(checks, { ...review, evidence: ["missing"] }).mode,
    "rules",
  );
  assert.equal(
    score(
      checks.map((x) => ({ ...x, critical: true })),
      review,
    ).value,
    59,
  );
  assert.equal(
    score(checks.map((x) => ({ ...x, result: "unknown" }))).provisional,
    true,
  );
  assert.ok(JSON.stringify(packet(base.ideas[0], checks)).length < 500);
});
test("deepseek mock, fixed destination and bounded output", async () => {
  const i = base.ideas[0];
  const data = await generate(i, "test", async (url, opts) => {
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    assert.equal(JSON.parse(String(opts?.body)).max_tokens, 4096);
    return Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify(starter(i)) },
        },
      ],
    });
  });
  assert.deepEqual(data.files, starter(i));
});
test("provider failures fail closed without retries", async () => {
  for (const result of [
    new Response("", { status: 429 }),
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: " " } }],
    }),
    Response.json({
      choices: [{ finish_reason: "length", message: { content: "{}" } }],
    }),
  ]) {
    let calls = 0;
    await assert.rejects(
      generate(base.ideas[0], "test", async () => {
        calls++;
        return result;
      }),
    );
    assert.equal(calls, 1);
  }
});
import { stage, applyCandidate, digest } from "../apps/gateway/src/staged.ts";
test("small patch preserves existing files and rejects stale or malformed changes", async () => {
  const i = base.ideas[0],
    before = starter(i),
    hash = digest(before);
  const job = await stage(i, "test", async (_, opts) => {
    assert.equal(JSON.parse(String(opts?.body)).max_tokens, 900);
    return Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { content: '{"code":"const marker=1"}' },
        },
      ],
    });
  });
  assert.equal(job.files["index.html"], before["index.html"]);
  assert.equal(job.files["style.css"], before["style.css"]);
  assert.ok(job.files["app.js"].startsWith(before["app.js"]));
  assert.throws(() => applyCandidate(job.files, hash, { code: "x" }), /Stale/);
  assert.throws(() => applyCandidate(before, hash, { code: "", extra: 1 }));
  assert.equal(hash, digest(before));
});
test("interrupted feature job keeps original build usable", async () => {
  const stop = new AbortController();
  stop.abort();
  const i = base.ideas[2],
    before = starter(i);
  await assert.rejects(
    stage(
      i,
      "test",
      async (_, opts) => {
        opts?.signal?.throwIfAborted();
        throw Error("missing signal");
      },
      stop.signal,
    ),
    /abort/i,
  );
  assert.deepEqual(starter(i), before);
});
