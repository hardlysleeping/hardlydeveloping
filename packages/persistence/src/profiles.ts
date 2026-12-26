import type { Table } from "dexie";
import {
  DEFAULT_PROFILE_ID,
  type HardlyDatabase,
  type ProfileKind,
  type StoredArtifact,
  type StoredArtifactVersion,
  type StoredProfile,
  type StoredStudioSave,
} from "./db.ts";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function normalizeName(name: unknown): string {
  if (typeof name !== "string" || name.trim().length === 0)
    throw Error("Profile name is required");
  return name.trim();
}

function newProfileId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return (
    "prf_" +
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  );
}

function sortProfiles(profiles: readonly StoredProfile[]): StoredProfile[] {
  return [...profiles].sort(
    (a, b) =>
      (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id),
  );
}

function nextUpdatedAt(profile: StoredProfile, now = Date.now()): number {
  return Math.max(now, (profile.updatedAt ?? 0) + 1);
}

/** Mark profile-scoped state as dirty in the transaction that changed it. */
export async function markProfileDirtyInTransaction(
  db: HardlyDatabase,
  id: string,
  now = Date.now(),
): Promise<StoredProfile | undefined> {
  const row = await db.profiles.get(id);
  if (!row || row.kind !== "cloud") return row;
  const next = {
    ...row,
    dirty: true,
    updatedAt: nextUpdatedAt(row, now),
  };
  await db.profiles.put(clone(next));
  return next;
}

export function normalizeProfileName(name: unknown): string {
  const clean = normalizeName(name);
  if (clean.length > 80)
    throw Error("Profile name must be 80 characters or fewer");
  return clean;
}

export class ProfileRepository {
  private readonly db: HardlyDatabase;

  constructor(db: HardlyDatabase) {
    this.db = db;
  }

  /** Create the default local profile only when the profiles table is empty. */
  async ensureDefault(): Promise<StoredProfile> {
    return this.db.transaction(
      "rw",
      [this.db.profiles, this.db.studioSaves],
      async () => {
        const existing = await this.db.profiles.toArray();
        if (existing.length === 0) {
          const studioRows = await this.db.studioSaves.toArray();
          let newestSaveId: string | null = null;
          let newestUpdatedAt = -Infinity;
          for (const row of studioRows) {
            const updatedAt = row.updatedAt ?? 0;
            if (
              updatedAt > newestUpdatedAt ||
              (updatedAt === newestUpdatedAt &&
                (newestSaveId === null || row.id > newestSaveId))
            ) {
              newestUpdatedAt = updatedAt;
              newestSaveId = row.id;
            }
          }
          const now = Date.now();
          const profile: StoredProfile = {
            id: DEFAULT_PROFILE_ID,
            name: "Player 1",
            kind: "local",
            cloudId: null,
            activeSaveId: newestSaveId,
            baseRevision: 0,
            dirty: false,
            lastSyncedAt: null,
            conflictNotice: null,
            createdAt: now,
            updatedAt: now,
          };
          await this.db.profiles.add(clone(profile));
          return clone(profile);
        }
        const sorted = sortProfiles(existing);
        const fallback =
          sorted.find((profile) => profile.id === DEFAULT_PROFILE_ID) ??
          sorted[0];
        return clone(fallback);
      },
    );
  }

  async list(): Promise<StoredProfile[]> {
    const rows = await this.db.profiles.toArray();
    return sortProfiles(rows).map(clone);
  }

  async get(id: string): Promise<StoredProfile | undefined> {
    const row = await this.db.profiles.get(id);
    return row ? clone(row) : undefined;
  }

  async create(
    name: string,
    init?: { kind?: ProfileKind; cloudId?: string | null },
  ): Promise<StoredProfile> {
    const cleanName = normalizeProfileName(name);
    const kind = init?.kind ?? "local";
    if (kind !== "local" && kind !== "cloud")
      throw Error("Profile kind must be local or cloud");
    const cloudId = init?.cloudId ?? null;
    if (cloudId !== null && typeof cloudId !== "string")
      throw Error("Profile cloudId must be a string or null");

    return this.db.transaction("rw", this.db.profiles, async () => {
      const existing = await this.db.profiles.toArray();
      let id = newProfileId();
      while (existing.some((profile) => profile.id === id)) id = newProfileId();
      const latestCreatedAt = existing.reduce(
        (max, profile) => Math.max(max, profile.createdAt ?? 0),
        0,
      );
      const createdAt = Math.max(Date.now(), latestCreatedAt + 1);
      const profile: StoredProfile = {
        id,
        name: cleanName,
        kind,
        cloudId,
        activeSaveId: null,
        baseRevision: 0,
        dirty: false,
        lastSyncedAt: null,
        conflictNotice: null,
        createdAt,
        updatedAt: createdAt,
      };
      await this.db.profiles.add(clone(profile));
      return clone(profile);
    });
  }

  private async mutate(
    id: string,
    change: (profile: StoredProfile) => StoredProfile,
  ): Promise<StoredProfile> {
    return this.db.transaction("rw", this.db.profiles, async () => {
      const row = await this.db.profiles.get(id);
      if (!row) throw Error(`Profile ${id} not found`);
      const next = change(clone(row));
      await this.db.profiles.put(clone(next));
      return clone(next);
    });
  }

  async rename(id: string, name: string): Promise<StoredProfile> {
    const cleanName = normalizeProfileName(name);
    return this.mutate(id, (profile) => ({
      ...profile,
      name: cleanName,
      updatedAt: nextUpdatedAt(profile),
    }));
  }

  /**
   * Delete one profile and all of its studio saves, artifacts and versions in
   * one transaction. The last remaining profile cannot be removed.
   */
  async remove(id: string): Promise<void> {
    await this.db.transaction(
      "rw",
      [
        this.db.profiles,
        this.db.studioSaves,
        this.db.artifacts,
        this.db.versions,
      ],
      async () => {
        const existing = await this.db.profiles.get(id);
        if (!existing) throw Error(`Profile ${id} not found`);
        if ((await this.db.profiles.count()) <= 1)
          throw Error("Cannot remove the only profile");
        await this.db.profiles.delete(id);

        const studioTable = this.db.studioSaves as unknown as Table<
          StoredStudioSave,
          string
        >;
        const studioIds = (await studioTable.toArray())
          .filter((row) => (row.profileId ?? DEFAULT_PROFILE_ID) === id)
          .map((row) => row.id);
        if (studioIds.length) await studioTable.bulkDelete(studioIds);

        const artifactTable = this.db.artifacts as unknown as Table<
          StoredArtifact,
          string
        >;
        const artifactIds = (await artifactTable.toArray())
          .filter((row) => (row.profileId ?? DEFAULT_PROFILE_ID) === id)
          .map((row) => row.id);
        if (artifactIds.length) await artifactTable.bulkDelete(artifactIds);

        const versionTable = this.db.versions as unknown as Table<
          StoredArtifactVersion,
          string
        >;
        const versionIds = (await versionTable.toArray())
          .filter((row) => (row.profileId ?? DEFAULT_PROFILE_ID) === id)
          .map((row) => row.id);
        if (versionIds.length) await versionTable.bulkDelete(versionIds);
      },
    );
  }

  async setActiveSave(
    id: string,
    saveId: string | null,
  ): Promise<StoredProfile> {
    if (saveId !== null && typeof saveId !== "string")
      throw Error("Active save id must be a string or null");
    return this.mutate(id, (profile) => ({
      ...profile,
      activeSaveId: saveId,
      dirty: profile.kind === "cloud" ? true : profile.dirty,
      updatedAt: nextUpdatedAt(profile),
    }));
  }

  async markDirty(id: string, at?: number): Promise<StoredProfile> {
    return this.mutate(id, (profile) => ({
      ...profile,
      dirty: true,
      updatedAt: at ?? nextUpdatedAt(profile),
    }));
  }

  async markSynced(
    id: string,
    revision: number,
    at?: number,
  ): Promise<StoredProfile> {
    if (typeof revision !== "number" || !Number.isFinite(revision))
      throw Error("Sync revision must be a number");
    return this.mutate(id, (profile) => {
      const syncedAt = at ?? Date.now();
      return {
        ...profile,
        baseRevision: revision,
        dirty: false,
        lastSyncedAt: syncedAt,
        updatedAt: at ?? nextUpdatedAt(profile, syncedAt),
      };
    });
  }

  async setCloud(
    id: string,
    patch: {
      kind: ProfileKind;
      cloudId: string | null;
      baseRevision: number;
      dirty: boolean;
      lastSyncedAt?: number | null;
      conflictNotice?: string | null;
    },
  ): Promise<StoredProfile> {
    if (patch.kind !== "local" && patch.kind !== "cloud")
      throw Error("Profile kind must be local or cloud");
    if (patch.cloudId !== null && typeof patch.cloudId !== "string")
      throw Error("Profile cloudId must be a string or null");
    if (
      typeof patch.baseRevision !== "number" ||
      !Number.isFinite(patch.baseRevision)
    )
      throw Error("Profile baseRevision must be a number");
    if (typeof patch.dirty !== "boolean")
      throw Error("Profile dirty must be a boolean");
    return this.mutate(id, (profile) => {
      const next: StoredProfile = {
        ...profile,
        kind: patch.kind,
        cloudId: patch.cloudId,
        baseRevision: patch.baseRevision,
        dirty: patch.dirty,
        updatedAt: nextUpdatedAt(profile),
      };
      if (Object.hasOwn(patch, "lastSyncedAt"))
        next.lastSyncedAt = patch.lastSyncedAt ?? null;
      if (Object.hasOwn(patch, "conflictNotice"))
        next.conflictNotice = patch.conflictNotice ?? null;
      return next;
    });
  }
}
