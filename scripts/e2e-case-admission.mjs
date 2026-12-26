// Full matrix credit requires a reviewed Case-specific evidence contract,
// not a candidate mapping, a job conclusion, or a hand-written pass flag.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { isTestOnlyDelta } from "./e2e-source-identity.mjs";

const SHA = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const truth = (r, names) =>
  names.forEach((n) =>
    assert.equal(r.details[n], true, "Missing/false Case assertion: " + n),
  );
const git = (root, args) => {
  const r = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(r.status, 0, r.stderr || "Git source identity unavailable");
  return r.stdout.trimEnd();
};

export function verifyNativeGitCase(report, platform) {
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "native");
  assert.equal(report.outcome, "subchecks-passed");
  if (platform !== "linux") {
    assert.equal(report.instrumentation?.instrumented, true);
    assert.equal(report.instrumentation?.sourceSha, report.sourceSha);
    assert.equal(
      report.instrumentation?.existingPackageIdentitiesUnchanged,
      true,
    );
  }
  if (platform === "macos") assert.equal(report.phase, "seeded");
  const mac = platform === "macos";
  const names = [
    mac
      ? "real macOS GUI Stage changes only index"
      : "real GUI Stage changes only index",
    mac
      ? "real macOS GUI Unstage preserves working file and HEAD"
      : "real GUI Unstage preserves working file and HEAD",
    "real GUI Commit writes only exact staged tree, parent and message",
  ];
  const entries = report.checks.filter((c) => c.id === "GE-GIT-001");
  assert.equal(
    entries.length,
    names.length,
    "All and only the three complete native Git assertion groups required",
  );
  const get = (name) => {
    const m = entries.filter((e) => e.name === name);
    assert.equal(
      m.length,
      1,
      "Missing or ambiguous native Git assertion: " + name,
    );
    assert.equal(m[0].result, "passed");
    return m[0];
  };
  truth(get(names[0]), [
    "exactIndex",
    "headUnchanged",
    "workingFileUnchanged",
    "branchUnchanged",
  ]);
  truth(get(names[1]), [
    "indexRestored",
    "workingFileUnchanged",
    "headUnchanged",
    "branchUnchanged",
  ]);
  const c = get(names[2]);
  truth(c, [
    "workingFileUnchanged",
    "cleanIndex",
    "singleCommit",
    "remoteFree",
    "commitParentExact",
    "commitTreeExact",
    "commitMessageExact",
    "committedFileExact",
    "cleanWorkingTree",
  ]);
  assert.match(c.details.oldHead, SHA);
  assert.match(c.details.newHead, SHA);
  assert.match(c.details.stagedTree, SHA);
  assert.notEqual(c.details.oldHead, c.details.newHead);
  assert.equal(c.details.branch, "main");
}

// Full renderer-layer coverage for GE-DIF-009 specifically. This does not
// admit the native layer or any other Diff Case. Both actual browser journeys
// must pass in each required layout/theme (not just a suite-level result).
const markdownChecks = [
  "default-markdown-diff-and-slow-tree-anchor",
  "actual-markdown-four-modes-exact-synthetic-sides-and-reload",
];
const markdownVariants = ["vertical/light", "compact/dark", "horizontal/light"];
export function verifyRendererMarkdownCase(report, platform) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  const checks = report.checks.filter((c) => c.id === "GE-DIF-009");
  assert.equal(checks.length, markdownChecks.length * markdownVariants.length);
  for (const check of markdownChecks) {
    for (const variant of markdownVariants) {
      const matches = checks.filter(
        (c) => c.check === check && c.variant === variant,
      );
      assert.equal(
        matches.length,
        1,
        `Missing or duplicate Markdown marker: ${check}/${variant}`,
      );
      assert.equal(matches[0].suite, "preferences");
      assert.equal(matches[0].result, "passed");
    }
  }
}

const markdownContract = [
  [
    "src/test/markdown-comparison.test.tsx",
    "anchors unchanged blocks and aligns list additions and table rows",
  ],
  [
    "src/test/markdown-comparison.test.tsx",
    "defaults to New and switches Old, Diff, and Raw, with keyboard resizing",
  ],
  [
    "src/test/markdown-comparison.test.tsx",
    "reads exact renamed paths and never paints failed reads as additions",
  ],
  [
    "src/test/markdown-comparison.test.tsx",
    "loads the same relative image using each exact revision and renamed directory",
  ],
  [
    "src/test/view-preferences.test.tsx",
    "persists every Markdown mode across viewers and fresh mounts",
  ],
  [
    "src/test/view-preferences.test.tsx",
    "uses only available exact versions, without overwriting remembered mode",
  ],
  [
    "src/test/markdown-comparison.test.tsx",
    "holds rendered comparison until both exact asynchronous snapshots arrive",
  ],
];
export function verifyContractMarkdownCase(report, platform) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, digest);
  assert.ok(positive(report.actualTests?.total));
  assert.equal(report.actualTests.passed, report.actualTests.total);
  assert.equal(report.actualTests.failed, 0);
  assert.equal(report.actualTests.pending, 0);
  const matches = report.cases.filter((c) => c.id === "GE-DIF-009");
  assert.equal(matches.length, 1);
  const c = matches[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(c.assertions.length, markdownContract.length);
  for (const [path, title] of markdownContract) {
    const a = c.assertions.filter((x) => x.path === path && x.title === title);
    assert.equal(a.length, 1, `Missing/duplicate contract: ${title}`);
    assert.equal(a[0].status, "passed");
    assert.ok(a[0].fullName?.endsWith(title));
  }
}

/** The checked-in evidence envelope is durable even after GitHub expires
 * artifacts. The actual artifact SHA and run/job/attempt are recorded by an
 * independent artifact download verifier, not generated by the test itself.
 * Validate raw report integrity and the landed, product-equivalent tree.
 */
export function verifyCaseAdmission(c, result, baseline, root) {
  const nativeGit =
    c.id === "GE-GIT-001" &&
    result.level === "native" &&
    ["linux", "windows", "macos"].includes(result.platform);
  const rendererMarkdown =
    c.id === "GE-DIF-009" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractMarkdown =
    c.id === "GE-DIF-009" &&
    result.level === "contract" &&
    result.platform === "linux";
  assert.ok(
    nativeGit || rendererMarkdown || contractMarkdown,
    "Full Case admission contract not implemented",
  );
  assert.equal(
    result.source_sha,
    baseline.merged_sha,
    "Result must name the target released baseline",
  );
  assert.equal(typeof result.evidence_file, "string");
  assert.match(
    result.evidence_file,
    nativeGit
      ? /^docs\/quality\/baseline\/evidence\/GE-GIT-001\/native-(linux|windows|macos)-\d+\.json$/
      : /^docs\/quality\/baseline\/evidence\/GE-DIF-009\/(renderer-e2e|contract)-linux-\d+\.json$/,
  );
  const envelope = JSON.parse(
    readFileSync(path.join(root, result.evidence_file), "utf8"),
  );
  assert.equal(envelope.schemaVersion, 1);
  assert.equal(envelope.caseId, c.id);
  assert.equal(envelope.level, result.level);
  assert.equal(envelope.platform, result.platform);
  assert.equal(envelope.baselineSha, baseline.merged_sha);
  assert.equal(envelope.baselineTree, baseline.tree);
  assert.equal(envelope.repository, "flowforever/GitEverything");
  assert.ok(
    positive(envelope.runId) &&
      positive(envelope.attempt) &&
      positive(envelope.jobId) &&
      positive(envelope.artifactId),
  );
  assert.match(envelope.artifactSha256, digest);
  assert.equal(envelope.jobConclusion, "success");
  assert.equal(
    result.evidence_file,
    `docs/quality/baseline/evidence/${c.id}/${result.level}-${result.platform}-${envelope.runId}.json`,
  );
  assert.equal(
    result.run_url,
    "https://github.com/flowforever/GitEverything/actions/runs/" +
      envelope.runId,
  );
  assert.match(envelope.reportSha256, digest);
  assert.equal(typeof envelope.reportText, "string");
  assert.equal(
    createHash("sha256").update(envelope.reportText, "utf8").digest("hex"),
    envelope.reportSha256,
    "Raw report digest mismatch",
  );
  const report = JSON.parse(envelope.reportText);
  assert.equal(report.githubRunId, String(envelope.runId));
  assert.equal(report.sourceSha, envelope.testedSourceSha);
  assert.equal(report.sourceTree, envelope.testedTree);
  assert.match(envelope.headSha, SHA);
  assert.match(envelope.testedSourceSha, SHA);
  assert.match(envelope.testedTree, SHA);
  assert.match(envelope.landedSourceSha, SHA);
  assert.equal(report.sourceIdentity?.sourceSha, report.sourceSha);
  assert.equal(report.sourceIdentity?.sourceTree, report.sourceTree);
  assert.equal(report.sourceIdentity?.baselineSha, baseline.merged_sha);
  assert.equal(report.sourceIdentity?.baselineTree, baseline.tree);
  assert.equal(report.sourceIdentity?.productEquivalent, true);
  assert.equal(report.sourceIdentity?.checkedBase, baseline.merged_sha);
  assert.equal(
    report.sourceIdentity?.sourceRelation,
    "exact-product-test-only-delta",
  );
  assert.deepEqual(report.sourceIdentity?.nonTestChanges, []);
  assert.equal(
    git(root, ["rev-parse", baseline.merged_sha + "^{tree}"]),
    baseline.tree,
  );
  assert.equal(
    git(root, ["rev-parse", envelope.landedSourceSha + "^{tree}"]),
    envelope.testedTree,
    "Landed tree differs from tested tree",
  );
  git(root, [
    "merge-base",
    "--is-ancestor",
    baseline.merged_sha,
    envelope.landedSourceSha,
  ]);
  const paths = git(root, [
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    baseline.merged_sha,
    envelope.landedSourceSha,
  ])
    .split("\0")
    .filter(Boolean);
  assert.ok(isTestOnlyDelta(paths), "Landed evidence contains product changes");
  if (nativeGit) verifyNativeGitCase(report, result.platform);
  else if (rendererMarkdown)
    verifyRendererMarkdownCase(report, result.platform);
  else verifyContractMarkdownCase(report, result.platform);
  return true;
}
