export const PROVIDER_ENV_NAMES = [
  "DEEPSEEK_API_KEY",
  "OPENAI_API_KEY",
  "MANIFEST_API_KEY",
  "STUDIO_PROVIDER_KEY",
  "HARDLY_AI_PROVIDER",
] as const;

export function assertNoProviderEnv(
  env: Record<string, string | undefined>,
): void {
  const found = PROVIDER_ENV_NAMES.filter((name) => {
    const value = env[name];
    return typeof value === "string" && value.trim() !== "";
  });
  if (found.length > 0) {
    throw new Error(
      "Hosted HardlyDeveloping refuses provider configuration: " +
        found.join(", ") +
        " must not be set.",
    );
  }
}
