import { assertNoProviderEnv } from "./config.ts";
import { createCloudServer } from "./server.ts";

function parsePort(value: string | undefined): number {
  const raw = value?.trim() || "8080";
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  return port;
}

function parseBoolean(value: string | undefined): boolean | undefined {
  const raw = value?.trim().toLowerCase();
  if (!raw) return undefined;
  if (["1", "true", "yes", "on"].includes(raw)) return true;
  if (["0", "false", "no", "off"].includes(raw)) return false;
  throw new Error("COOKIE_SECURE must be true or false.");
}

function parseTrustProxy(value: string | undefined): boolean {
  const raw = value?.trim().toLowerCase();
  return raw === "1" || raw === "true";
}

if (import.meta.main) {
  assertNoProviderEnv(process.env);
  const port = parsePort(process.env.PORT);
  const dataDir = process.env.DATA_DIR?.trim() || "/data";
  const publicOrigin = process.env.PUBLIC_ORIGIN?.trim() || undefined;
  const secureCookies = parseBoolean(process.env.COOKIE_SECURE);
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  const cloud = createCloudServer({
    dataDir,
    publicOrigin,
    secureCookies,
    trustProxy,
  });
  cloud.server.listen(port, () => {
    console.log("HardlyDeveloping hosted server listening on port " + port);
  });
  const shutdown = () => {
    void cloud.close().finally(() => process.exit(0));
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
