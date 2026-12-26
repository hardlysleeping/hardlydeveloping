import { readFile, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";

export function contentTypeFor(path: string): string {
  const clean = path.split(/[?#]/, 1)[0] ?? path;
  if (clean === "/" || clean.endsWith("/")) return "text/html; charset=utf-8";
  const dot = clean.lastIndexOf(".");
  const ext = dot >= 0 ? clean.slice(dot + 1).toLowerCase() : "";
  switch (ext) {
    case "html":
    case "htm":
      return "text/html; charset=utf-8";
    case "js":
    case "mjs":
      return "text/javascript; charset=utf-8";
    case "css":
      return "text/css; charset=utf-8";
    case "json":
      return "application/json";
    case "webmanifest":
    case "manifest":
      return "application/manifest+json";
    case "png":
      return "image/png";
    case "svg":
      return "image/svg+xml";
    case "ico":
      return "image/x-icon";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "woff2":
      return "font/woff2";
    case "txt":
      return "text/plain; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

export function staticHeaders(path: string): Record<string, string> {
  const clean = path.startsWith("/") ? path : "/" + path;
  if (clean.startsWith("/_astro/"))
    return { "Cache-Control": "public, max-age=31536000, immutable" };
  return { "Cache-Control": "no-cache" };
}

export async function readStatic(
  distDir: string,
  requestPath: string,
): Promise<{ body: Buffer; contentType: string } | null> {
  if (typeof requestPath !== "string" || requestPath.includes("\0"))
    return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const path = decoded.split(/[?#]/, 1)[0] ?? decoded;
  const relativePath = path.endsWith("/") ? path + "index.html" : path;
  const root = resolve(distDir);
  const target = resolve(
    root,
    "." + (relativePath.startsWith("/") ? relativePath : "/" + relativePath),
  );
  if (target !== root && !target.startsWith(root + sep)) return null;
  try {
    const info = await stat(target);
    if (!info.isFile()) return null;
    return {
      body: await readFile(target),
      contentType: contentTypeFor(path),
    };
  } catch {
    return null;
  }
}
