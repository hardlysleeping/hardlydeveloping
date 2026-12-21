import { validateArtifactFiles, type ArtifactFiles } from "./manifest.ts";

/**
 * Minimal capability policy for untrusted starter previews. The iframe uses
 * sandbox="allow-scripts allow-forms" with NO allow-same-origin, popups or
 * top-navigation, plus this in-document CSP as defense in depth.
 */
export const PREVIEW_SANDBOX = "allow-scripts allow-forms";
export const PREVIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

function escapeClosingTag(value: string, tag: string): string {
  return value.replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);
}

/**
 * Inline a starter's three allowlisted files into one sandboxed srcdoc
 * document. External stylesheet and script references are replaced so the
 * preview needs no URL resolution or network access.
 */
export function buildPreviewDocument(files: unknown): string {
  const validated: ArtifactFiles = validateArtifactFiles(files).files;
  let html = validated["index.html"];
  const css = escapeClosingTag(validated["style.css"] ?? "", "style");
  const js = escapeClosingTag(validated["app.js"] ?? "", "script");

  html = html.replace(
    /<link\b[^>]*href=["']\.\/style\.css["'][^>]*>/i,
    () => `<style>${css}</style>`,
  );
  html = html.replace(
    /<script\b[^>]*src=["']\.\/app\.js["'][^>]*>\s*<\/script>/i,
    () => `<script>${js}</script>`,
  );
  if (!/<style>/.test(html))
    html = html.replace(/<\/head>/i, () => `<style>${css}</style></head>`);
  if (!/<script>/.test(html))
    html = html.replace(/<\/body>/i, () => `<script>${js}</script></body>`);
  const csp = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;
  if (/<head\b[^>]*>/i.test(html))
    html = html.replace(/<head\b[^>]*>/i, (match) => `${match}${csp}`);
  else html = `${csp}${html}`;
  return html;
}
