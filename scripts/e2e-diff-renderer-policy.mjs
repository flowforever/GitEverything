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
const reference = "GE-DIF-012";
const toolbar = "GE-DIF-014";
export const DIFF_RENDERER_POLICIES = Object.freeze({
  // Exact recursive changed counts (source-only excluded), default collapsed
  // inventory, actual filter and immutable source reveal to only ancestors,
  // existing flat-list journey and distant tree selection in each layout.
  "GE-DIF-003": Object.freeze([
    ...rows(
      "review",
      [
        "all-files-folder-count-and-flat-tree-navigation",
        "actual-recursive-count-default-collapse-filter-and-exact-source-ancestor-reveal",
      ],
      ["vertical", "compact", "horizontal"],
      "GE-DIF-003",
    ),
    ...rows(
      "preferences",
      ["exact-tree-target-visible-after-distant-wheel"],
      ["vertical/light", "compact/dark", "horizontal/light"],
      "GE-DIF-003",
    ),
  ]),
  // Actual browser file rail and Opened Files, then exact retained filter,
  // selected immutable file, real wheel and pointer resize/repin in each layout.
  "GE-DIF-004": Object.freeze(
    rows(
      "review",
      [
        "retained-file-tree-hover-pin-opened-files-no-resting-line",
        "actual-filter-selection-scroll-and-pointer-width-retained-across-hover-pin",
      ],
      ["vertical", "compact", "horizontal"],
      "GE-DIF-004",
    ),
  ),
  // Three real global Full file reload journeys, plus exact Split/Unified
  // layout across immutable changed files/reload and safe narrow/large fallbacks.
  "GE-DIF-002": Object.freeze([
    ...rows(
      "preferences",
      ["full-file-global-preference-reload-and-restore"],
      ["vertical/light", "compact/dark", "horizontal/light"],
      "GE-DIF-002",
    ),
    ...rows(
      "diff-media",
      [
        "full-comparison-overbudget-safe-readonly-side-and-next-file-still-full",
        "actual-split-unified-global-file-and-reload-persistence-narrow-safe-fallback",
      ],
      ["light/1440"],
      "GE-DIF-002",
    ),
  ]),
  // Deterministic renderer wheel samples exercise the production handler,
  // exact adjacent file and landing, early release, coasting, and reversal.
  // Native hardware phase and physical trackpad are deliberately separate.
  "GE-DIF-013": Object.freeze(
    rows(
      "review",
      ["browser-synthetic-wheel-fling-armed-release-and-reverse"],
      ["vertical/light", "compact/dark", "horizontal/light"],
      "GE-DIF-013",
    ),
  ),
  // The three actual entry points are required, never MR-only evidence.
  "GE-DIF-001": Object.freeze([
    ...rows(
      "diff-media",
      [
        "added-deleted-modified-renamed-mr-diff-exact-comparison-lines-path-and-counts",
        "added-deleted-full-file-absent-side-exact-base-head-provenance-persisted",
      ],
      ["split/light"],
      "GE-DIF-001",
    ),
    ...rows(
      "repo",
      [
        "repo-added-deleted-modified-renamed-exact-index-worktree-lines-counts-hunk",
        "commit-added-deleted-modified-renamed-exact-parent-head-lines-counts-hunk",
      ],
      ["vertical/light"],
      "GE-DIF-001",
    ),
  ]),
  // Large full comparison respects the existing safety row budget. Verify
  // actual bounded mounted DOM and reads, not an invented timing SLO.
  "GE-DIF-015": Object.freeze([
    ...rows(
      "preferences",
      ["over100-files-bounded-mount-and-comparison-reads"],
      ["vertical/light", "compact/dark", "horizontal/light"],
      "GE-DIF-015",
    ),
    ...rows(
      "diff-media",
      ["112-files-full-1800-row-wheel-6000-row-fallback-and-bounded-reads-dom"],
      ["light/1440"],
      "GE-DIF-015",
    ),
  ]),
  // Viewport-priority hydration and stable anchor across layouts, plus a
  // genuinely late immutable response that cannot replace Single File selection.
  "GE-DIF-006": Object.freeze([
    ...rows(
      "preferences",
      ["distant-real-wheel-hydration-anchor-and-exact-tree-jump"],
      ["vertical/light", "compact/dark", "horizontal/light"],
      "GE-DIF-006",
    ),
    ...rows(
      "diff-concurrency",
      [
        "single-file-late-immutable-snapshot-cannot-replace-selected-file-and-cache-isolated",
      ],
      ["light/1440"],
      "GE-DIF-006",
    ),
  ]),
  // Exact immutable unchanged source and safe unsupported/large preview.
  "GE-DIF-005": Object.freeze([
    ...rows(
      "review",
      ["unchanged-file-open-preview-and-independent-close"],
      ["vertical", "compact", "horizontal"],
      "GE-DIF-005",
    ),
    ...rows(
      "diff-media",
      ["exact-unchanged-head-source-line-gutter-ancestor-only-no-blank-rows"],
      ["split/light"],
      "GE-DIF-005",
    ),
  ]),
  "GE-DIF-010": Object.freeze([
    ...rows(
      "diff-media",
      [
        "unknown-binary-mr-no-text-diff-safe-placeholder",
        "markdown-rendered-comparison-and-raw-exact-immutable-head",
        "verified-mr-png-actual-decoded-old-new-pixels-and-fullscreen",
        "verified-mr-svg-text-image-switch-decodes-exact-both-sides",
        "verified-mr-image-oversize-and-html-masquerade-refused-safe-old-side",
        "invalid-utf8-nul-oversize-text-and-unknown-extension-safe-source-refusals",
        "large-text-source-virtualized-readonly-exact-last-line",
      ],
      ["split/light"],
      "GE-DIF-010",
    ),
  ]),
  [toolbar]: Object.freeze([
    ...rows(
      "navigation",
      [
        "quick-open-unchanged-exact-file-line-and-back",
        "mr-search-explicit-unchanged-head-and-file-history",
      ],
      ["split/light"],
      toolbar,
    ),
    ...rows(
      "navigation",
      ["actual-copy-path-syntax-options-exact-source-no-unintended-write"],
      ["split/light/toolbar"],
      toolbar,
    ),
  ]),
  // Actual changed/unchanged references and Peek, immutable cross-repo
  // selected tag, plus explicit unsupported/partial at both exact sides.
  [reference]: Object.freeze([
    ...rows(
      "navigation",
      ["reference-drawer-changed-unchanged-exact-peek-excludes-namesake"],
      ["split/light"],
      reference,
    ),
    ...rows(
      "navigation",
      ["cross-repo-manual-tag-pins-selected-checkout-immutable-source-tab"],
      ["split/light/cross-repo"],
      reference,
    ),
    ...rows(
      "navigation",
      ["partial-unsupported-reference-old-new-exact-peek-no-guessed-target"],
      ["split/light/partial-references"],
      reference,
    ),
  ]),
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
