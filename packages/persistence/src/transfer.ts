import {
  parseArtifact,
  parseArtifactVersion,
  parseSave,
  type ArtifactRecord,
  type ArtifactVersionRecord,
  type SaveRecord,
} from "../../contracts/src/index.ts";
import {
  STUDIO_SCHEMA_VERSION,
  migrateStudioState,
  studioSnapshot,
  type StudioState,
} from "../../core/src/studio.ts";
import {
  BundleError,
  FORMAT_VERSION,
  PROFILE_FORMAT,
  SAVE_FORMAT,
  decodeProfileBundle,
  decodeSaveFile,
  encodeProfileBundle,
  encodeSaveFile,
  referencedForSave,
  type BundleLimits,
  type CompactSave,
  type ProfileBundle,
  type SaveFile,
} from "./codec.ts";
import {
  DEFAULT_PROFILE_ID,
  defaultSaveName,
  type HardlyDatabase,
  type StoredArtifact,
  type StoredArtifactVersion,
  type StoredProfile,
  type StoredStudioSave,
} from "./db.ts";
import { markProfileDirtyInTransaction } from "./profiles.ts";

export type SaveSlotSummary = {
  id: string;
  name: string;
  updatedAt: number;
  revision: number;
  bytes: number;
  active: boolean;
};

export type ImportSaveOptions = BundleLimits & { limits?: BundleLimits };

function clone<T>(value: T): T {
  return structuredClone(value);
}

function normalizedProfileId(row: { profileId?: string }): string {
  return row.profileId ?? DEFAULT_PROFILE_ID;
}

const BUNDLE_NAME_MAX = 80;

function boundedBundleName(name: unknown, fallback: string): string {
  const clean = typeof name === "string" ? name.trim() : "";
  const value = clean || fallback;
  return value.length > BUNDLE_NAME_MAX
    ? value.slice(0, BUNDLE_NAME_MAX).trimEnd() || fallback
    : value;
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
  const version = (withName.studio as { schemaVersion?: unknown })
    .schemaVersion;
  if (version === STUDIO_SCHEMA_VERSION) return withName;
  return { ...withName, studio: migrateStudioState(withName.studio) };
}

function toArtifactRecord(row: StoredArtifact): ArtifactRecord {
  const { profileId: _profileId, ...clean } = row;
  return parseArtifact(clean);
}

function toArtifactVersionRecord(
  row: StoredArtifactVersion,
): ArtifactVersionRecord {
  const { profileId: _profileId, ...clean } = row;
  return parseArtifactVersion(clean);
}

function toStudioSaveRecord(row: StoredStudioSave): SaveRecord {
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
    "studioSave",
  );
}

function compactFromRow(row: StoredStudioSave): CompactSave {
  const normalized = normalizeStudioRow(row);
  const studio = migrateStudioState(normalized.studio);
  studioSnapshot(studio);
  if (
    normalized.seed !== studio.seed ||
    normalized.rngState !== studio.rngState ||
    normalized.clock.day !== studio.day ||
    normalized.clock.week !== studio.week ||
    normalized.companyId !== studio.companyId
  )
    throw Error(
      `Studio save ${normalized.id} metadata does not match its state`,
    );
  const save = toStudioSaveRecord(normalized);
  const slot = {
    name: boundedBundleName(normalized.name, defaultSaveName(normalized.id)),
    updatedAt: normalized.updatedAt ?? 0,
    revision: normalized.revision,
  };
  return { slot, save, studio: clone(studio) };
}

function buildSaveFile(
  saveId: string,
  snapshot: CompactSave,
  artifacts: readonly ArtifactRecord[],
  versions: readonly ArtifactVersionRecord[],
): SaveFile {
  const referenced = referencedForSave(
    saveId,
    snapshot.studio,
    artifacts,
    versions,
  );
  return {
    format: SAVE_FORMAT,
    version: FORMAT_VERSION,
    snapshot,
    artifacts: referenced.artifacts,
    versions: referenced.versions,
  };
}

async function scopedRecords(db: HardlyDatabase, profileId: string) {
  const artifacts = (await db.artifacts.toArray())
    .filter((row) => normalizedProfileId(row) === profileId)
    .map(toArtifactRecord)
    .sort((a, b) => a.id.localeCompare(b.id));
  const versions = (await db.versions.toArray())
    .filter((row) => normalizedProfileId(row) === profileId)
    .map(toArtifactVersionRecord)
    .sort((a, b) => a.id.localeCompare(b.id));
  return { artifacts, versions };
}

function randomBase36(length: number): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += (byte % 36).toString(36);
  return out;
}

function newLocalProfileId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return (
    "prf_" +
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  );
}

function freshId(prefix: string, taken: Set<string>): string {
  let id = prefix + randomBase36(12);
  while (taken.has(id)) id = prefix + randomBase36(12);
  taken.add(id);
  return id;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value))
    return `[${value.map((entry) => stableJson(entry)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(obj[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

function sameArtifactContent(
  existing: StoredArtifact,
  incoming: ArtifactRecord,
): boolean {
  const stored = toArtifactRecord(existing);
  const left = {
    schemaVersion: stored.schemaVersion,
    id: stored.id,
    title: stored.title,
    profile: stored.profile,
    createdAtDay: stored.createdAtDay,
    parentArtifactId: stored.parentArtifactId,
    latestVersionId: stored.latestVersionId,
  };
  const right = {
    schemaVersion: incoming.schemaVersion,
    id: incoming.id,
    title: incoming.title,
    profile: incoming.profile,
    createdAtDay: incoming.createdAtDay,
    parentArtifactId: incoming.parentArtifactId,
    latestVersionId: incoming.latestVersionId,
  };
  return stableJson(left) === stableJson(right);
}

function sameVersionContent(
  existing: StoredArtifactVersion,
  incoming: ArtifactVersionRecord,
): boolean {
  return stableJson(toArtifactVersionRecord(existing)) === stableJson(incoming);
}

function limitsFromOptions(opts?: ImportSaveOptions): BundleLimits | undefined {
  if (!opts) return undefined;
  if (opts.limits) return opts.limits;
  if (
    opts.maxCompressedBytes === undefined &&
    opts.maxDecodedBytes === undefined
  )
    return undefined;
  return {
    ...(opts.maxCompressedBytes !== undefined
      ? { maxCompressedBytes: opts.maxCompressedBytes }
      : {}),
    ...(opts.maxDecodedBytes !== undefined
      ? { maxDecodedBytes: opts.maxDecodedBytes }
      : {}),
  };
}

function requireMapped(
  map: ReadonlyMap<string, string>,
  id: string,
  label: string,
): string {
  const mapped = map.get(id);
  if (mapped === undefined)
    throw new BundleError(
      "invalid_bundle",
      `invalid bundle: missing ${label} reference ${id}`,
    );
  return mapped;
}

function rewriteStudioForProfile(
  studio: StudioState,
  artifactMap: ReadonlyMap<string, string>,
  versionMap: ReadonlyMap<string, string>,
): StudioState {
  const copy = structuredClone(studio);
  copy.projects = copy.projects.map((project) => ({
    ...project,
    artifactId:
      project.artifactId === null
        ? null
        : requireMapped(artifactMap, project.artifactId, "artifact"),
    candidateVersionId:
      project.candidateVersionId === null
        ? null
        : requireMapped(versionMap, project.candidateVersionId, "version"),
    approvedVersionId:
      project.approvedVersionId === null
        ? null
        : requireMapped(versionMap, project.approvedVersionId, "version"),
  }));
  return migrateStudioState(copy);
}

export class DataTransferRepository {
  private readonly db: HardlyDatabase;

  constructor(db: HardlyDatabase) {
    this.db = db;
  }

  async listSaves(profileId: string): Promise<SaveSlotSummary[]> {
    const profile = await this.db.profiles.get(profileId);
    const rows = (await this.db.studioSaves.toArray())
      .filter((row) => normalizedProfileId(row) === profileId)
      .map(normalizeStudioRow)
      .sort(
        (a, b) =>
          (a.updatedAt ?? 0) - (b.updatedAt ?? 0) || a.id.localeCompare(b.id),
      );
    if (rows.length === 0) return [];
    const { artifacts, versions } = await scopedRecords(this.db, profileId);
    return rows.map((row) => {
      const compact = compactFromRow(row);
      const bytes = encodeSaveFile(
        buildSaveFile(row.id, compact, artifacts, versions),
      );
      return {
        id: row.id,
        name: compact.slot.name,
        updatedAt: compact.slot.updatedAt,
        revision: compact.slot.revision,
        bytes: bytes.length,
        active: profile?.activeSaveId === row.id,
      };
    });
  }

  async exportSave(profileId: string, saveId: string): Promise<Uint8Array> {
    const row = await this.db.studioSaves.get(saveId);
    if (!row || normalizedProfileId(row) !== profileId)
      throw Error(`Studio save ${saveId} not found`);
    const compact = compactFromRow(row);
    const { artifacts, versions } = await scopedRecords(this.db, profileId);
    return encodeSaveFile(buildSaveFile(saveId, compact, artifacts, versions));
  }

  async importSave(
    profileId: string,
    bytes: Uint8Array,
    opts?: ImportSaveOptions,
  ): Promise<SaveSlotSummary> {
    const file = decodeSaveFile(bytes, limitsFromOptions(opts));
    return this.db.transaction(
      "rw",
      [
        this.db.profiles,
        this.db.studioSaves,
        this.db.artifacts,
        this.db.versions,
      ],
      async () => {
        const profileRow = await this.db.profiles.get(profileId);
        if (!profileRow) throw Error(`Profile ${profileId} not found`);

        const oldSaveId = file.snapshot.save.id;
        const existingSaves = await this.db.studioSaves.toArray();
        let newSaveId = oldSaveId;
        if (existingSaves.some((row) => row.id === oldSaveId)) {
          const taken = new Set(existingSaves.map((row) => row.id));
          do {
            newSaveId = "save_imported_" + randomBase36(10);
          } while (taken.has(newSaveId));
        }

        const rewrittenArtifacts = file.artifacts.map((artifact) =>
          artifact.ownerSaveId === oldSaveId
            ? { ...artifact, ownerSaveId: newSaveId }
            : artifact,
        );

        const existingArtifactRows = await this.db.artifacts.toArray();
        const existingArtifacts = new Map(
          existingArtifactRows.map((row) => [row.id, row]),
        );
        const targetProfileSaveIds = new Set(
          existingSaves
            .filter((row) => normalizedProfileId(row) === profileId)
            .map((row) => row.id),
        );
        targetProfileSaveIds.add(newSaveId);
        const availableArtifactIds = new Set([
          ...existingArtifactRows
            .filter((row) => normalizedProfileId(row) === profileId)
            .map((row) => row.id),
          ...rewrittenArtifacts.map((artifact) => artifact.id),
        ]);
        for (const artifact of rewrittenArtifacts) {
          if (
            artifact.ownerSaveId !== null &&
            !targetProfileSaveIds.has(artifact.ownerSaveId)
          )
            throw new BundleError(
              "invalid_bundle",
              `invalid import: artifact ${artifact.id} references missing owner save ${artifact.ownerSaveId}`,
            );
          if (
            artifact.parentArtifactId !== null &&
            !availableArtifactIds.has(artifact.parentArtifactId)
          )
            throw new BundleError(
              "invalid_bundle",
              `invalid import: artifact ${artifact.id} references missing parent artifact ${artifact.parentArtifactId}`,
            );
        }
        const artifactsToInsert: StoredArtifact[] = [];
        for (const artifact of rewrittenArtifacts) {
          const existing = existingArtifacts.get(artifact.id);
          if (!existing) {
            artifactsToInsert.push({ ...artifact, profileId });
            continue;
          }
          if (normalizedProfileId(existing) !== profileId)
            throw new BundleError(
              "invalid_bundle",
              `invalid import: artifact ${artifact.id} already exists in a different profile`,
            );
          if (!sameArtifactContent(existing, artifact))
            throw new BundleError(
              "invalid_bundle",
              `invalid import: artifact ${artifact.id} conflicts with existing content`,
            );
        }

        const existingVersionRows = await this.db.versions.toArray();
        const existingVersions = new Map(
          existingVersionRows.map((row) => [row.id, row]),
        );
        const versionsToInsert: StoredArtifactVersion[] = [];
        for (const version of file.versions) {
          const existing = existingVersions.get(version.id);
          if (!existing) {
            versionsToInsert.push({ ...version, profileId });
            continue;
          }
          if (normalizedProfileId(existing) !== profileId)
            throw new BundleError(
              "invalid_bundle",
              `invalid import: version ${version.id} already exists in a different profile`,
            );
          if (!sameVersionContent(existing, version))
            throw new BundleError(
              "invalid_bundle",
              `invalid import: version ${version.id} conflicts with existing content`,
            );
        }

        const save = parseSave(
          { ...file.snapshot.save, id: newSaveId },
          "importSave.save",
        );
        const newRow: StoredStudioSave = {
          ...save,
          id: newSaveId,
          revision: file.snapshot.slot.revision,
          updatedAt: file.snapshot.slot.updatedAt,
          studio: clone(file.snapshot.studio),
          actions: [],
          profileId,
          name: file.snapshot.slot.name,
        };
        for (const artifact of artifactsToInsert)
          await this.db.artifacts.add(clone(artifact));
        for (const version of versionsToInsert)
          await this.db.versions.add(clone(version));
        await this.db.studioSaves.add(clone(newRow));

        const now = Date.now();
        const updatedAt = Math.max(now, (profileRow.updatedAt ?? 0) + 1);
        await this.db.profiles.put(clone({ ...profileRow, updatedAt }));
        await markProfileDirtyInTransaction(this.db, profileId, now);

        const compact = compactFromRow(newRow);
        const scoped = await scopedRecords(this.db, profileId);
        const encoded = encodeSaveFile(
          buildSaveFile(newSaveId, compact, scoped.artifacts, scoped.versions),
        );
        return {
          id: newSaveId,
          name: compact.slot.name,
          updatedAt: compact.slot.updatedAt,
          revision: compact.slot.revision,
          bytes: encoded.length,
          active: profileRow.activeSaveId === newSaveId,
        };
      },
    );
  }

  async exportProfile(profileId: string): Promise<Uint8Array> {
    const profile = await this.db.profiles.get(profileId);
    if (!profile) throw Error(`Profile ${profileId} not found`);
    const rows = (await this.db.studioSaves.toArray())
      .filter((row) => normalizedProfileId(row) === profileId)
      .map(normalizeStudioRow)
      .sort(
        (a, b) =>
          (a.updatedAt ?? 0) - (b.updatedAt ?? 0) || a.id.localeCompare(b.id),
      );
    const saves = rows.map((row) => compactFromRow(row));
    const { artifacts, versions } = await scopedRecords(this.db, profileId);
    const bundle: ProfileBundle = {
      format: PROFILE_FORMAT,
      version: FORMAT_VERSION,
      name: boundedBundleName(profile.name, "Profile"),
      activeSaveId: profile.activeSaveId,
      saves,
      artifacts,
      versions,
    };
    return encodeProfileBundle(bundle);
  }

  async importProfile(
    bytes: Uint8Array,
    opts?: ImportSaveOptions,
  ): Promise<StoredProfile> {
    const bundle = decodeProfileBundle(bytes, limitsFromOptions(opts));
    return this.db.transaction(
      "rw",
      [
        this.db.profiles,
        this.db.studioSaves,
        this.db.artifacts,
        this.db.versions,
      ],
      async () => {
        const existingProfiles = await this.db.profiles.toArray();
        const takenProfileIds = new Set(
          existingProfiles.map((profile) => profile.id),
        );
        let profileId = newLocalProfileId();
        while (takenProfileIds.has(profileId)) profileId = newLocalProfileId();

        const existingSaves = await this.db.studioSaves.toArray();
        const existingArtifacts = await this.db.artifacts.toArray();
        const existingVersions = await this.db.versions.toArray();

        const saveTaken = new Set(existingSaves.map((row) => row.id));
        const artifactTaken = new Set(existingArtifacts.map((row) => row.id));
        const versionTaken = new Set(existingVersions.map((row) => row.id));
        const saveMap = new Map<string, string>();
        for (const compact of bundle.saves) {
          saveTaken.add(compact.save.id);
          saveMap.set(compact.save.id, freshId("save_", saveTaken));
        }
        const artifactMap = new Map<string, string>();
        for (const artifact of bundle.artifacts) {
          artifactTaken.add(artifact.id);
          artifactMap.set(artifact.id, freshId("art_", artifactTaken));
        }
        const versionMap = new Map<string, string>();
        for (const version of bundle.versions) {
          versionTaken.add(version.id);
          versionMap.set(version.id, freshId("ver_", versionTaken));
        }

        const artifactRows: StoredArtifact[] = bundle.artifacts.map(
          (artifact) => {
            const parsed = parseArtifact({
              ...artifact,
              id: requireMapped(artifactMap, artifact.id, "artifact"),
              parentArtifactId:
                artifact.parentArtifactId === null
                  ? null
                  : requireMapped(
                      artifactMap,
                      artifact.parentArtifactId,
                      "artifact",
                    ),
              latestVersionId:
                artifact.latestVersionId === null
                  ? null
                  : requireMapped(
                      versionMap,
                      artifact.latestVersionId,
                      "version",
                    ),
              ownerSaveId:
                artifact.ownerSaveId === null
                  ? null
                  : requireMapped(saveMap, artifact.ownerSaveId, "save"),
            });
            return { ...parsed, profileId };
          },
        );
        const versionRows: StoredArtifactVersion[] = bundle.versions.map(
          (version) => {
            const parsed = parseArtifactVersion({
              ...version,
              id: requireMapped(versionMap, version.id, "version"),
              artifactId: requireMapped(
                artifactMap,
                version.artifactId,
                "artifact",
              ),
              parentVersionId:
                version.parentVersionId === null
                  ? null
                  : requireMapped(
                      versionMap,
                      version.parentVersionId,
                      "version",
                    ),
            });
            return { ...parsed, profileId };
          },
        );
        const saveRows: StoredStudioSave[] = bundle.saves.map((compact) => {
          const saveId = requireMapped(saveMap, compact.save.id, "save");
          const save = parseSave(
            { ...compact.save, id: saveId },
            "importProfile.save",
          );
          const studio = rewriteStudioForProfile(
            compact.studio,
            artifactMap,
            versionMap,
          );
          studioSnapshot(studio);
          if (
            save.seed !== studio.seed ||
            save.rngState !== studio.rngState ||
            save.clock.day !== studio.day ||
            save.clock.week !== studio.week ||
            save.companyId !== studio.companyId
          )
            throw new BundleError(
              "invalid_bundle",
              `invalid bundle: save metadata does not match studio state for ${saveId}`,
            );
          return {
            ...save,
            id: saveId,
            revision: compact.slot.revision,
            updatedAt: compact.slot.updatedAt,
            studio,
            actions: [],
            profileId,
            name: compact.slot.name,
          };
        });

        const activeSaveId =
          bundle.activeSaveId === null
            ? null
            : requireMapped(saveMap, bundle.activeSaveId, "save");
        const latestCreatedAt = existingProfiles.reduce(
          (max, profile) => Math.max(max, profile.createdAt ?? 0),
          0,
        );
        const createdAt = Math.max(Date.now(), latestCreatedAt + 1);
        const profile: StoredProfile = {
          id: profileId,
          name: bundle.name,
          kind: "local",
          cloudId: null,
          activeSaveId,
          baseRevision: 0,
          dirty: false,
          lastSyncedAt: null,
          conflictNotice: null,
          createdAt,
          updatedAt: createdAt,
        };

        await this.db.profiles.add(clone(profile));
        for (const row of saveRows) await this.db.studioSaves.add(clone(row));
        for (const row of artifactRows) await this.db.artifacts.add(clone(row));
        for (const row of versionRows) await this.db.versions.add(clone(row));
        return clone(profile);
      },
    );
  }
}
