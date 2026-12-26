import test from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCloudServer,
  type CloudServerOptions,
} from "../apps/cloud/src/server.ts";
import { assertNoProviderEnv } from "../apps/cloud/src/config.ts";
import {
  hashPassword,
  hashToken,
  newSessionToken,
  normalizeEmail,
  verifyPassword,
} from "../apps/cloud/src/auth.ts";

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  text: string;
  json(): any;
  setCookie: string[];
  cookie?: string;
}

interface RequestOptions {
  method?: string;
  path: string;
  cookie?: string;
  body?: unknown;
  rawBody?: string | Buffer;
  contentType?: string | null;
  origin?: string | null;
  headers?: Record<string, string>;
}

function request(origin: string, options: RequestOptions): Promise<Reply> {
  const url = new URL(origin);
  const method = options.method ?? "GET";
  let payload: Buffer | undefined;
  if (options.rawBody !== undefined) {
    payload = Buffer.isBuffer(options.rawBody)
      ? options.rawBody
      : Buffer.from(options.rawBody);
  } else if (options.body !== undefined) {
    payload = Buffer.from(JSON.stringify(options.body));
  }
  const headers: Record<string, string | number> = { ...options.headers };
  if (options.cookie) headers.Cookie = options.cookie;
  const originHeader = options.origin === undefined ? origin : options.origin;
  if (originHeader !== null) headers.Origin = originHeader;
  if (payload !== undefined) {
    const contentType =
      options.contentType === undefined
        ? "application/json"
        : options.contentType;
    if (contentType !== null) headers["Content-Type"] = contentType;
    headers["Content-Length"] = payload.length;
  }
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: url.hostname,
        port: Number(url.port),
        path: options.path,
        method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const body = Buffer.concat(chunks);
          const setCookie = ([] as string[]).concat(
            res.headers["set-cookie"] ?? [],
          );
          const pair = setCookie
            .find((value) => value.startsWith("hd_session="))
            ?.split(";")[0];
          const cookie = pair && pair !== "hd_session=" ? pair : undefined;
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body,
            text: body.toString("utf8"),
            json: () => JSON.parse(body.toString("utf8")),
            setCookie,
            cookie,
          });
        });
      },
    );
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

async function startCloud(
  t: test.TestContext,
  options: Omit<CloudServerOptions, "dataDir" | "distDir"> = {},
) {
  const root = await mkdtemp(join(tmpdir(), "hardly-cloud-"));
  const dataDir = join(root, "data");
  const distDir = join(root, "dist");
  await mkdir(join(distDir, "_astro"), { recursive: true });
  await writeFile(
    join(distDir, "index.html"),
    "<!doctype html><title>HardlyDeveloping</title>",
  );
  await writeFile(
    join(distDir, "manifest.webmanifest"),
    '{"name":"HardlyDeveloping"}',
  );
  await writeFile(
    join(distDir, "icon-192.png"),
    Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  );
  await writeFile(
    join(distDir, "sw.js"),
    "self.addEventListener('fetch', () => {});",
  );
  await writeFile(join(distDir, "_astro", "app-abc.js"), "console.log('app');");

  const cloud = createCloudServer({ dataDir, distDir, ...options });
  await new Promise<void>((resolve, reject) => {
    cloud.server.once("error", reject);
    cloud.server.listen(0, "127.0.0.1", () => resolve());
  });
  t.after(async () => {
    await cloud.close();
    await rm(root, { recursive: true, force: true });
  });
  const address = cloud.server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${(address as { port: number }).port}`;
  const send = (opts: RequestOptions) => request(origin, opts);
  return {
    ...cloud,
    origin,
    dataDir,
    distDir,
    request: send,
    get: (path: string, cookie?: string) =>
      send({ method: "GET", path, cookie }),
    post: (
      path: string,
      body: unknown,
      cookie?: string,
      extra: Partial<RequestOptions> = {},
    ) => send({ method: "POST", path, cookie, body, ...extra }),
    del: (
      path: string,
      body: unknown,
      cookie?: string,
      extra: Partial<RequestOptions> = {},
    ) => send({ method: "DELETE", path, cookie, body, ...extra }),
    signup: (email: string, password: string) =>
      send({
        method: "POST",
        path: "/api/auth/signup",
        body: { email, password },
      }),
  };
}

test("signup, me, duplicate email, login, logout and cookie flags", async (t) => {
  const cloud = await startCloud(t);
  const signup = await cloud.post("/api/auth/signup", {
    email: " A@Example.COM ",
    password: "long-enough-1",
  });
  assert.equal(signup.status, 201);
  assert.match(
    signup.setCookie[0] ?? "",
    /hd_session=.*HttpOnly.*SameSite=Lax/i,
  );
  assert.match(signup.setCookie[0] ?? "", /Path=\//i);
  assert.doesNotMatch(signup.setCookie[0] ?? "", /;\s*Secure/i);
  assert.equal(signup.json().email, "a@example.com");
  assert.equal(signup.json().password, undefined);
  assert.equal(signup.json().passwordHash, undefined);
  assert.equal(signup.json().password_hash, undefined);
  const me = await cloud.get("/api/auth/me", signup.cookie);
  assert.equal(me.status, 200);
  assert.equal(me.json().email, "a@example.com");
  assert.equal(me.json().password, undefined);
  const duplicate = await cloud.post("/api/auth/signup", {
    email: "a@example.com",
    password: "long-enough-1",
  });
  assert.equal(duplicate.status, 409);
  assert.equal(
    (
      await cloud.post("/api/auth/signup", {
        email: "bad",
        password: "long-enough-1",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await cloud.post("/api/auth/signup", {
        email: "b@example.com",
        password: "short",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await cloud.post("/api/auth/signup", {
        email: "c@example.com",
        password: "0123456789",
      })
    ).status,
    201,
  );
  const stored = cloud.store.findUserByEmail("a@example.com");
  assert.ok(stored);
  assert.ok(!stored.passwordHash.includes("long-enough-1"));
  assert.match(stored.passwordHash, /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
});

test("signup returns secure cookie for https public origin", async (t) => {
  const cloud = await startCloud(t, {
    publicOrigin: "https://play.hardlydeveloping.test",
  });
  const signup = await cloud.post(
    "/api/auth/signup",
    { email: "s@example.com", password: "long-enough-1" },
    undefined,
    { origin: "https://play.hardlydeveloping.test" },
  );
  assert.equal(signup.status, 201);
  assert.match(signup.setCookie[0] ?? "", /;\s*Secure/i);
});

test("login errors are generic, logout invalidates, expiry and rate limit work", async (t) => {
  let clock = Date.parse("2026-12-25T12:00:00Z");
  const cloud = await startCloud(t, { now: () => clock });
  const signup = await cloud.signup("user@example.com", "long-enough-1");
  assert.equal(signup.status, 201);

  const wrongEmail = await cloud.post("/api/auth/login", {
    email: "missing@example.com",
    password: "long-enough-1",
  });
  const wrongPassword = await cloud.post("/api/auth/login", {
    email: "user@example.com",
    password: "wrong-enough-1",
  });
  assert.equal(wrongEmail.status, 401);
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongEmail.json().error.code, "invalid_credentials");
  assert.equal(wrongPassword.json().error.code, "invalid_credentials");
  assert.equal(
    wrongEmail.json().error.message,
    wrongPassword.json().error.message,
  );

  const login = await cloud.post("/api/auth/login", {
    email: " USER@Example.com ",
    password: "long-enough-1",
  });
  assert.equal(login.status, 200);
  assert.equal(login.json().email, "user@example.com");
  assert.match(
    login.setCookie[0] ?? "",
    /hd_session=.*HttpOnly.*SameSite=Lax/i,
  );
  assert.ok(login.cookie);
  assert.equal((await cloud.get("/api/auth/me", login.cookie)).status, 200);

  const logout = await cloud.post("/api/auth/logout", {}, login.cookie);
  assert.equal(logout.status, 204);
  assert.match(logout.setCookie[0] ?? "", /hd_session=;.*Max-Age=0/i);
  assert.equal((await cloud.get("/api/auth/me", login.cookie)).status, 401);

  const second = await cloud.post("/api/auth/login", {
    email: "user@example.com",
    password: "long-enough-1",
  });
  assert.equal(second.status, 200);
  const token = second.cookie!.split("=")[1];
  assert.equal((await cloud.get("/api/auth/me", second.cookie)).status, 200);
  assert.equal(cloud.store.counts().sessions, 2);

  clock += 31 * 24 * 60 * 60 * 1000;
  const expired = await cloud.get("/api/auth/me", second.cookie);
  assert.equal(expired.status, 401);
  assert.equal(cloud.store.sessionUser(hashToken(token), clock), undefined);
  assert.equal(cloud.store.counts().sessions, 0);

  clock = Date.parse("2026-12-25T12:00:00Z");
  let limitedClock = clock;
  const limited = await startCloud(t, {
    now: () => limitedClock,
    rateLimit: { maxAttempts: 2, windowMs: 60_000 },
  });
  const attempt = () =>
    limited.post("/api/auth/login", {
      email: "nobody@example.com",
      password: "wrong-enough-1",
    });
  assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 401);
  const third = await attempt();
  assert.equal(third.status, 429);
  assert.equal(third.json().error.code, "rate_limited");
  limitedClock += 60_000;
  assert.equal((await attempt()).status, 401);
});

test("auth rate limit counts credential attempts only, not me or unknown routes", async (t) => {
  const cloud = await startCloud(t, {
    rateLimit: { maxAttempts: 3, windowMs: 60_000 },
  });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal((await cloud.get("/api/auth/me")).status, 401);
    assert.equal((await cloud.get("/api/auth/not-a-route")).status, 404);
  }
  const signup = await cloud.signup("rate@example.com", "long-enough-1");
  assert.equal(signup.status, 201);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal((await cloud.get("/api/auth/me", signup.cookie)).status, 200);
  }
  const wrong = () =>
    cloud.post("/api/auth/login", {
      email: "rate@example.com",
      password: "wrong-enough-1",
    });
  assert.equal((await wrong()).status, 401);
  assert.equal((await wrong()).status, 401);
  const limited = await wrong();
  assert.equal(limited.status, 429);
  assert.equal(limited.json().error.code, "rate_limited");
  assert.equal((await cloud.get("/api/auth/me", signup.cookie)).status, 200);
  assert.equal((await cloud.get("/api/auth/not-a-route")).status, 404);
});

test("account deletion counts as a credential attempt", async (t) => {
  const cloud = await startCloud(t, {
    rateLimit: { maxAttempts: 2, windowMs: 60_000 },
  });
  const signup = await cloud.signup(
    "delete-limit@example.com",
    "long-enough-1",
  );
  assert.equal(signup.status, 201);
  const wrong = await cloud.del(
    "/api/account",
    { password: "wrong-enough-1" },
    signup.cookie,
  );
  assert.equal(wrong.status, 401);
  const limited = await cloud.del(
    "/api/account",
    { password: "long-enough-1" },
    signup.cookie,
  );
  assert.equal(limited.status, 429);
  assert.equal(limited.json().error.code, "rate_limited");
  assert.equal((await cloud.get("/api/auth/me", signup.cookie)).status, 200);
});

test("trustProxy rate limit keys on the left-most X-Forwarded-For client", async (t) => {
  const cloud = await startCloud(t, {
    rateLimit: { maxAttempts: 1, windowMs: 60_000 },
    trustProxy: true,
  });
  const attempt = (forwarded?: string) =>
    cloud.post(
      "/api/auth/login",
      { email: "nobody@example.com", password: "wrong-enough-1" },
      undefined,
      forwarded === undefined
        ? {}
        : { headers: { "X-Forwarded-For": forwarded } },
    );
  assert.equal((await attempt("203.0.113.10")).status, 401);
  assert.equal((await attempt("203.0.113.10")).status, 429);
  assert.equal((await attempt(" , 203.0.113.11 , 10.0.0.2")).status, 401);
  assert.equal((await attempt(" , 203.0.113.11 , 10.0.0.2")).status, 429);
  assert.equal((await attempt()).status, 401);
  assert.equal((await attempt("")).status, 429);
});

test("rate limit ignores X-Forwarded-For without trustProxy", async (t) => {
  const variants: Array<Partial<CloudServerOptions>> = [
    {},
    { trustProxy: false },
  ];
  for (const options of variants) {
    const cloud = await startCloud(t, {
      ...options,
      rateLimit: { maxAttempts: 1, windowMs: 60_000 },
    });
    const attempt = (forwarded: string) =>
      cloud.post(
        "/api/auth/login",
        { email: "nobody@example.com", password: "wrong-enough-1" },
        undefined,
        { headers: { "X-Forwarded-For": forwarded } },
      );
    assert.equal((await attempt("203.0.113.20")).status, 401);
    assert.equal((await attempt("203.0.113.21")).status, 429);
  }
});

test("CSRF origin/content type checks, no dialogue route, no provider env", async (t) => {
  const cloud = await startCloud(t);
  const body = { email: "d@example.com", password: "long-enough-1" };
  const noOrigin = await cloud.post("/api/auth/signup", body, undefined, {
    origin: null,
  });
  assert.equal(noOrigin.status, 403);
  const wrongOrigin = await cloud.post("/api/auth/signup", body, undefined, {
    origin: "https://evil.example",
  });
  assert.equal(wrongOrigin.status, 403);
  const nonJson = await cloud.post("/api/auth/signup", body, undefined, {
    contentType: "text/plain",
  });
  assert.equal(nonJson.status, 415);
  assert.equal((await cloud.post("/api/auth/signup", body)).status, 201);
  const oversize = await cloud.post(
    "/api/auth/signup",
    { email: "big@example.com", password: "long-enough-1" },
    undefined,
    {
      rawBody: "x".repeat(32 * 1024 + 1),
      headers: { "Content-Type": "application/json" },
    },
  );
  assert.equal(oversize.status, 413);
  assert.equal(cloud.store.findUserByEmail("big@example.com"), undefined);

  const dialogue = await cloud.post("/api/dialogue", { prompt: "hi" });
  assert.equal(dialogue.status, 404);
  assert.equal(dialogue.json().error.code, "not_found");
  assert.equal((await cloud.get("/api/unknown")).status, 404);
  assert.equal(
    (await cloud.post("/api/auth/logout", {}, undefined, { origin: null }))
      .status,
    403,
  );
  const noCookieMe = await cloud.get("/api/auth/me");
  assert.equal(noCookieMe.status, 401);
  assert.equal(noCookieMe.json().error.code, "unauthorized");

  assert.equal((await cloud.get("/api/health")).status, 200);

  assertNoProviderEnv({});
  for (const name of [
    "DEEPSEEK_API_KEY",
    "OPENAI_API_KEY",
    "MANIFEST_API_KEY",
    "STUDIO_PROVIDER_KEY",
    "HARDLY_AI_PROVIDER",
  ]) {
    assert.throws(() => assertNoProviderEnv({ [name]: "x" }), new RegExp(name));
  }

  const hash = await hashPassword("long-enough-1");
  assert.match(hash, /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
  assert.ok(!hash.includes("long-enough-1"));
  assert.equal(await verifyPassword("long-enough-1", hash), true);
  assert.equal(await verifyPassword("wrong-enough-1", hash), false);
  assert.equal(await verifyPassword("long-enough-1", "not-a-hash"), false);
  assert.equal(normalizeEmail(" A@Example.COM "), "a@example.com");
  const token = newSessionToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(newSessionToken(), token);
  assert.match(hashToken(token), /^[0-9a-f]{64}$/);
  assert.notEqual(hashToken(token), token);
});

test("delete account verifies password and cascades users/sessions/profiles/blobs", async (t) => {
  const cloud = await startCloud(t);
  const signup = await cloud.signup("delete@example.com", "long-enough-1");
  assert.equal(signup.status, 201);
  const userId = signup.json().id as string;
  assert.ok(signup.cookie);
  const profile = cloud.store.createProfile(userId, "Desk", Date.now());
  assert.equal(profile.revision, 0);
  const payload = Buffer.from("gzip-profile-bytes");
  const put = cloud.store.putSync(
    userId,
    profile.id,
    0,
    payload,
    "abc123",
    payload.length,
    Date.now(),
  );
  assert.equal(put.ok, true);
  if (put.ok) assert.equal(put.revision, 1);
  assert.equal(cloud.store.listProfiles(userId).length, 1);
  assert.equal(cloud.store.getProfile(userId, profile.id)?.revision, 1);
  assert.equal(
    cloud.store.getProfile(userId, profile.id)?.byteSize,
    payload.length,
  );
  assert.ok(cloud.store.getSync(userId, profile.id));

  assert.deepEqual(cloud.store.counts(), {
    users: 1,
    sessions: 1,
    profiles: 1,
    blobs: 1,
  });

  const wrong = await cloud.del(
    "/api/account",
    { password: "wrong-long-1" },
    signup.cookie,
  );
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json().error.code, "invalid_credentials");
  assert.deepEqual(cloud.store.counts(), {
    users: 1,
    sessions: 1,
    profiles: 1,
    blobs: 1,
  });
  assert.equal((await cloud.get("/api/auth/me", signup.cookie)).status, 200);

  const missingPassword = await cloud.del("/api/account", {}, signup.cookie);
  assert.equal(missingPassword.status, 400);
  assert.deepEqual(cloud.store.counts(), {
    users: 1,
    sessions: 1,
    profiles: 1,
    blobs: 1,
  });

  const deleted = await cloud.del(
    "/api/account",
    { password: "long-enough-1" },
    signup.cookie,
  );
  assert.equal(deleted.status, 204);
  assert.match(deleted.setCookie[0] ?? "", /hd_session=;.*Max-Age=0/i);
  assert.deepEqual(cloud.store.counts(), {
    users: 0,
    sessions: 0,
    profiles: 0,
    blobs: 0,
  });
  assert.equal((await cloud.get("/api/auth/me", signup.cookie)).status, 401);
  assert.equal(
    (await cloud.signup("delete@example.com", "long-enough-1")).status,
    201,
  );
});

test("serves built static files safely through shared helper", async (t) => {
  const cloud = await startCloud(t);
  const manifest = await cloud.get("/manifest.webmanifest");
  assert.equal(manifest.status, 200);
  assert.equal(manifest.headers["content-type"], "application/manifest+json");
  assert.equal(manifest.headers["cache-control"], "no-cache");
  assert.equal(manifest.text, '{"name":"HardlyDeveloping"}');
  assert.equal(manifest.headers["x-content-type-options"], "nosniff");
  assert.equal(manifest.headers["x-frame-options"], "DENY");

  const icon = await cloud.get("/icon-192.png");
  assert.equal(icon.status, 200);
  assert.equal(icon.headers["content-type"], "image/png");
  assert.deepEqual(
    new Uint8Array(icon.body),
    new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  );

  const root = await cloud.get("/");
  assert.equal(root.status, 200);
  assert.equal(root.headers["content-type"], "text/html; charset=utf-8");
  assert.match(root.text, /HardlyDeveloping/);

  const sw = await cloud.get("/sw.js");
  assert.equal(sw.status, 200);
  assert.equal(sw.headers["content-type"], "text/javascript; charset=utf-8");
  assert.equal(sw.headers["cache-control"], "no-cache");

  const asset = await cloud.get("/_astro/app-abc.js");
  assert.equal(asset.status, 200);
  assert.match(String(asset.headers["cache-control"] ?? ""), /immutable/);

  const traversal = await cloud.request({
    method: "GET",
    path: "/../package.json",
  });
  assert.equal(traversal.status, 404);
  assert.doesNotMatch(traversal.text, /hardlydeveloping/);
  assert.equal((await cloud.get("/%2e%2e/package.json")).status, 404);
  assert.equal((await cloud.get("/missing.js")).status, 404);
  assert.equal((await cloud.get("/api/dialogue")).status, 404);
});
