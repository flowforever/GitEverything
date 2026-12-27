"""Independently fixed GE-DIF-008 renderer scope; no native/contract claim.

Mirror the JS requirements independently of mutable candidate registration.
The integration artifact auditor must separately verify the exact source,
workflow, raw-suite log and artifact digests.
"""
CASE = "GE-DIF-008"


def markers(checks, variants, case=CASE):
    return {(case, check, variant) for check in checks for variant in variants}


SEMANTIC = "GE-DIF-011"
REFERENCE = "GE-DIF-012"
TOOLBAR = "GE-DIF-014"
DIFF_RENDERER_POLICY = {
    "GE-DIF-003": {
        "review": markers(("all-files-folder-count-and-flat-tree-navigation","actual-recursive-count-default-collapse-filter-and-exact-source-ancestor-reveal"),("vertical","compact","horizontal"),"GE-DIF-003"),
        "preferences": markers(("exact-tree-target-visible-after-distant-wheel",),("vertical/light","compact/dark","horizontal/light"),"GE-DIF-003"),
    },
    "GE-DIF-004": {
        "review": markers(("retained-file-tree-hover-pin-opened-files-no-resting-line","actual-filter-selection-scroll-and-pointer-width-retained-across-hover-pin"),("vertical","compact","horizontal"),"GE-DIF-004"),
    },
    "GE-DIF-002": {
        "preferences": markers(("full-file-global-preference-reload-and-restore",),("vertical/light","compact/dark","horizontal/light"),"GE-DIF-002"),
        "diff-media": markers(("full-comparison-overbudget-safe-readonly-side-and-next-file-still-full","actual-split-unified-global-file-and-reload-persistence-narrow-safe-fallback"),("light/1440",),"GE-DIF-002"),
    },
    "GE-DIF-013": {
        "review": markers(("browser-synthetic-wheel-fling-armed-release-and-reverse",),("vertical/light","compact/dark","horizontal/light"),"GE-DIF-013"),
    },
    "GE-DIF-001": {
        "diff-media": markers(("added-deleted-modified-renamed-mr-diff-exact-comparison-lines-path-and-counts","added-deleted-full-file-absent-side-exact-base-head-provenance-persisted"),("split/light",),"GE-DIF-001"),
        "repo": markers(('repo-added-deleted-modified-renamed-exact-index-worktree-lines-counts-hunk', 'commit-added-deleted-modified-renamed-exact-parent-head-lines-counts-hunk'),("vertical/light",),"GE-DIF-001"),
    },
    "GE-DIF-015": {
        "preferences": markers(("over100-files-bounded-mount-and-comparison-reads",),("vertical/light","compact/dark","horizontal/light"),"GE-DIF-015"),
        "diff-media": markers(("112-files-full-1800-row-wheel-6000-row-fallback-and-bounded-reads-dom",),("light/1440",),"GE-DIF-015"),
    },
    "GE-DIF-006": {
        "preferences": markers(("distant-real-wheel-hydration-anchor-and-exact-tree-jump",),("vertical/light","compact/dark","horizontal/light"),"GE-DIF-006"),
        "diff-concurrency": markers(("single-file-late-immutable-snapshot-cannot-replace-selected-file-and-cache-isolated",),("light/1440",),"GE-DIF-006"),
    },
    "GE-DIF-005": {
        "review": markers(('unchanged-file-open-preview-and-independent-close',), ('vertical', 'compact', 'horizontal'), 'GE-DIF-005'),
        "diff-media": markers(('exact-unchanged-head-source-line-gutter-ancestor-only-no-blank-rows',), ('split/light',), 'GE-DIF-005'),
    },
    "GE-DIF-010": {
        "diff-media": markers(('unknown-binary-mr-no-text-diff-safe-placeholder', 'markdown-rendered-comparison-and-raw-exact-immutable-head', 'verified-mr-png-actual-decoded-old-new-pixels-and-fullscreen', 'verified-mr-svg-text-image-switch-decodes-exact-both-sides', 'verified-mr-image-oversize-and-html-masquerade-refused-safe-old-side', 'invalid-utf8-nul-oversize-text-and-unknown-extension-safe-source-refusals', 'large-text-source-virtualized-readonly-exact-last-line'), ('split/light',), 'GE-DIF-010'),
    },
    TOOLBAR: {
        "navigation": markers(
            ("quick-open-unchanged-exact-file-line-and-back",
             "mr-search-explicit-unchanged-head-and-file-history"),
            ("split/light",), TOOLBAR,
        ) | markers(
            ("actual-copy-path-syntax-options-exact-source-no-unintended-write",),
            ("split/light/toolbar",), TOOLBAR,
        ),
    },
    REFERENCE: {
        "navigation": markers(
            ("reference-drawer-changed-unchanged-exact-peek-excludes-namesake",),
            ("split/light",), REFERENCE,
        ) | markers(
            ("cross-repo-manual-tag-pins-selected-checkout-immutable-source-tab",),
            ("split/light/cross-repo",), REFERENCE,
        ) | markers(
            ("partial-unsupported-reference-old-new-exact-peek-no-guessed-target",),
            ("split/light/partial-references",), REFERENCE,
        ),
    },
    SEMANTIC: {
        "navigation": markers(
            ("exact-token-ctrl-hover-no-snapshot-read-release",
             "old-new-same-file-local-symbol-exact-immutable-line"),
            ("split/light",), SEMANTIC,
        ) | markers(
            ("unbuilt-monorepo-workspace-export-base-peek-and-head-source",
             "tracked-nested-tsconfig-alias-and-reexport-head-source"),
            ("split/light/workspace",), SEMANTIC,
        ) | markers(
            ("duplicate-workspace-package-refuses-arbitrary-or-external-source",),
            ("split/light/duplicate-workspace",), SEMANTIC,
        ) | markers(
            ("old-new-this-member-exact-class-declaration",),
            ("split/light/member",), SEMANTIC,
        ),
    },
    CASE: {
        "preferences": markers(
            ("rendered-markdown-both-side-caret-and-selection",),
            ("vertical/light", "compact/dark", "horizontal/light"),
        ) | markers(
            ("full-code-both-side-changed-unchanged-caret-and-selection",),
            ("vertical/light", "horizontal/light"),
        ),
        "diff-caret": markers(
            (
                "unicode-crlf-split-code-both-side-exact-scalar-and-column-copy-no-edit",
                "unicode-crlf-rendered-markdown-both-side-exact-scalar-and-column-copy-no-edit",
                "unicode-crlf-ordinary-immutable-source-exact-native-copy-no-edit",
            ),
            ("split/light", "split/dark"),
        ),
    },
}


def verify_diff_renderer_case(report, platform, case):
    assert platform == report["platform"] == "linux"
    assert report["layer"] == "renderer-e2e"
    assert report["outcome"] == "subchecks-passed"
    assert report["errors"] == []
    assert case in DIFF_RENDERER_POLICY
    fixed = {(suite, cid, marker, variant)
             for suite, markers in DIFF_RENDERER_POLICY[case].items()
             for cid, marker, variant in markers}
    rows = [c for c in report["checks"] if c["id"] == case]
    assert len(rows) == len(fixed), "missing/extra renderer markers"
    assert all(c["result"] == "passed" for c in rows)
    actual = {(c["suite"], c["id"], c["check"], c["variant"]) for c in rows}
    assert actual == fixed and len(actual) == len(rows), "missing/duplicate renderer markers"
