import { Gunzip, gzipSync } from "fflate";
import {
  expectArray,
  expectInteger,
  expectShape,
  expectString,
  isPrefixedId,
  parseArtifact,
  parseArtifactVersion,
  parseSave,
  scanSecrets,
  type ArtifactRecord,
  type ArtifactVersionRecord,
  type SaveRecord,
} from "../../contracts/src/index.ts";
import {
  migrateStudioState,
  studioSnapshot,
  type StudioState,
} from "../../core/src/studio.ts";

export const SAVE_FORMAT = "hardlydeveloping-save";
export const PROFILE_FORMAT = "hardlydeveloping-profile";
export const FORMAT_VERSION = 1;
export const MAX_COMPRESSED_BYTES = 2 * 1024 * 1024;
export const MAX_DECODED_BYTES = 8 * 1024 * 1024;

export type SaveSlotMeta = {
  name: string;
  updatedAt: number;
  revision: number;
};

export type CompactSave = {
  slot: SaveSlotMeta;
  save: SaveRecord;
  studio: StudioState;
};

export type SaveFile = {
  format: typeof SAVE_FORMAT;
  version: typeof FORMAT_VERSION;
  snapshot: CompactSave;
  artifacts: ArtifactRecord[];
  versions: ArtifactVersionRecord[];
};

export type ProfileBundle = {
  format: typeof PROFILE_FORMAT;
  version: typeof FORMAT_VERSION;
  name: string;
  activeSaveId: string | null;
  saves: CompactSave[];
  artifacts: ArtifactRecord[];
  versions: ArtifactVersionRecord[];
};

export type BundleLimits = {
  maxCompressedBytes?: number;
  maxDecodedBytes?: number;
};

export class BundleError extends Error {
  readonly code: "too_large" | "invalid_bundle";

  constructor(code: "too_large" | "invalid_bundle", message: string) {
    super(message);
    this.name = "BundleError";
    this.code = code;
  }
}

function invalidBundle(message: string): never {
  throw new BundleError("invalid_bundle", `invalid bundle: ${message}`);
}

function asBundleError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof BundleError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new BundleError("invalid_bundle", `invalid bundle: ${message}`);
  }
}

const PROFILE_KEYS = [
  "format",
  "version",
  "name",
  "activeSaveId",
  "saves",
  "artifacts",
  "versions",
];
const SAVE_KEYS = ["format", "version", "snapshot", "artifacts", "versions"];
const COMPACT_KEYS = ["slot", "save", "studio"];
const SLOT_KEYS = ["name", "updatedAt", "revision"];
const STUDIO_KEYS = [
  "schemaVersion",
  "companyId",
  "seed",
  "rngState",
  "day",
  "week",
  "openingCents",
  "paused",
  "speed",
  "nextId",
  "lastWeeklyTickWeek",
  "projects",
  "ledger",
  "ownedRoomProps",
];

function parseHeader(
  raw: unknown,
  format: typeof SAVE_FORMAT | typeof PROFILE_FORMAT,
  path: string,
): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    invalidBundle(`${path} must be a JSON object`);
  const obj = raw as Record<string, unknown>;
  scanSecrets(raw, path);
  if (obj.format !== format)
    invalidBundle(
      `format must be ${JSON.stringify(format)}, got ${typeof obj.format === "string" ? JSON.stringify(obj.format) : typeof obj.format}`,
    );
  if (obj.version !== FORMAT_VERSION)
    invalidBundle(
      `unsupported version ${typeof obj.version === "number" ? obj.version : JSON.stringify(obj.version)}; expected ${FORMAT_VERSION}`,
    );
  return expectShape(obj, path, format === SAVE_FORMAT ? SAVE_KEYS : PROFILE_KEYS);
}

function parseCompactSave(raw: unknown, path: string): CompactSave {
  const obj = expectShape(raw, path, COMPACT_KEYS);
  const slotObj = expectShape(obj.slot, `${path}.slot`, SLOT_KEYS);
  const slot: SaveSlotMeta = {
    name: expectString(slotObj.name, `${path}.slot.name`, {
      min: 1,
      max: 80,
    }),
    updatedAt: expectInteger(slotObj.updatedAt, `${path}.slot.updatedAt`, {
      min: 0,
    }),
    revision: expectInteger(slotObj.revision, `${path}.slot.revision`, {
      min: 0,
    }),
  };
  const save = parseSave(obj.save, `${path}.save`);
  const studio = migrateStudioState(obj.studio);
  expectShape(studio, `${path}.studio`, STUDIO_KEYS, ["research"]);
  studioSnapshot(studio);
  if (
    save.seed !== studio.seed ||
    save.rngState !== studio.rngState ||
    save.clock.day !== studio.day ||
    save.clock.week !== studio.week ||
    save.companyId !== studio.companyId
  )
    invalidBundle(
      `save metadata does not match studio state for ${save.id} (seed/rngState/clock/companyId mismatch)`,
    );
  return { slot, save, studio: structuredClone(studio) };
}

function uniqueById<T extends { id: string }>(
  items: readonly T[],
  label: string,
): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) {
    if (map.has(item.id))
      invalidBundle(`duplicate ${label} ID ${JSON.stringify(item.id)}`);
    map.set(item.id, item);
  }
  return map;
}

function parseRecords(raw: Record<string, unknown>, path: string) {
  const artifacts = expectArray(
    raw.artifacts,
    `${path}.artifacts`,
    (entry, p) => parseArtifact(entry, p),
    { min: 0, max: 10_000 },
  );
  const versions = expectArray(
    raw.versions,
    `${path}.versions`,
    (entry, p) => parseArtifactVersion(entry, p),
    { min: 0, max: 10_000 },
  );
  const artifactMap = uniqueById(artifacts, `${path} artifact`);
  const versionMap = uniqueById(versions, `${path} version`);
  return { artifacts, versions, artifactMap, versionMap };
}

function validateRecordReferences(
  saves: readonly CompactSave[],
  artifacts: readonly ArtifactRecord[],
  versions: readonly ArtifactVersionRecord[],
  artifactMap: Map<string, ArtifactRecord>,
  versionMap: Map<string, ArtifactVersionRecord>,
  options: {
    requireOwnerSave: boolean;
    requireParentArtifact: boolean;
    requireReferencedBySave: boolean;
  },
): void {
  const saveIds = new Set(saves.map((save) => save.save.id));
  for (const version of versions) {
    if (!artifactMap.has(version.artifactId))
      invalidBundle(
        `version ${version.id} references missing artifact ${version.artifactId}`,
      );
    if (version.parentVersionId !== null) {
      const parent = versionMap.get(version.parentVersionId);
      if (!parent || parent.artifactId !== version.artifactId)
        invalidBundle(
          `version ${version.id} references missing or mismatched parent version ${version.parentVersionId}`,
        );
    }
  }
  const referencedArtifactIds = new Set<string>();
  for (const artifact of artifacts) {
    if (artifact.latestVersionId !== null) {
      const latest = versionMap.get(artifact.latestVersionId);
      if (!latest || latest.artifactId !== artifact.id)
        invalidBundle(
          `artifact ${artifact.id} references missing or mismatched latestVersionId ${artifact.latestVersionId}`,
        );
    }
    if (
      options.requireOwnerSave &&
      artifact.ownerSaveId !== null &&
      !saveIds.has(artifact.ownerSaveId)
    )
      invalidBundle(
        `artifact ${artifact.id} references missing owner save ${artifact.ownerSaveId}`,
      );
    if (
      options.requireParentArtifact &&
      artifact.parentArtifactId !== null &&
      !artifactMap.has(artifact.parentArtifactId)
    )
      invalidBundle(
        `artifact ${artifact.id} references missing parent artifact ${artifact.parentArtifactId}`,
      );
  }
  for (const compact of saves) {
    for (const project of compact.studio.projects) {
      if (project.artifactId === null) {
        if (
          project.approvedVersionId !== null ||
          project.candidateVersionId !== null
        )
          invalidBundle(
            `save ${compact.save.id} project ${project.id} has a version reference without an artifact`,
          );
        continue;
      }
      referencedArtifactIds.add(project.artifactId);
      if (!artifactMap.has(project.artifactId))
        invalidBundle(
          `save ${compact.save.id} project ${project.id} references missing artifact ${project.artifactId}`,
        );
      for (const [field, versionId] of [
        ["approvedVersionId", project.approvedVersionId],
        ["candidateVersionId", project.candidateVersionId],
      ] as const) {
        if (versionId === null) continue;
        const version = versionMap.get(versionId);
        if (!version || version.artifactId !== project.artifactId)
          invalidBundle(
            `save ${compact.save.id} project ${project.id} ${field} references missing or mismatched version ${versionId}`,
          );
      }
    }
  }
  if (options.requireReferencedBySave) {
    for (const artifact of artifacts) {
      if (!referencedArtifactIds.has(artifact.id))
        invalidBundle(
          `save file includes unreferenced artifact ${artifact.id}`,
        );
    }
  }
}

function validateParsedSaveFile(raw: unknown): SaveFile {
  const obj = parseHeader(raw, SAVE_FORMAT, "saveFile");
  const snapshot = parseCompactSave(obj.snapshot, "saveFile.snapshot");
  const { artifacts, versions, artifactMap, versionMap } = parseRecords(
    obj,
    "saveFile",
  );
  validateRecordReferences(
    [snapshot],
    artifacts,
    versions,
    artifactMap,
    versionMap,
    {
      requireOwnerSave: false,
      requireParentArtifact: false,
      requireReferencedBySave: true,
    },
  );
  return {
    format: SAVE_FORMAT,
    version: FORMAT_VERSION,
    snapshot,
    artifacts,
    versions,
  };
}

export function validateProfileBundle(raw: unknown): ProfileBundle {
  return asBundleError(() => {
    const obj = parseHeader(raw, PROFILE_FORMAT, "profileBundle");
    const name = expectString(obj.name, "profileBundle.name", {
      min: 1,
      max: 80,
    });
    if (name.trim().length === 0)
      invalidBundle("profileBundle.name must not be blank");
    let activeSaveId: string | null;
    if (obj.activeSaveId === null) activeSaveId = null;
    else if (isPrefixedId(obj.activeSaveId, "save"))
      activeSaveId = obj.activeSaveId;
    else
      invalidBundle(
        "profileBundle.activeSaveId must be a save ID or null",
      );
    const saves = expectArray(
      obj.saves,
      "profileBundle.saves",
      (entry, p) => parseCompactSave(entry, p),
      { min: 0, max: 1000 },
    );
    const saveMap = uniqueById(
      saves.map((compact) => compact.save),
      "profileBundle save",
    );
    if (activeSaveId !== null && !saveMap.has(activeSaveId))
      invalidBundle(
        `profileBundle.activeSaveId ${activeSaveId} is not present in saves`,
      );
    const { artifacts, versions, artifactMap, versionMap } = parseRecords(
      obj,
      "profileBundle",
    );
    validateRecordReferences(
      saves,
      artifacts,
      versions,
      artifactMap,
      versionMap,
      {
        requireOwnerSave: true,
        requireParentArtifact: true,
        requireReferencedBySave: false,
      },
    );
    return {
      format: PROFILE_FORMAT,
      version: FORMAT_VERSION,
      name,
      activeSaveId,
      saves,
      artifacts,
      versions,
    };
  });
}

export function referencedForSave(
  saveId: string,
  studio: StudioState,
  artifacts: readonly ArtifactRecord[],
  versions: readonly ArtifactVersionRecord[],
): { artifacts: ArtifactRecord[]; versions: ArtifactVersionRecord[] } {
  // Ownership alone never pulls in unreferenced records; saveId is kept in the
  // public contract so callers can resolve the save they are exporting.
  void saveId;
  const artifactIds = new Set<string>();
  const versionIds = new Set<string>();
  for (const project of studio.projects) {
    if (project.artifactId !== null) artifactIds.add(project.artifactId);
    if (project.approvedVersionId !== null)
      versionIds.add(project.approvedVersionId);
    if (project.candidateVersionId !== null)
      versionIds.add(project.candidateVersionId);
  }
  const selectedArtifacts = artifacts.filter((artifact) =>
    artifactIds.has(artifact.id),
  );
  for (const artifact of selectedArtifacts)
    if (artifact.latestVersionId !== null)
      versionIds.add(artifact.latestVersionId);
  const selectedArtifactIds = new Set(
    selectedArtifacts.map((artifact) => artifact.id),
  );
  const selectedVersions = versions.filter(
    (version) =>
      selectedArtifactIds.has(version.artifactId) ||
      versionIds.has(version.id),
  );
  return { artifacts: selectedArtifacts, versions: selectedVersions };
}

function gzipJson(value: unknown): Uint8Array {
  return gzipSync(new TextEncoder().encode(JSON.stringify(value)));
}

function compactPayload(compact: CompactSave): CompactSave {
  return {
    slot: {
      name: compact.slot.name,
      updatedAt: compact.slot.updatedAt,
      revision: compact.slot.revision,
    },
    save: compact.save,
    studio: compact.studio,
  };
}

export function encodeSaveFile(file: SaveFile): Uint8Array {
  const referenced = referencedForSave(
    file.snapshot.save.id,
    file.snapshot.studio,
    file.artifacts,
    file.versions,
  );
  const validated = asBundleError(() =>
    validateParsedSaveFile({
      format: file.format,
      version: file.version,
      snapshot: compactPayload(file.snapshot),
      artifacts: referenced.artifacts,
      versions: referenced.versions,
    }),
  );
  return gzipJson(validated);
}

export function encodeProfileBundle(bundle: ProfileBundle): Uint8Array {
  const validated = asBundleError(() =>
    validateProfileBundle({
      format: bundle.format,
      version: bundle.version,
      name: bundle.name,
      activeSaveId: bundle.activeSaveId,
      saves: bundle.saves.map(compactPayload),
      artifacts: bundle.artifacts,
      versions: bundle.versions,
    }),
  );
  return gzipJson(validated);
}

function inflateBounded(bytes: Uint8Array, maxDecodedBytes: number): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let finished = false;
  const stream = new Gunzip((chunk, final) => {
    total += chunk.length;
    if (total > maxDecodedBytes)
      throw new BundleError(
        "too_large",
        `decoded bundle exceeds ${maxDecodedBytes} bytes`,
      );
    if (chunk.length > 0) chunks.push(chunk.slice());
    if (final) finished = true;
  });
  const CHUNK = 16 * 1024;
  try {
    if (bytes.length === 0) stream.push(bytes, true);
    else {
      for (let offset = 0; offset < bytes.length; offset += CHUNK) {
        const end = Math.min(bytes.length, offset + CHUNK);
        stream.push(bytes.subarray(offset, end), end === bytes.length);
      }
    }
  } catch (error) {
    if (error instanceof BundleError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new BundleError(
      "invalid_bundle",
      `invalid bundle: gzip data is malformed (${message})`,
    );
  }
  if (!finished)
    invalidBundle("gzip stream is incomplete or has no completed member");
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function decodeEnvelope(bytes: Uint8Array, limits?: BundleLimits): unknown {
  if (!(bytes instanceof Uint8Array))
    return invalidBundle("bundle bytes must be a Uint8Array");
  const maxCompressed =
    limits?.maxCompressedBytes ?? MAX_COMPRESSED_BYTES;
  const maxDecoded = limits?.maxDecodedBytes ?? MAX_DECODED_BYTES;
  if (bytes.length > maxCompressed)
    throw new BundleError(
      "too_large",
      `bundle is ${bytes.length} bytes; compressed limit is ${maxCompressed}`,
    );
  const decoded = inflateBounded(bytes, maxDecoded);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(decoded);
  } catch {
    return invalidBundle("content is not valid UTF-8");
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return invalidBundle(`content is not valid JSON (${message})`);
  }
}

export function decodeSaveFile(
  bytes: Uint8Array,
  limits?: BundleLimits,
): SaveFile {
  return asBundleError(() =>
    validateParsedSaveFile(decodeEnvelope(bytes, limits)),
  );
}

export function decodeProfileBundle(
  bytes: Uint8Array,
  limits?: BundleLimits,
): ProfileBundle {
  return validateProfileBundle(decodeEnvelope(bytes, limits));
}
