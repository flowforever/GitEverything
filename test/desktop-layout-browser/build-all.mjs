// Build the three synthetic, production-component fixtures together. A shared
// Vite graph avoids repeatedly compiling the app for each browser geometry check.
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "vite";

const output = process.env.GE_VISUAL_FIXTURE_DIST;
assert.ok(output, "GE_VISUAL_FIXTURE_DIST must name the dedicated fixture build directory");

await build({
  base: "./",
  build: {
    outDir: path.resolve(output),
    emptyOutDir: true,
    copyPublicDir: false,
    rolldownOptions: {
      input: [
        "test/desktop-layout-browser/fixture.html",
        "test/apple-repo-browser/fixture.html",
        "test/apple-review-browser/fixture.html",
      ].map((entry) => path.resolve(entry)),
    },
  },
});
