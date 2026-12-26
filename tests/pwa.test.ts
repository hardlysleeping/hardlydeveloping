import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writePwaAssets } from "../tools/build-pwa.ts";
import { buildServiceWorker } from "../tools/build-sw.ts";

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

async function tempDir(t: test.TestContext, label: string) {
  const dir = await mkdtemp(join(tmpdir(), `hardly-${label}-`));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("writePwaAssets writes the installable manifest and generated PNG icons", async (t) => {
  const publicDir = await tempDir(t, "pwa-public");
  await writePwaAssets(publicDir);

  const manifest = JSON.parse(
    await readFile(join(publicDir, "manifest.webmanifest"), "utf8"),
  );
  assert.equal(manifest.name, "HardlyDeveloping — Port Juniper");
  assert.equal(manifest.short_name, "HardlyDeveloping");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.background_color, "#0c090e");
  assert.equal(manifest.theme_color, "#0c090e");

  const bySrc = new Map<string, any>(
    manifest.icons.map((icon: any) => [icon.src, icon]),
  );
  assert.deepEqual(bySrc.get("/icon-192.png"), {
    src: "/icon-192.png",
    sizes: "192x192",
    type: "image/png",
  });
  assert.deepEqual(bySrc.get("/icon-512.png"), {
    src: "/icon-512.png",
    sizes: "512x512",
    type: "image/png",
  });
  const maskable = bySrc.get("/icon-maskable-512.png");
  assert.equal(maskable?.sizes, "512x512");
  assert.equal(maskable?.type, "image/png");
  assert.equal(maskable?.purpose, "maskable");

  for (const [file, size] of [
    ["icon-192.png", 192],
    ["icon-512.png", 512],
    ["icon-maskable-512.png", 512],
  ] as const) {
    const png = await readFile(join(publicDir, file));
    assert.ok(png.subarray(0, 8).equals(pngSignature), file + " PNG signature");
    assert.equal(png.readUInt32BE(16), size, file + " width");
    assert.equal(png.readUInt32BE(20), size, file + " height");
    assert.equal(png[24], 8, file + " bit depth");
    assert.equal(png[25], 6, file + " RGBA colour type");
  }
});

test("buildServiceWorker writes a versioned precache and offline fetch policy", async (t) => {
  const dist = await tempDir(t, "pwa-dist");
  await mkdir(join(dist, "_astro"), { recursive: true });
  await writeFile(join(dist, "index.html"), "<!doctype html><html></html>");
  await writeFile(join(dist, "_astro/app-abc.js"), "console.log('a');");
  await writeFile(join(dist, "_astro/app-x.css"), "body{color:#0c090e}");
  await writeFile(join(dist, "manifest.webmanifest"), "{}");
  await writeFile(join(dist, "icon-192.png"), "png-192");
  await writeFile(join(dist, "icon-512.png"), "png-512");
  await writeFile(join(dist, "icon-maskable-512.png"), "png-mask");
  await writeFile(join(dist, "sw.js"), "stale worker");

  const first = await buildServiceWorker(dist);
  assert.match(first.buildId, /^[a-f0-9]{12}$/);
  assert.ok(first.precache.includes("/"), "precache has the app shell");
  assert.ok(first.precache.includes("/index.html"));
  assert.ok(first.precache.includes("/_astro/app-abc.js"));
  assert.ok(first.precache.includes("/_astro/app-x.css"));
  assert.ok(first.precache.includes("/manifest.webmanifest"));
  assert.ok(first.precache.includes("/icon-192.png"));
  assert.ok(first.precache.includes("/icon-512.png"));
  assert.ok(first.precache.includes("/icon-maskable-512.png"));
  assert.ok(!first.precache.some((path: string) => path.endsWith("/sw.js")));

  const swPath = join(dist, "sw.js");
  assert.equal(first.swPath, swPath);
  const source = await readFile(swPath, "utf8");
  assert.match(source, new RegExp(`hardlydeveloping-${first.buildId}`));
  assert.ok(!source.includes("stale worker"));
  assert.ok(source.includes("caches.delete"));
  assert.ok(source.includes("cache.addAll"));
  assert.ok(source.includes("clients.claim"));
  assert.match(source, /hardlydeveloping-/);
  assert.ok(source.includes('url.pathname.startsWith("/api/")'));
  assert.ok(source.includes('request.mode === "navigate"'));
  assert.ok(source.includes('caches.match("/")'));
  const apiBypass = source.indexOf('startsWith("/api/")');
  const firstCacheLookup = source.indexOf("caches.match");
  assert.ok(
    apiBypass > -1 && firstCacheLookup > -1 && apiBypass < firstCacheLookup,
    "/api/ bypass runs before any cache lookup",
  );

  const second = await buildServiceWorker(dist);
  assert.equal(second.buildId, first.buildId);
  assert.deepEqual(second.precache, first.precache);
  assert.equal(await readFile(swPath, "utf8"), source);

  await writeFile(join(dist, "_astro/app-abc.js"), "console.log('b');");
  const changed = await buildServiceWorker(dist);
  assert.notEqual(changed.buildId, first.buildId);
  assert.notEqual(await readFile(swPath, "utf8"), source);
  const changedSource = await readFile(swPath, "utf8");
  assert.match(
    changedSource,
    new RegExp(`hardlydeveloping-${changed.buildId}`),
  );
  assert.ok(!changedSource.includes(`hardlydeveloping-${first.buildId}`));
});

test("the Astro shell advertises the manifest, theme colour and touch icon", async () => {
  const source = await readFile(
    new URL("../apps/game/src/pages/index.astro", import.meta.url),
    "utf8",
  );
  assert.match(
    source,
    /<link[^>]+rel="manifest"[^>]+href="\/manifest\.webmanifest"/,
  );
  assert.match(source, /<meta[^>]+name="theme-color"[^>]+content="#0c090e"/);
  assert.match(
    source,
    /<link[^>]+rel="apple-touch-icon"[^>]+href="\/icon-192\.png"/,
  );
});

test("Studio registers the service worker in production only", async () => {
  const source = await readFile(
    new URL("../apps/game/src/lib/Studio.svelte", import.meta.url),
    "utf8",
  );
  assert.match(source, /import\.meta\.env\.PROD/);
  assert.match(
    source,
    /"serviceWorker"\s+in\s+navigator|navigator\.serviceWorker/,
  );
  assert.match(source, /register\("\/sw\.js"\)/);
});
