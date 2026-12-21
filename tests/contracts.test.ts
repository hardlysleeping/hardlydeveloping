import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  ContractError,
  SCHEMA_VERSION,
  isNamespacedContentId,
  isPackId,
  isPrefixedId,
  migrateSave,
  packOfContentId,
  parseArtifact,
  parseArtifactVersion,
  parseBuildJob,
  parseCompany,
  parseContract,
  parseLedger,
  parseLocation,
  parseProject,
  parseProperty,
  parseSave,
  parseStaff,
  parseTemplate,
} from "../packages/contracts/src/index.ts";

const fixture = async (name: string) =>
  JSON.parse(
    await readFile(
      new URL(`./fixtures/contracts/${name}.json`, import.meta.url),
      "utf8",
    ),
  );

const raw = {
  save: await fixture("save"),
  saveV0: await fixture("save-v0"),
  company: await fixture("company"),
  staff: await fixture("staff"),
  location: await fixture("location"),
  property: await fixture("property"),
  project: await fixture("project"),
  contract: await fixture("contract"),
  ledger: await fixture("ledger"),
  buildJob: await fixture("build-job"),
  artifact: await fixture("artifact"),
  artifactVersion: await fixture("artifact-version"),
  template: await fixture("template"),
};

const parsed = {
  save: parseSave(raw.save),
  company: parseCompany(raw.company),
  staff: parseStaff(raw.staff),
  location: parseLocation(raw.location),
  property: parseProperty(raw.property),
  project: parseProject(raw.project),
  contract: parseContract(raw.contract),
  ledger: parseLedger(raw.ledger),
  buildJob: parseBuildJob(raw.buildJob),
  artifact: parseArtifact(raw.artifact),
  artifactVersion: parseArtifactVersion(raw.artifactVersion),
  template: parseTemplate(raw.template),
};

function rejects(
  run: () => unknown,
  expected: { code: string; path: string; message: RegExp },
) {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof ContractError, "expected ContractError");
    assert.equal(error.code, expected.code);
    assert.equal(error.path, expected.path);
    assert.match(error.message, expected.message);
    return true;
  });
}

test("valid fixtures parse into typed records without losing data", () => {
  const rawMap = raw as Record<string, unknown>;
  for (const [name, record] of Object.entries(parsed)) {
    if (name !== "ledger") {
      assert.deepEqual(record, rawMap[name], `${name} round-trips`);
      assert.equal((record as { schemaVersion: number }).schemaVersion, 1);
    }
  }
  assert.deepEqual(parsed.ledger, raw.ledger);
  assert.equal(parsed.staff.assignment.kind, "idle");
  assert.equal(parsed.artifactVersion.manifest.entry, "index.html");
  assert.equal(parsed.template.fields.length, 5);
});

test("fixture references are consistent and entity IDs are unique", () => {
  const { save, company, staff, location, property } = parsed;
  assert.equal(save.companyId, company.id);
  assert.deepEqual(company.staffIds, [staff.id]);
  assert.equal(company.locationId, location.id);
  assert.equal(company.propertyId, property.id);
  assert.equal(property.locationId, location.id);
  assert.equal(parsed.project.ownerSaveId, save.id);
  assert.equal(parsed.project.artifactId, parsed.artifact.id);
  assert.equal(parsed.project.approvedVersionId, parsed.artifactVersion.id);
  assert.equal(parsed.artifact.latestVersionId, parsed.artifactVersion.id);
  assert.equal(parsed.artifactVersion.artifactId, parsed.artifact.id);
  assert.equal(parsed.template.artifactVersionId, parsed.artifactVersion.id);
  assert.equal(parsed.template.provenance.sourceArtifactId, parsed.artifact.id);
  assert.equal(parsed.contract.projectId, parsed.project.id);
  assert.equal(
    parsed.contract.settlementKey,
    parsed.project.settlementKey,
    "contract settlement key matches the project",
  );
  assert.equal(parsed.buildJob.baseDigest, parsed.artifactVersion.digest);
  assert.equal(parsed.buildJob.committedVersionId, parsed.artifactVersion.id);
  const ledgerTotal = parsed.ledger.reduce(
    (sum, entry) => sum + entry.cents,
    0,
  );
  assert.equal(ledgerTotal, 85000);
  const ids = [
    save.id,
    company.id,
    staff.id,
    location.id,
    property.id,
    parsed.project.id,
    parsed.contract.id,
    parsed.artifact.id,
    parsed.artifactVersion.id,
    parsed.template.id,
    parsed.buildJob.id,
    ...parsed.ledger.map((entry) => entry.id),
  ];
  assert.equal(new Set(ids).size, ids.length);
});

test("every fixture states schemaVersion explicitly", async () => {
  const names = [
    "save",
    "save-v0",
    "company",
    "staff",
    "location",
    "property",
    "project",
    "contract",
    "ledger",
    "build-job",
    "artifact",
    "artifact-version",
    "template",
  ];
  for (const name of names) {
    const value = await fixture(name);
    const records = Array.isArray(value) ? value : [value];
    for (const record of records)
      assert.equal(
        typeof record.schemaVersion,
        "number",
        `${name} has schemaVersion`,
      );
  }
  assert.equal(SCHEMA_VERSION, 1);
});

test("save v0 migrates to the current schema with derived week", () => {
  assert.deepEqual(migrateSave(raw.saveV0), parsed.save);
  rejects(() => migrateSave({ ...raw.saveV0, schemaVersion: undefined }), {
    code: "missing_field",
    path: "save.schemaVersion",
    message: /required field is missing.*schemaVersion/,
  });
  rejects(() => migrateSave({ ...raw.save, schemaVersion: 2 }), {
    code: "invalid_value",
    path: "save.schemaVersion",
    message: /unsupported future schemaVersion 2/,
  });
  rejects(() => migrateSave({ ...raw.save, schemaVersion: 1.5 }), {
    code: "invalid_type",
    path: "save.schemaVersion",
    message: /expected safe integer/,
  });
  rejects(() => migrateSave({ ...raw.saveV0, day: 0 }), {
    code: "invalid_value",
    path: "save.day",
    message: /expected integer >= 1/,
  });
  rejects(() => parseSave({ ...raw.save, clock: { day: 3, week: 2 } }), {
    code: "invalid_value",
    path: "save.clock.week",
    message: /ceil\(day\/7\) = 1 for day 3, got 2/,
  });
});

test("malformed records fail with actionable paths and messages", () => {
  const company = structuredClone(raw.company);
  company.capacity = 0;
  rejects(() => parseCompany(company), {
    code: "invalid_value",
    path: "company.capacity",
    message: /expected integer >= 1, got 0/,
  });

  const extra = { ...raw.company, extra: true };
  rejects(() => parseCompany(extra), {
    code: "unknown_field",
    path: "company.extra",
    message: /unexpected field "extra"/,
  });

  const staff = structuredClone(raw.staff);
  staff.role = "wizard";
  rejects(() => parseStaff(staff), {
    code: "invalid_value",
    path: "staff.role",
    message: /expected one of/,
  });

  const assignment = structuredClone(raw.staff);
  assignment.assignment = { kind: "project" };
  rejects(() => parseStaff(assignment), {
    code: "missing_field",
    path: "staff.assignment.projectId",
    message: /required field is missing/,
  });

  const project = structuredClone(raw.project);
  project.work = { gross: 20, credited: 9, spent: 10 };
  rejects(() => parseProject(project), {
    code: "invalid_value",
    path: "project.work.credited",
    message: /capped at 40% of gross work/,
  });

  const contract = structuredClone(raw.contract);
  contract.requiredTestIds = ["hours", "missing"];
  rejects(() => parseContract(contract), {
    code: "invalid_value",
    path: "contract.requiredTestIds",
    message: /must name one of promisedActionIds/,
  });

  const unsettled = structuredClone(raw.contract);
  unsettled.settlementKey = null;
  rejects(() => parseContract(unsettled), {
    code: "invalid_value",
    path: "contract.settlementKey",
    message: /settled contracts require a settlementKey/,
  });

  const ledger = structuredClone(raw.ledger);
  ledger[1].sourceKey = ledger[0].sourceKey;
  rejects(() => parseLedger(ledger), {
    code: "duplicate",
    path: "ledger[1].sourceKey",
    message: /duplicate sourceKey.*first at index 0/,
  });

  const zero = structuredClone(raw.ledger);
  zero[0].cents = 0;
  rejects(() => parseLedger(zero), {
    code: "invalid_value",
    path: "ledger[0].cents",
    message: /ledger entries must move cash/,
  });

  const job = structuredClone(raw.buildJob);
  job.committedVersionId = null;
  rejects(() => parseBuildJob(job), {
    code: "invalid_value",
    path: "buildJob.committedVersionId",
    message: /committed build jobs require committedVersionId/,
  });

  const bigJob = structuredClone(raw.buildJob);
  bigJob.maxOutputTokens = 5000;
  rejects(() => parseBuildJob(bigJob), {
    code: "invalid_value",
    path: "buildJob.maxOutputTokens",
    message: /expected integer <= 4096, got 5000/,
  });

  const artifact = structuredClone(raw.artifact);
  artifact.profile = "desktop";
  rejects(() => parseArtifact(artifact), {
    code: "invalid_value",
    path: "artifact.profile",
    message: /expected one of "site", "app", "game"/,
  });

  const traversal = structuredClone(raw.artifactVersion);
  traversal.files["../escape.js"] = "alert(1)";
  rejects(() => parseArtifactVersion(traversal), {
    code: "invalid_value",
    path: "artifactVersion.files",
    message: /disallowed file path "\.\.\/escape\.js"/,
  });

  const missingEntry = structuredClone(raw.artifactVersion);
  delete missingEntry.files["index.html"];
  rejects(() => parseArtifactVersion(missingEntry), {
    code: "missing_field",
    path: "artifactVersion.files.index.html",
    message: /required entry file missing/,
  });

  const manifest = structuredClone(raw.artifactVersion);
  manifest.manifest.totalBytes = 100;
  rejects(() => parseArtifactVersion(manifest), {
    code: "invalid_value",
    path: "artifactVersion.manifest.totalBytes",
    message: /manifest says 100 bytes but files total 485/,
  });

  const fork = structuredClone(raw.artifactVersion);
  fork.provenance.source = "fork";
  rejects(() => parseArtifactVersion(fork), {
    code: "invalid_value",
    path: "artifactVersion.provenance.source",
    message: /fork artifacts require a parentVersionId/,
  });

  const template = structuredClone(raw.template);
  template.fields[3].default = "red";
  rejects(() => parseTemplate(template), {
    code: "invalid_value",
    path: "template.fields[3].default",
    message: /#rrggbb color/,
  });

  const duplicateFields = structuredClone(raw.template);
  duplicateFields.fields[1].id = "title";
  rejects(() => parseTemplate(duplicateFields), {
    code: "duplicate",
    path: "template.fields",
    message: /duplicate entry "title"/,
  });
});

test("ID helpers enforce prefixes and pack namespaces", () => {
  assert.equal(isPrefixedId("save_main", "save"), true);
  assert.equal(isPrefixedId("save_main", "company"), false);
  assert.equal(isPrefixedId("cmp_northlight", "company"), true);
  assert.equal(isPrefixedId("cmp_../bad", "company"), false);
  assert.equal(isPackId("weekend"), true);
  assert.equal(isPackId("Weekend"), false);
  assert.equal(isNamespacedContentId("base.cafe", "base"), true);
  assert.equal(isNamespacedContentId("weekend.bakery"), true);
  assert.equal(isNamespacedContentId("other.cafe", "base"), false);
  assert.equal(isNamespacedContentId("../escape", "base"), false);
  assert.equal(packOfContentId("base.cafe"), "base");
});
