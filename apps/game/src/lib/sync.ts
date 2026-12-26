import type { Table } from "dexie";
import {
  DEFAULT_PROFILE_ID,
  DataTransferRepository,
  ProfileRepository,
  decodeProfileBundle,
  encodeProfileBundle,
  type HardlyDatabase,
  type StoredArtifact,
  type StoredArtifactVersion,
  type StoredProfile,
  type StoredStudioSave,
} from "../../../../packages/persistence/src/index.ts";
import {
  parseArtifact,
  parseArtifactVersion,
  parseSave,
} from "../../../../packages/contracts/src/index.ts";
import {
  migrateStudioState,
  studioSnapshot,
  type StudioState,
} from "../../../../packages/core/src/studio.ts";
import {
  readActiveProfileId as readStoredActiveProfileId,
  writeActiveProfileId,
} from "./profiles.ts";

export const SYNC_DEBOUNCE_MS = 1500;
export const SYNC_PERIOD_MS = 60000;

export type AuthUser = { id: string; email: string };

export type CloudProfileSummary = {
  id: string;
  name: string;
  revision: number;
  updatedAt: number;
  byteSize: number;
};

export type PulledBundle = { revision: number; bytes: Uint8Array };

export class SyncError extends Error {
  readonly code: string;
  readonly status: number;
  readonly revision: number | null;

  constructor(
    code: string,
    status: number,
    revision: number | null = null,
    message?: string,
  ) {
    super(message ?? defaultErrorMessage(code));
    this.name = "SyncError";
    this.code = code;
    this.status = status;
    this.revision = revision;
  }
}

function defaultErrorMessage(code: string): string {
  switch (code) {
    case "offline":
      return "Could not reach the account service.";
    case "unauthorized":
      return "Not signed in.";
    case "not_found":
      return "Profile not found.";
    case "revision_conflict":
      return "Profile revision does not match the base revision.";
    case "invalid_credentials":
      return "Invalid email or password.";
    default:
      return code;
  }
}

export interface SyncTransport {
  me(): Promise<AuthUser | null>;
  signup(email: string, password: string): Promise<AuthUser>;
  login(email: string, password: string): Promise<AuthUser>;
  logout(): Promise<void>;
  deleteAccount(password: string): Promise<void>;
  listProfiles(): Promise<CloudProfileSummary[]>;
  createProfile(name: string): Promise<CloudProfileSummary>;
  renameProfile(id: string, name: string): Promise<CloudProfileSummary>;
  deleteProfile(id: string): Promise<void>;
  pullProfile(id: string): Promise<PulledBundle>;
  pushProfile(
    id: string,
    baseRevision: number,
    bytes: Uint8Array,
  ): Promise<CloudProfileSummary>;
}

export type SyncStatus =
  "saved_locally" | "syncing" | "synced" | "offline" | "conflict";

export type SyncOutcome = {
  status: "saved_locally" | "syncing" | "synced" | "offline" | "conflict";
  profile: StoredProfile;
  conflictProfileId: string | null;
  conflictName: string | null;
  message: string;
  /** True when cached local rows were replaced by a newer remote bundle. */
  remoteChanged?: boolean;
};

type RequestOptions = {
  method: string;
  headers?: Record<string, string>;
  body?: BodyInit;
};

export function createHttpTransport(fetchImpl?: typeof fetch): SyncTransport {
  const doFetch: typeof fetch =
    fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  async function send(
    path: string,
    options: RequestOptions,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await doFetch(path, {
        method: options.method,
        credentials: "include",
        ...(options.headers ? { headers: options.headers } : {}),
        ...(options.body !== undefined ? { body: options.body } : {}),
      });
    } catch (error) {
      if (error instanceof SyncError) throw error;
      throw new SyncError("offline", 0, null);
    }
    if (response.ok) return response;
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const envelope =
      payload !== null && typeof payload === "object"
        ? (payload as {
            error?: { code?: unknown; message?: unknown };
            revision?: unknown;
          })
        : null;
    const code =
      typeof envelope?.error?.code === "string"
        ? envelope.error.code
        : `http_${response.status}`;
    const message =
      typeof envelope?.error?.message === "string"
        ? envelope.error.message
        : defaultErrorMessage(code);
    const revision =
      response.status === 409 && typeof envelope?.revision === "number"
        ? envelope.revision
        : null;
    throw new SyncError(code, response.status, revision, message);
  }

  async function sendJson(
    path: string,
    method: string,
    payload?: unknown,
  ): Promise<Response> {
    return send(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
    });
  }

  async function readJson<T>(response: Response): Promise<T> {
    try {
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof SyncError) throw error;
      throw new SyncError("offline", 0, null);
    }
  }

  async function readBytes(response: Response): Promise<Uint8Array> {
    try {
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (error instanceof SyncError) throw error;
      throw new SyncError("offline", 0, null);
    }
  }

  async function readSummary(response: Response): Promise<CloudProfileSummary> {
    return readJson<CloudProfileSummary>(response);
  }

  return {
    async me(): Promise<AuthUser | null> {
      try {
        const response = await send("/api/auth/me", { method: "GET" });
        return await readJson<AuthUser>(response);
      } catch (error) {
        if (error instanceof SyncError && error.status === 401) return null;
        throw error;
      }
    },
    async signup(email: string, password: string): Promise<AuthUser> {
      const response = await sendJson("/api/auth/signup", "POST", {
        email,
        password,
      });
      return readJson<AuthUser>(response);
    },
    async login(email: string, password: string): Promise<AuthUser> {
      const response = await sendJson("/api/auth/login", "POST", {
        email,
        password,
      });
      return readJson<AuthUser>(response);
    },
    async logout(): Promise<void> {
      await sendJson("/api/auth/logout", "POST");
    },
    async deleteAccount(password: string): Promise<void> {
      await sendJson("/api/account", "DELETE", { password });
    },
    async listProfiles(): Promise<CloudProfileSummary[]> {
      const response = await send("/api/profiles", { method: "GET" });
      const body = await readJson<{ profiles?: CloudProfileSummary[] }>(
        response,
      );
      return Array.isArray(body.profiles) ? body.profiles : [];
    },
    async createProfile(name: string): Promise<CloudProfileSummary> {
      const response = await sendJson("/api/profiles", "POST", { name });
      return readSummary(response);
    },
    async renameProfile(
      id: string,
      name: string,
    ): Promise<CloudProfileSummary> {
      const response = await sendJson(
        `/api/profiles/${encodeURIComponent(id)}`,
        "PATCH",
        { name },
      );
      return readSummary(response);
    },
    async deleteProfile(id: string): Promise<void> {
      await sendJson(`/api/profiles/${encodeURIComponent(id)}`, "DELETE");
    },
    async pullProfile(id: string): Promise<PulledBundle> {
      const response = await send(
        `/api/profiles/${encodeURIComponent(id)}/sync`,
        { method: "GET" },
      );
      const header = response.headers.get("X-Hardly-Revision");
      const parsed = header === null ? Number.NaN : Number.parseInt(header, 10);
      const bytes = await readBytes(response);
      return {
        revision: Number.isFinite(parsed) ? parsed : 0,
        bytes,
      };
    },
    async pushProfile(
      id: string,
      baseRevision: number,
      bytes: Uint8Array,
    ): Promise<CloudProfileSummary> {
      const response = await send(
        `/api/profiles/${encodeURIComponent(id)}/sync`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/gzip",
            "X-Hardly-Base-Revision": String(baseRevision),
          },
          body: bytes as unknown as BodyInit,
        },
      );
      return readSummary(response);
    },
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function normalizedProfileId(row: { profileId?: string }): string {
  return row.profileId ?? DEFAULT_PROFILE_ID;
}

function randomBase36(length: number): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += (byte % 36).toString(36);
  return out;
}

function clampProfileName(name: string): string {
  const clean = name.trim();
  if (clean.length <= 80) return clean || "Profile";
  return clean.slice(0, 80).trimEnd() || "Profile";
}

function freshId(prefix: string, taken: Set<string>): string {
  let id = prefix + randomBase36(12);
  while (taken.has(id)) id = prefix + randomBase36(12);
  taken.add(id);
  return id;
}

function requireMapped(
  map: ReadonlyMap<string, string>,
  id: string,
  label: string,
): string {
  const mapped = map.get(id);
  if (mapped === undefined)
    throw Error(`Sync bundle is missing ${label} reference ${id}`);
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

export function buildConflictName(name: string, at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate(),
  )} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  const suffix = ` (conflict ${stamp})`;
  const maxBase = Math.max(1, 80 - suffix.length);
  const base = name.trim().slice(0, maxBase).trimEnd() || "Profile";
  return `${base}${suffix}`;
}

async function removeScopedRows(
  db: HardlyDatabase,
  profileIds: ReadonlySet<string>,
): Promise<void> {
  if (profileIds.size === 0) return;
  const saveTable = db.studioSaves as unknown as Table<
    StoredStudioSave,
    string
  >;
  const saveIds = (await saveTable.toArray())
    .filter((row) => profileIds.has(normalizedProfileId(row)))
    .map((row) => row.id);
  if (saveIds.length) await saveTable.bulkDelete(saveIds);

  const artifactTable = db.artifacts as unknown as Table<
    StoredArtifact,
    string
  >;
  const artifactIds = (await artifactTable.toArray())
    .filter((row) => profileIds.has(normalizedProfileId(row)))
    .map((row) => row.id);
  if (artifactIds.length) await artifactTable.bulkDelete(artifactIds);

  const versionTable = db.versions as unknown as Table<
    StoredArtifactVersion,
    string
  >;
  const versionIds = (await versionTable.toArray())
    .filter((row) => profileIds.has(normalizedProfileId(row)))
    .map((row) => row.id);
  if (versionIds.length) await versionTable.bulkDelete(versionIds);
}

function sortProfiles(profiles: readonly StoredProfile[]): StoredProfile[] {
  return [...profiles].sort(
    (a, b) =>
      (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id),
  );
}

/**
 * Replace a profile's cached saves, artifacts and versions with a validated
 * profile bundle in one transaction. IDs that collide with another profile are
 * remapped so two profiles never share a save row.
 */
class ProfileChangedDuringSyncError extends Error {
  constructor(profileId: string) {
    super(`Profile ${profileId} changed during sync`);
    this.name = "ProfileChangedDuringSyncError";
  }
}

type ProfileGuard = { updatedAt: number; dirty: boolean };

async function preserveLocalDirtyInDb(
  db: HardlyDatabase,
  profileId: string,
): Promise<StoredProfile | null> {
  return db.transaction("rw", db.profiles, async () => {
    const row = await db.profiles.get(profileId);
    if (!row) return null;
    if (row.dirty) return clone(row);
    const next: StoredProfile = { ...row, dirty: true };
    await db.profiles.put(clone(next));
    return clone(next);
  });
}

async function commitPulledProfileMetadataInDb(
  db: HardlyDatabase,
  profileId: string,
  cloudId: string,
  revision: number,
  conflictNotice: string | null | undefined,
  replaced: StoredProfile,
  now: number,
): Promise<{ profile: StoredProfile; keptDirty: boolean }> {
  return db.transaction("rw", db.profiles, async () => {
    const row = await db.profiles.get(profileId);
    if (!row) throw Error(`Profile ${profileId} not found`);
    if (row.dirty || row.updatedAt !== replaced.updatedAt) {
      const next: StoredProfile = row.dirty
        ? row.baseRevision === revision
          ? row
          : { ...row, baseRevision: revision }
        : { ...row, dirty: true, baseRevision: revision };
      if (next !== row) await db.profiles.put(clone(next));
      return { profile: clone(next), keptDirty: true };
    }
    const next: StoredProfile = {
      ...row,
      kind: "cloud",
      cloudId,
      baseRevision: revision,
      dirty: false,
      lastSyncedAt: now,
      conflictNotice: conflictNotice ?? null,
      updatedAt: Math.max(Date.now(), (row.updatedAt ?? 0) + 1),
    };
    await db.profiles.put(clone(next));
    return { profile: clone(next), keptDirty: false };
  });
}

async function updateCleanProfileFromSummary(
  db: HardlyDatabase,
  profileId: string,
  expected: ProfileGuard,
  summary: CloudProfileSummary,
  lastSyncedAt: number | null,
  conflictNotice: string | null,
): Promise<StoredProfile | null> {
  return db.transaction("rw", db.profiles, async () => {
    const row = await db.profiles.get(profileId);
    if (!row) return null;
    if (row.dirty || row.updatedAt !== expected.updatedAt) {
      if (row.dirty) return clone(row);
      const dirty: StoredProfile = { ...row, dirty: true };
      await db.profiles.put(clone(dirty));
      return clone(dirty);
    }
    const next: StoredProfile = {
      ...row,
      name: summary.name.trim().length ? summary.name.trim() : row.name,
      kind: "cloud",
      cloudId: summary.id,
      baseRevision: summary.revision,
      dirty: false,
      lastSyncedAt,
      conflictNotice: conflictNotice ?? null,
      updatedAt: Math.max(Date.now(), (row.updatedAt ?? 0) + 1),
    };
    await db.profiles.put(clone(next));
    return clone(next);
  });
}

async function deleteLocalProfileRow(
  db: HardlyDatabase,
  profileId: string,
): Promise<void> {
  await db.transaction(
    "rw",
    [db.profiles, db.studioSaves, db.artifacts, db.versions],
    async () => {
      await removeScopedRows(db, new Set([profileId]));
      await db.profiles.delete(profileId);
    },
  );
}

export async function replaceProfileFromBundle(
  db: HardlyDatabase,
  profileId: string,
  summary: CloudProfileSummary,
  bytes: Uint8Array,
  guard?: ProfileGuard,
): Promise<StoredProfile> {
  const bundle = decodeProfileBundle(bytes);
  return db.transaction(
    "rw",
    [db.profiles, db.studioSaves, db.artifacts, db.versions],
    async () => {
      const target = await db.profiles.get(profileId);
      if (!target) throw Error(`Profile ${profileId} not found`);
      if (
        guard &&
        (target.updatedAt !== guard.updatedAt || target.dirty !== guard.dirty)
      )
        throw new ProfileChangedDuringSyncError(profileId);
      const existingSaves = await db.studioSaves.toArray();
      const existingArtifacts = await db.artifacts.toArray();
      const existingVersions = await db.versions.toArray();

      const ownSaveIds = existingSaves
        .filter((row) => normalizedProfileId(row) === profileId)
        .map((row) => row.id);
      const ownArtifactIds = existingArtifacts
        .filter((row) => normalizedProfileId(row) === profileId)
        .map((row) => row.id);
      const ownVersionIds = existingVersions
        .filter((row) => normalizedProfileId(row) === profileId)
        .map((row) => row.id);

      const saveTaken = new Set(
        existingSaves
          .filter((row) => normalizedProfileId(row) !== profileId)
          .map((row) => row.id),
      );
      const artifactTaken = new Set(
        existingArtifacts
          .filter((row) => normalizedProfileId(row) !== profileId)
          .map((row) => row.id),
      );
      const versionTaken = new Set(
        existingVersions
          .filter((row) => normalizedProfileId(row) !== profileId)
          .map((row) => row.id),
      );

      const saveMap = new Map<string, string>();
      for (const compact of bundle.saves) {
        const originalId = compact.save.id;
        const mappedId = saveTaken.has(originalId)
          ? freshId("save_", saveTaken)
          : originalId;
        saveTaken.add(mappedId);
        saveMap.set(originalId, mappedId);
      }
      const artifactMap = new Map<string, string>();
      for (const artifact of bundle.artifacts) {
        const originalId = artifact.id;
        const mappedId = artifactTaken.has(originalId)
          ? freshId("art_", artifactTaken)
          : originalId;
        artifactTaken.add(mappedId);
        artifactMap.set(originalId, mappedId);
      }
      const versionMap = new Map<string, string>();
      for (const version of bundle.versions) {
        const originalId = version.id;
        const mappedId = versionTaken.has(originalId)
          ? freshId("ver_", versionTaken)
          : originalId;
        versionTaken.add(mappedId);
        versionMap.set(originalId, mappedId);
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
                : requireMapped(versionMap, version.parentVersionId, "version"),
          });
          return { ...parsed, profileId };
        },
      );
      const saveRows: StoredStudioSave[] = bundle.saves.map((compact) => {
        const saveId = requireMapped(saveMap, compact.save.id, "save");
        const save = parseSave(
          { ...compact.save, id: saveId },
          "sync.replaceProfile.save",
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
          throw Error(
            `Sync bundle save metadata does not match studio state for ${saveId}`,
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

      if (ownSaveIds.length) await db.studioSaves.bulkDelete(ownSaveIds);
      if (ownArtifactIds.length) await db.artifacts.bulkDelete(ownArtifactIds);
      if (ownVersionIds.length) await db.versions.bulkDelete(ownVersionIds);
      for (const row of saveRows) await db.studioSaves.add(clone(row));
      for (const row of artifactRows) await db.artifacts.add(clone(row));
      for (const row of versionRows) await db.versions.add(clone(row));

      const next: StoredProfile = {
        ...target,
        name: summary.name.trim().length ? summary.name.trim() : target.name,
        activeSaveId,
        baseRevision: summary.revision,
        dirty: false,
        updatedAt: Math.max(Date.now(), (target.updatedAt ?? 0) + 1),
      };
      await db.profiles.put(clone(next));
      return clone(next);
    },
  );
}

export async function promoteProfileToCloud(
  db: HardlyDatabase,
  transport: SyncTransport,
  profileId: string,
): Promise<StoredProfile> {
  const repo = new ProfileRepository(db);
  const profile = await repo.get(profileId);
  if (!profile) throw Error(`Profile ${profileId} not found`);
  if (profile.kind === "cloud" && profile.cloudId) return profile;
  const bytes = await new DataTransferRepository(db).exportProfile(profileId);
  const created = await transport.createProfile(clampProfileName(profile.name));
  let pushed: CloudProfileSummary;
  try {
    pushed = await transport.pushProfile(created.id, 0, bytes);
  } catch (error) {
    try {
      await transport.deleteProfile(created.id);
    } catch {
      /* Best effort cleanup of the empty remote profile. */
    }
    throw error;
  }
  return repo.setCloud(profileId, {
    kind: "cloud",
    cloudId: pushed.id,
    baseRevision: pushed.revision,
    dirty: false,
    lastSyncedAt: Date.now(),
    conflictNotice: null,
  });
}

export async function createFreshCloudProfile(
  db: HardlyDatabase,
  transport: SyncTransport,
  name: string,
): Promise<StoredProfile> {
  const summary = await transport.createProfile(clampProfileName(name));
  const repo = new ProfileRepository(db);
  const created = await repo.create(summary.name, {
    kind: "cloud",
    cloudId: summary.id,
  });
  return repo.setCloud(created.id, {
    kind: "cloud",
    cloudId: summary.id,
    baseRevision: summary.revision,
    dirty: false,
    lastSyncedAt: null,
    conflictNotice: null,
  });
}

export async function dirtyCloudProfiles(
  db: HardlyDatabase,
): Promise<StoredProfile[]> {
  const profiles = await new ProfileRepository(db).list();
  return profiles.filter(
    (profile) => profile.kind === "cloud" && profile.dirty === true,
  );
}

export async function clearCloudCache(
  db: HardlyDatabase,
  keepProfileId?: string,
): Promise<void> {
  await db.transaction(
    "rw",
    [db.profiles, db.studioSaves, db.artifacts, db.versions],
    async () => {
      const profiles = await db.profiles.toArray();
      const cloudIds = new Set(
        profiles
          .filter((profile) => profile.kind === "cloud")
          .map((profile) => profile.id),
      );
      if (cloudIds.size) {
        await removeScopedRows(db, cloudIds);
        await db.profiles.bulkDelete([...cloudIds]);
      }
      const remaining = sortProfiles(
        profiles.filter((profile) => !cloudIds.has(profile.id)),
      );
      const preferred =
        keepProfileId !== undefined
          ? remaining.find((profile) => profile.id === keepProfileId)
          : undefined;
      const next =
        preferred ??
        remaining.find((profile) => profile.kind === "local") ??
        remaining[0] ??
        null;
      writeActiveProfileId(next ? next.id : null);
    },
  );
}

export async function reconcileOnLogin(
  db: HardlyDatabase,
  transport: SyncTransport,
): Promise<void> {
  const repo = new ProfileRepository(db);
  const remotes = await transport.listProfiles();
  const localProfiles = await repo.list();
  const existingByCloudId = new Map<string, StoredProfile>();
  for (const profile of localProfiles) {
    if (profile.kind === "cloud" && profile.cloudId)
      existingByCloudId.set(profile.cloudId, profile);
  }
  const remoteIds = new Set(remotes.map((summary) => summary.id));
  for (const summary of remotes) {
    try {
      const local = existingByCloudId.get(summary.id);
      if (local) {
        if (local.dirty) continue;
        if (summary.revision > local.baseRevision) {
          const pulled = await transport.pullProfile(summary.id);
          const beforeReplace = await repo.get(local.id);
          if (
            !beforeReplace ||
            beforeReplace.dirty ||
            beforeReplace.updatedAt !== local.updatedAt
          ) {
            await preserveLocalDirtyInDb(db, local.id);
            continue;
          }
          let replaced: StoredProfile;
          try {
            replaced = await replaceProfileFromBundle(
              db,
              local.id,
              { ...summary, revision: pulled.revision },
              pulled.bytes,
              { updatedAt: local.updatedAt, dirty: local.dirty },
            );
          } catch (error) {
            if (error instanceof ProfileChangedDuringSyncError) {
              await preserveLocalDirtyInDb(db, local.id);
              continue;
            }
            throw error;
          }
          await commitPulledProfileMetadataInDb(
            db,
            local.id,
            summary.id,
            pulled.revision,
            local.conflictNotice,
            replaced,
            Date.now(),
          );
        } else {
          await updateCleanProfileFromSummary(
            db,
            local.id,
            { updatedAt: local.updatedAt, dirty: local.dirty },
            summary,
            local.lastSyncedAt,
            local.conflictNotice,
          );
        }
        continue;
      }
      let pulled: PulledBundle | null = null;
      if (summary.revision > 0) {
        pulled = await transport.pullProfile(summary.id);
        decodeProfileBundle(pulled.bytes);
      }
      const created = await repo.create(summary.name, {
        kind: "cloud",
        cloudId: summary.id,
      });
      try {
        if (pulled) {
          const replaced = await replaceProfileFromBundle(
            db,
            created.id,
            { ...summary, revision: pulled.revision },
            pulled.bytes,
          );
          await commitPulledProfileMetadataInDb(
            db,
            created.id,
            summary.id,
            pulled.revision,
            null,
            replaced,
            Date.now(),
          );
        } else {
          await repo.setCloud(created.id, {
            kind: "cloud",
            cloudId: summary.id,
            baseRevision: summary.revision,
            dirty: false,
            lastSyncedAt: null,
            conflictNotice: null,
          });
        }
      } catch (error) {
        await deleteLocalProfileRow(db, created.id);
        throw error;
      }
    } catch {
      /* Isolate this remote profile; keep reconciling the rest. */
    }
  }

  const staleCandidates = localProfiles
    .filter(
      (profile) =>
        profile.kind === "cloud" &&
        !profile.dirty &&
        profile.cloudId !== null &&
        !remoteIds.has(profile.cloudId),
    )
    .map((profile) => profile.id);
  if (staleCandidates.length === 0) return;
  await db.transaction(
    "rw",
    [db.profiles, db.studioSaves, db.artifacts, db.versions],
    async () => {
      const current = await db.profiles.bulkGet(staleCandidates);
      const staleIds = new Set(
        current
          .filter(
            (row): row is StoredProfile =>
              row !== undefined &&
              row.kind === "cloud" &&
              !row.dirty &&
              row.cloudId !== null &&
              !remoteIds.has(row.cloudId),
          )
          .map((row) => row.id),
      );
      if (staleIds.size === 0) return;
      await removeScopedRows(db, staleIds);
      await db.profiles.bulkDelete([...staleIds]);
      const active = readStoredActiveProfileId();
      if (active === null || staleIds.has(active)) {
        const remaining = sortProfiles(await db.profiles.toArray());
        const next =
          remaining.find((profile) => profile.kind === "local") ??
          remaining[0] ??
          null;
        writeActiveProfileId(next ? next.id : null);
      }
    },
  );
}

export type SyncEngineOptions = {
  debounceMs?: number;
  now?: () => number;
  onSyncing?: (profileId: string) => void;
  onOutcome?: (outcome: SyncOutcome) => void | Promise<void>;
};

export class SyncEngine {
  private readonly db: HardlyDatabase;
  private readonly transport: SyncTransport;
  private readonly debounceMs: number;
  private readonly now: () => number;
  private readonly onSyncing?: (profileId: string) => void;
  private readonly onOutcome?: (outcome: SyncOutcome) => void | Promise<void>;
  private readonly pending = new Set<string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly running = new Map<string, Promise<SyncOutcome>>();
  private readonly queued = new Set<string>();
  private readonly scheduledRuns = new Map<string, Promise<void>>();
  private readonly queuedTimers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;

  constructor(
    db: HardlyDatabase,
    transport: SyncTransport,
    opts?: SyncEngineOptions,
  ) {
    this.db = db;
    this.transport = transport;
    this.debounceMs = opts?.debounceMs ?? SYNC_DEBOUNCE_MS;
    this.now = opts?.now ?? Date.now;
    this.onSyncing = opts?.onSyncing;
    this.onOutcome = opts?.onOutcome;
  }

  schedule(profileId: string, debounceMs?: number): void {
    if (this.disposed) return;
    if (this.running.has(profileId)) {
      const existing = this.timers.get(profileId);
      if (existing !== undefined) clearTimeout(existing);
      this.timers.delete(profileId);
      this.pending.delete(profileId);
      this.queued.add(profileId);
      return;
    }
    this.pending.add(profileId);
    const existing = this.timers.get(profileId);
    if (existing !== undefined) clearTimeout(existing);
    const delay =
      debounceMs !== undefined && Number.isFinite(debounceMs) && debounceMs >= 0
        ? debounceMs
        : this.debounceMs;
    const timer = setTimeout(() => {
      this.timers.delete(profileId);
      if (!this.pending.has(profileId)) return;
      this.pending.delete(profileId);
      if (this.disposed) return;
      if (this.running.has(profileId) || this.scheduledRuns.has(profileId)) {
        this.queued.add(profileId);
        return;
      }
      void this.runScheduled(profileId);
    }, delay);
    this.timers.set(profileId, timer);
  }

  private queueFollowUp(profileId: string): void {
    if (this.disposed) return;
    if (this.running.has(profileId) || this.scheduledRuns.has(profileId)) {
      this.queued.add(profileId);
      return;
    }
    this.schedule(profileId, 0);
  }

  private finishRun(profileId: string, run: Promise<SyncOutcome>): void {
    if (this.running.get(profileId) === run) this.running.delete(profileId);
    if (this.disposed) return;
    if (this.scheduledRuns.has(profileId)) return;
    if (this.queued.has(profileId)) this.kickQueued(profileId);
  }

  private kickQueued(profileId: string): void {
    if (this.disposed) return;
    const timer = setTimeout(() => {
      this.queuedTimers.delete(timer);
      if (this.disposed) return;
      if (this.running.has(profileId) || this.scheduledRuns.has(profileId))
        return;
      if (!this.queued.delete(profileId)) return;
      void this.runScheduled(profileId);
    }, 0);
    this.queuedTimers.add(timer);
  }

  private runScheduled(profileId: string): Promise<void> {
    const active = this.scheduledRuns.get(profileId);
    if (active) return active;
    let run!: Promise<void>;
    run = Promise.resolve()
      .then(() => this.runScheduledLoop(profileId))
      .finally(() => {
        if (this.scheduledRuns.get(profileId) === run)
          this.scheduledRuns.delete(profileId);
        if (
          !this.disposed &&
          this.queued.has(profileId) &&
          !this.running.has(profileId)
        )
          this.kickQueued(profileId);
      });
    this.scheduledRuns.set(profileId, run);
    return run;
  }

  private async runScheduledLoop(profileId: string): Promise<void> {
    if (this.disposed) return;
    do {
      if (this.disposed) return;
      let outcome: SyncOutcome | null = null;
      try {
        this.onSyncing?.(profileId);
        outcome = await this.syncProfile(profileId);
      } catch (error) {
        try {
          const current = await new ProfileRepository(this.db).get(profileId);
          if (current)
            outcome = this.offline(
              current,
              error instanceof SyncError ? error : undefined,
            );
        } catch {
          /* Profile lookup itself failed; nothing to report. */
        }
      }
      if (outcome) {
        try {
          await this.onOutcome?.(outcome);
        } catch {
          /* Outcome handler failures never block local play. */
        }
      }
    } while (!this.disposed && this.queued.delete(profileId));
  }

  async flush(): Promise<void> {
    const pendingIds = [...this.pending];
    for (const id of pendingIds) {
      if (this.disposed) return;
      const timer = this.timers.get(id);
      if (timer !== undefined) clearTimeout(timer);
      this.timers.delete(id);
      this.pending.delete(id);
    }
    const ids = new Set<string>([
      ...pendingIds,
      ...this.queued,
      ...this.running.keys(),
      ...this.scheduledRuns.keys(),
    ]);
    await Promise.all(
      [...ids].map(async (id) => {
        if (this.disposed) return;
        if (
          !this.running.has(id) &&
          pendingIds.includes(id) &&
          !this.queued.has(id)
        )
          await this.runScheduled(id);
        while (
          !this.disposed &&
          (this.running.has(id) ||
            this.queued.has(id) ||
            this.scheduledRuns.has(id))
        ) {
          if (this.disposed) return;
          const current = this.running.get(id);
          if (current) {
            await current.catch(() => {});
            continue;
          }
          const scheduled = this.scheduledRuns.get(id);
          if (scheduled) {
            await scheduled.catch(() => {});
            continue;
          }
          if (this.queued.delete(id)) await this.runScheduled(id);
        }
      }),
    );
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const timer of this.queuedTimers) clearTimeout(timer);
    this.queuedTimers.clear();
    this.pending.clear();
    this.queued.clear();
    this.scheduledRuns.clear();
  }

  private savedLocally(profile: StoredProfile): SyncOutcome {
    return {
      status: "saved_locally",
      profile,
      conflictProfileId: null,
      conflictName: null,
      message: "Saved locally.",
    };
  }

  private offline(profile: StoredProfile, error?: SyncError): SyncOutcome {
    const message =
      error && error.code !== "offline" && error.status !== 0
        ? error.message
        : "Offline — saved locally";
    return {
      status: "offline",
      profile,
      conflictProfileId: null,
      conflictName: null,
      message,
    };
  }

  private synced(profile: StoredProfile, remoteChanged = false): SyncOutcome {
    return {
      status: "synced",
      profile,
      conflictProfileId: null,
      conflictName: null,
      message: "Synced",
      ...(remoteChanged ? { remoteChanged: true } : {}),
    };
  }

  private async resolveConflict(
    profile: StoredProfile,
    cloudId: string,
    listed: CloudProfileSummary,
  ): Promise<SyncOutcome> {
    const repo = new ProfileRepository(this.db);
    const transfer = new DataTransferRepository(this.db);
    const conflictName = buildConflictName(profile.name, this.now());
    const remotePull = await this.transport.pullProfile(cloudId);
    decodeProfileBundle(remotePull.bytes);
    let localBytesRaw = await transfer.exportProfile(profile.id);
    let localBundle = decodeProfileBundle(localBytesRaw);
    let localBytes = encodeProfileBundle({
      ...localBundle,
      name: conflictName,
    });

    let created: CloudProfileSummary | null = null;
    let pushed: CloudProfileSummary;
    try {
      created = await this.transport.createProfile(conflictName);
      const latest = await repo.get(profile.id);
      if (
        latest &&
        (latest.updatedAt !== profile.updatedAt ||
          latest.dirty !== profile.dirty)
      ) {
        localBytesRaw = await transfer.exportProfile(profile.id);
        localBundle = decodeProfileBundle(localBytesRaw);
        localBytes = encodeProfileBundle({
          ...localBundle,
          name: conflictName,
        });
      }
      pushed = await this.transport.pushProfile(created.id, 0, localBytes);
    } catch (error) {
      if (created) {
        try {
          await this.transport.deleteProfile(created.id);
        } catch {
          /* Best effort cleanup of the new remote conflict profile. */
        }
      }
      const current =
        (await this.preserveLocalDirty(profile.id)) ??
        (await repo.get(profile.id)) ??
        profile;
      if (error instanceof SyncError) return this.offline(current, error);
      throw error;
    }

    const localConflict = await repo.create(conflictName, {
      kind: "cloud",
      cloudId: created.id,
    });
    await replaceProfileFromBundle(
      this.db,
      localConflict.id,
      { ...pushed, name: conflictName },
      localBytes,
    );
    const conflictProfile = await repo.setCloud(localConflict.id, {
      kind: "cloud",
      cloudId: created.id,
      baseRevision: pushed.revision,
      dirty: false,
      lastSyncedAt: this.now(),
      conflictNotice: null,
    });

    let replaced: StoredProfile;
    try {
      replaced = await replaceProfileFromBundle(
        this.db,
        profile.id,
        { ...listed, revision: remotePull.revision },
        remotePull.bytes,
        { updatedAt: profile.updatedAt, dirty: profile.dirty },
      );
    } catch (error) {
      if (error instanceof ProfileChangedDuringSyncError) {
        const current = await this.preserveLocalDirty(profile.id);
        if (current) {
          this.queueFollowUp(profile.id);
          return this.savedLocally(current);
        }
      }
      throw error;
    }
    const conflictNotice = `Conflict copy created — ${conflictName}`;
    const committed = await this.commitPulledMetadata(
      profile.id,
      cloudId,
      remotePull.revision,
      conflictNotice,
      replaced,
    );
    if (committed.keptDirty) {
      const current =
        (await this.preserveLocalDirty(profile.id)) ?? committed.profile;
      this.queueFollowUp(profile.id);
      return this.savedLocally(current);
    }
    return {
      status: "conflict",
      profile: committed.profile,
      conflictProfileId: conflictProfile.id,
      conflictName,
      message: conflictNotice,
      remoteChanged: true,
    };
  }

  private async commitPushResult(
    profile: StoredProfile,
    cloudId: string,
    summary: CloudProfileSummary,
  ): Promise<{ profile: StoredProfile; keptDirty: boolean }> {
    return this.db.transaction("rw", this.db.profiles, async () => {
      const row = await this.db.profiles.get(profile.id);
      if (!row) throw Error(`Profile ${profile.id} not found`);
      const unchanged =
        row.kind === "cloud" &&
        row.cloudId === cloudId &&
        row.dirty === profile.dirty &&
        row.updatedAt === profile.updatedAt;
      if (!unchanged) {
        const next: StoredProfile = {
          ...row,
          kind: "cloud",
          cloudId,
          baseRevision: summary.revision,
          dirty: true,
          updatedAt: Math.max(Date.now(), (row.updatedAt ?? 0) + 1),
        };
        await this.db.profiles.put(clone(next));
        return { profile: clone(next), keptDirty: true };
      }
      const next: StoredProfile = {
        ...row,
        kind: "cloud",
        cloudId,
        baseRevision: summary.revision,
        dirty: false,
        lastSyncedAt: this.now(),
        conflictNotice: null,
        updatedAt: Math.max(Date.now(), (row.updatedAt ?? 0) + 1),
      };
      await this.db.profiles.put(clone(next));
      return { profile: clone(next), keptDirty: false };
    });
  }

  private async preserveLocalDirty(
    profileId: string,
  ): Promise<StoredProfile | null> {
    return preserveLocalDirtyInDb(this.db, profileId);
  }

  private async commitPulledMetadata(
    profileId: string,
    cloudId: string,
    revision: number,
    conflictNotice: string | null | undefined,
    replaced: StoredProfile,
  ): Promise<{ profile: StoredProfile; keptDirty: boolean }> {
    return commitPulledProfileMetadataInDb(
      this.db,
      profileId,
      cloudId,
      revision,
      conflictNotice,
      replaced,
      this.now(),
    );
  }

  private async pushProfile(
    profile: StoredProfile,
    cloudId: string,
  ): Promise<SyncOutcome> {
    const bytes = await new DataTransferRepository(this.db).exportProfile(
      profile.id,
    );
    const summary = await this.transport.pushProfile(
      cloudId,
      profile.baseRevision,
      bytes,
    );
    const result = await this.commitPushResult(profile, cloudId, summary);
    if (result.keptDirty) {
      this.queueFollowUp(profile.id);
      return this.savedLocally(result.profile);
    }
    return this.synced(result.profile);
  }

  async syncProfile(profileId: string): Promise<SyncOutcome> {
    const active = this.running.get(profileId);
    if (active) return active;
    let tracked: Promise<SyncOutcome>;
    tracked = this.syncProfileNow(profileId).then(
      (outcome) => {
        this.finishRun(profileId, tracked);
        return outcome;
      },
      (error: unknown) => {
        this.finishRun(profileId, tracked);
        throw error;
      },
    );
    this.running.set(profileId, tracked);
    return tracked;
  }

  private async syncProfileNow(profileId: string): Promise<SyncOutcome> {
    const repo = new ProfileRepository(this.db);
    const profile = await repo.get(profileId);
    if (!profile) throw Error(`Profile ${profileId} not found`);
    if (profile.kind !== "cloud" || !profile.cloudId)
      return this.savedLocally(profile);
    const cloudId = profile.cloudId;
    try {
      const summaries = await this.transport.listProfiles();
      const summary = summaries.find((entry) => entry.id === cloudId);
      if (!summary) {
        const current = (await repo.get(profileId)) ?? profile;
        return {
          status: "offline",
          profile: current,
          conflictProfileId: null,
          conflictName: null,
          message: "This profile is no longer on the server — saved locally.",
        };
      }
      if (profile.dirty) {
        if (summary.revision > profile.baseRevision)
          return await this.resolveConflict(profile, cloudId, summary);
        try {
          return await this.pushProfile(profile, cloudId);
        } catch (error) {
          if (
            error instanceof SyncError &&
            (error.code === "revision_conflict" || error.status === 409)
          )
            return await this.resolveConflict(profile, cloudId, summary);
          throw error;
        }
      }
      if (summary.revision > profile.baseRevision) {
        const pulled = await this.transport.pullProfile(cloudId);
        const beforeReplace = await repo.get(profile.id);
        if (
          !beforeReplace ||
          beforeReplace.dirty ||
          beforeReplace.updatedAt !== profile.updatedAt
        ) {
          const current = await this.preserveLocalDirty(profile.id);
          if (current) {
            this.queueFollowUp(profile.id);
            return this.savedLocally(current);
          }
          throw Error(`Profile ${profile.id} not found`);
        }
        let replaced: StoredProfile;
        try {
          replaced = await replaceProfileFromBundle(
            this.db,
            profile.id,
            { ...summary, revision: pulled.revision },
            pulled.bytes,
            { updatedAt: profile.updatedAt, dirty: profile.dirty },
          );
        } catch (error) {
          if (error instanceof ProfileChangedDuringSyncError) {
            const current = await this.preserveLocalDirty(profile.id);
            if (current) {
              this.queueFollowUp(profile.id);
              return this.savedLocally(current);
            }
          }
          throw error;
        }
        const committed = await this.commitPulledMetadata(
          profile.id,
          cloudId,
          pulled.revision,
          profile.conflictNotice,
          replaced,
        );
        if (committed.keptDirty) {
          this.queueFollowUp(profile.id);
          return this.savedLocally(committed.profile);
        }
        return this.synced(committed.profile, true);
      }
      return this.synced((await repo.get(profileId)) ?? profile);
    } catch (error) {
      if (error instanceof SyncError) {
        const current = (await repo.get(profileId)) ?? profile;
        return this.offline(current, error);
      }
      throw error;
    }
  }
}
