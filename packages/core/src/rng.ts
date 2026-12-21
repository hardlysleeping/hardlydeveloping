export const UINT32_MAX = 0xffffffff;

function uint32(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > UINT32_MAX)
    throw Error(`${label} must be an integer between 0 and ${UINT32_MAX}`);
  return value >>> 0;
}

/** Validate and normalize a game seed to unsigned 32-bit. */
export function normalizeSeed(seed: number): number {
  return uint32(seed, "Seed");
}

/** Validate a stored RNG state as unsigned 32-bit. */
export function normalizeRngState(state: number): number {
  return uint32(state, "RNG state");
}

/** One deterministic LCG step (Numerical Recipes constants). */
export function nextRng(state: number): number {
  const current = normalizeRngState(state);
  return (Math.imul(current, 1664525) + 1013904223) >>> 0;
}
