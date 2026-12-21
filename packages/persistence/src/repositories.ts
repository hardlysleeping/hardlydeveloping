import type { Table } from "dexie";
import {
  ContractError,
  expectShape,
  fail,
  parseArtifact,
  parseArtifactVersion,
  parseBuildJob,
  parseLedgerEntry,
  parseSave,
  type ActivePack,
  type ArtifactRecord,
  type ArtifactVersionRecord,
  type BuildJobRecord,
  type LedgerEntry,
  type SaveRecord,
} from "../../contracts/src/index.ts";
import {
  newGame,
  normalizeSeed,
  reduce,
  snapshot as snapshotState,
  type Action,
  type Idea,
  type State,
} from "../../core/src/game.ts";
import type { HardlyDatabase, StoredSave } from "./db.ts";

/** Raw API keys and secrets must never enter local saves or backups. */
const SECRET_KEY_PATTERN =
  /^(?:api[_-]?key|apikey|secret|secret[_-]?key|private[_-]?key|access[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd)$/i;

function scanSecrets(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanSecrets(item, `${path}[${index}]`));
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, nested] of Object.entries(value)) {
    if (SECRET_KEY_PATTERN.test(key))
      fail(
        "invalid_value",
        `${path}.${key}`,
        "raw API keys and secrets must not be stored in local records",
      );
    scanSecrets(nested, `${path}.${key}`);
  }
}

export type CreateSaveInput = {
  id: string;
  companyId: string;
  seed?: number;
  activePacks?: ActivePack[];
};

export type GameSnapshot = Readonly<{
  save: SaveRecord;
  state: State;
  actions: Action[];
  revision: number;
}>;

const DEFAULT_PACKS: ActivePack[] = [
  { id: "base", version: "1.0.0", stateVersion: 1 },
];

function clone<T>(value: T): T {
  return structuredClone(value);
}

function toSaveRecord(row: StoredSave): SaveRecord {
  return parseSave(
    {
      schemaVersion: row.schemaVersion,
      id: row.id,
      seed: row.seed,
      rngState: row.rngState,
      clock: row.clock,
      companyId: row.companyId,
      activePacks: row.activePacks,
    },
    "savedSave",
  );
}

function toSnapshot(row: StoredSave): GameSnapshot {
  snapshotState(row.state);
  const actionList = clone(row.actions);
  return {
    save: toSaveRecord(row),
    state: clone(row.state),
    actions: actionList,
    revision: row.revision,
  };
}

export class GameRepository {
  private readonly db: HardlyDatabase;

  constructor(db: HardlyDatabase) {
    this.db = db;
  }

  /** Create a new save without touching the global portfolio. */
  async createSave(input: CreateSaveInput): Promise<GameSnapshot> {
    if (typeof input !== "object" || input === null || Array.isArray(input))
      fail("invalid_type", "createSave", "expected object");
    const obj = expectShape(
      input as unknown as Record<string, unknown>,
      "createSave",
      ["id", "companyId"],
      ["seed", "activePacks"],
    );
    const seed = normalizeSeed(
      Object.hasOwn(obj, "seed") && obj.seed !== undefined
        ? (obj.seed as number)
        : 42,
    );
    const activePacks = (
      Object.hasOwn(obj, "activePacks") && obj.activePacks !== undefined
        ? obj.activePacks
        : clone(DEFAULT_PACKS)
    ) as ActivePack[];
    const record = parseSave(
      {
        schemaVersion: 1,
        id: obj.id,
        seed,
        rngState: seed,
        clock: { day: 1, week: 1 },
        companyId: obj.companyId,
        activePacks,
      },
      "createSave",
    );
    scanSecrets(record, "createSave");
    const state = newGame(seed);
    const row: StoredSave = {
      ...record,
      revision: 0,
      state,
      actions: [],
    };

    return this.db.transaction("rw", this.db.saves, async () => {
      const existing = await this.db.saves.get(row.id);
      if (existing) throw Error(`Save ${row.id} already exists`);
      await this.db.saves.add(clone(row));
      return toSnapshot(row);
    });
  }

  /**
   * Apply one validated action atomically. Invalid actions throw and leave the
   * stored save (state, action log, clock and RNG state) untouched.
   */
  async applyAction(
    saveId: string,
    action: Action,
    catalog: ReadonlyMap<string, Idea>,
  ): Promise<GameSnapshot> {
    return this.db.transaction("rw", this.db.saves, async () => {
      const row = await this.db.saves.get(saveId);
      if (!row) throw Error(`Save ${saveId} not found`);
      const result = reduce(row.state, action, catalog);
      if (!result.ok) throw Error(result.error.message);
      const nextState = result.state;
      snapshotState(nextState);
      const nextSave = parseSave(
        {
          schemaVersion: row.schemaVersion,
          id: row.id,
          seed: row.seed,
          rngState: nextState.rngState,
          clock: { day: nextState.day, week: Math.ceil(nextState.day / 7) },
          companyId: row.companyId,
          activePacks: row.activePacks,
        },
        "save",
      );
      const nextRow: StoredSave = {
        ...nextSave,
        revision: row.revision + 1,
        state: clone(nextState),
        actions: [...clone(row.actions), clone(action)],
      };
      await this.db.saves.put(clone(nextRow));
      return toSnapshot(nextRow);
    });
  }

  async getSave(saveId: string): Promise<GameSnapshot | undefined> {
    const row = await this.db.saves.get(saveId);
    return row ? toSnapshot(row) : undefined;
  }

  async listSaves(): Promise<SaveRecord[]> {
    const rows = await this.db.saves.orderBy("id").toArray();
    return rows.map(toSaveRecord);
  }

  /** Explicitly delete one save; the global portfolio is never touched. */
  async deleteSave(saveId: string): Promise<void> {
    await this.db.saves.delete(saveId);
  }
}

export class PortfolioRepository {
  private readonly db: HardlyDatabase;

  constructor(db: HardlyDatabase) {
    this.db = db;
  }

  async addArtifact(artifact: ArtifactRecord): Promise<ArtifactRecord> {
    const parsed = parseArtifact(artifact);
    scanSecrets(parsed, "artifact");
    await this.db.transaction("rw", this.db.artifacts, async () => {
      if (await this.db.artifacts.get(parsed.id))
        throw Error(`Artifact ${parsed.id} already exists`);
      await this.db.artifacts.add(clone(parsed));
    });
    return clone(parsed);
  }

  /**
   * Add an immutable version and point the artifact at it in one transaction.
   * A failed commit leaves both the artifact and version tables unchanged.
   */
  async commitVersion(
    version: ArtifactVersionRecord,
  ): Promise<ArtifactVersionRecord> {
    const parsed = parseArtifactVersion(version);
    scanSecrets(parsed, "artifactVersion");
    await this.db.transaction(
      "rw",
      [this.db.artifacts, this.db.versions],
      async () => {
        const artifact = await this.db.artifacts.get(parsed.artifactId);
        if (!artifact) throw Error(`Artifact ${parsed.artifactId} not found`);
        if (await this.db.versions.get(parsed.id))
          throw Error(`Version ${parsed.id} already exists`);
        await this.db.versions.add(clone(parsed));
        await this.db.artifacts.put(
          clone({ ...artifact, latestVersionId: parsed.id }),
        );
      },
    );
    return clone(parsed);
  }

  async getArtifact(id: string): Promise<ArtifactRecord | undefined> {
    const row = await this.db.artifacts.get(id);
    return row ? clone(row) : undefined;
  }

  async listArtifacts(): Promise<ArtifactRecord[]> {
    return clone(await this.db.artifacts.orderBy("id").toArray());
  }

  async getVersion(id: string): Promise<ArtifactVersionRecord | undefined> {
    const row = await this.db.versions.get(id);
    return row ? clone(row) : undefined;
  }

  async listVersions(): Promise<ArtifactVersionRecord[]> {
    return clone(await this.db.versions.orderBy("id").toArray());
  }
}

export class LedgerRepository {
  private readonly db: HardlyDatabase;

  constructor(db: HardlyDatabase) {
    this.db = db;
  }

  async appendLedgerEntry(entry: LedgerEntry): Promise<LedgerEntry> {
    const parsed = parseLedgerEntry(entry);
    scanSecrets(parsed, "ledgerEntry");
    await this.db.transaction("rw", this.db.ledger, async () => {
      if (await this.db.ledger.get(parsed.id))
        throw Error(`Ledger entry ${parsed.id} already exists`);
      const sameKey = await this.db.ledger
        .where("sourceKey")
        .equals(parsed.sourceKey)
        .first();
      if (sameKey)
        throw Error(`Duplicate ledger sourceKey ${parsed.sourceKey}`);
      await this.db.ledger.add(clone(parsed));
    });
    return clone(parsed);
  }

  async listLedger(): Promise<LedgerEntry[]> {
    const rows = await this.db.ledger.orderBy("day").toArray();
    return clone(rows);
  }
}

export class JobRepository {
  private readonly db: HardlyDatabase;

  constructor(db: HardlyDatabase) {
    this.db = db;
  }

  async putJob(job: BuildJobRecord): Promise<BuildJobRecord> {
    const parsed = parseBuildJob(job);
    scanSecrets(parsed, "buildJob");
    await this.db.jobs.put(clone(parsed));
    return clone(parsed);
  }

  async getJob(id: string): Promise<BuildJobRecord | undefined> {
    const row = await this.db.jobs.get(id);
    return row ? clone(row) : undefined;
  }

  async listJobs(): Promise<BuildJobRecord[]> {
    return clone(await this.db.jobs.orderBy("id").toArray());
  }
}

export { ContractError };
