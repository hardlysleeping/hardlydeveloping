import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { base } from "../extensions/base/index.ts";
import { market } from "../extensions/weekend-market/index.ts";
import { register } from "../packages/core/src/game.ts";
import {
  parseArtifact,
  parseArtifactVersion,
  parseBuildJob,
  parseLedger,
  type ActivePack,
  type ArtifactRecord,
  type ArtifactVersionRecord,
  type BuildJobRecord,
  type LedgerEntry,
} from "../packages/contracts/src/index.ts";
import {
  GameRepository,
  HardlyDatabase,
  JobRepository,
  LedgerRepository,
  PortfolioRepository,
  type CreateSaveInput,
} from "../packages/persistence/src/index.ts";

const catalog = register(base, market);
let dbCounter = 0;

async function openDb(
  label: string,
): Promise<{ db: HardlyDatabase; name: string }> {
  const name = `hardly-test-${label}-${process.pid}-${++dbCounter}`;
  const db = new HardlyDatabase(name);
  await db.open();
  return { db, name };
}

async function cleanup(db: HardlyDatabase) {
  db.close();
  await db.delete();
}

async function fixture<T>(name: string): Promise<T> {
  return JSON.parse(
    await readFile(
      new URL(`./fixtures/contracts/${name}.json`, import.meta.url),
      "utf8",
    ),
  ) as T;
}

const basePack: ActivePack = {
  id: "base",
  version: "1.0.0",
  stateVersion: 1,
  state: {},
};

function saveInput(overrides: Partial<CreateSaveInput> = {}): CreateSaveInput {
  return {
    id: "save_main",
    companyId: "cmp_northlight",
    activePacks: [basePack],
    seed: 42,
    ...overrides,
  };
}

async function portfolioFixture() {
  const rawArtifact = await fixture<ArtifactRecord>("artifact");
  const artifact = parseArtifact({ ...rawArtifact, latestVersionId: null });
  const version = parseArtifactVersion(
    await fixture<ArtifactVersionRecord>("artifact-version"),
  );
  return { artifact, version };
}

test("reload retains a saved action and portfolio version", async () => {
  const { db, name } = await openDb("reload");
  const fixtureArtifact = await portfolioFixture();
  const ledgerEntries = parseLedger(await fixture<LedgerEntry[]>("ledger"));
  const job = parseBuildJob(await fixture<BuildJobRecord>("build-job"));
  let reopened: HardlyDatabase | null = null;
  try {
    const games = new GameRepository(db);
    const portfolio = new PortfolioRepository(db);
    const ledger = new LedgerRepository(db);
    const jobs = new JobRepository(db);

    const created = await games.createSave(saveInput());
    assert.equal(created.revision, 0);
    assert.equal(created.state.day, 1);
    assert.equal(created.state.cents, 250000);
    assert.equal(created.save.seed, 42);
    assert.equal(created.save.rngState, 42);
    assert.deepEqual(created.save.clock, { day: 1, week: 1 });
    assert.deepEqual(created.actions, []);

    for (const action of [
      { type: "pick", id: "base.cafe" } as const,
      { type: "day" } as const,
      { type: "day" } as const,
      { type: "deliver", id: "base.cafe", version: "starter-1" } as const,
    ])
      await games.applyAction("save_main", action, catalog);

    const saved = await games.getSave("save_main");
    assert.ok(saved);
    assert.equal(saved.revision, 4);
    assert.equal(saved.state.day, 3);
    assert.equal(saved.state.cents, 335000);
    assert.deepEqual(saved.state.completed, ["base.cafe"]);
    assert.equal(saved.actions.length, 4);
    assert.equal(saved.save.rngState, saved.state.rngState);
    assert.deepEqual(saved.save.clock, { day: 3, week: 1 });

    await portfolio.addArtifact(fixtureArtifact.artifact);
    await portfolio.commitVersion(fixtureArtifact.version);
    for (const entry of ledgerEntries) await ledger.appendLedgerEntry(entry);
    await jobs.putJob(job);

    db.close();
    reopened = new HardlyDatabase(name);
    await reopened.open();

    const gamesReloaded = new GameRepository(reopened);
    const portfolioReloaded = new PortfolioRepository(reopened);
    const ledgerReloaded = new LedgerRepository(reopened);
    const jobsReloaded = new JobRepository(reopened);

    const reloaded = await gamesReloaded.getSave("save_main");
    assert.ok(reloaded);
    assert.equal(reloaded.revision, 4);
    assert.equal(reloaded.state.day, 3);
    assert.equal(reloaded.state.cents, 335000);
    assert.deepEqual(reloaded.actions, saved.actions);
    assert.deepEqual(reloaded.save, saved.save);

    const version = await portfolioReloaded.getVersion(
      fixtureArtifact.version.id,
    );
    assert.deepEqual(version, fixtureArtifact.version);
    const artifact = await portfolioReloaded.getArtifact(
      fixtureArtifact.artifact.id,
    );
    assert.equal(artifact?.latestVersionId, fixtureArtifact.version.id);
    assert.equal(await portfolioReloaded.getVersion("ver_missing"), undefined);
    assert.deepEqual(await ledgerReloaded.listLedger(), ledgerEntries);
    assert.deepEqual(await jobsReloaded.getJob(job.id), job);

    const continued = await gamesReloaded.applyAction(
      "save_main",
      { type: "day" },
      catalog,
    );
    assert.equal(continued.revision, 5);
    assert.equal(continued.state.day, 4);
    assert.equal(continued.actions.length, 5);
    assert.equal((await gamesReloaded.getSave("save_main"))?.state.day, 4);

    const invalidBefore = await gamesReloaded.getSave("save_main");
    await assert.rejects(
      gamesReloaded.applyAction(
        "save_main",
        { type: "pick", id: "missing.brief" },
        catalog,
      ),
      /Unavailable project/,
    );
    assert.deepEqual(await gamesReloaded.getSave("save_main"), invalidBefore);
  } finally {
    db.close();
    reopened?.close();
    await cleanup(db);
  }
});

test("new game retains the existing global portfolio", async () => {
  const { db } = await openDb("new-game");
  try {
    const games = new GameRepository(db);
    const portfolio = new PortfolioRepository(db);
    const { artifact, version } = await portfolioFixture();

    await games.createSave(saveInput());
    await games.applyAction(
      "save_main",
      { type: "pick", id: "base.cafe" },
      catalog,
    );
    await portfolio.addArtifact(artifact);
    await portfolio.commitVersion(version);

    const second = await games.createSave(
      saveInput({
        id: "save_second",
        companyId: "cmp_second",
        seed: 7,
      }),
    );
    assert.equal(second.state.day, 1);
    assert.equal(second.state.cents, 250000);
    assert.equal(second.state.seed, 7);
    assert.deepEqual(second.actions, []);
    assert.equal((await games.getSave("save_main"))?.state.day, 1);
    assert.deepEqual(
      (await games.listSaves()).map((row) => row.id),
      ["save_main", "save_second"],
    );

    await games.deleteSave("save_main");
    assert.equal(await games.getSave("save_main"), undefined);
    assert.deepEqual(
      (await portfolio.listArtifacts()).map((row) => row.id),
      [artifact.id],
    );
    assert.deepEqual(
      (await portfolio.listVersions()).map((row) => row.id),
      [version.id],
    );
    assert.equal(
      (await portfolio.getArtifact(artifact.id))?.latestVersionId,
      version.id,
    );
    assert.deepEqual(await portfolio.getVersion(version.id), version);
  } finally {
    await cleanup(db);
  }
});

test("transaction rollback leaves saves, artifacts and versions intact", async () => {
  const { db } = await openDb("rollback");
  try {
    const portfolio = new PortfolioRepository(db);
    const { artifact, version } = await portfolioFixture();

    await assert.rejects(
      db.transaction("rw", db.artifacts, db.versions, async () => {
        await db.artifacts.add(structuredClone(artifact));
        await db.versions.add(structuredClone(version));
        throw Error("forced rollback");
      }),
      /forced rollback/,
    );
    assert.equal(await db.artifacts.count(), 0);
    assert.equal(await db.versions.count(), 0);

    await assert.rejects(
      portfolio.commitVersion(version),
      /Artifact art_early_bird not found/,
    );
    assert.equal(await portfolio.getVersion(version.id), undefined);
    assert.deepEqual(await portfolio.listVersions(), []);

    await portfolio.addArtifact(artifact);
    await portfolio.commitVersion(version);
    assert.equal(
      (await portfolio.getArtifact(artifact.id))?.latestVersionId,
      version.id,
    );
    await assert.rejects(portfolio.commitVersion(version));
    assert.equal(
      (await portfolio.getArtifact(artifact.id))?.latestVersionId,
      version.id,
    );
    assert.equal(await db.versions.count(), 1);
  } finally {
    await cleanup(db);
  }
});

test("repositories reject unknown fields, API keys and duplicate ledger keys", async () => {
  const { db } = await openDb("validation");
  try {
    const games = new GameRepository(db);
    const portfolio = new PortfolioRepository(db);
    const ledger = new LedgerRepository(db);
    const jobs = new JobRepository(db);
    const { artifact, version } = await portfolioFixture();
    const ledgerEntries = parseLedger(await fixture<LedgerEntry[]>("ledger"));
    const job = parseBuildJob(await fixture<BuildJobRecord>("build-job"));

    await assert.rejects(
      games.createSave({
        ...saveInput(),
        apiKey: "sk-live-secret",
      } as CreateSaveInput),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, "unknown_field");
        assert.equal((error as { path?: string }).path, "createSave.apiKey");
        return true;
      },
    );
    assert.equal(await db.saves.count(), 0);

    await assert.rejects(
      portfolio.addArtifact({
        ...artifact,
        apiKey: "sk-live-secret",
      } as ArtifactRecord),
      /unexpected field "apiKey"/,
    );
    await assert.rejects(
      portfolio.commitVersion({
        ...version,
        apiKey: "sk-live-secret",
      } as ArtifactVersionRecord),
      /unexpected field "apiKey"/,
    );
    await assert.rejects(
      ledger.appendLedgerEntry({
        ...ledgerEntries[0],
        apiKey: "sk-live-secret",
      } as LedgerEntry),
      /unexpected field "apiKey"/,
    );
    await assert.rejects(
      jobs.putJob({ ...job, apiKey: "sk-live-secret" } as BuildJobRecord),
      /unexpected field "apiKey"/,
    );
    assert.equal(await db.artifacts.count(), 0);
    assert.equal(await db.versions.count(), 0);
    assert.equal(await db.ledger.count(), 0);
    assert.equal(await db.jobs.count(), 0);
    assert.equal(
      JSON.stringify({
        saves: await db.saves.toArray(),
        artifacts: await db.artifacts.toArray(),
        versions: await db.versions.toArray(),
        ledger: await db.ledger.toArray(),
        jobs: await db.jobs.toArray(),
      }).includes("sk-live-secret"),
      false,
    );

    const firstEntry = ledgerEntries[0];
    await ledger.appendLedgerEntry(firstEntry);
    await assert.rejects(
      ledger.appendLedgerEntry({
        ...firstEntry,
        id: "led_duplicate_source",
      }),
    );
    assert.equal((await ledger.listLedger()).length, 1);
  } finally {
    await cleanup(db);
  }
});
