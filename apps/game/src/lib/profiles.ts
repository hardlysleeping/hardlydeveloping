/**
 * Active profile selection persisted for the next browser visit.
 * Storage access is best-effort so private modes and tests never throw.
 */

export const ACTIVE_PROFILE_KEY = "hardlydeveloping.profile.active";

export function readActiveProfileId(): string | null {
  try {
    const value = globalThis.localStorage?.getItem(ACTIVE_PROFILE_KEY);
    return typeof value === "string" && value.trim().length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writeActiveProfileId(id: string | null): void {
  try {
    if (id === null) globalThis.localStorage?.removeItem(ACTIVE_PROFILE_KEY);
    else globalThis.localStorage?.setItem(ACTIVE_PROFILE_KEY, id);
  } catch {
    /* Browser storage may be disabled or full. */
  }
}
