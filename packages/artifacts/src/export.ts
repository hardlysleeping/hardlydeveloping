import { strToU8, zipSync } from "fflate";
import {
  parseArtifactVersion,
  type ArtifactVersionRecord,
} from "../../contracts/src/index.ts";
import { validateArtifactFiles } from "./manifest.ts";
import { sha256Hex } from "./sha256.ts";

const CREDENTIAL_PATTERN =
  /(?:api[_-]?key|secret[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|password|passwd|bearer\s+[a-z0-9._-]{12,})/i;

export type PortablePackage = Readonly<{
  version: ArtifactVersionRecord;
  files: Readonly<Record<string, string>>;
  zip: Uint8Array;
}>;

function assertNoCredentials(files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) {
    if (CREDENTIAL_PATTERN.test(content))
      throw Error(
        `Portable export rejected: ${name} looks like it contains a credential or secret`,
      );
  }
}

/**
 * Package one immutable artifact version as a standalone static site.
 * Only allowlisted source paths plus README.md and manifest.json are written;
 * no game runtime, clock, network endpoint or credential is included.
 */
export function portablePackage(versionValue: unknown): PortablePackage {
  const version = parseArtifactVersion(versionValue);
  const validated = validateArtifactFiles(version.files);
  if (validated.digest !== version.digest)
    throw Error("Artifact version digest does not match its files");
  if (
    validated.manifest.totalBytes !== version.manifest.totalBytes ||
    validated.manifest.fileNames.join("\n") !==
      version.manifest.fileNames.join("\n")
  )
    throw Error("Artifact version manifest does not match its files");

  const encoder = new TextEncoder();
  const manifest = {
    schemaVersion: 1,
    format: "hardlydeveloping-portable-static-v1",
    artifactId: version.artifactId,
    versionId: version.id,
    digest: version.digest,
    entry: "index.html",
    files: version.manifest.fileNames.map((name) => ({
      name,
      bytes: encoder.encode(version.files[name]).length,
      sha256: sha256Hex(version.files[name]),
    })),
    provenance: version.provenance,
    dataSchemaVersion: version.dataSchemaVersion,
  };
  const readme = `# ${version.id}

Portable static starter exported from HardlyDeveloping.

## Run it yourself

Open \`index.html\` in a browser, or serve this folder with any static file
server. It needs no game runtime, account, build step or network connection.

Files:
${version.manifest.fileNames.map((name) => `- \`${name}\``).join("\n")}
- \`README.md\`
- \`manifest.json\` (version, digest, file hashes and provenance)

Digest: \`${version.digest}\`
`;
  const files: Record<string, string> = {
    ...version.files,
    "README.md": readme,
    "manifest.json": JSON.stringify(manifest, null, 2) + "\n",
  };
  assertNoCredentials(files);
  const zip = zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, data]) => [name, strToU8(data)]),
    ),
    { level: 6 },
  );
  return Object.freeze({
    version,
    files: Object.freeze(files),
    zip,
  });
}

export function portableZip(version: unknown): Uint8Array {
  return portablePackage(version).zip;
}
