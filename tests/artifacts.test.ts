import test from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import {
  MAX_ARTIFACT_BYTES,
  parseArtifact,
  type ArtifactRecord,
  type ArtifactVersionRecord,
} from "../packages/contracts/src/index.ts";
import {
  artifactInput,
  artifactVersionInput,
  buildPreviewDocument,
  checkStarterFiles,
  portablePackage,
  PREVIEW_CSP,
  PREVIEW_SANDBOX,
  sha256Hex,
  starterForOffer,
  validateArtifactFiles,
} from "../packages/artifacts/src/index.ts";
import { offerForProject, studioOffers } from "../extensions/base/offers.ts";

const offers = studioOffers();
const cafe = offers.find((offer) => offer.briefId === "base.cafe")!;

function versionFor(
  offer = cafe,
  versionId = "ver_test-1",
): ArtifactVersionRecord {
  const artifactId = "art_test-1";
  const files = starterForOffer(offer);
  const checks = checkStarterFiles(files, offer.tests);
  return artifactVersionInput({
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
    editableFields: ["content.title", "content.group"],
    evidenceRefs: offer.tests,
  });
}

test("artifact manifest validator accepts a good fixture and rejects unsafe input", () => {
  const files = starterForOffer(cafe);
  const validated = validateArtifactFiles(files);
  assert.equal(validated.manifest.entry, "index.html");
  assert.deepEqual(validated.manifest.fileNames, [
    "app.js",
    "index.html",
    "style.css",
  ]);
  assert.match(validated.digest, /^[a-f0-9]{64}$/);
  assert.equal(
    validated.digest,
    validateArtifactFiles({ ...files, "app.js": files["app.js"] }).digest,
  );
  assert.notEqual(validated.digest, sha256Hex("not the files"));

  assert.throws(
    () => validateArtifactFiles({ "index.html": "ok", "../escape.js": "x" }),
    /Disallowed artifact path/,
  );
  assert.throws(
    () => validateArtifactFiles({ "index.html": "ok", "/etc/passwd": "x" }),
    /Disallowed artifact path/,
  );
  assert.throws(
    () => validateArtifactFiles({ "index.html": "ok", "app.ts": "x" }),
    /Disallowed artifact path/,
  );
  assert.throws(
    () => validateArtifactFiles({ "index.html": "ok", "assets/a.exe": "x" }),
    /Disallowed artifact path/,
  );
  assert.throws(
    () => validateArtifactFiles({ "style.css": "body{}", "app.js": "x" }),
    /index\.html is required/,
  );
  assert.throws(
    () =>
      validateArtifactFiles({
        "index.html": "ok",
        "assets/a.json": "x".repeat(MAX_ARTIFACT_BYTES + 1),
      }),
    /limit is/,
  );
  assert.throws(
    () => validateArtifactFiles({ "index.html": "" }),
    /non-empty text/,
  );
  assert.throws(
    () => validateArtifactFiles({ "index.html": 42 }),
    /non-empty text/,
  );
  assert.throws(() => validateArtifactFiles([]), /mapping|object/);
  assert.throws(
    () =>
      artifactVersionInput({
        id: "ver_missing-1",
        artifactId: "art_missing-1",
        files: { "index.html": "<p>only</p>" },
        provenance: {
          source: "starter",
          recipeId: "base.cafe",
          recipeVersion: "1.0.0",
          packVersions: { base: "1.0.0" },
          model: null,
          jobId: null,
        },
      }),
    /style\.css|missing/i,
  );
});

test("original starters satisfy their observable checks and optional scope", () => {
  assert.ok(offers.length >= 4);
  for (const offer of offers) {
    const files = starterForOffer(offer);
    const checks = checkStarterFiles(files, offer.tests);
    assert.equal(checks.length, offer.tests.length);
    for (const check of checks)
      assert.equal(check.result, "pass", `${offer.briefId}:${check.id}`);

    const artifact = parseArtifact(
      artifactInput({
        id: "art_test-1",
        title: offer.title,
        profile: offer.kind,
        createdAtDay: 1,
        ownerSaveId: "save_main",
      }),
    );
    assert.equal(artifact.profile, offer.kind);
    const version = versionFor(offer, "ver_test-1");
    assert.equal(version.manifest.entry, "index.html");
    assert.deepEqual(version.manifest.fileNames, [
      "app.js",
      "index.html",
      "style.css",
    ]);
    assert.ok(version.manifest.totalBytes > 0);
  }

  const withContact = offerForProject(cafe, ["base.site-contact"]);
  assert.deepEqual(
    withContact.optionalFeatures.map((f) => f.id),
    ["base.site-contact"],
  );
  const contactChecks = checkStarterFiles(starterForOffer(withContact), [
    ...withContact.tests,
    "contact",
  ]);
  assert.ok(contactChecks.every((check) => check.result === "pass"));

  const game = offers.find((offer) => offer.briefId === "base.arcade");
  assert.ok(game);
  const withTimer = offerForProject(game, ["base.game-timer"]);
  const withoutTimer = offerForProject(game, []);
  assert.match(starterForOffer(withTimer)["app.js"], /const withTimer=true;/);
  assert.match(
    starterForOffer(withoutTimer)["app.js"],
    /const withTimer=false;/,
  );
  assert.equal(
    starterForOffer(withTimer)["index.html"],
    starterForOffer(withoutTimer)["index.html"],
  );
  assert.equal(
    checkStarterFiles(starterForOffer(withTimer), [
      ...withTimer.tests,
      "timer",
    ]).every((check) => check.result === "pass"),
    true,
  );
});

test("sandboxed preview document inlines source with restrictive CSP", () => {
  const files = starterForOffer(cafe);
  const doc = buildPreviewDocument(files);
  assert.equal(PREVIEW_SANDBOX, "allow-scripts allow-forms");
  assert.doesNotMatch(
    PREVIEW_SANDBOX,
    /allow-same-origin|allow-top-navigation|allow-popups/,
  );
  assert.match(PREVIEW_CSP, /default-src 'none'/);
  assert.match(PREVIEW_CSP, /connect-src 'none'/);
  assert.match(PREVIEW_CSP, /form-action 'none'/);
  assert.match(doc, /http-equiv="Content-Security-Policy"/);
  assert.match(doc, /<style>/);
  assert.match(doc, /<script>/);
  assert.doesNotMatch(doc, /src="\.\/app\.js"/);
  assert.doesNotMatch(doc, /href="\.\/style\.css"/);
  assert.match(doc, /data-testid="filters"/);
  assert.ok(doc.includes("price.textContent='$'+item.price"));

  const escaped = buildPreviewDocument({
    "index.html": "<!doctype html><html><head></head><body></body></html>",
    "style.css": "body{}",
    "app.js": 'console.log("</script><script>alert(1)</script>")',
  });
  assert.match(escaped, /<\\\/script>/);
  assert.equal(escaped.match(/<\/script>/g)?.length, 1);
});

test("portable static ZIP is standalone, verified and credential-free", () => {
  const version = versionFor(cafe);
  const pkg = portablePackage(version);
  assert.equal(pkg.version.id, version.id);
  assert.deepEqual(Object.keys(pkg.files).sort(), [
    "README.md",
    "app.js",
    "index.html",
    "manifest.json",
    "style.css",
  ]);
  const unzipped = unzipSync(pkg.zip);
  assert.deepEqual(Object.keys(unzipped).sort(), [
    "README.md",
    "app.js",
    "index.html",
    "manifest.json",
    "style.css",
  ]);
  for (const [name, text] of Object.entries(pkg.files))
    assert.equal(strFromU8(unzipped[name]), text);
  const manifest = JSON.parse(pkg.files["manifest.json"]);
  assert.equal(manifest.format, "hardlydeveloping-portable-static-v1");
  assert.equal(manifest.versionId, version.id);
  assert.equal(manifest.digest, version.digest);
  assert.deepEqual(manifest.provenance, version.provenance);
  assert.ok(
    manifest.files.every(
      (file: { name: string }) =>
        !file.name.startsWith("/") && !file.name.includes(".."),
    ),
  );
  assert.match(pkg.files["README.md"], /no game runtime/i);
  assert.doesNotMatch(
    pkg.files["index.html"],
    /hardlydeveloping|hardlydeveloping\/packages/i,
  );

  const tampered: ArtifactVersionRecord = {
    ...version,
    digest: "0".repeat(64),
  };
  assert.throws(() => portablePackage(tampered), /digest does not match/);

  const withSecret = artifactVersionInput({
    id: "ver_secret-1",
    artifactId: "art_secret-1",
    files: {
      ...version.files,
      "app.js": 'const api_key = "sk-live-not-a-real-key";\n',
    },
    provenance: version.provenance,
    evidenceRefs: version.evidenceRefs,
  });
  assert.throws(() => portablePackage(withSecret), /credential or secret/);

  const artifact: ArtifactRecord = parseArtifact(
    artifactInput({
      id: "art_other-1",
      title: "Other",
      profile: "site",
      createdAtDay: 1,
      ownerSaveId: "save_main",
    }),
  );
  assert.equal(artifact.id, "art_other-1");
});
