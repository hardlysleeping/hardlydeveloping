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

export const CACHED_AUTH_USER_KEY = "hardlydeveloping.account.user";

export type CachedAuthUser = { id: string; email: string };

/** Last confirmed account identity, kept so offline sessions can still show status. */
export function readCachedAuthUser(): CachedAuthUser | null {
  try {
    const raw = globalThis.localStorage?.getItem(CACHED_AUTH_USER_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const id = (parsed as { id?: unknown }).id;
    const email = (parsed as { email?: unknown }).email;
    if (typeof id !== "string" || typeof email !== "string") return null;
    if (!id.trim() || !email.trim()) return null;
    return { id, email };
  } catch {
    return null;
  }
}

export function writeCachedAuthUser(user: CachedAuthUser | null): void {
  try {
    if (user === null) {
      globalThis.localStorage?.removeItem(CACHED_AUTH_USER_KEY);
      return;
    }
    globalThis.localStorage?.setItem(
      CACHED_AUTH_USER_KEY,
      JSON.stringify({ id: user.id, email: user.email }),
    );
  } catch {
    /* Browser storage may be disabled or full. */
  }
}
