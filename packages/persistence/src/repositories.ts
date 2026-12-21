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
import {
  STUDIO_SCHEMA_VERSION,
  migrateStudioState,
  newStudio,
  reduceStudio,
  studioSnapshot,
  type StudioAction,
  type StudioOffer,
  type StudioState,
} from "../../core/src/studio.ts";
import type { HardlyDatabase, StoredSave, StoredStudioSave } from "./db.ts";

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

function toSaveRecord(row: SaveRecord): SaveRecord {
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

export type CreateStudioSaveInput = {
  id: string;
  companyId?: string;
  seed?: number;
  activePacks?: ActivePack[];
};

export type StudioSnapshot = Readonly<{
  save: SaveRecord;
  studio: StudioState;
  actions: StudioAction[];
  revision: number;
}>;

function migratedStudioRow(row: StoredStudioSave): StoredStudioSave {
  const version = (row.studio as { schemaVersion?: unknown }).schemaVersion;
  if (version === STUDIO_SCHEMA_VERSION) return row;
  return { ...row, studio: migrateStudioState(row.studio) };
}

function toStudioSnapshot(row: StoredStudioSave): StudioSnapshot {
  const migrated = migratedStudioRow(row);
  const studio = migrateStudioState(migrated.studio);
  studioSnapshot(studio);
  if (
    migrated.rngState !== studio.rngState ||
    migrated.clock.day !== studio.day ||
    migrated.clock.week !== studio.week ||
    migrated.companyId !== studio.companyId
  )
    throw Error(`Studio save ${migrated.id} metadata does not match its state`);
  const save = toSaveRecord(migrated);
  return {
    save,
    studio: clone(studio),
    actions: clone(migrated.actions),
    revision: migrated.revision,
  };
}

/**
 * Persistent studio saves. Each action is validated and committed atomically
 * with its replay log, clock and RNG state. Reload never advances time.
 */
export class StudioRepository {
  private readonly db: HardlyDatabase;

  constructor(db: HardlyDatabase) {
    this.db = db;
  }

  async createSave(input: CreateStudioSaveInput): Promise<StudioSnapshot> {
    if (typeof input !== "object" || input === null || Array.isArray(input))
      fail("invalid_type", "createStudioSave", "expected object");
    const obj = expectShape(
      input as unknown as Record<string, unknown>,
      "createStudioSave",
      ["id"],
      ["companyId", "seed", "activePacks"],
    );
    const saveId = obj.id;
    if (typeof saveId !== "string")
      fail("invalid_type", "createStudioSave.id", "expected string");
    const seed = normalizeSeed(
      Object.hasOwn(obj, "seed") && obj.seed !== undefined
        ? (obj.seed as number)
        : 42,
    );
    const companyId =
      Object.hasOwn(obj, "companyId") && obj.companyId !== undefined
        ? obj.companyId
        : "cmp_northlight";
    if (typeof companyId !== "string")
      fail("invalid_type", "createStudioSave.companyId", "expected string");
    const activePacks = (
      Object.hasOwn(obj, "activePacks") && obj.activePacks !== undefined
        ? obj.activePacks
        : clone(DEFAULT_PACKS)
    ) as ActivePack[];
    const studio = newStudio(seed, companyId);
    const record = parseSave(
      {
        schemaVersion: 1,
        id: saveId,
        seed,
        rngState: studio.rngState,
        clock: { day: studio.day, week: studio.week },
        companyId,
        activePacks,
      },
      "createStudioSave",
    );
    scanSecrets(record, "createStudioSave");
    return this.db.transaction("rw", this.db.studioSaves, async () => {
      if (await this.db.studioSaves.get(saveId))
        throw Error(`Studio save ${saveId} already exists`);
      const existing = await this.db.studioSaves.toArray();
      const updatedAt =
        existing.reduce((max, row) => Math.max(max, row.updatedAt ?? 0), 0) + 1;
      const row: StoredStudioSave = {
        ...record,
        revision: 0,
        updatedAt,
        studio,
        actions: [],
      };
      await this.db.studioSaves.add(clone(row));
      return toStudioSnapshot(row);
    });
  }

  async applyAction(
    saveId: string,
    action: StudioAction,
    offers: readonly StudioOffer[],
  ): Promise<StudioSnapshot> {
    return this.db.transaction("rw", this.db.studioSaves, async () => {
      const row = await this.db.studioSaves.get(saveId);
      if (!row) throw Error(`Studio save ${saveId} not found`);
      const current = toStudioSnapshot(row);
      const result = reduceStudio(current.studio, action, offers);
      if (!result.ok) throw Error(result.error.message);
      return this.commitNext(row, result.state, clone(action));
    });
  }

  /**
   * Commit an immutable artifact version and link it to the waiting project in
   * one IndexedDB transaction. Either all three records move or none do.
   */
  async attachArtifact(
    saveId: string,
    artifactInput: ArtifactRecord,
    versionInput: ArtifactVersionRecord,
    action: StudioAction,
    offers: readonly StudioOffer[],
    alternativeInput?: ArtifactVersionRecord,
  ): Promise<StudioSnapshot> {
    const artifact = parseArtifact(artifactInput);
    const version = parseArtifactVersion(versionInput);
    const alternative =
      alternativeInput && parseArtifactVersion(alternativeInput);
    if (alternative) {
      scanSecrets(alternative, "alternative");
      if (
        alternative.artifactId !== artifact.id ||
        alternative.id === version.id ||
        alternative.digest === version.digest ||
        alternative.parentVersionId !== null
      )
        throw Error("Expected a distinct alternative for the same artifact");
    }
    scanSecrets(artifact, "artifact");
    scanSecrets(version, "artifactVersion");
    if (
      action.type !== "attach_artifact" ||
      action.artifactId !== artifact.id ||
      action.versionId !== version.id ||
      action.digest !== version.digest ||
      version.artifactId !== artifact.id
    )
      fail(
        "invalid_value",
        "attachArtifact",
        "action must pin the exact artifact version and digest being committed",
      );
    return this.db.transaction(
      "rw",
      [this.db.studioSaves, this.db.artifacts, this.db.versions],
      async () => {
        const row = await this.db.studioSaves.get(saveId);
        if (!row) throw Error(`Studio save ${saveId} not found`);
        const current = toStudioSnapshot(row);
        const result = reduceStudio(current.studio, action, offers);
        if (!result.ok) throw Error(result.error.message);
        if (await this.db.artifacts.get(artifact.id))
          throw Error(`Artifact ${artifact.id} already exists`);
        if (await this.db.versions.get(version.id))
          throw Error(`Version ${version.id} already exists`);
        await this.db.artifacts.add(clone(artifact));
        await this.db.versions.add(clone(version));
        if (alternative) await this.db.versions.add(clone(alternative));
        await this.db.artifacts.put(
          clone({ ...artifact, latestVersionId: version.id }),
        );
        return this.commitNext(row, result.state, clone(action));
      },
    );
  }

  private async commitNext(
    row: StoredStudioSave,
    nextState: StudioState,
    action: StudioAction,
  ): Promise<StudioSnapshot> {
    studioSnapshot(nextState);
    const nextSave = parseSave(
      {
        schemaVersion: row.schemaVersion,
        id: row.id,
        seed: row.seed,
        rngState: nextState.rngState,
        clock: { day: nextState.day, week: nextState.week },
        companyId: row.companyId,
        activePacks: row.activePacks,
      },
      "save",
    );
    const nextRow: StoredStudioSave = {
      ...nextSave,
      revision: row.revision + 1,
      updatedAt: (row.updatedAt ?? 0) + 1,
      studio: clone(nextState),
      actions: [...clone(row.actions), action],
    };
    await this.db.studioSaves.put(clone(nextRow));
    return toStudioSnapshot(nextRow);
  }

  async getSave(saveId: string): Promise<StudioSnapshot | undefined> {
    return this.db.transaction("rw", this.db.studioSaves, async () => {
      const row = await this.db.studioSaves.get(saveId);
      if (!row) return undefined;
      const migrated = migratedStudioRow(row);
      if (migrated !== row) await this.db.studioSaves.put(clone(migrated));
      return toStudioSnapshot(migrated);
    });
  }

  async listSaves(): Promise<StudioSnapshot[]> {
    return this.db.transaction("rw", this.db.studioSaves, async () => {
      const rows = await this.db.studioSaves.toArray();
      const migratedRows: StoredStudioSave[] = [];
      for (const row of rows) {
        const migrated = migratedStudioRow(row);
        if (migrated !== row) await this.db.studioSaves.put(clone(migrated));
        migratedRows.push(migrated);
      }
      migratedRows.sort(
        (a, b) =>
          (a.updatedAt ?? 0) - (b.updatedAt ?? 0) || a.id.localeCompare(b.id),
      );
      return migratedRows.map(toStudioSnapshot);
    });
  }

  async listArtifactVersions(): Promise<ArtifactVersionRecord[]> {
    return clone(await this.db.versions.orderBy("id").toArray());
  }
}

export { ContractError };
