// Reviewed fixed whole-layer requirements, not derived from mutable catalog
// mappings. The pure gesture engine and production PrContinuousFiles
// integration together cover the entire GE-DIF-013 *contract* layer:
// coasting lock, new deliberate push, threshold and release, reversal, and
// exactly-once adjacent navigation. This is not a renderer/native/physical
// admission, and the independent exact-source and artifact audit still apply.
import assert from "node:assert/strict";

const gesture = "src/test/pr-file-edge-gesture.test.ts";
export const DIFF_LAYER_CONTRACT_POLICIES = Object.freeze({
  // Exact Quick Open target and revision, scoped whole-MR search, path copy,
  // real syntax/options preference changes, immutable history restoration.
  "GE-DIF-014": [
    [
      "src/test/pr-diff-search.test.tsx",
      "uses the MR shortcut and searches removed, added and context lines across files",
    ],
    [
      "src/test/pr-diff-search.test.tsx",
      "discloses an incomplete diff instead of claiming complete MR coverage",
    ],
    [
      "src/test/pr-diff-search.test.tsx",
      "does not read unchanged files until opted in, then navigates the exact head line",
    ],
    [
      "src/test/pr-diff-search.test.tsx",
      "does not intercept the shortcut when this MR is inactive",
    ],
    [
      "src/test/persistent-review-search-highlights.test.tsx",
      "keeps minimized terms highlighted across Review pages and removes only the closed instance",
    ],
    [
      "src/test/persistent-review-search-highlights.test.tsx",
      "repaints lazy source changes and paints registered virtual source without revealing matches",
    ],
    [
      "src/test/review-quick-open-toolbar-contract.test.tsx",
      "Quick Open uses exact MR snapshot and line, excludes undecodable files, scopes changed files, and never reads a blob before selecting",
    ],
    [
      "src/test/review-quick-open-toolbar-contract.test.tsx",
      "Quick Open exposes snapshot failure and retries the same identity instead of selecting an unverified target",
    ],
    [
      "src/test/review-quick-open-toolbar-contract.test.tsx",
      "live syntax picker persists only the selected extension mapping, synchronizes another file, and restores automatic detection",
    ],
    [
      "src/test/pr-diff-search.test.tsx",
      "matches punctuation literally and supports result navigation with the keyboard",
    ],
    [
      "src/test/pr-diff-search.test.tsx",
      "retiring the exact head cancels old selection and clears minimized results",
    ],
    [
      "src/test/pr-file-history.test.tsx",
      "walks A → B → C backward and forward without adding history entries",
    ],
    [
      "src/test/pr-file-history.test.tsx",
      "drops the forward branch after a new file and coalesces repeated picks",
    ],
    [
      "src/test/pr-file-history.test.tsx",
      "restores import source scope and reveals only its parents across back and forward",
    ],
    [
      "src/test/pr-file-history.test.tsx",
      "keeps source selection, scope and history when the Files section remounts",
    ],
    [
      "src/test/pr-file-history.test.tsx",
      "prepares only the restored source when its file-list cache is cold",
    ],
    [
      "src/test/compact-diff-toolbar.test.tsx",
      "copies the complete relative path without activating the parent",
    ],
    [
      "src/test/compact-diff-toolbar.test.tsx",
      "exposes named icon-only file modes and preserves disabled reasons",
    ],
    [
      "src/test/hide-whitespace.test.tsx",
      "writes each flip at once and stays open; Escape returns to the gear",
    ],
    [
      "src/test/hide-whitespace.test.tsx",
      "the layout radios follow the preference and write the pick",
    ],
    [
      "src/test/hide-whitespace.test.tsx",
      "a narrow pane holds Split with its reason and writes nothing",
    ],
  ],
  // Shared rail keyboard/drag/clamping, real retained filter, selection and
  // modeled scroll offset across hover/Pin, independent Opened Files.
  "GE-DIF-004": [
    [
      "src/test/detail-rail-resize.test.tsx",
      "resizes with the keyboard, clamps both edges, and retains the width on file switches",
    ],
    [
      "src/test/detail-rail-resize.test.tsx",
      "captures a drag and releases it on cancellation without changing a draft",
    ],
    [
      "src/test/detail-rail-resize.test.tsx",
      "restores the chosen width after collapsing and after the container narrows",
    ],
    [
      "src/test/pr-file-history.test.tsx",
      "keeps unchanged opened files across a section remount and exposes them in the single collapsed-sidebar popover",
    ],
    [
      "src/test/detail-rail-resize.test.tsx",
      "ignores secondary-button drags and ends a drag on capture loss or unmount",
    ],
    [
      "src/test/pr-files-tree.test.tsx",
      "preserves directory collapse when the file sidebar closes and reopens",
    ],
    [
      "src/test/pr-files-tree.test.tsx",
      "filters all-file paths without replacing the current file or losing folder state, and reveal clears the filter",
    ],
    [
      "src/test/pr-files-tree.test.tsx",
      "keeps the actual filter and rows attached when collapsed; the hover flyout exposes the real toolbar and Escape closes it",
    ],
    [
      "src/test/pr-file-rail-retention.test.tsx",
      "retains the exact filtered rows selection and modeled scroll offset through hover Pin and shared rail resize",
    ],
  ],
  // Real read-only caret movement, Unicode scalar selection, exact column copy,
  // preserved CRLF source, and mutating-input refusal.
  "GE-DIF-008": [
    [
      "src/test/rendered-text-caret.test.tsx",
      "places an immutable rendered caret on each split code side and keeps vertical movement on that side",
    ],
    [
      "src/test/rendered-text-caret.test.tsx",
      "uses real rendered text nodes and never makes Markdown editable",
    ],
    [
      "src/test/rendered-text-caret.test.tsx",
      "copies only the chosen Markdown column across interleaved rows",
    ],
    [
      "src/test/source-caret.test.tsx",
      "retains a preferred column across shorter lines and respects Unicode pairs",
    ],
    [
      "src/test/source-caret.test.tsx",
      "selects a complete non-BMP character after vertical movement",
    ],
    [
      "src/test/source-caret.test.tsx",
      "places the caret at a glyph hit, moves and selects inside the immutable highlighted source",
    ],
    [
      "src/test/source-caret.test.tsx",
      "preserves CRLF ordinary source and selects Unicode without edit or copy interception",
    ],
    [
      "src/test/rendered-text-caret.test.tsx",
      "moves and selects full Unicode scalars on either read-only split code column",
    ],
    [
      "src/test/rendered-text-caret.test.tsx",
      "keeps Unicode selections and normalized Markdown copy isolated to both immutable columns",
    ],
    [
      "src/test/split-text-selection.test.ts",
      "copies exact Unicode scalars and CRLF normalized rows on both split code sides in wrapped and separate tables",
    ],
  ],
  "GE-DIF-001": [
    [
      "src/test/diff-file-versions.test.tsx",
      "preserves the exact before/after paths and commits in normal Diff context",
    ],
    [
      "src/test/diff-file-versions.test.tsx",
      "retains version metadata with the verified model while a line composer is open",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "shows the complete real before version for a deleted file with an absent after side",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "does not guess a patch when comparison belongs to an older revision",
    ],
    [
      "src/test/diff-file-versions.test.tsx",
      "verifies the null side and exact commits of a added file in normal Diff",
    ],
    [
      "src/test/diff-file-versions.test.tsx",
      "verifies the null side and exact commits of a deleted file in normal Diff",
    ],
    [
      "src/test/diff-file-versions.test.tsx",
      "marks both authoritative revisions for a added full comparison",
    ],
    [
      "src/test/diff-file-versions.test.tsx",
      "marks both authoritative revisions for a deleted full comparison",
    ],
    [
      "src/test/diff-file-versions.test.tsx",
      "marks both authoritative revisions for a modified full comparison",
    ],
    [
      "src/test/diff-file-versions.test.tsx",
      "marks both authoritative revisions for a renamed full comparison",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "prepares the exact MR head before opening Full file and reuses its selected pair",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "navigates separate real change blocks inside one complete unified hunk",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "navigates separate real change blocks inside one complete split hunk",
    ],
    [
      "src/test/repo-commit-diff-exact.test.tsx",
      "paints added Repo index/worktree with exact path counts hunk rows and revision reads",
    ],
    [
      "src/test/repo-commit-diff-exact.test.tsx",
      "paints deleted Repo index/worktree with exact path counts hunk rows and revision reads",
    ],
    [
      "src/test/repo-commit-diff-exact.test.tsx",
      "paints modified Repo index/worktree with exact path counts hunk rows and revision reads",
    ],
    [
      "src/test/repo-commit-diff-exact.test.tsx",
      "paints renamed Repo index/worktree with exact path counts hunk rows and revision reads",
    ],
    [
      "src/test/repo-commit-diff-exact.test.tsx",
      "paints added Commit Detail with exact parent and commit path counts hunk rows",
    ],
    [
      "src/test/repo-commit-diff-exact.test.tsx",
      "paints deleted Commit Detail with exact parent and commit path counts hunk rows",
    ],
    [
      "src/test/repo-commit-diff-exact.test.tsx",
      "paints modified Commit Detail with exact parent and commit path counts hunk rows",
    ],
    [
      "src/test/repo-commit-diff-exact.test.tsx",
      "paints renamed Commit Detail with exact parent and commit path counts hunk rows",
    ],
  ],
  "GE-DIF-015": [
    [
      "src/test/pr-continuous-files.test.tsx",
      "in continuous mode draws only the active file until a near-viewport card is observed",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "restores the global mode when reopening, without reading every offscreen file",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "bounds active Full file and reads among 112 files with 1800 real source lines",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "bounds active Full file and reads among 112 files with 6000 real source lines",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "recovers a late patch beyond the aggregate cap without loading other files",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "applies shared mode through continuous scroll and lazy remount",
    ],
    [
      "src/test/pr-full-file-loading.test.tsx",
      "opens either pinned source for a +1/-1 patch over the full comparison row budget",
    ],
    [
      "src/test/pr-files-tree.test.tsx",
      "bounds mounted rows for a large tree and focuses an unmounted keyboard target",
    ],
  ],
  // Exact immutable unchanged rows, lazy/late comparison isolation, and safe preview fallbacks.
  "GE-DIF-006": [
    [
      "src/test/pr-continuous-files.test.tsx",
      "in continuous mode draws only the active file until a near-viewport card is observed",
    ],
    [
      "src/test/pr-continuous-files.test.tsx",
      "defaults to a viewport per file and remembers the content-height choice",
    ],
    [
      "src/test/pr-continuous-files.test.tsx",
      "selects a short final card at the bottom and returns to the sticky threshold when scrolling up",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "applies shared mode through continuous scroll and lazy remount",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "automatically recovers only the current file in continuous Changes",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "does not guess a patch when comparison belongs to an older revision",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "restores the global mode when reopening, without reading every offscreen file",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "recovers a late patch beyond the aggregate cap without loading other files",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "switches back to Diff without changing selection and reuses the prepared source cache",
    ],
    [
      "src/test/pr-diff-context-warmup.test.tsx",
      "starts before the diff consumer mounts and shares the pending read",
    ],
    [
      "src/test/pr-diff-context-warmup.test.tsx",
      "waits for the MR panel to become active before preparing its selection",
    ],
    [
      "src/test/pr-diff-context-warmup.test.tsx",
      "keeps a late earlier selection out of the next selected file",
    ],
    [
      "src/test/pr-diff-context.test.tsx",
      "does not attach an old selection's late context to the next selected file",
    ],
    [
      "src/test/pr-diff-context.test.tsx",
      "refuses context from another head instead of pairing it with the shown patch",
    ],
    [
      "src/test/diff-mode-line-anchor.test.tsx",
      "keeps the anchor through a scroll during an armed wait",
    ],
    [
      "src/test/diff-mode-line-anchor.test.tsx",
      "a build replacing the one a restore waits on disarms it",
    ],
  ],
  "GE-DIF-005": [
    [
      "src/test/all-files-context-menus.test.tsx",
      "reveals an externally opened unchanged file without expanding unrelated folders",
    ],
    [
      "src/test/all-files-context-menus.test.tsx",
      "reveals only the selected unchanged commit file after the inventory arrives",
    ],
    [
      "src/test/all-files-context-menus.test.tsx",
      "refuses ambiguous local paths rather than opening a different file",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "opens a unique verified new-side source through the file browser while old-side stays in Peek",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "shows source line numbers without polluting the selected source or find text",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "reads the exact MR head snapshot and settles after source arrives",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "never shows another head's cached source while the next head is loading",
    ],
    [
      "src/test/pr-full-file-loading.test.tsx",
      "renders both complete identical nonempty versions with an empty native patch in unified",
    ],
    [
      "src/test/pr-full-file-loading.test.tsx",
      "renders both complete identical nonempty versions with an empty native patch in split",
    ],
    [
      "src/test/pr-full-file-loading.test.tsx",
      "renders the last line of a locale-sized identical file beyond the preview cap",
    ],
    [
      "src/test/all-files-context-menus.test.tsx",
      "lists the exact commit and uses the shared tree and context menu",
    ],
  ],
  "GE-DIF-010": [
    [
      "src/test/binary-file-summary.test.tsx",
      "reserves a blank line with no sentence while sizes load",
    ],
    [
      "src/test/binary-file-summary.test.tsx",
      "shows a size change with an exact-bytes sentence",
    ],
    [
      "src/test/binary-file-summary.test.tsx",
      "keeps the line blank on a failed read, with no notice",
    ],
    [
      "src/test/image-diff-captions.test.tsx",
      "adds the byte size to a measured side's dimensions",
    ],
    [
      "src/test/image-diff-captions.test.tsx",
      "names a byte-cap refusal's size",
    ],
    [
      "src/test/mr-painted-file-context.test.tsx",
      "shows the verified added image directly in GitLab Diff",
    ],
    [
      "src/test/mr-painted-file-context.test.tsx",
      "shows the verified modified image directly in GitLab Diff",
    ],
    [
      "src/test/mr-painted-file-context.test.tsx",
      "shows the verified deleted image directly in GitLab Diff",
    ],
    [
      "src/test/mr-painted-file-context.test.tsx",
      "switches SVG between its source diff and verified image without eager reads",
    ],
    [
      "src/test/source-language-preview.test.tsx",
      "keeps unknown languages readable, with no embedded active markup",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "treats NUL bytes as binary despite a null MIME",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "treats invalid UTF-8 bytes as binary despite a null MIME",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "settles an oversized refusal without decoding its withheld bytes",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "previews only a vetted raster MIME and waits for image decode before settling",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "settles a failed image decode with an explicit refusal",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "renders SVG and HTML as escaped source rather than active documents",
    ],
    [
      "src/test/pr-source-file.test.tsx",
      "uses a read-only virtualized plain editor for large source",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "labels the readable side when the other is too large and offers one-click return to Diff",
    ],
  ],
  // Shared settings pick, cross-view Full/Diff preference, exact layout
  // anchor and guard for a narrow/unavailable or oversized comparison.
  "GE-DIF-002": [
    [
      "src/test/diff-mode-line-anchor.test.tsx",
      "restores the top line when the new layout's rows are in the same commit",
    ],
    [
      "src/test/diff-mode-line-anchor.test.tsx",
      "unified to split to unified with no input returns the original line",
    ],
    [
      "src/test/diff-mode-line-anchor.test.tsx",
      "layouts whose rows differ in height don't walk the line",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "applies shared mode through continuous scroll and lazy remount",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "restores the global mode when reopening, without reading every offscreen file",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "offers retry when head preparation fails and leaves Diff reachable",
    ],
    [
      "src/test/pr-full-file-view.test.tsx",
      "labels the readable side when the other is too large and offers one-click return to Diff",
    ],
    [
      "src/test/hide-whitespace.test.tsx",
      "the layout radios follow the preference and write the pick",
    ],
    [
      "src/test/hide-whitespace.test.tsx",
      "a narrow pane holds Split with its reason and writes nothing",
    ],
    [
      "src/test/hide-whitespace.test.tsx",
      "the palette flips the layout on the read-only host, never while narrow",
    ],
    [
      "src/test/hide-whitespace.test.tsx",
      "the palette flips the layout on the staging host, never while narrow",
    ],
    [
      "src/test/view-preferences.test.tsx",
      "restores independent modes across mounted viewers and a fresh mount",
    ],
    [
      "src/test/diff-viewer-typechange.test.tsx",
      "uses shared file paging and shares Full file across index and worktree",
    ],
  ],
  "GE-DIF-003": [
    [
      "src/test/all-files-context-menus.test.tsx",
      "defaults All files to collapsed folders except the selected path; retains expansion across scope changes and filtering",
    ],
    [
      "src/test/all-files-context-menus.test.tsx",
      "marks collapsed All Files ancestor folders with unique local changed-file counts",
    ],
    [
      "src/test/all-files-context-menus.test.tsx",
      "shares compact icons, directory order, collapse/expand and reveal controls with MR files",
    ],
    [
      "src/test/all-files-context-menus.test.tsx",
      "reveals an externally opened unchanged file without expanding unrelated folders",
    ],
    [
      "src/test/all-files-context-menus.test.tsx",
      "reveals only the selected unchanged commit file after the inventory arrives",
    ],
    [
      "src/test/path-tree-changed-counts.test.ts",
      "counts unique paths recursively, not source-only or unrelated prefix paths",
    ],
    [
      "src/test/pr-files-tree.test.tsx",
      "marks every changed ancestor in All files while leaving source-only branches plain",
    ],
    [
      "src/test/pr-files-tree.test.tsx",
      "starts All files closed and expands one directory level without selecting files",
    ],
    [
      "src/test/pr-files-tree.test.tsx",
      "filters all-file paths without replacing the current file or losing folder state, and reveal clears the filter",
    ],
    [
      "src/test/pr-files-tree.test.tsx",
      "reveals a requested file through only its closed ancestors without taking header focus",
    ],
  ],
  "GE-DIF-012": [
    [
      "src/test/review-reference-engine.test.ts",
      "follows aliases and workspace packages across projects but excludes namesakes",
    ],
    [
      "src/test/review-reference-engine.test.ts",
      "does not use a result from a different revision or an incomplete snapshot silently",
    ],
    [
      "src/test/review-reference-engine.test.ts",
      "reports incomplete coverage rather than guessing a declaration without output configuration",
    ],
    [
      "src/test/review-reference-engine.test.ts",
      "resolves only verified tracked stale output identity",
    ],
    [
      "src/test/review-reference-engine.test.ts",
      "finds cross-package references with a missing shared declaration config, reporting partial coverage",
    ],
    [
      "src/test/load-package-source.test.ts",
      "reads only lazy tracked imports from the chosen immutable package",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "finds old-side references in unchanged files and restores the review",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "finds new-side references in unchanged files and restores the review",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "uses commit to open the exact external definition without replacing the diff",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "uses version-tag to open the exact external definition without replacing the diff",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "uses automatic to open the exact external definition without replacing the diff",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "uses private-unbuilt to open the exact external definition without replacing the diff",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "separates missing snapshot reads from the API diagnostics",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "separates unsupported snapshot reads from the API diagnostics",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "separates failed snapshot reads from the API diagnostics",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "records the reference snapshot API failure without its private error payload",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "opens a unique verified new-side source through the file browser while old-side stays in Peek",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "finds literal text in the pinned cross-repository source tab",
    ],
  ],

  // Hover/token and release behavior in the production navigation component,
  // same-file old/new location under a full dependency budget, lexical
  // shadowing and this.member in the semantic resolver, exact tracked
  // workspace/alias/re-export and missing/ambiguous/stale refusal.
  "GE-DIF-011": [
    [
      "src/test/review-definition-navigation.test.tsx",
      "opens an unbuilt workspace package with a private registry config from a matching local version tag",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "opens a provable old-side same-file definition despite a full dependency budget",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "opens a provable new-side same-file definition despite a full dependency budget",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "keeps a known workspace package (tracked) in the same snapshot without a source picker",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "keeps a known workspace package (missing) in the same snapshot without a source picker",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "keeps a known workspace package (duplicate) in the same snapshot without a source picker",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "underlines only the hovered identifier, with no request until click",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "joins split syntax spans and removes the highlight when navigation is disabled",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "keeps punctuation, comments, strings and keywords out of hover affordances",
    ],
    [
      "src/test/review-definition.test.ts",
      "finds same-file functions for JavaScript",
    ],
    [
      "src/test/review-definition.test.ts",
      "walks TSX through a re-export and the tracked alias config",
    ],
    [
      "src/test/review-definition.test.ts",
      "does not reuse text or line positions from a different commit",
    ],
    [
      "src/test/review-definition.test.ts",
      "opens unchanged subpath exports at the selected revision",
    ],
    [
      "src/test/review-definition.test.ts",
      "does not pick an arbitrary duplicate package",
    ],
    [
      "src/test/review-definition.test.ts",
      "resolves a shadowed lexical variable immediately at either revision",
    ],
    [
      "src/test/review-definition.test.ts",
      "resolves a member explicitly declared in the same class",
    ],
    [
      "src/test/review-definition.test.ts",
      "still requests dependencies for imported and inherited definitions",
    ],
  ],
  "GE-DIF-013": [
    ...[
      "locks a fling inside the same file, including a long noisy acceleration (1)",
      "locks a fling inside the same file, including a long noisy acceleration (-1)",
      "requires fresh 120px held for at least 180ms and commits on release, not while fingers push (1)",
      "requires fresh 120px held for at least 180ms and commits on release, not while fingers push (-1)",
      "does not arm for distance alone or duration alone",
      "ignores a decelerating fling beginning at the boundary",
      "cancels even an armed gesture on reversal or entering another scroll range (1)",
      "cancels even an armed gesture on reversal or entering another scroll range (-1)",
      "keeps a release arm through harmless decay and subpixel sign noise",
      "discrete wheel switches when three notches span 180ms and consumes the rest of the burst (1)",
      "discrete wheel switches when three notches span 180ms and consumes the rest of the burst (-1)",
      "does not page a discrete fast burst from inside or a three-notch burst under 180ms",
      "pulls down at the top, lifts the bottom, and caps movement at 36 pixels",
    ].map((title) => [gesture, title]),
    [
      "src/test/pr-continuous-files.test.tsx",
      "stops a fling, previews a fresh push and switches only after release; reversals cancel",
    ],
  ],
});

export function verifyDiffLayerContractCase(report, platform, id) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  assert.ok(
    Object.hasOwn(DIFF_LAYER_CONTRACT_POLICIES, id),
    "No complete Diff contract policy",
  );
  const expected = DIFF_LAYER_CONTRACT_POLICIES[id];
  const tests = report.actualTests;
  assert.ok(
    Number.isSafeInteger(tests?.total) && tests.total >= expected.length,
  );
  assert.equal(tests.passed, tests.total);
  assert.equal(tests.failed, 0);
  assert.equal(tests.pending, 0);
  const cases = report.cases.filter((c) => c.id === id);
  assert.equal(cases.length, 1, "Missing/duplicate Case");
  const c = cases[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(c.assertions.length, expected.length);
  for (const [path, title] of expected) {
    const matches = c.assertions.filter(
      (a) => a.path === path && a.title === title,
    );
    assert.equal(matches.length, 1, "Missing/duplicate contract " + title);
    assert.equal(matches[0].status, "passed");
    assert.ok(matches[0].fullName?.endsWith(title));
  }
}
