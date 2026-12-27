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
