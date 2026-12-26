import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  contentTypeFor,
  readStatic,
  staticHeaders,
} from "../apps/gateway/src/static.ts";

async function fixtureDist(t: test.TestContext) {
  const dist = await mkdtemp(join(tmpdir(), "hardly-static-"));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await mkdir(join(dist, "_astro"), { recursive: true });
  await writeFile(
    join(dist, "index.html"),
    "<!doctype html><title>Port Juniper</title>",
  );
  await writeFile(join(dist, "manifest.webmanifest"), "{}");
  await writeFile(join(dist, "icon-192.png"), "png");
  await writeFile(join(dist, "logo.svg"), "<svg></svg>");
  await writeFile(
    join(dist, "sw.js"),
    "self.addEventListener('fetch', () => {});",
  );
  await writeFile(join(dist, "app.js"), "console.log('app');");
  await writeFile(join(dist, "app.css"), "body{}");
  await writeFile(join(dist, "_astro", "app-abc.js"), "console.log('astro');");
  await writeFile(join(dist, "_astro", "app-x.css"), "body{color:red}");
  return dist;
}

test("readStatic resolves the shell, typed assets and manifest bytes", async (t) => {
  const dist = await fixtureDist(t);

  const root = await readStatic(dist, "/");
  assert.ok(root);
  assert.equal(root.contentType, "text/html; charset=utf-8");
  assert.equal(
    root.body.toString("utf8"),
    "<!doctype html><title>Port Juniper</title>",
  );

  const manifest = await readStatic(dist, "/manifest.webmanifest");
  assert.ok(manifest);
  assert.equal(manifest.contentType, "application/manifest+json");
  assert.equal(manifest.body.toString("utf8"), "{}");

  assert.equal(contentTypeFor("/icon-192.png"), "image/png");
  assert.equal(
    contentTypeFor("/_astro/app-abc.js"),
    "text/javascript; charset=utf-8",
  );
  assert.equal(contentTypeFor("/_astro/app-x.css"), "text/css; charset=utf-8");
  assert.equal(contentTypeFor("/logo.svg"), "image/svg+xml");

  const png = await readStatic(dist, "/icon-192.png");
  assert.ok(png);
  assert.equal(png.contentType, "image/png");
  assert.equal(png.body.toString("utf8"), "png");
  assert.equal(contentTypeFor("/sw.js"), "text/javascript; charset=utf-8");
  assert.equal(contentTypeFor("/unknown.bin"), "application/octet-stream");
});

test("staticHeaders marks fingerprinted assets immutable and shells no-cache", () => {
  assert.deepEqual(staticHeaders("/_astro/app-abc.js"), {
    "Cache-Control": "public, max-age=31536000, immutable",
  });
  assert.deepEqual(staticHeaders("/_astro/app-x.css"), {
    "Cache-Control": "public, max-age=31536000, immutable",
  });
  assert.deepEqual(staticHeaders("/sw.js"), { "Cache-Control": "no-cache" });
  assert.deepEqual(staticHeaders("/manifest.webmanifest"), {
    "Cache-Control": "no-cache",
  });
  assert.deepEqual(staticHeaders("/"), { "Cache-Control": "no-cache" });
  assert.deepEqual(staticHeaders("/index.html"), {
    "Cache-Control": "no-cache",
  });
});

test("readStatic refuses traversal, encoded traversal, null bytes and missing files", async (t) => {
  const dist = await fixtureDist(t);
  assert.equal(await readStatic(dist, "/../package.json"), null);
  assert.equal(await readStatic(dist, "/%2e%2e/package.json"), null);
  assert.equal(await readStatic(dist, "/_astro/../../package.json"), null);
  assert.equal(await readStatic(dist, "/%2e%2e%2fpackage.json"), null);
  assert.equal(await readStatic(dist, "/index.html%00.png"), null);
  assert.equal(await readStatic(dist, "/\u0000"), null);
  assert.equal(await readStatic(dist, "/missing.js"), null);
  assert.equal(await readStatic(dist, "/%E0%A4%A"), null);
});
