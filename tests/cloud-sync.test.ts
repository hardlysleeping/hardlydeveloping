import test from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "fflate";
import { createCloudServer } from "../apps/cloud/src/server.ts";
import {
  MAX_COMPRESSED_BYTES,
  encodeProfileBundle,
  type ProfileBundle,
} from "../packages/persistence/src/codec.ts";

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  text: string;
  json(): any;
  arrayBuffer(): Promise<ArrayBuffer>;
  setCookie: string[];
  cookie?: string;
}

interface RequestOptions {
  method?: string;
  path: string;
  cookie?: string;
  body?: unknown;
  rawBody?: string | Buffer | Uint8Array;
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
      : typeof options.rawBody === "string"
        ? Buffer.from(options.rawBody)
        : Buffer.from(
            options.rawBody.buffer,
            options.rawBody.byteOffset,
            options.rawBody.byteLength,
          );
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
            arrayBuffer: async () =>
              body.buffer.slice(
                body.byteOffset,
                body.byteOffset + body.byteLength,
              ) as ArrayBuffer,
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

async function startCloud(t: test.TestContext) {
  const root = await mkdtemp(join(tmpdir(), "hardly-cloud-sync-"));
  const dataDir = join(root, "data");
  const distDir = join(root, "dist");
  await mkdir(join(distDir, "_astro"), { recursive: true });
  await writeFile(
    join(distDir, "index.html"),
    "<!doctype html><title>HardlyDeveloping</title>",
  );
  const cloud = createCloudServer({ dataDir, distDir });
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
    request: (
      cookie: string | undefined,
      method: string,
      path: string,
      body?: unknown,
      extra: Partial<RequestOptions> = {},
    ) => send({ method, path, cookie, body, ...extra }),
    json: (cookie: string, method: string, path: string, body?: unknown) =>
      send({ method, path, cookie, body }),
    signup: async (
      email: string,
      password: string,
    ): Promise<Reply & { cookie: string }> => {
      const reply = await send({
        method: "POST",
        path: "/api/auth/signup",
        body: { email, password },
      });
      assert.equal(reply.status, 201);
      assert.ok(reply.cookie);
      return reply as Reply & { cookie: string };
    },
    syncGet: (cookie: string, id: string) =>
      send({ method: "GET", path: `/api/profiles/${id}/sync`, cookie }),
    syncPut: (
      cookie: string,
      id: string,
      baseRevision: number | string,
      bytes: Uint8Array | Buffer,
      extra: Partial<RequestOptions> = {},
    ) =>
      send({
        method: "PUT",
        path: `/api/profiles/${id}/sync`,
        cookie,
        rawBody: Buffer.from(bytes),
        contentType: "application/gzip",
        headers: { "X-Hardly-Base-Revision": String(baseRevision) },
        ...extra,
      }),
  };
}

function fixtureBundle(name: string): ProfileBundle {
  return {
    format: "hardlydeveloping-profile",
    version: 1,
    name,
    activeSaveId: null,
    saves: [],
    artifacts: [],
    versions: [],
  };
}

function gzipJson(value: unknown): Buffer {
  return Buffer.from(gzipSync(new TextEncoder().encode(JSON.stringify(value))));
}

test("profile CRUD is owner-scoped and sync compare-and-swaps", async (t) => {
  const cloud = await startCloud(t);
  const a = await cloud.signup("a@example.com", "long-enough-1");
  const b = await cloud.signup("b@example.com", "long-enough-1");
  const createdReply = await cloud.json(a.cookie, "POST", "/api/profiles", {
    name: "  Desk  ",
  });
  assert.equal(createdReply.status, 201, createdReply.text);
  const created = createdReply.json();
  assert.equal(created.name, "Desk");
  assert.equal(created.revision, 0);
  assert.equal(created.byteSize, 0);
  assert.equal(typeof created.id, "string");
  assert.equal(typeof created.updatedAt, "number");
  const listed = (await cloud.json(a.cookie, "GET", "/api/profiles")).json();
  assert.equal(listed.profiles.length, 1);
  assert.equal(listed.profiles[0].id, created.id);
  assert.deepEqual(Object.keys(listed.profiles[0]).sort(), [
    "byteSize",
    "id",
    "name",
    "revision",
    "updatedAt",
  ]);

  assert.equal(
    (await cloud.request(b.cookie, "GET", `/api/profiles/${created.id}/sync`))
      .status,
    404,
  );
  assert.equal(
    (
      await cloud.request(b.cookie, "PATCH", `/api/profiles/${created.id}`, {
        name: "Mine",
      })
    ).status,
    404,
  );
  assert.equal(
    (await cloud.request(b.cookie, "DELETE", `/api/profiles/${created.id}`))
      .status,
    404,
  );
  assert.equal(
    (
      await cloud.syncPut(
        b.cookie,
        created.id,
        0,
        encodeProfileBundle(fixtureBundle("X")),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await cloud
        .request(b.cookie, "GET", "/api/profiles")
        .then((r) => r.json())
    ).profiles.length,
    0,
  );

  const bytes1 = encodeProfileBundle(fixtureBundle("One"));
  const bytes2 = encodeProfileBundle(fixtureBundle("Two"));
  const put1 = await cloud.syncPut(a.cookie, created.id, 0, bytes1);
  assert.equal(put1.status, 200);
  assert.equal((await put1.json()).revision, 1);
  assert.equal(put1.headers["x-hardly-revision"], "1");

  const conflict = await cloud.syncPut(a.cookie, created.id, 0, bytes2);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).revision, 1);
  assert.equal((await conflict.json()).error.code, "revision_conflict");

  const got = await cloud.request(
    a.cookie,
    "GET",
    `/api/profiles/${created.id}/sync`,
  );
  assert.equal(got.status, 200);
  assert.equal(got.headers["content-type"], "application/gzip");
  assert.equal(got.headers["x-hardly-revision"], "1");
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), bytes1);

  const put2 = await cloud.syncPut(a.cookie, created.id, 1, bytes2);
  assert.equal(put2.status, 200);
  assert.equal((await put2.json()).revision, 2);
  const got2 = await cloud.syncGet(a.cookie, created.id);
  assert.equal(got2.headers["x-hardly-revision"], "2");
  assert.deepEqual(new Uint8Array(await got2.arrayBuffer()), bytes2);
  const after = (await cloud.json(a.cookie, "GET", "/api/profiles")).json();
  assert.equal(after.profiles[0].revision, 2);
  assert.equal(after.profiles[0].byteSize, bytes2.length);

  const noAuthList = await cloud.request(undefined, "GET", "/api/profiles");
  assert.equal(noAuthList.status, 401);
  assert.equal(
    (
      await cloud.request(
        undefined,
        "PUT",
        `/api/profiles/${created.id}/sync`,
        undefined,
        {
          rawBody: bytes1,
          contentType: "application/gzip",
          headers: { "X-Hardly-Base-Revision": "0" },
        },
      )
    ).status,
    401,
  );
});

test("sync rejects oversize, bombs, malformed gzip, bad bundle/version, secrets and plain JSON", async (t) => {
  const cloud = await startCloud(t);
  const a = await cloud.signup("a@example.com", "long-enough-1");
  const created = (
    await cloud.json(a.cookie, "POST", "/api/profiles", {
      name: "Caps",
    })
  ).json();
  const id = created.id as string;
  const userId = (await cloud.json(a.cookie, "GET", "/api/auth/me")).json().id;
  const unchanged = async () => {
    const profile = cloud.store.getProfile(userId, id);
    assert.equal(profile?.revision, 0);
    assert.equal(profile?.byteSize, 0);
    assert.equal(cloud.store.getSync(userId, id), undefined);
    assert.equal(cloud.store.counts().blobs, 0);
  };

  const tooBig = await cloud.syncPut(
    a.cookie,
    id,
    0,
    Buffer.alloc(MAX_COMPRESSED_BYTES + 1),
  );
  assert.equal(tooBig.status, 413);
  await unchanged();

  const bomb = await cloud.syncPut(
    a.cookie,
    id,
    0,
    Buffer.from(gzipSync(new Uint8Array(8 * 1024 * 1024 + 64).fill(97))),
  );
  assert.equal(bomb.status, 413);
  assert.equal((await bomb.json()).error.code, "bundle_too_large");
  await unchanged();

  const malformed = await cloud.syncPut(
    a.cookie,
    id,
    0,
    Buffer.from("this is not gzip"),
  );
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, "invalid_bundle");
  await unchanged();

  const wrongFormat = await cloud.syncPut(
    a.cookie,
    id,
    0,
    gzipJson({
      format: "something-else",
      version: 1,
      name: "Bad",
      activeSaveId: null,
      saves: [],
      artifacts: [],
      versions: [],
    }),
  );
  assert.equal(wrongFormat.status, 400);
  assert.equal((await wrongFormat.json()).error.code, "invalid_bundle");

  const wrongVersion = await cloud.syncPut(
    a.cookie,
    id,
    0,
    gzipJson({
      format: "hardlydeveloping-profile",
      version: 2,
      name: "Bad",
      activeSaveId: null,
      saves: [],
      artifacts: [],
      versions: [],
    }),
  );
  assert.equal(wrongVersion.status, 400);
  assert.equal((await wrongVersion.json()).error.code, "invalid_bundle");

  const secret = await cloud.syncPut(
    a.cookie,
    id,
    0,
    gzipJson({
      format: "hardlydeveloping-profile",
      version: 1,
      name: "Bad",
      api_key: "sk-live-should-not-store",
      activeSaveId: null,
      saves: [],
      artifacts: [],
      versions: [],
    }),
  );
  assert.equal(secret.status, 400);
  assert.equal((await secret.json()).error.code, "invalid_bundle");
  await unchanged();

  const plain = await cloud.syncPut(
    a.cookie,
    id,
    0,
    encodeProfileBundle(fixtureBundle("Plain")),
    { contentType: "text/plain" },
  );
  assert.equal(plain.status, 415);
  await unchanged();

  for (const badBase of ["abc", "-1", "1.5", ""]) {
    const reply = await cloud.syncPut(
      a.cookie,
      id,
      badBase,
      encodeProfileBundle(fixtureBundle("Base")),
    );
    assert.equal(reply.status, 400, `base revision ${JSON.stringify(badBase)}`);
    assert.equal((await reply.json()).error.code, "invalid_base_revision");
  }
  const missingBase = await cloud.request(
    a.cookie,
    "PUT",
    `/api/profiles/${id}/sync`,
    undefined,
    {
      rawBody: Buffer.from(encodeProfileBundle(fixtureBundle("Base"))),
      contentType: "application/gzip",
    },
  );
  assert.equal(missingBase.status, 400);
  await unchanged();

  const first = encodeProfileBundle(fixtureBundle("Kept"));
  assert.equal((await cloud.syncPut(a.cookie, id, 0, first)).status, 200);
  const failedAfter = await cloud.syncPut(
    a.cookie,
    id,
    1,
    gzipJson({ format: "hardlydeveloping-profile", version: 99 }),
  );
  assert.equal(failedAfter.status, 400);
  const conflictAfter = await cloud.syncPut(
    a.cookie,
    id,
    0,
    encodeProfileBundle(fixtureBundle("Stale")),
  );
  assert.equal(conflictAfter.status, 409);
  const kept = await cloud.syncGet(a.cookie, id);
  assert.equal(kept.status, 200);
  assert.equal(kept.headers["x-hardly-revision"], "1");
  assert.deepEqual(new Uint8Array(await kept.arrayBuffer()), first);

  // Origin and JSON guards on mutating profile routes.
  const noOriginPost = await cloud.request(
    a.cookie,
    "POST",
    "/api/profiles",
    { name: "NoOrigin" },
    { origin: null },
  );
  assert.equal(noOriginPost.status, 403);
  const noOriginPatch = await cloud.request(
    a.cookie,
    "PATCH",
    `/api/profiles/${id}`,
    { name: "NoOrigin" },
    { origin: null },
  );
  assert.equal(noOriginPatch.status, 403);
  const noOriginDelete = await cloud.request(
    a.cookie,
    "DELETE",
    `/api/profiles/${id}`,
    undefined,
    { origin: null },
  );
  assert.equal(noOriginDelete.status, 403);
  const noOriginPut = await cloud.request(
    a.cookie,
    "PUT",
    `/api/profiles/${id}/sync`,
    undefined,
    {
      rawBody: Buffer.from(first),
      contentType: "application/gzip",
      headers: { "X-Hardly-Base-Revision": "1" },
      origin: null,
    },
  );
  assert.equal(noOriginPut.status, 403);
  const plainPost = await cloud.request(
    a.cookie,
    "POST",
    "/api/profiles",
    { name: "Plain" },
    { contentType: "text/plain" },
  );
  assert.equal(plainPost.status, 415);
  const plainPatch = await cloud.request(
    a.cookie,
    "PATCH",
    `/api/profiles/${id}`,
    { name: "Plain" },
    { contentType: "text/plain" },
  );
  assert.equal(plainPatch.status, 415);

  // Names are trimmed and limited to 1..80 characters.
  for (const name of ["", "   ", "x".repeat(81), 42, null]) {
    const reply = await cloud.json(a.cookie, "POST", "/api/profiles", {
      name,
    });
    assert.equal(reply.status, 400);
    assert.equal((await reply.json()).error.code, "invalid_name");
  }
  assert.equal(
    (await cloud.json(a.cookie, "PATCH", `/api/profiles/${id}`, { name: "  " }))
      .status,
    400,
  );
  assert.equal(
    (
      await cloud.json(a.cookie, "PATCH", `/api/profiles/${id}`, {
        name: "x".repeat(81),
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await cloud.json(a.cookie, "PATCH", `/api/profiles/${id}`, {
        name: "x".repeat(80),
      })
    ).status,
    200,
  );
});

test("rename/delete profiles and delete account cascade blobs", async (t) => {
  const cloud = await startCloud(t);
  const a = await cloud.signup("a@example.com", "long-enough-1");
  const userId = (await cloud.json(a.cookie, "GET", "/api/auth/me")).json().id;
  const first = (
    await cloud.json(a.cookie, "POST", "/api/profiles", { name: "First" })
  ).json();
  const second = (
    await cloud.json(a.cookie, "POST", "/api/profiles", { name: "Second" })
  ).json();
  const bytes = encodeProfileBundle(fixtureBundle("Saved"));
  assert.equal((await cloud.syncPut(a.cookie, first.id, 0, bytes)).status, 200);
  assert.equal(
    (await cloud.syncPut(a.cookie, second.id, 0, bytes)).status,
    200,
  );
  assert.deepEqual(cloud.store.counts(), {
    users: 1,
    sessions: 1,
    profiles: 2,
    blobs: 2,
  });

  const renamed = (
    await cloud.json(a.cookie, "PATCH", `/api/profiles/${first.id}`, {
      name: "  Renamed  ",
    })
  ).json();
  assert.equal(renamed.name, "Renamed");
  assert.equal(renamed.revision, 1);
  const got = await cloud.syncGet(a.cookie, first.id);
  assert.equal(got.status, 200);
  assert.equal(got.headers["x-hardly-revision"], "1");

  const deleted = await cloud.request(
    a.cookie,
    "DELETE",
    `/api/profiles/${first.id}`,
  );
  assert.equal(deleted.status, 204);
  assert.equal(
    (await cloud.request(a.cookie, "GET", `/api/profiles/${first.id}/sync`))
      .status,
    404,
  );
  assert.equal(
    (await cloud.request(a.cookie, "DELETE", `/api/profiles/${first.id}`))
      .status,
    404,
  );
  assert.equal(cloud.store.getSync(userId, first.id), undefined);
  assert.equal(cloud.store.listProfiles(userId).length, 1);
  assert.deepEqual(cloud.store.counts(), {
    users: 1,
    sessions: 1,
    profiles: 1,
    blobs: 1,
  });

  const removed = await cloud.request(a.cookie, "DELETE", "/api/account", {
    password: "long-enough-1",
  });
  assert.equal(removed.status, 204);
  assert.equal(cloud.store.getSync(userId, second.id), undefined);
  assert.equal(cloud.store.getProfile(userId, second.id), undefined);
  assert.deepEqual(cloud.store.counts(), {
    users: 0,
    sessions: 0,
    profiles: 0,
    blobs: 0,
  });
});
