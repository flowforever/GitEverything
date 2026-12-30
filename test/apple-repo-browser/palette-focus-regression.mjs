import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

// The shared renderer build already contains the real Tools fixture. Give
// each theme an independent Chromium profile so test-only private drafts,
// browser storage and synthetic settings cannot bleed into another scenario.
assert.equal(
  process.env.GE_APP008_REUSE,
  "1",
  "use existing shared fixture build",
);
assert.ok(
  process.env.GE_APP008_FIXTURE_DIST,
  "missing shared fixture directory",
);
readFileSync(
  path.join(
    process.env.GE_APP008_FIXTURE_DIST,
    "test/apple-repo-browser/tools-integrations-journey-fixture.html",
  ),
);
for (const theme of ["light", "dark"]) {
  const child = spawnSync(
    process.execPath,
    ["test/apple-repo-browser/palette-focus-check.mjs"],
    {
      env: { ...process.env, GE_APP008_THEME: theme },
      stdio: "inherit",
      timeout: 90000,
    },
  );
  if (child.error) throw child.error;
  assert.equal(child.status, 0, `actual palette ${theme} failed`);
}
