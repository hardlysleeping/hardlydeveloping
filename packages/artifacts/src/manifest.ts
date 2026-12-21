import {
  MAX_ARTIFACT_BYTES,
  MAX_ARTIFACT_FILES,
  SAFE_ARTIFACT_FILE_PATTERN,
  parseArtifact,
  parseArtifactVersion,
  type ArtifactManifest,
  type ArtifactProfile,
  type ArtifactProvenance,
  type ArtifactRecord,
  type ArtifactVersionRecord,
} from "../../contracts/src/index.ts";
import { sha256Hex } from "./sha256.ts";

export type ArtifactFiles = Record<string, string>;

export type ValidatedArtifact = Readonly<{
  files: ArtifactFiles;
  manifest: ArtifactManifest;
  digest: string;
  totalBytes: number;
}>;

function fail(message: string): never {
  throw Error(message);
}

/**
 * Validate source files before they enter an artifact version or preview.
 * Only allowlisted virtual paths are accepted; there is no package manager,
 * shell or host path access, and the total payload is bounded.
 */
export function validateArtifactFiles(
  raw: unknown,
  options: { requireEntry?: boolean } = {},
): ValidatedArtifact {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    fail("Artifact files must be an object mapping safe paths to text");
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) fail("Artifact must contain at least one file");
  if (entries.length > MAX_ARTIFACT_FILES)
    fail(
      `Artifact has ${entries.length} files; limit is ${MAX_ARTIFACT_FILES}`,
    );
  const encoder = new TextEncoder();
  const files: ArtifactFiles = {};
  let totalBytes = 0;
  for (const [name, value] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (typeof name !== "string" || !SAFE_ARTIFACT_FILE_PATTERN.test(name))
      fail(
        `Disallowed artifact path ${JSON.stringify(name)}; only index.html, style.css, app.js and assets/<safe-name>.(svg|png|jpg|jpeg|webp|css|js|json) are allowed`,
      );
    if (typeof value !== "string" || value.length === 0)
      fail(`Artifact file ${name} must be non-empty text`);
    const bytes = encoder.encode(value).length;
    if (bytes > MAX_ARTIFACT_BYTES)
      fail(
        `Artifact file ${name} is ${bytes} bytes; limit is ${MAX_ARTIFACT_BYTES}`,
      );
    totalBytes += bytes;
    files[name] = value;
  }
  if (totalBytes > MAX_ARTIFACT_BYTES)
    fail(`Artifact is ${totalBytes} bytes; limit is ${MAX_ARTIFACT_BYTES}`);
  if (options.requireEntry !== false && !Object.hasOwn(files, "index.html"))
    fail("Artifact entry index.html is required");
  const fileNames = Object.keys(files).sort();
  const canonical = JSON.stringify(
    fileNames.map((name) => [name, files[name]]),
  );
  return Object.freeze({
    files: Object.freeze(files),
    manifest: Object.freeze({
      entry: "index.html" as const,
      fileNames: Object.freeze(fileNames) as unknown as string[],
      totalBytes,
    }),
    digest: sha256Hex(canonical),
    totalBytes,
  });
}

export function artifactVersionInput(input: {
  id: string;
  artifactId: string;
  parentVersionId?: string | null;
  files: unknown;
  provenance: ArtifactProvenance;
  editableFields?: string[];
  evidenceRefs?: string[];
}): ArtifactVersionRecord {
  const validated = validateArtifactFiles(input.files);
  const record = {
    schemaVersion: 1 as const,
    id: input.id,
    artifactId: input.artifactId,
    parentVersionId: input.parentVersionId ?? null,
    digest: validated.digest,
    files: validated.files,
    provenance: input.provenance,
    manifest: validated.manifest,
    dataSchemaVersion: 1,
    editableFields: input.editableFields ?? [],
    evidenceRefs: input.evidenceRefs ?? [],
  };
  // Runtime contract parse rejects malformed provenance, missing starter files
  // and secret-like shapes before persistence sees the record.
  return parseArtifactVersion(record);
}

export function artifactInput(input: {
  id: string;
  title: string;
  profile: ArtifactProfile;
  createdAtDay: number;
  ownerSaveId: string | null;
  parentArtifactId?: string | null;
}): ArtifactRecord {
  return parseArtifact({
    schemaVersion: 1,
    id: input.id,
    title: input.title,
    profile: input.profile,
    createdAtDay: input.createdAtDay,
    parentArtifactId: input.parentArtifactId ?? null,
    latestVersionId: null,
    ownerSaveId: input.ownerSaveId,
  });
}
