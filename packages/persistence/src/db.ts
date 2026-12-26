import { Dexie, type Table } from "dexie";
import type {
  ArtifactRecord,
  ArtifactVersionRecord,
  BuildJobRecord,
  LedgerEntry,
  SaveRecord,
} from "../../contracts/src/index.ts";
import type { Action, State } from "../../core/src/game.ts";
import type { StudioAction, StudioState } from "../../core/src/studio.ts";

export const DEFAULT_PROFILE_ID = "prf_local_default";
export const DEFAULT_SAVE_NAME = "Main save";

export type ProfileKind = "local" | "cloud";

/** Profile row: an independent local workspace and its sync metadata. */
export type StoredProfile = {
  id: string;
  name: string;
  kind: ProfileKind;
  cloudId: string | null;
  activeSaveId: string | null;
  baseRevision: number;
  dirty: boolean;
  lastSyncedAt: number | null;
  conflictNotice: string | null;
  createdAt: number;
  updatedAt: number;
};

/** Save row stored in IndexedDB: validated SaveRecord plus replay state. */
export type StoredSave = SaveRecord & {
  revision: number;
  state: State;
  actions: Action[];
};

/** Studio save row: validated SaveRecord plus the current studio simulation. */
export type StoredStudioSave = SaveRecord & {
  revision: number;
  updatedAt: number;
  studio: StudioState;
  actions: StudioAction[];
  profileId?: string;
  name?: string;
};

/** Stored artifact row: validated record plus its owning profile. */
export type StoredArtifact = ArtifactRecord & {
  profileId?: string;
};

/** Stored artifact version row: validated record plus its owning profile. */
export type StoredArtifactVersion = ArtifactVersionRecord & {
  profileId?: string;
};

export function defaultSaveName(id: string): string {
  if (id === "save_main") return DEFAULT_SAVE_NAME;
  if (id.startsWith("save_") && id.length > "save_".length)
    return `Save ${id.slice("save_".length)}`;
  return id;
}

function newestStudioSaveId(rows: readonly StoredStudioSave[]): string | null {
  let best: StoredStudioSave | null = null;
  for (const row of rows) {
    if (
      best === null ||
      (row.updatedAt ?? 0) > (best.updatedAt ?? 0) ||
      ((row.updatedAt ?? 0) === (best.updatedAt ?? 0) && row.id > best.id)
    )
      best = row;
  }
  return best ? best.id : null;
}

export class HardlyDatabase extends Dexie {
  saves!: Table<StoredSave, string>;
  artifacts!: Table<StoredArtifact, string>;
  versions!: Table<StoredArtifactVersion, string>;
  ledger!: Table<LedgerEntry, string>;
  jobs!: Table<BuildJobRecord, string>;
  studioSaves!: Table<StoredStudioSave, string>;
  profiles!: Table<StoredProfile, string>;

  constructor(name = "hardlydeveloping") {
    super(name);
    this.version(1).stores({
      saves: "id",
      artifacts: "id, latestVersionId, ownerSaveId",
      versions: "id, artifactId, parentVersionId",
      ledger: "id, &sourceKey, companyId, day",
      jobs: "id, projectId, state, idempotencyKey",
    });
    this.version(2).stores({
      studioSaves: "id",
    });
    this.version(3)
      .stores({
        profiles: "id",
        studioSaves: "id, profileId, updatedAt",
        artifacts: "id, profileId, latestVersionId, ownerSaveId",
        versions: "id, profileId, artifactId, parentVersionId",
      })
      .upgrade(async (tx) => {
        const profiles = tx.table("profiles") as unknown as Table<
          StoredProfile,
          string
        >;
        const studioSaves = tx.table("studioSaves") as unknown as Table<
          StoredStudioSave,
          string
        >;
        const artifacts = tx.table("artifacts") as unknown as Table<
          StoredArtifact,
          string
        >;
        const versions = tx.table("versions") as unknown as Table<
          StoredArtifactVersion,
          string
        >;

        const studioRows = await studioSaves.toArray();
        const existingProfiles = await profiles.toArray();
        const now = Date.now();

        if (existingProfiles.length === 0) {
          await profiles.add({
            id: DEFAULT_PROFILE_ID,
            name: "Player 1",
            kind: "local",
            cloudId: null,
            activeSaveId: newestStudioSaveId(studioRows),
            baseRevision: 0,
            dirty: false,
            lastSyncedAt: null,
            conflictNotice: null,
            createdAt: now,
            updatedAt: now,
          });
        }

        for (const row of studioRows) {
          const profileId = row.profileId ?? DEFAULT_PROFILE_ID;
          const name = row.name ?? defaultSaveName(row.id);
          if (row.profileId !== profileId || row.name !== name)
            await studioSaves.put({ ...row, profileId, name });
        }

        for (const row of await artifacts.toArray()) {
          if (row.profileId !== undefined) continue;
          await artifacts.put({ ...row, profileId: DEFAULT_PROFILE_ID });
        }

        for (const row of await versions.toArray()) {
          if (row.profileId !== undefined) continue;
          await versions.put({ ...row, profileId: DEFAULT_PROFILE_ID });
        }
      });
  }
}
