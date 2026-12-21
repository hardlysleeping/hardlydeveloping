/**
 * Player display and accessibility preferences.
 *
 * These settings are presentation-only: they never touch simulation state or
 * save checksums. Persistence is best-effort localStorage, guarded so tests and
 * server rendering can call these helpers without a browser.
 */

export type DisplaySettings = Readonly<{
  theme: "mint" | "night";
  reducedMotion: boolean;
  muted: boolean;
}>;

export type SettingsStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

export const SETTINGS_STORAGE_KEY = "hardlydeveloping.settings.v1";

export function defaultSettings(
  reducedMotionPreferred = false,
): DisplaySettings {
  return Object.freeze({
    theme: "mint" as const,
    reducedMotion: reducedMotionPreferred === true,
    muted: true,
  });
}

export function normalizeSettings(
  value: unknown,
  fallback: DisplaySettings,
): DisplaySettings {
  const source =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const theme =
    source.theme === "mint" || source.theme === "night"
      ? source.theme
      : fallback.theme;
  const reducedMotion =
    typeof source.reducedMotion === "boolean"
      ? source.reducedMotion
      : fallback.reducedMotion;
  const muted =
    typeof source.muted === "boolean" ? source.muted : fallback.muted;
  return Object.freeze({ theme, reducedMotion, muted });
}

function detectReducedMotion(): boolean {
  try {
    return (
      typeof globalThis.matchMedia === "function" &&
      globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}

function browserStorage(): SettingsStorage | null {
  try {
    if (typeof globalThis.localStorage === "undefined") return null;
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function storageFor(
  explicit: SettingsStorage | null | undefined,
): SettingsStorage | null {
  return explicit === undefined ? browserStorage() : explicit;
}

export function loadSettings(
  storage?: SettingsStorage | null,
  fallback?: DisplaySettings,
): DisplaySettings {
  const base = fallback ?? defaultSettings(detectReducedMotion());
  const store = storageFor(storage);
  if (!store) return base;
  try {
    const raw = store.getItem(SETTINGS_STORAGE_KEY);
    if (raw === null || raw === undefined) return base;
    const parsed: unknown = JSON.parse(raw);
    return normalizeSettings(parsed, base);
  } catch {
    return base;
  }
}

export function saveSettings(
  settings: DisplaySettings,
  storage?: SettingsStorage | null,
): DisplaySettings {
  const normalized = normalizeSettings(settings, settings);
  const store = storageFor(storage);
  if (!store) return normalized;
  try {
    store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Persistence is best-effort; the in-memory choice still applies.
  }
  return normalized;
}
