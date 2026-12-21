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
};

export class HardlyDatabase extends Dexie {
  saves!: Table<StoredSave, string>;
  artifacts!: Table<ArtifactRecord, string>;
  versions!: Table<ArtifactVersionRecord, string>;
  ledger!: Table<LedgerEntry, string>;
  jobs!: Table<BuildJobRecord, string>;
  studioSaves!: Table<StoredStudioSave, string>;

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
  }
}
