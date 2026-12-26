import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BundleError,
  MAX_COMPRESSED_BYTES,
  decodeProfileBundle,
} from "../../../packages/persistence/src/codec.ts";
import {
  hashPassword,
  hashToken,
  newSessionToken,
  normalizeEmail,
  verifyPassword,
} from "./auth.ts";
import { CloudStore } from "./store.ts";
import { readStatic, staticHeaders } from "../../gateway/src/static.ts";

const SESSION_COOKIE = "hd_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 32 * 1024;
const PROFILE_NAME_MAX_LENGTH = 80;
const PROFILE_ROUTE = /^\/api\/profiles\/([^/]+)(\/sync)?$/;
const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 200;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DEFAULT_RATE_LIMIT = { maxAttempts: 30, windowMs: 15 * 60 * 1000 };

export interface RateLimitOptions {
  maxAttempts: number;
  windowMs: number;
}

export interface CloudServerOptions {
  dataDir: string;
  distDir?: string;
  publicOrigin?: string;
  secureCookies?: boolean;
  trustProxy?: boolean;
  now?: () => number;
  rateLimit?: RateLimitOptions;
}

export interface CloudServerHandle {
  server: Server;
  store: CloudStore;
  close: () => Promise<void>;
}

function sameOrigin(
  req: IncomingMessage,
  configuredOrigin: string | undefined,
  secure: boolean,
): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin !== "string" || !origin) return false;
  if (configuredOrigin) return origin === configuredOrigin;
  if (typeof host !== "string" || !host) return false;
  const scheme = secure ? "https" : "http";
  return origin === `${scheme}://${host}`;
}

function clientAddress(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = req.headers["x-forwarded-for"];
    const raw = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
    if (typeof raw === "string") {
      for (const part of raw.split(",")) {
        const address = part.trim();
        if (address) return address;
      }
    }
  }
  return req.socket.remoteAddress ?? "unknown";
}

function parseSessionToken(req: IncomingMessage): string | undefined {
  const header = req.headers.cookie;
  if (typeof header !== "string" || !header) return undefined;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const name = trimmed.slice(0, eq).trim();
    if (name !== SESSION_COOKIE) continue;
    const value = trimmed.slice(eq + 1).trim();
    if (value) return value;
  }
  return undefined;
}

function sessionCookie(token: string, now: number, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    `Expires=${new Date(now + SESSION_TTL_MS).toUTCString()}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function clearSessionCookie(secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

type BodyRead =
  { ok: true; body: Buffer } | { ok: false; code: "too_large" | "read_error" };

function readBody(req: IncomingMessage, limit: number): Promise<BodyRead> {
  return new Promise((resolve) => {
    const declaredHeader = req.headers["content-length"];
    const declared =
      typeof declaredHeader === "string" ? Number(declaredHeader) : Number.NaN;
    if (Number.isFinite(declared) && declared > limit) {
      req.resume();
      resolve({ ok: false, code: "too_large" });
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const finish = (result: BodyRead) => {
      if (settled) return;
      settled = true;
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
      resolve(result);
    };
    const onData = (chunk: Buffer | string) => {
      const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      size += buffer.length;
      if (size > limit) {
        req.resume();
        finish({ ok: false, code: "too_large" });
        return;
      }
      chunks.push(buffer);
    };
    const onEnd = () => finish({ ok: true, body: Buffer.concat(chunks) });
    const onError = () => finish({ ok: false, code: "read_error" });
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });
}

function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_PATTERN.test(email);
}

function parseProfileName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > PROFILE_NAME_MAX_LENGTH)
    return undefined;
  return trimmed;
}

function parseBaseRevision(value: string | undefined): number | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return undefined;
  return parsed;
}

function isUniqueEmailError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /UNIQUE constraint failed: users\.email/i.test(error.message)
  );
}

export function createCloudServer(
  options: CloudServerOptions,
): CloudServerHandle {
  const now = options.now ?? (() => Date.now());
  const distDir =
    options.distDir ??
    fileURLToPath(new URL("../../game/dist", import.meta.url));
  const configuredOrigin = options.publicOrigin
    ? options.publicOrigin.replace(/\/+$/, "")
    : undefined;
  const secure =
    options.secureCookies === true ||
    Boolean(configuredOrigin?.toLowerCase().startsWith("https://"));
  const trustProxy = options.trustProxy === true;
  const rateLimit = {
    maxAttempts:
      options.rateLimit?.maxAttempts ?? DEFAULT_RATE_LIMIT.maxAttempts,
    windowMs: options.rateLimit?.windowMs ?? DEFAULT_RATE_LIMIT.windowMs,
  };

  mkdirSync(options.dataDir, { recursive: true });
  const store = new CloudStore(
    join(options.dataDir, "hardlydeveloping.sqlite"),
  );

  const rateBuckets = new Map<string, { windowStart: number; count: number }>();
  const rateLimited = (req: IncomingMessage, nowMs: number) => {
    const ip = clientAddress(req, trustProxy);
    let bucket = rateBuckets.get(ip);
    if (
      !bucket ||
      nowMs < bucket.windowStart ||
      nowMs - bucket.windowStart >= rateLimit.windowMs
    ) {
      if (rateBuckets.size > 2048) {
        for (const [key, entry] of rateBuckets) {
          if (nowMs - entry.windowStart >= rateLimit.windowMs)
            rateBuckets.delete(key);
        }
      }
      bucket = { windowStart: nowMs, count: 0 };
      rateBuckets.set(ip, bucket);
    }
    bucket.count += 1;
    if (bucket.count > rateLimit.maxAttempts) {
      const retryAfter = Math.max(
        1,
        Math.ceil((bucket.windowStart + rateLimit.windowMs - nowMs) / 1000),
      );
      return { limited: true as const, retryAfter };
    }
    return { limited: false as const, retryAfter: 0 };
  };

  const replyJson = (
    res: ServerResponse,
    status: number,
    payload: unknown,
    headers?: Record<string, string>,
  ) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    });
    res.end(JSON.stringify(payload));
  };

  const sendError = (
    res: ServerResponse,
    status: number,
    code: string,
    message: string,
    headers?: Record<string, string>,
  ) => {
    replyJson(res, status, { error: { code, message } }, headers);
  };

  const requireOrigin = (
    req: IncomingMessage,
    res: ServerResponse,
  ): boolean => {
    if (sameOrigin(req, configuredOrigin, secure)) return true;
    req.resume();
    sendError(res, 403, "origin_rejected", "Request origin is not allowed.");
    return false;
  };

  const readJson = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<Record<string, unknown> | null> => {
    const contentTypeHeader = req.headers["content-type"];
    const contentType =
      typeof contentTypeHeader === "string"
        ? (contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "")
        : "";
    if (contentType !== "application/json") {
      req.resume();
      sendError(
        res,
        415,
        "unsupported_media_type",
        "Content-Type must be application/json.",
      );
      return null;
    }
    const result = await readBody(req, MAX_BODY_BYTES);
    if (!result.ok) {
      if (result.code === "too_large") {
        sendError(res, 413, "payload_too_large", "Request body is too large.");
      } else {
        sendError(res, 400, "invalid_request", "Could not read request body.");
      }
      return null;
    }
    if (result.body.length === 0) return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.body.toString("utf8"));
    } catch {
      sendError(res, 400, "invalid_json", "Request body must be valid JSON.");
      return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      sendError(
        res,
        400,
        "invalid_json",
        "Request body must be a JSON object.",
      );
      return null;
    }
    return parsed as Record<string, unknown>;
  };

  const readOptionalJson = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> => {
    const contentTypeHeader = req.headers["content-type"];
    if (typeof contentTypeHeader !== "string" || !contentTypeHeader.trim()) {
      req.resume();
      return true;
    }
    return (await readJson(req, res)) !== null;
  };

  const currentUser = (req: IncomingMessage) => {
    const token = parseSessionToken(req);
    if (!token) return undefined;
    return store.sessionUser(hashToken(token), now());
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");

    const method = (req.method ?? "GET").toUpperCase();
    const path = (req.url ?? "/").split("?")[0] ?? "/";

    const credentialAttempt =
      (method === "POST" &&
        (path === "/api/auth/signup" || path === "/api/auth/login")) ||
      (method === "DELETE" && path === "/api/account");
    if (credentialAttempt) {
      const limit = rateLimited(req, now());
      if (limit.limited) {
        req.resume();
        replyJson(
          res,
          429,
          {
            error: {
              code: "rate_limited",
              message: "Too many attempts. Try again later.",
            },
          },
          { "Retry-After": String(limit.retryAfter) },
        );
        return;
      }
    }

    if (path === "/api/health") {
      if (method !== "GET" && method !== "HEAD") {
        sendError(res, 405, "method_not_allowed", "Method not allowed.");
        return;
      }
      if (method === "HEAD") {
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end();
        return;
      }
      replyJson(res, 200, { ok: true });
      return;
    }

    if (path === "/api/auth/signup") {
      if (method !== "POST") {
        sendError(res, 405, "method_not_allowed", "Method not allowed.");
        return;
      }
      if (!requireOrigin(req, res)) return;
      const body = await readJson(req, res);
      if (!body) return;
      if (typeof body.email !== "string") {
        sendError(res, 400, "invalid_email", "Enter a valid email address.");
        return;
      }
      const email = normalizeEmail(body.email);
      if (!isValidEmail(email)) {
        sendError(res, 400, "invalid_email", "Enter a valid email address.");
        return;
      }
      if (
        typeof body.password !== "string" ||
        body.password.length < PASSWORD_MIN_LENGTH ||
        body.password.length > PASSWORD_MAX_LENGTH
      ) {
        sendError(
          res,
          400,
          "invalid_password",
          "Password must be at least 10 characters.",
        );
        return;
      }
      if (store.findUserByEmail(email)) {
        sendError(
          res,
          409,
          "email_taken",
          "An account with this email already exists.",
        );
        return;
      }
      const passwordHash = await hashPassword(body.password);
      const token = newSessionToken();
      const createdAt = now();
      const expiresAt = createdAt + SESSION_TTL_MS;
      let user: { id: string; email: string; createdAt: number };
      try {
        user = store.createAccount(
          email,
          passwordHash,
          hashToken(token),
          createdAt,
          expiresAt,
        );
      } catch (error) {
        if (isUniqueEmailError(error)) {
          sendError(
            res,
            409,
            "email_taken",
            "An account with this email already exists.",
          );
          return;
        }
        throw error;
      }
      replyJson(
        res,
        201,
        { id: user.id, email: user.email },
        {
          "Set-Cookie": sessionCookie(token, createdAt, secure),
        },
      );
      return;
    }

    if (path === "/api/auth/login") {
      if (method !== "POST") {
        sendError(res, 405, "method_not_allowed", "Method not allowed.");
        return;
      }
      if (!requireOrigin(req, res)) return;
      const body = await readJson(req, res);
      if (!body) return;
      if (typeof body.email !== "string" || typeof body.password !== "string") {
        sendError(
          res,
          400,
          "invalid_request",
          "Email and password are required.",
        );
        return;
      }
      const email = normalizeEmail(body.email);
      const user = isValidEmail(email)
        ? store.findUserByEmail(email)
        : undefined;
      const valid = user
        ? await verifyPassword(body.password, user.passwordHash)
        : false;
      if (!user || !valid) {
        replyJson(res, 401, {
          error: {
            code: "invalid_credentials",
            message: "Invalid email or password.",
          },
        });
        return;
      }
      const token = newSessionToken();
      const createdAt = now();
      store.createSession(
        user.id,
        hashToken(token),
        createdAt,
        createdAt + SESSION_TTL_MS,
      );
      replyJson(
        res,
        200,
        { id: user.id, email: user.email },
        {
          "Set-Cookie": sessionCookie(token, createdAt, secure),
        },
      );
      return;
    }

    if (path === "/api/auth/logout") {
      if (method !== "POST") {
        sendError(res, 405, "method_not_allowed", "Method not allowed.");
        return;
      }
      if (!requireOrigin(req, res)) return;
      if (!(await readJson(req, res))) return;
      const token = parseSessionToken(req);
      if (token) store.deleteSession(hashToken(token));
      res.writeHead(204, {
        "Cache-Control": "no-store",
        "Set-Cookie": clearSessionCookie(secure),
      });
      res.end();
      return;
    }

    if (path === "/api/auth/me") {
      if (method !== "GET") {
        sendError(res, 405, "method_not_allowed", "Method not allowed.");
        return;
      }
      const user = currentUser(req);
      if (!user) {
        sendError(res, 401, "unauthorized", "Not signed in.");
        return;
      }
      replyJson(res, 200, { id: user.id, email: user.email });
      return;
    }

    if (path === "/api/account") {
      if (method !== "DELETE") {
        sendError(res, 405, "method_not_allowed", "Method not allowed.");
        return;
      }
      if (!requireOrigin(req, res)) return;
      const body = await readJson(req, res);
      if (!body) return;
      const token = parseSessionToken(req);
      const user = token
        ? store.sessionUser(hashToken(token), now())
        : undefined;
      if (!token || !user) {
        sendError(res, 401, "unauthorized", "Not signed in.");
        return;
      }
      if (typeof body.password !== "string" || body.password.length === 0) {
        sendError(res, 400, "invalid_password", "Password is required.");
        return;
      }
      const valid = await verifyPassword(body.password, user.passwordHash);
      if (!valid) {
        replyJson(res, 401, {
          error: { code: "invalid_credentials", message: "Invalid password." },
        });
        return;
      }
      store.deleteAccount(user.id);
      res.writeHead(204, {
        "Cache-Control": "no-store",
        "Set-Cookie": clearSessionCookie(secure),
      });
      res.end();
      return;
    }

    if (path === "/api/profiles") {
      if (method !== "GET" && method !== "POST") {
        sendError(res, 405, "method_not_allowed", "Method not allowed.");
        return;
      }
      const user = currentUser(req);
      if (!user) {
        req.resume();
        sendError(res, 401, "unauthorized", "Not signed in.");
        return;
      }
      if (method === "GET") {
        replyJson(res, 200, { profiles: store.listProfiles(user.id) });
        return;
      }
      if (!requireOrigin(req, res)) return;
      const body = await readJson(req, res);
      if (!body) return;
      const name = parseProfileName(body.name);
      if (!name) {
        sendError(
          res,
          400,
          "invalid_name",
          "Profile name must be 1 to 80 characters.",
        );
        return;
      }
      replyJson(res, 201, store.createProfile(user.id, name, now()));
      return;
    }

    const profileMatch = PROFILE_ROUTE.exec(path);
    if (profileMatch) {
      const profileId = profileMatch[1] ?? "";
      const isSync = profileMatch[2] === "/sync";
      const user = currentUser(req);
      if (!user) {
        req.resume();
        sendError(res, 401, "unauthorized", "Not signed in.");
        return;
      }

      if (isSync) {
        if (method === "GET") {
          const snapshot = store.getSync(user.id, profileId);
          if (!snapshot || snapshot.revision <= 0) {
            sendError(res, 404, "not_found", "Profile sync not found.");
            return;
          }
          res.writeHead(200, {
            "Content-Type": "application/gzip",
            "Content-Length": String(snapshot.payload.byteLength),
            "Cache-Control": "no-store",
            "X-Hardly-Revision": String(snapshot.revision),
          });
          res.end(Buffer.from(snapshot.payload));
          return;
        }
        if (method !== "PUT") {
          sendError(res, 405, "method_not_allowed", "Method not allowed.");
          return;
        }
        if (!requireOrigin(req, res)) return;
        const profile = store.getProfile(user.id, profileId);
        if (!profile) {
          req.resume();
          sendError(res, 404, "not_found", "Profile not found.");
          return;
        }
        const contentTypeHeader = req.headers["content-type"];
        const contentType =
          typeof contentTypeHeader === "string"
            ? (contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "")
            : "";
        if (contentType !== "application/gzip") {
          req.resume();
          sendError(
            res,
            415,
            "unsupported_media_type",
            "Content-Type must be application/gzip.",
          );
          return;
        }
        const baseHeader = req.headers["x-hardly-base-revision"];
        const baseRevision = parseBaseRevision(
          Array.isArray(baseHeader) ? baseHeader[0] : baseHeader,
        );
        if (baseRevision === undefined) {
          req.resume();
          sendError(
            res,
            400,
            "invalid_base_revision",
            "X-Hardly-Base-Revision must be a non-negative integer.",
          );
          return;
        }
        const result = await readBody(req, MAX_COMPRESSED_BYTES);
        if (!result.ok) {
          if (result.code === "too_large") {
            sendError(
              res,
              413,
              "bundle_too_large",
              "Profile bundle exceeds the hosted size limit.",
            );
          } else {
            sendError(
              res,
              400,
              "invalid_request",
              "Could not read request body.",
            );
          }
          return;
        }
        const payload = new Uint8Array(result.body);
        try {
          decodeProfileBundle(payload);
        } catch (error) {
          if (error instanceof BundleError) {
            if (error.code === "too_large") {
              sendError(
                res,
                413,
                "bundle_too_large",
                "Profile bundle exceeds the hosted size limit.",
              );
            } else {
              sendError(
                res,
                400,
                "invalid_bundle",
                "Profile bundle is invalid.",
              );
            }
            return;
          }
          throw error;
        }
        const sha256 = createHash("sha256").update(result.body).digest("hex");
        const put = store.putSync(
          user.id,
          profileId,
          baseRevision,
          payload,
          sha256,
          payload.byteLength,
          now(),
        );
        if (!put.ok) {
          if (put.revision < 0) {
            sendError(res, 404, "not_found", "Profile not found.");
            return;
          }
          replyJson(res, 409, {
            error: {
              code: "revision_conflict",
              message: "Profile revision does not match the base revision.",
            },
            revision: put.revision,
          });
          return;
        }
        const summary = store.getProfile(user.id, profileId);
        if (!summary) {
          sendError(res, 404, "not_found", "Profile not found.");
          return;
        }
        replyJson(res, 200, summary, {
          "X-Hardly-Revision": String(put.revision),
        });
        return;
      }

      if (method === "PATCH") {
        if (!requireOrigin(req, res)) return;
        const body = await readJson(req, res);
        if (!body) return;
        const name = parseProfileName(body.name);
        if (!name) {
          sendError(
            res,
            400,
            "invalid_name",
            "Profile name must be 1 to 80 characters.",
          );
          return;
        }
        if (!store.renameProfile(user.id, profileId, name, now())) {
          sendError(res, 404, "not_found", "Profile not found.");
          return;
        }
        const summary = store.getProfile(user.id, profileId);
        if (!summary) {
          sendError(res, 404, "not_found", "Profile not found.");
          return;
        }
        replyJson(res, 200, summary);
        return;
      }

      if (method === "DELETE") {
        if (!requireOrigin(req, res)) return;
        if (!(await readOptionalJson(req, res))) return;
        if (!store.deleteProfile(user.id, profileId)) {
          sendError(res, 404, "not_found", "Profile not found.");
          return;
        }
        res.writeHead(204, { "Cache-Control": "no-store" });
        res.end();
        return;
      }

      sendError(res, 405, "method_not_allowed", "Method not allowed.");
      return;
    }

    if (path === "/api" || path.startsWith("/api/")) {
      sendError(res, 404, "not_found", "Not found.");
      return;
    }

    if (method === "GET" || method === "HEAD") {
      const file = await readStatic(distDir, path);
      if (!file) {
        sendError(res, 404, "not_found", "Not found.");
        return;
      }
      res.writeHead(200, {
        "Content-Type": file.contentType,
        ...staticHeaders(path),
      });
      res.end(method === "HEAD" ? undefined : file.body);
      return;
    }

    sendError(res, 405, "method_not_allowed", "Method not allowed.");
  };

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) {
        sendError(res, 500, "internal_error", "Internal server error.");
      } else {
        res.end();
      }
    });
  });

  let closed = false;
  const close = (): Promise<void> => {
    if (closed) return Promise.resolve();
    closed = true;
    return new Promise((resolve, reject) => {
      const finish = (error?: Error) => {
        try {
          store.close();
        } catch (closeError) {
          if (!error) error = closeError as Error;
        }
        if (error) reject(error);
        else resolve();
      };
      if (!server.listening) {
        finish();
        return;
      }
      server.close((error) => finish(error ?? undefined));
      server.closeAllConnections();
    });
  };

  return { server, store, close };
}
