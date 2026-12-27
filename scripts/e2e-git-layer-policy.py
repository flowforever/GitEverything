"""Fixed, independently reviewed Git/Worktree/repository raw-log requirements.

Mirror e2e-git-layer-policy.mjs; do not dynamically trust the candidate catalog.
The artifact auditor must still verify source identity and provenance, exact
raw suite and Vitest logs, and run/job/artifact digests. No native proof here.
"""
_VARIANTS = ("vertical/light", "compact/dark")


def _markers(case, names):
    return {(case, name, variant) for name in names for variant in _VARIANTS}


def _titles(path, names):
    return {(path, name) for name in names}


GIT_LAYER_RENDERER_POLICY = {
    "GE-REP-002": {
        "desktop": _markers("GE-REP-002", (
            "real-auto-scan-cancel-identity-dedup-and-partial-warning",
            "real-auto-scan-same-name-selected-batch-retry-exact-store",
            "real-auto-scan-reload-dedup-and-no-new-tabs-or-clone",
        )),
    },
    "GE-GIT-005": {
        "repo": _markers("GE-GIT-005", (
            "real-history-prefix-search-select-copy-and-exact-diff",
            "real-history-load-more-then-local-filter",
            "real-tags-filter-exact-commit-target-retains-selection",
            "real-historical-file-blame-exact-revision-and-return",
            "real-local-branch-compare-exact-refs-no-write",
        )),
    },
    "GE-WT-003": {
        "repo": _markers("GE-WT-004", (
            "real-edit-pulse-clears-without-inventing-git-change",
        )) | _markers("GE-WT-003", (
            "real-two-file-follow-requires-git-evidence-keeps-focus",
            "real-disable-retains-selection-reenable-only-new-events",
        )),
    },
}

GIT_LAYER_CONTRACT_POLICY = {
    "GE-REP-002": _titles("src/test/repository-auto-scan.test.tsx", (
        "hides existing checkouts and adds only the selected checkout, not its same-name sibling",
        "hides only the saved checkout and its filesystem alias, not case-distinct or linked checkouts",
        "adds all eligible results on one click and selects only failed items for retry",
        "does not scan if the native folder picker is cancelled",
        "distinguishes empty results from an incomplete scan and failure",
    )),
    "GE-WT-002": _titles("src/test/recent-worktrees-panel.test.tsx", (
        "lists all unique local worktrees across repositories by HEAD commit, excluding main checkouts and internal sessions",
        "uses linked-only passive reads, filters by repository, branch and path, and sorts known HEAD times",
        "filters status across unloaded rows, protects current and locked checkouts, and previews dirty removal",
        "opens the exact selected checkout and refreshes the inventory",
    )) | _titles("src/test/delete-worktree-preview.test.tsx", (
        "shows both statuses of a renamed file and untracked files, then explicitly forces removal",
        "requires a new confirmation when a new path appears",
        "does not force a clean worktree",
        "prevents removal if the status read fails",
        "keeps locked worktrees protected even with a known list",
    )),
}
