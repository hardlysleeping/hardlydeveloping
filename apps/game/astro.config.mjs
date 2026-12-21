import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig({
  integrations: [svelte()],
  output: "static",
  vite: { server: { fs: { allow: [repoRoot] } } },
});
