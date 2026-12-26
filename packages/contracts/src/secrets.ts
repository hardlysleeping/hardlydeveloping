import { fail } from "./validation.ts";

/** Raw API keys and secrets must never enter local saves or backups. */
export const SECRET_KEY_PATTERN =
  /^(?:api[_-]?key|apikey|secret|secret[_-]?key|private[_-]?key|access[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd)$/i;

export function scanSecrets(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanSecrets(item, `${path}[${index}]`));
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, nested] of Object.entries(value)) {
    if (SECRET_KEY_PATTERN.test(key))
      fail(
        "invalid_value",
        `${path}.${key}`,
        "raw API keys and secrets must not be stored in local records",
      );
    scanSecrets(nested, `${path}.${key}`);
  }
}
