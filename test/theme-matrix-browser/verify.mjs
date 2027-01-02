// Verify exact matrix roster and preserve distinction between automated
// assertions and manual review. No historical E2E credit.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DARK_THEMES,
  LIGHT_THEMES,
} from "../../src/lib/extensions/appearance-theme-resources.ts";

const out = process.argv[2];
assert.ok(out);
const layouts = ["horizontal", "vertical", "compact"];
const core = [
  "01-my-works",
  "02-repositories",
  "03-repo-changes",
  "04-repo-merge-requests",
  "05-repo-worktrees",
  "06-repo-tags",
  "07-repo-history",
  "08-mr-conversation",
  "09-mr-commits",
  "09a-mr-commit-changes",
  "10-mr-changes",
  "11-mr-review",
  "12-all-worktrees",
  "13-settings",
];
const extras = [
  "14-help",
  "15-settings-general",
  "16-settings-keyboard",
  "17-settings-about",
  "18-settings-ai",
  "19-settings-mcp-servers",
  "20-settings-commands",
  "21-settings-automations",
  "22-settings-agent-integrations",
];
const expected = new Set();
for (const [mode, themes] of [
  ["light", LIGHT_THEMES],
  ["dark", DARK_THEMES],
]) {
  for (const palette of [...themes, "system-" + mode])
    for (const layout of layouts)
      for (const page of palette === "apple-neutral-" + mode
        ? [...core, ...extras]
        : core)
        expected.add([mode, palette, layout, page].join("/"));
}
assert.equal(expected.size, 1062);
const all = [];
let source;
let filesMissing = [];
for (const mode of ["light", "dark"]) {
  try {
    const receipt = JSON.parse(
      await readFile(path.join(out, mode, "source.json"), "utf8"),
    );
    assert.equal(receipt.mode, mode);
    assert.equal(receipt.sourceIdentity, process.env.GITHUB_SHA);
    if (source) {
      assert.equal(receipt.sourceTree, source.sourceTree);
      assert.deepEqual(receipt.fixtureHashes, source.fixtureHashes);
    } else source = receipt;
    all.push(
      ...JSON.parse(
        await readFile(path.join(out, mode, "results.json"), "utf8"),
      ),
    );
  } catch (error) {
    filesMissing.push({ mode, error: String(error) });
  }
}
const seen = new Set(),
  duplicates = [],
  unexpected = [];
for (const r of all) {
  const key = [r.mode, r.palette, r.layout, r.name].join("/");
  if (seen.has(key)) duplicates.push(key);
  if (!expected.has(key)) unexpected.push(key);
  seen.add(key);
}
const missing = [...expected].filter((x) => !seen.has(x));
const proved = (x) =>
  x.ok &&
  x.screenshot &&
  (x.name !== "09a-mr-commit-changes" ||
    (x.actual?.commitRoundTrip?.sameRail === true &&
      x.actual.commitRoundTrip.overview.oid ===
        x.actual.commitRoundTrip.detail.oid &&
      x.actual.commitRoundTrip.overview.oid ===
        x.actual.commitRoundTrip.back.oid &&
      x.actual.commitRoundTrip.detail.rightTree === true &&
      x.actual.commitRoundTrip.detail.detailFile === true &&
      x.actual.commitRoundTrip.back.overview === true));
const failed = all
  .filter((x) => !proved(x))
  .map((x) => ({
    key: [x.mode, x.palette, x.layout, x.name].join("/"),
    error: x.error,
    screenshot: x.screenshot,
  }));
const flagged = all
  .filter(
    (x) =>
      x.manualFlags?.coveredControls.length ||
      x.manualFlags?.solidContrastBelowThreshold.length ||
      x.manualFlags?.contrastUnresolved ||
      x.manualFlags?.noVisibleKeyboardFocus,
  )
  .map((x) => ({
    key: [x.mode, x.palette, x.layout, x.name].join("/"),
    flags: x.manualFlags,
  }));
const result = {
  source,
  expected: 1062,
  bundledCore: 858,
  systemCore: 78,
  selectedCommitDetail: 72,
  neutralAdditional: 54,
  observed: all.length,
  passed: all.filter(proved).length,
  failed,
  missing,
  duplicates,
  unexpected,
  filesMissing,
  manualReviewRequired: true,
  manualReviewComplete: false,
  flagged,
  scope: "synthetic compiled web Renderer; no native or historical credit",
};
await writeFile(
  path.join(out, "matrix-summary.json"),
  JSON.stringify(result, null, 2),
);
assert.equal(
  filesMissing.length +
    failed.length +
    missing.length +
    duplicates.length +
    unexpected.length,
  0,
  "Missing or failed matrix combinations; inspect matrix-summary.json",
);
assert.equal(result.passed, 1062);
console.log(
  "1062 compiled Renderer screenshots checked. Manual visual inspection remains required.",
);
