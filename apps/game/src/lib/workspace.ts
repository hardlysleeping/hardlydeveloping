import type { Table } from "dexie";
import {
  DEFAULT_PROFILE_ID,
  DataTransferRepository,
  PortfolioRepository,
  ProfileRepository,
  StudioRepository,
  markProfileDirtyInTransaction,
  type HardlyDatabase,
  type SaveSlotSummary,
  type StoredArtifact,
  type StoredArtifactVersion,
  type StoredProfile,
  type StudioSnapshot,
} from "../../../../packages/persistence/src/index.ts";

export type Workspace = Readonly<{
  profile: StoredProfile;
  profiles: StoredProfile[];
  snapshot: StudioSnapshot;
  studioRepo: StudioRepository;
  portfolio: PortfolioRepository;
}>;

function normalizedProfileId(row: { profileId?: string }): string {
  return row.profileId ?? DEFAULT_PROFILE_ID;
}

function nextUpdatedAt(current: number | undefined, now = Date.now()): number {
  return Math.max(now, (current ?? 0) + 1);
}

/** Find the next unused save id, preferring save_main when it is free. */
export async function nextFreeSaveId(db: HardlyDatabase): Promise<string> {
  const rows = await db.studioSaves.toArray();
  const taken = new Set(rows.map((row) => row.id));
  if (!taken.has("save_main")) return "save_main";
  let index = 1;
  while (taken.has(`save_${index}`)) index += 1;
  return `save_${index}`;
}

async function buildWorkspace(
  db: HardlyDatabase,
  profilesRepo: ProfileRepository,
  profile: StoredProfile,
): Promise<Workspace> {
  const studioRepo = new StudioRepository(db, profile.id);
  const portfolio = new PortfolioRepository(db, profile.id);
  const snapshots = await studioRepo.listSaves();
  let snapshot = profile.activeSaveId
    ? snapshots.find((item) => item.save.id === profile.activeSaveId)
    : undefined;
  if (!snapshot && snapshots.length) snapshot = snapshots[snapshots.length - 1];
  if (!snapshot) {
    const saveId = await nextFreeSaveId(db);
    snapshot = await studioRepo.createSave({ id: saveId, seed: 42 });
  }
  let currentProfile = profile;
  if (profile.activeSaveId !== snapshot.save.id)
    currentProfile = await profilesRepo.setActiveSave(
      profile.id,
      snapshot.save.id,
    );
  const profiles = await profilesRepo.list();
  return {
    profile: currentProfile,
    profiles,
    snapshot,
    studioRepo,
    portfolio,
  };
}

/**
 * Open a profile workspace, falling back to the first profile when the
 * preferred id no longer exists. Creates Player 1 and a save on a fresh DB.
 */
export async function openWorkspace(
  db: HardlyDatabase,
  preferredProfileId?: string | null,
): Promise<Workspace> {
  const profilesRepo = new ProfileRepository(db);
  await profilesRepo.ensureDefault();
  const profiles = await profilesRepo.list();
  if (profiles.length === 0) throw Error("No profiles available");
  const profile =
    (preferredProfileId
      ? profiles.find((item) => item.id === preferredProfileId)
      : undefined) ?? profiles[0];
  return buildWorkspace(db, profilesRepo, profile);
}

/** Open a specific existing profile, throwing when the id is unknown. */
export async function switchWorkspace(
  db: HardlyDatabase,
  profileId: string,
): Promise<Workspace> {
  const profilesRepo = new ProfileRepository(db);
  const profile = await profilesRepo.get(profileId);
  if (!profile) throw Error(`Profile ${profileId} not found`);
  return buildWorkspace(db, profilesRepo, profile);
}

export async function openProfileSaves(
  db: HardlyDatabase,
  profileId: string,
): Promise<SaveSlotSummary[]> {
  return new DataTransferRepository(db).listSaves(profileId);
}

/** Rename one save inside its owning profile. */
export async function renameSave(
  db: HardlyDatabase,
  profileId: string,
  saveId: string,
  name: string,
): Promise<void> {
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!cleanName) throw Error("Save name is required");
  if (cleanName.length > 80)
    throw Error("Save name must be 80 characters or fewer");
  await db.transaction("rw", [db.studioSaves, db.profiles], async () => {
    const row = await db.studioSaves.get(saveId);
    if (!row || normalizedProfileId(row) !== profileId)
      throw Error(`Studio save ${saveId} not found`);
    const now = Date.now();
    await db.studioSaves.put({
      ...row,
      name: cleanName,
      updatedAt: nextUpdatedAt(row.updatedAt, now),
    });
    const profile = await db.profiles.get(profileId);
    if (profile) {
      await db.profiles.put({
        ...profile,
        updatedAt: nextUpdatedAt(profile.updatedAt, now),
      });
      await markProfileDirtyInTransaction(db, profileId, now);
    }
  });
}

/**
 * Delete one save and the artifacts/versions it owns in a single transaction.
 * Clears the profile's active save when it pointed at the removed save.
 */
export async function removeSave(
  db: HardlyDatabase,
  profileId: string,
  saveId: string,
): Promise<void> {
  await db.transaction(
    "rw",
    [db.studioSaves, db.artifacts, db.versions, db.profiles],
    async () => {
      const row = await db.studioSaves.get(saveId);
      if (!row || normalizedProfileId(row) !== profileId)
        throw Error(`Studio save ${saveId} not found`);

      const artifactTable = db.artifacts as unknown as Table<
        StoredArtifact,
        string
      >;
      const artifacts = (await artifactTable.toArray()).filter(
        (artifact) =>
          normalizedProfileId(artifact) === profileId &&
          artifact.ownerSaveId === saveId,
      );
      const artifactIds = new Set(artifacts.map((artifact) => artifact.id));
      if (artifactIds.size) {
        await artifactTable.bulkDelete([...artifactIds]);
        const versionTable = db.versions as unknown as Table<
          StoredArtifactVersion,
          string
        >;
        const versionIds = (await versionTable.toArray())
          .filter(
            (version) =>
              normalizedProfileId(version) === profileId &&
              artifactIds.has(version.artifactId),
          )
          .map((version) => version.id);
        if (versionIds.length) await versionTable.bulkDelete(versionIds);
      }
      await db.studioSaves.delete(saveId);
      const profile = await db.profiles.get(profileId);
      if (profile) {
        const now = Date.now();
        await db.profiles.put({
          ...profile,
          activeSaveId:
            profile.activeSaveId === saveId ? null : profile.activeSaveId,
          updatedAt: nextUpdatedAt(profile.updatedAt, now),
        });
        await markProfileDirtyInTransaction(db, profileId, now);
      }
    },
  );
}

/** Compact exported file sizes for the Data panel. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  if (unit === 0) return `${Math.round(value)} B`;
  const rounded = Math.round(value * 10) / 10;
  return `${rounded} ${units[unit]}`;
}

export type { SaveSlotSummary, StoredProfile, StudioSnapshot };
