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
    "GE-GIT-005": _titles("src/test/history-search.test.tsx", (
        "finds a commit beyond the loaded pages by an uppercase, padded prefix",
        "accepts a full 64-char id",
        "lists every on-branch match of an ambiguous prefix, in wire order",
        "copies the exact full searched SHA rather than the abbreviated row label or another matching commit",
        "loads the next exact history page once, locally filters its unique commit and retains exact selection without a search-all read",
    )) | _titles("src/test/repo-tag-table.test.tsx", (
        "displays fetched commit information and keeps row selection and filtering",
        "filters by tag name, exposes the exact full target SHA and preserves selection on clearing without checkout",
    )) | _titles("src/test/compare-remote-picker.test.tsx", (
        "stores a local pick bare and never fetches",
        "selects the exact slashed local compare ref, reads exact repo and pair, and replaces old commits without fetching or adding a remote",
    )) | _titles("src/test/blame-dialog-rev.test.tsx", (
        "reads the exact repository path and full historical revision, never substituting working-tree blame on revision failure",
    )) | _titles("src/test/repo-commit-diff-exact.test.tsx", (
        "paints modified Commit Detail with exact parent and commit path counts hunk rows",
        "paints added Commit Detail with exact parent and commit path counts hunk rows",
        "paints deleted Commit Detail with exact parent and commit path counts hunk rows",
        "paints renamed Commit Detail with exact parent and commit path counts hunk rows",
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
    "GE-WT-003": _titles("src/test/agent-file-progress.test.tsx", (
        "follows only a fresh unambiguous event verified by a subsequent Git read",
        "opts into automatic tracking once and restores manual selections when turned off",
        "shows a shell-observed Git change without claiming confirmed authorship",
        "loads worktree activity in automatic mode with no manual selections",
        "can pause Follow latest and opens only diff-confirmed history rows",
        "shows each confirmed file in a batch, waits before switching, and stops on manual scroll",
    )) | _titles("src/test/agent-progress-work-tabs.test.tsx", (
        "counts distinct editing files only on their checkout and keeps compact tabs dot-only",
    )) | _titles("src/test/e2e-worktree-follow-contract.test.tsx", (
        "actual Changes follows each independently Git-confirmed file in order without moving user focus or following a foreign checkout",
        "actual Follow latest switch retains manual selection while off, does not replay old reports after re-enable and follows only a new Git-confirmed report",
        "actual Changes keeps selection on a stale failed Git read and follows the exact reported path only after a successful new Git status",
        "actual Changes stops activity and automatic file selection when the checkout observation scope is disabled despite later confirmed Git changes",
    )),
}
