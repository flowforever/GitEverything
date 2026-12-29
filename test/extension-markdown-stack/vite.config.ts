import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import app from "../../vite.config.ts";

export default defineConfig(async (env) => {
  const base = await app(env);
  const entry = fileURLToPath(new URL("./fixture.html", import.meta.url));
  return {
    ...base,
    cacheDir: fileURLToPath(
      new URL("../../.extension-markdown-stack-vite-cache", import.meta.url),
    ),
    build: { ...base.build, rolldownOptions: { input: { main: entry } } },
    optimizeDeps: { ...base.optimizeDeps, entries: [entry] },
  };
});
