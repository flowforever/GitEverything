import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sourceFiles } from "./lib/ts-mask.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (name) => readFileSync(resolve(root, name), "utf8");

test("product tracking cannot be initialized, captured, or included in the release dependency graph", () => {
  assert.equal(
    existsSync(resolve(root, "src/lib/analytics/posthog.ts")),
    false,
  );
  assert.equal(existsSync(resolve(root, "src/lib/analytics/track.ts")), false);
  assert.equal(existsSync(resolve(root, "src/lib/analytics/index.ts")), false);
  for (const file of sourceFiles(resolve(root, "src"))) {
    const name = relative(root, file).replaceAll("\\", "/");
    if (name.startsWith("src/test/")) continue;
    const source = read(name);
    assert.doesNotMatch(
      source,
      /@\/lib\/analytics|posthog-js|VITE_POSTHOG|ph-no-capture/,
      name,
    );
    // The old preference names are allowed only in the exact stripping list.
    if (name !== "src/lib/settings/heal.ts") {
      assert.doesNotMatch(
        source,
        /\banalyticsEnabled\b|\brecordReplay\b|\bseenAnalyticsNotice\b/,
        name,
      );
    }
  }
  for (const name of [
    "package.json",
    "pnpm-lock.yaml",
    ".github/workflows/release.yml",
    "src-tauri/capabilities/default.json",
  ])
    assert.doesNotMatch(read(name), /posthog/i, name);
  assert.match(
    read("src/lib/settings/retired-tracking-data.ts"),
    /store\.delete\("distinct_id"\)/,
  );
  assert.doesNotMatch(
    read("src/lib/settings/retired-tracking-data.ts"),
    /\b(?:fetch|sendBeacon|XMLHttpRequest)\s*\(/,
  );
});
