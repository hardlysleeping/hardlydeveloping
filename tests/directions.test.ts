import { test } from "node:test";
import assert from "node:assert/strict";
import { studioOffers } from "../extensions/base/offers.ts";
import {
  parseDesign,
  enhancements,
  productFiles,
} from "../packages/artifacts/src/directions.ts";
import { checkStarterFiles } from "../packages/artifacts/src/starter.ts";
import { validateArtifactFiles } from "../packages/artifacts/src/manifest.ts";
import { buildPreviewDocument } from "../packages/artifacts/src/preview.ts";

for (const offer of studioOffers()) {
  test(
    offer.briefId +
      " ships two deterministic interactive products with valid enhancements",
    () => {
      const a = productFiles(offer, "A"),
        b = productFiles(offer, "B");
      assert.notEqual(a["app.js"], b["app.js"]);
      assert.notEqual(a["index.html"], b["index.html"]);
      for (const direction of ["A", "B"] as const) {
        const files = productFiles(offer, direction);
        assert.deepEqual(files, productFiles(offer, direction));
        for (const feature of enhancements[offer.kind]) {
          const design = {
            headline: "The morning shift",
            feature,
            palette: "ocean",
          } as const;
          const enhanced = productFiles(offer, direction, design);
          assert.notEqual(
            validateArtifactFiles(files).digest,
            validateArtifactFiles(enhanced).digest,
          );
          assert.match(buildPreviewDocument(enhanced), /The morning shift/);
          assert.ok(
            checkStarterFiles(enhanced, [
              ...offer.tests,
              ...offer.optionalFeatures.map((f) => f.testId),
            ]).every((c) => c.result === "pass"),
          );
        }
      }
    },
  );
}
test("untrusted model text cannot add markup, arbitrary files or unlisted features", () => {
  const ok = { headline: "Wake up", feature: "search", palette: "ocean" };
  for (const bad of [
    null,
    {},
    { ...ok, headline: "<script>bad</script>" },
    { ...ok, palette: "constructor" },
    { ...ok, feature: "focus" },
    { ...ok, code: "anything" },
    { ...ok, headline: "x".repeat(80) },
  ]) {
    assert.throws(() => parseDesign(bad, "site"));
  }
});
