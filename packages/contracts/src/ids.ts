/**
 * Shared ID conventions for HardlyDeveloping records.
 * Entity IDs carry a stable kind prefix; content IDs are namespaced by pack.
 */

export const ID_PREFIXES = {
  save: "save",
  company: "cmp",
  staff: "stf",
  location: "loc",
  property: "prp",
  project: "prj",
  contract: "ctr",
  ledger: "led",
  buildJob: "job",
  artifact: "art",
  version: "ver",
  template: "tpl",
  listing: "lst",
  research: "res",
} as const;

export type IdKind = keyof typeof ID_PREFIXES;

export const ID_PATTERN = /^[a-z]+_[a-z0-9][a-z0-9_-]*$/;
export const PACK_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const SLUG_PATTERN = /^[a-z][a-z0-9-]{0,47}$/;
export const PACK_CONTENT_ID_PATTERN =
  /^[a-z0-9][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,47}$/;

export function isPrefixedId(
  value: unknown,
  kind: IdKind,
): value is string {
  if (typeof value !== "string" || value.length > 80) return false;
  return (
    value.startsWith(ID_PREFIXES[kind] + "_") && ID_PATTERN.test(value)
  );
}

export function isPackId(value: unknown): value is string {
  return typeof value === "string" && PACK_ID_PATTERN.test(value);
}

/** Content IDs are always `<packId>.<slug>` so packs stay namespaced. */
export function isNamespacedContentId(
  value: unknown,
  packId?: string,
): value is string {
  if (typeof value !== "string" || !PACK_CONTENT_ID_PATTERN.test(value))
    return false;
  if (packId !== undefined && !value.startsWith(packId + ".")) return false;
  return true;
}

export function packOfContentId(contentId: string): string {
  const dot = contentId.indexOf(".");
  if (dot <= 0) throw Error("Invalid content ID: " + contentId);
  return contentId.slice(0, dot);
}
