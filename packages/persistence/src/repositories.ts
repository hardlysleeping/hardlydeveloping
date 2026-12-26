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
  scanSecrets,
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
import {
  DEFAULT_PROFILE_ID,
  defaultSaveName,
  type HardlyDatabase,
  type StoredArtifact,
  type StoredArtifactVersion,
  type StoredSave,
  type StoredStudioSave,
} from "./db.ts";
import { markProfileDirtyInTransaction } from "./profiles.ts";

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

function normalizedProfileId(row: { profileId?: string }): string {
  return row.profileId ?? DEFAULT_PROFILE_ID;
}

function toArtifactRecord(row: StoredArtifact): ArtifactRecord {
  const { profileId: _profileId, ...clean } = row;
  return clone(clean) as ArtifactRecord;
}

function toArtifactVersionRecord(
  row: StoredArtifactVersion,
): ArtifactVersionRecord {
  const { profileId: _profileId, ...clean } = row;
  return clone(clean) as ArtifactVersionRecord;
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
  private readonly profileId: string;

  constructor(db: HardlyDatabase, profileId = DEFAULT_PROFILE_ID) {
    this.db = db;
    this.profileId = profileId;
  }

  async addArtifact(artifact: ArtifactRecord): Promise<ArtifactRecord> {
    const parsed = parseArtifact(artifact);
    scanSecrets(parsed, "artifact");
    await this.db.transaction(
      "rw",
      [this.db.artifacts, this.db.profiles],
      async () => {
        if (await this.db.artifacts.get(parsed.id))
          throw Error(`Artifact ${parsed.id} already exists`);
        const stored: StoredArtifact = {
          ...clone(parsed),
          profileId: this.profileId,
        };
        await this.db.artifacts.add(clone(stored));
        await markProfileDirtyInTransaction(this.db, this.profileId);
      },
    );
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
      [this.db.artifacts, this.db.versions, this.db.profiles],
      async () => {
        const artifact = await this.db.artifacts.get(parsed.artifactId);
        if (!artifact || normalizedProfileId(artifact) !== this.profileId)
          throw Error(`Artifact ${parsed.artifactId} not found`);
        if (await this.db.versions.get(parsed.id))
          throw Error(`Version ${parsed.id} already exists`);
        const storedVersion: StoredArtifactVersion = {
          ...clone(parsed),
          profileId: this.profileId,
        };
        await this.db.versions.add(clone(storedVersion));
        await this.db.artifacts.put(
          clone({
            ...artifact,
            profileId: normalizedProfileId(artifact),
            latestVersionId: parsed.id,
          }),
        );
        await markProfileDirtyInTransaction(this.db, this.profileId);
      },
    );
    return clone(parsed);
  }

  async getArtifact(id: string): Promise<ArtifactRecord | undefined> {
    const row = await this.db.artifacts.get(id);
    if (!row || normalizedProfileId(row) !== this.profileId) return undefined;
    return toArtifactRecord(row);
  }

  async listArtifacts(): Promise<ArtifactRecord[]> {
    const rows = await this.db.artifacts.orderBy("id").toArray();
    return rows
      .filter((row) => normalizedProfileId(row) === this.profileId)
      .map(toArtifactRecord);
  }

  async getVersion(id: string): Promise<ArtifactVersionRecord | undefined> {
    const row = await this.db.versions.get(id);
    if (!row || normalizedProfileId(row) !== this.profileId) return undefined;
    return toArtifactVersionRecord(row);
  }

  async listVersions(): Promise<ArtifactVersionRecord[]> {
    const rows = await this.db.versions.orderBy("id").toArray();
    return rows
      .filter((row) => normalizedProfileId(row) === this.profileId)
      .map(toArtifactVersionRecord);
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

function normalizeStudioRow(row: StoredStudioSave): StoredStudioSave {
  const withProfile: StoredStudioSave =
    row.profileId === undefined
      ? { ...row, profileId: DEFAULT_PROFILE_ID }
      : row;
  const withName: StoredStudioSave =
    withProfile.name === undefined
      ? { ...withProfile, name: defaultSaveName(withProfile.id) }
      : withProfile;
  return migratedStudioRow(withName);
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
  private readonly profileId: string;

  constructor(db: HardlyDatabase, profileId = DEFAULT_PROFILE_ID) {
    this.db = db;
    this.profileId = profileId;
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
    return this.db.transaction(
      "rw",
      [this.db.studioSaves, this.db.profiles],
      async () => {
        if (await this.db.studioSaves.get(saveId))
          throw Error(`Studio save ${saveId} already exists`);
        const existing = await this.db.studioSaves.toArray();
        const updatedAt =
          existing.reduce((max, row) => Math.max(max, row.updatedAt ?? 0), 0) +
          1;
        const row: StoredStudioSave = {
          ...record,
          revision: 0,
          updatedAt,
          studio,
          actions: [],
          profileId: this.profileId,
          name: defaultSaveName(saveId),
        };
        await this.db.studioSaves.add(clone(row));
        await markProfileDirtyInTransaction(this.db, this.profileId);
        return toStudioSnapshot(row);
      },
    );
  }

  async applyAction(
    saveId: string,
    action: StudioAction,
    offers: readonly StudioOffer[],
  ): Promise<StudioSnapshot> {
    return this.db.transaction(
      "rw",
      [this.db.studioSaves, this.db.profiles],
      async () => {
        const row = await this.db.studioSaves.get(saveId);
        if (!row || normalizedProfileId(row) !== this.profileId)
          throw Error(`Studio save ${saveId} not found`);
        const normalized = normalizeStudioRow(row);
        const current = toStudioSnapshot(normalized);
        const result = reduceStudio(current.studio, action, offers);
        if (!result.ok) throw Error(result.error.message);
        const snapshot = await this.commitNext(
          normalized,
          result.state,
          clone(action),
        );
        await markProfileDirtyInTransaction(this.db, this.profileId);
        return snapshot;
      },
    );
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
      [
        this.db.studioSaves,
        this.db.artifacts,
        this.db.versions,
        this.db.profiles,
      ],
      async () => {
        const row = await this.db.studioSaves.get(saveId);
        if (!row || normalizedProfileId(row) !== this.profileId)
          throw Error(`Studio save ${saveId} not found`);
        const normalized = normalizeStudioRow(row);
        const current = toStudioSnapshot(normalized);
        const result = reduceStudio(current.studio, action, offers);
        if (!result.ok) throw Error(result.error.message);
        if (await this.db.artifacts.get(artifact.id))
          throw Error(`Artifact ${artifact.id} already exists`);
        if (await this.db.versions.get(version.id))
          throw Error(`Version ${version.id} already exists`);
        const storedArtifact: StoredArtifact = {
          ...artifact,
          profileId: this.profileId,
        };
        const storedVersion: StoredArtifactVersion = {
          ...version,
          profileId: this.profileId,
        };
        await this.db.artifacts.add(clone(storedArtifact));
        await this.db.versions.add(clone(storedVersion));
        if (alternative)
          await this.db.versions.add(
            clone({
              ...alternative,
              profileId: this.profileId,
            } as StoredArtifactVersion),
          );
        await this.db.artifacts.put(
          clone({ ...storedArtifact, latestVersionId: version.id }),
        );
        const snapshot = await this.commitNext(
          normalized,
          result.state,
          clone(action),
        );
        await markProfileDirtyInTransaction(this.db, this.profileId);
        return snapshot;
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
      profileId: row.profileId ?? DEFAULT_PROFILE_ID,
      name: row.name ?? defaultSaveName(row.id),
    };
    await this.db.studioSaves.put(clone(nextRow));
    return toStudioSnapshot(nextRow);
  }

  async getSave(saveId: string): Promise<StudioSnapshot | undefined> {
    return this.db.transaction("rw", this.db.studioSaves, async () => {
      const row = await this.db.studioSaves.get(saveId);
      if (!row || normalizedProfileId(row) !== this.profileId) return undefined;
      const normalized = normalizeStudioRow(row);
      if (normalized !== row) await this.db.studioSaves.put(clone(normalized));
      return toStudioSnapshot(normalized);
    });
  }

  async listSaves(): Promise<StudioSnapshot[]> {
    return this.db.transaction("rw", this.db.studioSaves, async () => {
      const rows = await this.db.studioSaves.toArray();
      const matched: StoredStudioSave[] = [];
      for (const row of rows) {
        if (normalizedProfileId(row) !== this.profileId) continue;
        const normalized = normalizeStudioRow(row);
        if (normalized !== row)
          await this.db.studioSaves.put(clone(normalized));
        matched.push(normalized);
      }
      matched.sort(
        (a, b) =>
          (a.updatedAt ?? 0) - (b.updatedAt ?? 0) || a.id.localeCompare(b.id),
      );
      return matched.map(toStudioSnapshot);
    });
  }

  async listArtifactVersions(): Promise<ArtifactVersionRecord[]> {
    const rows = await this.db.versions.orderBy("id").toArray();
    return rows
      .filter((row) => normalizedProfileId(row) === this.profileId)
      .map(toArtifactVersionRecord);
  }
}

export { ContractError };
