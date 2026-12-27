// Fixed whole renderer-layer requirements, independently reviewed against the
// GE-DIF-008 Case ("Split Diff 左/右与普通代码、Markdown 只读 caret、选择/Copy、
// Unicode/CRLF（不能编辑）"). Retain the original preference/selection coverage
// plus the new real clipboard and immutable UTF-8 byte proofs. This admits
// neither contract, native/packaged nor the whole Case.
import assert from "node:assert/strict";

const id = "GE-DIF-008";
const rows = (suite, checks, variants, caseId = id) =>
  checks.flatMap((check) =>
    variants.map((variant) => ({ id: caseId, suite, check, variant })),
  );
// Exact symbol and immutable location assertions, including class members,
// tracked workspace alias/re-export, duplicate workspace refusal and Ctrl release.
const semantic = "GE-DIF-011";
export const DIFF_RENDERER_POLICIES = Object.freeze({
  [semantic]: Object.freeze([
    ...rows(
      "navigation",
      [
        "exact-token-ctrl-hover-no-snapshot-read-release",
        "old-new-same-file-local-symbol-exact-immutable-line",
      ],
      ["split/light"],
      semantic,
    ),
    ...rows(
      "navigation",
      [
        "unbuilt-monorepo-workspace-export-base-peek-and-head-source",
        "tracked-nested-tsconfig-alias-and-reexport-head-source",
      ],
      ["split/light/workspace"],
      semantic,
    ),
    ...rows(
      "navigation",
      ["duplicate-workspace-package-refuses-arbitrary-or-external-source"],
      ["split/light/duplicate-workspace"],
      semantic,
    ),
    ...rows(
      "navigation",
      ["old-new-this-member-exact-class-declaration"],
      ["split/light/member"],
      semantic,
    ),
  ]),
  [id]: Object.freeze([
    ...rows(
      "preferences",
      ["rendered-markdown-both-side-caret-and-selection"],
      ["vertical/light", "compact/dark", "horizontal/light"],
    ),
    ...rows(
      "preferences",
      ["full-code-both-side-changed-unchanged-caret-and-selection"],
      ["vertical/light", "horizontal/light"],
    ),
    ...rows(
      "diff-caret",
      [
        "unicode-crlf-split-code-both-side-exact-scalar-and-column-copy-no-edit",
        "unicode-crlf-rendered-markdown-both-side-exact-scalar-and-column-copy-no-edit",
        "unicode-crlf-ordinary-immutable-source-exact-native-copy-no-edit",
      ],
      ["split/light", "split/dark"],
    ),
  ]),
});
export function verifyDiffRendererCase(report, platform, caseId) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  assert.ok(
    Object.hasOwn(DIFF_RENDERER_POLICIES, caseId),
    "No fixed complete Diff renderer policy",
  );
  const expected = DIFF_RENDERER_POLICIES[caseId];
  const matches = report.checks.filter((c) => c.id === caseId);
  assert.equal(
    matches.length,
    expected.length,
    "Missing/extra renderer markers",
  );
  for (const row of expected) {
    const found = matches.filter((c) =>
      Object.entries(row).every(([k, v]) => c[k] === v),
    );
    assert.equal(
      found.length,
      1,
      "Missing/duplicate fixed renderer marker " + JSON.stringify(row),
    );
    assert.equal(found[0].result, "passed");
  }
}
