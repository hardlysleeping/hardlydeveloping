import {
  loadPacks,
  parsePackManifest,
  type LoadedPacks,
  type PackHookHandler,
  type PackManifest,
} from "../packages/contracts/src/index.ts";
import { base } from "./base/index.ts";
import { market } from "./weekend-market/index.ts";

/**
 * Local trusted pack registry. The manifests mirror the typed starter packs and
 * declare their contribution namespaces; downloads stay data-only, while rule
 * hooks must name handlers registered here by trusted code.
 */

export const baseManifest: PackManifest = parsePackManifest({
  id: base.id,
  version: base.version,
  api: base.api,
  requires: [],
  stateVersion: 1,
  contributes: { ideas: base.ideas.map((idea) => idea.id) },
  hooks: {},
  priority: 0,
});

export const weekendManifest: PackManifest = parsePackManifest({
  id: market.id,
  version: market.version,
  api: market.api,
  requires: ["base"],
  stateVersion: 1,
  contributes: { ideas: market.ideas.map((idea) => idea.id) },
  hooks: {},
  priority: 0,
});

/**
 * Optional procedural art mappings. Nothing requires this pack: removing it
 * falls back to the base renderer and leaves play, saves and replay intact.
 */
export const artManifest: PackManifest = parsePackManifest({
  id: "starter-art",
  version: "1.0.0",
  api: 1,
  requires: [],
  stateVersion: 1,
  contributes: {
    art: ["starter-art.room-css", "starter-art.portrait-fallback"],
  },
  hooks: {},
  priority: -10,
});

/** Default manifests in their declared dependency order. */
export const defaultManifests: readonly PackManifest[] = [
  baseManifest,
  weekendManifest,
  artManifest,
];

export function loadDefaultPacks(
  options: {
    includeWeekend?: boolean;
    includeOptionalArt?: boolean;
    handlers?: Readonly<Record<string, PackHookHandler>>;
  } = {},
): LoadedPacks {
  const {
    includeWeekend = true,
    includeOptionalArt = true,
    handlers = {},
  } = options;
  const manifests: PackManifest[] = [baseManifest];
  if (includeWeekend) manifests.push(weekendManifest);
  if (includeOptionalArt) manifests.push(artManifest);
  return loadPacks(manifests, handlers);
}
