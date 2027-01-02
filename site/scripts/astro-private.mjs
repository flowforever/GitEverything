// Disable build-tool telemetry before loading Astro's CLI on every platform.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const cli = join(
  dirname(require.resolve("astro/package.json")),
  "bin/astro.mjs",
);
process.env.ASTRO_TELEMETRY_DISABLED = "1";
process.argv[1] = cli;
await import(pathToFileURL(cli).href);
