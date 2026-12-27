"""Audit NEW/changed admitted evidence against actual GitHub Actions API and
archive bytes before allowing a proof PR to merge. Existing merged evidence is
durable; do not require an already expired artifact to be re-downloaded forever.
Uses only the repository's read-only Actions token on hosted CI."""
import hashlib
import io
import importlib.util
import json
import os
import pathlib
import re
import subprocess
import zipfile

_renderer_canonical_spec = importlib.util.spec_from_file_location("e2e_renderer_canonical_admission", pathlib.Path(__file__).with_name("e2e-renderer-canonical-admission.py"))
assert _renderer_canonical_spec and _renderer_canonical_spec.loader
_renderer_canonical = importlib.util.module_from_spec(_renderer_canonical_spec)
_renderer_canonical_spec.loader.exec_module(_renderer_canonical)

_git_policy_spec = importlib.util.spec_from_file_location("e2e_git_layer_policy", pathlib.Path(__file__).with_name("e2e-git-layer-policy.py"))
assert _git_policy_spec and _git_policy_spec.loader
_git_policy = importlib.util.module_from_spec(_git_policy_spec)
_git_policy_spec.loader.exec_module(_git_policy)

_ai_policy_spec = importlib.util.spec_from_file_location("e2e_ai_integration_layer_policy", pathlib.Path(__file__).with_name("e2e-ai-integration-layer-policy.py"))
assert _ai_policy_spec and _ai_policy_spec.loader
_ai_policy = importlib.util.module_from_spec(_ai_policy_spec)
_ai_policy_spec.loader.exec_module(_ai_policy)

_diff_policy_spec = importlib.util.spec_from_file_location("e2e_diff_layer_policy", pathlib.Path(__file__).with_name("e2e-diff-layer-policy.py"))
assert _diff_policy_spec and _diff_policy_spec.loader
_diff_policy = importlib.util.module_from_spec(_diff_policy_spec)
_diff_policy_spec.loader.exec_module(_diff_policy)

_diff_renderer_policy_spec = importlib.util.spec_from_file_location("e2e_diff_renderer_policy", pathlib.Path(__file__).with_name("e2e-diff-renderer-policy.py"))
assert _diff_renderer_policy_spec and _diff_renderer_policy_spec.loader
_diff_renderer_policy = importlib.util.module_from_spec(_diff_renderer_policy_spec)
_diff_renderer_policy_spec.loader.exec_module(_diff_renderer_policy)

_app_policy_spec = importlib.util.spec_from_file_location("e2e_app_layer_policy", pathlib.Path(__file__).with_name("e2e-app-layer-policy.py"))
assert _app_policy_spec and _app_policy_spec.loader
_app_policy = importlib.util.module_from_spec(_app_policy_spec)
_app_policy_spec.loader.exec_module(_app_policy)

_mr_entry_policy_spec = importlib.util.spec_from_file_location("e2e_mr_entry_layer_policy", pathlib.Path(__file__).with_name("e2e-mr-entry-layer-policy.py"))
assert _mr_entry_policy_spec and _mr_entry_policy_spec.loader
_mr_entry_policy = importlib.util.module_from_spec(_mr_entry_policy_spec)
_mr_entry_policy_spec.loader.exec_module(_mr_entry_policy)

_mr_metadata_policy_spec = importlib.util.spec_from_file_location("e2e_mr_metadata_contract_policy", pathlib.Path(__file__).with_name("e2e-mr-metadata-contract-policy.py"))
assert _mr_metadata_policy_spec and _mr_metadata_policy_spec.loader
_mr_metadata_policy = importlib.util.module_from_spec(_mr_metadata_policy_spec)
_mr_metadata_policy_spec.loader.exec_module(_mr_metadata_policy)

_package_spec = importlib.util.spec_from_file_location("e2e_native_package_policy", pathlib.Path(__file__).with_name("e2e-native-package-policy.py"))
assert _package_spec and _package_spec.loader
_package_policy = importlib.util.module_from_spec(_package_spec)
_package_spec.loader.exec_module(_package_policy)

_git003_spec = importlib.util.spec_from_file_location("e2e_git003_contract_policy", pathlib.Path(__file__).with_name("e2e-git-003-contract-policy.py"))
assert _git003_spec and _git003_spec.loader
_git003_policy = importlib.util.module_from_spec(_git003_spec)
_git003_spec.loader.exec_module(_git003_policy)
_wt001_spec = importlib.util.spec_from_file_location("e2e_wt001_contract_policy", pathlib.Path(__file__).with_name("e2e-wt-001-contract-policy.py"))
assert _wt001_spec and _wt001_spec.loader
_wt001_policy = importlib.util.module_from_spec(_wt001_spec)
_wt001_spec.loader.exec_module(_wt001_policy)

_nat_renderer_spec = importlib.util.spec_from_file_location("e2e_nat_renderer_policy", pathlib.Path(__file__).with_name("e2e-nat-renderer-policy.py"))
assert _nat_renderer_spec and _nat_renderer_spec.loader
_nat_renderer = importlib.util.module_from_spec(_nat_renderer_spec)
_nat_renderer_spec.loader.exec_module(_nat_renderer)
_sec_renderer_spec=importlib.util.spec_from_file_location('e2e_sec_renderer_policy',pathlib.Path(__file__).with_name('e2e-sec-renderer-policy.py'))
assert _sec_renderer_spec and _sec_renderer_spec.loader
_sec_renderer=importlib.util.module_from_spec(_sec_renderer_spec)
_sec_renderer_spec.loader.exec_module(_sec_renderer)
_privacy_renderer_spec=importlib.util.spec_from_file_location('e2e_privacy_renderer_policy',pathlib.Path(__file__).with_name('e2e-privacy-renderer-policy.py'))
assert _privacy_renderer_spec and _privacy_renderer_spec.loader
_privacy_renderer=importlib.util.module_from_spec(_privacy_renderer_spec)
_privacy_renderer_spec.loader.exec_module(_privacy_renderer)


_nat007_spec=importlib.util.spec_from_file_location("e2e_nat_contract_policy",pathlib.Path(__file__).with_name("e2e-nat-contract-policy.py"))
assert _nat007_spec and _nat007_spec.loader
_nat007=importlib.util.module_from_spec(_nat007_spec)
_nat007_spec.loader.exec_module(_nat007)
_sec001_spec=importlib.util.spec_from_file_location("e2e_sec_contract_policy",pathlib.Path(__file__).with_name("e2e-sec-contract-policy.py"))
assert _sec001_spec and _sec001_spec.loader
_sec001=importlib.util.module_from_spec(_sec001_spec)
_sec001_spec.loader.exec_module(_sec001)
_sec002_spec=importlib.util.spec_from_file_location("e2e_sec_contract_policy",pathlib.Path(__file__).with_name("e2e-sec002-contract-policy.py"))
assert _sec002_spec and _sec002_spec.loader
_sec002=importlib.util.module_from_spec(_sec002_spec)
_sec002_spec.loader.exec_module(_sec002)

def package_policy(env):
    return _package_policy.classify(env["caseId"],env["level"],env["platform"])

_wt_native_spec = importlib.util.spec_from_file_location("e2e_native_worktree_admission", pathlib.Path(__file__).with_name("e2e-native-worktree-admission.py"))
assert _wt_native_spec and _wt_native_spec.loader
_wt_native = importlib.util.module_from_spec(_wt_native_spec)
_wt_native_spec.loader.exec_module(_wt_native)


REPO = "flowforever/GitEverything"
REPO_ID = 1460836179
CAT = "test/e2e/catalog/cases.json"
EVIDENCE = re.compile(r"docs/quality/baseline/evidence/(GE-WT-00[12]/native-linux|GE-NAT-001/packaged-windows|GE-GIT-001/native-(linux|windows|macos)|(GE-SEC-001|GE-SEC-002|GE-NAT-001|GE-NAT-002|GE-NAT-003|GE-NAT-004|GE-NAT-005|GE-NAT-006|GE-NAT-007|GE-DIF-009|GE-GIT-001|GE-REP-003|GE-REP-004|GE-REP-005|GE-REP-006|GE-REP-007|GE-MY-004|GE-MY-005|GE-MR-006|GE-MY-001|GE-MY-002|GE-MY-003|GE-MY-006|GE-MY-007|GE-MR-001|GE-MR-002|GE-MR-003|GE-MR-004|GE-MR-007|GE-MR-008|GE-MR-009|GE-MR-010|GE-REP-001|GE-REP-002|GE-GIT-003|GE-GIT-005|GE-WT-001|GE-WT-003|GE-WT-002|GE-AI-001|GE-AI-002|GE-AI-004|GE-AI-006|GE-INT-001|GE-INT-002|GE-INT-003|GE-DIF-001|GE-DIF-015|GE-DIF-006|GE-DIF-005|GE-DIF-010|GE-DIF-002|GE-DIF-003|GE-DIF-004|GE-DIF-008|GE-DIF-011|GE-DIF-012|GE-DIF-013|GE-DIF-014|GE-APP-001|GE-APP-002|GE-APP-003|GE-APP-004|GE-APP-005|GE-APP-006|GE-APP-007|GE-APP-009|GE-APP-010)/(renderer-e2e|contract)-linux)-\d+\.json")
MARKDOWN_CHECKS = {"default-markdown-diff-and-slow-tree-anchor", "actual-markdown-four-modes-exact-synthetic-sides-and-reload"}
MARKDOWN_VARIANTS = {"vertical/light", "compact/dark", "horizontal/light"}


GIT_CHECKS = {"real-renderer-stage-unstage-commit-exact-wire-unrelated-file"}
GIT_VARIANTS = {"1440/light", "1024/dark"}
REPO_GRID_PAIRS = ({("remember-grid-list-on-reload", "vertical/light")} |
    {("responsive-grid-no-current-badge", v) for v in (
        "vertical/light/1440", "vertical/dark/1440", "compact/light/1440",
        "compact/dark/1440", "horizontal/light/1440", "compact/light/640",
        "compact/light/410", "compact/light-white/1440", "compact/rose-dark/1440")} |
    {("search-geometry-stable-on-type-clear", v) for v in ("compact","vertical","horizontal")})

REPO_PINS_PAIRS = {('actual-pin-unpin-settings-reload-grid-list', 'vertical/light'), ('pinned-fold-grid-list-reload-all', 'vertical/light')}

REPO_NAVIGATION_PAIRS = {('spatial-focus-hover-menu', 'vertical/light'), ('real-repo-grid-checkout-navigation', 'context-menu-main'), ('real-repo-grid-checkout-navigation', 'enter-linked'), ('real-repo-grid-checkout-navigation', 'shift-enter-main')}

REPO_IDENTITY_PAIRS = {('actual-mywork-review-clone-identity', 'port'), ('actual-mywork-review-clone-identity', 'stale'), ('actual-mywork-review-clone-identity', 'namespace'), ('actual-mywork-review-clone-identity', 'automatic'), ('actual-mywork-review-clone-identity', 'host'), ('actual-mywork-review-clone-identity', 'explicit')}

REPO_ACTIONS_PAIRS = {("actual-repository-menu-actions-and-settings","vertical/light")}

MY_WORK_ISSUE_PAIRS = {("exact-repository-issue-identity-and-visibility", "in-list"), ("exact-repository-issue-identity-and-visibility", "off-first-page"), ("exact-issue-browser-fallback-without-clone", "remote-only"), ("exact-issue-browser-fallback-without-clone", "wrong-host")}

WATCHED_MR_PAIRS = {("watch-add-filter-reload-remove","vertical/light"),("watch-add-filter-reload-remove","compact/dark"),("watched-exact-status-closed-rejected-merged-persisted","vertical/light")}

MR_LOCAL_PAIRS = ({("exact-local-staged-unstaged-remote-diff-isolation",v) for v in ("vertical/light","compact/light","compact/dark")} |
    {("local-association-refuses-missing-ambiguous-stale",v) for v in ("missing","wrong-host","ambiguous","branch-switched")})

MR_LOCAL_CONTRACT = {
    ("src/test/mr-local-worktree.test.ts", 'requires explicit source identity and rejects malformed names'),
    ("src/test/mr-local-worktree.test.ts", 'finds one exact linked branch across repeated repo paths'),
    ("src/test/mr-local-worktree.test.ts", 'rejects exact branch in a different source identity: {"path":"other/sub/source"}'),
    ("src/test/mr-local-worktree.test.ts", 'rejects exact branch in a different source identity: {"path":"group/sub/target"}'),
    ("src/test/mr-local-worktree.test.ts", 'rejects exact branch in a different source identity: {"authority":"git.example.test"}'),
    ("src/test/mr-local-worktree.test.ts", 'rejects exact branch in a different source identity: {"host":"evil.example.test"}'),
    ("src/test/mr-local-worktree.test.ts", 'rejects exact branch in a different source identity: {"provider":"github"}'),
    ("src/test/mr-local-worktree.test.ts", 'does not guess amongst distinct matching worktrees'),
    ("src/test/mr-local-worktree.test.ts", 'deduplicates paths from multiple registered aliases'),
    ("src/test/mr-local-worktree.test.ts", 'refuses main, detached and case-different branch rows'),
    ("src/test/mr-local-worktree.test.ts", 'reports an unreadable source Worktree list without picking another'),
    ("src/test/mr-local-worktree.test.ts", 'does not display stale status after a branch switch, deletion or replacement'),
    ("src/test/mr-local-worktree.test.ts", 'rejects a local branch with a conflicting tracking route'),
}

# Fixed reviewed cross-case/suite prerequisite maps (mirrored by JS admission).
WORK_RENDERER_POLICY = {
    "GE-MR-009": {
        "mywork": {("GE-MR-009",c,"light") for c in ("actual-cold-http-errors-details-retry-and-incomplete-empty-distinction","actual-active-account-switch-holds-new-result-and-logout-hides-old-rows")},
        "mr-refresh": {("GE-MR-009",c,"split/light") for c in ("rate-limited-retained-mr-refresh-keeps-draft-and-offers-retry","browser-offline-review-submit-refused-and-reconnect-never-replays")},
    },
    "GE-MR-010": {"repo-forge": {("GE-MR-010",c,"light") for c in ("repo-mr-state-tabs-pagination-filter-and-open-exact-late-page-document","repo-issue-state-tabs-pagination-filter-and-open-exact-late-page-detail","repo-issue-create-cancel-no-write-explicit-confirm-one-write-and-open-created-detail","repo-mr-create-cancel-no-write-explicit-confirm-one-write-and-open-created-detail")}},
    "GE-MR-007": {
        "review": {("GE-MR-007","actual-large-conversation-image-aspect-fit-100-percent-and-return",v) for v in ("vertical/light","compact/dark","horizontal/dark")},
        "mr-metadata": {("GE-MR-007","actual-description-code-link-markdown-copy-collapse-focus-discussion",v) for v in ("light","dark")},
    },
    "GE-MR-008": {
        "mr-sections": {("GE-MR-008",c,"split/light") for c in ("commit-exact-revision-review-changes-retains-selected-file-and-minimized-mr-search","actual-detached-review-boot-toolbar-and-dock-exact-context")},
    },
    "GE-MR-004": {
        "mr-actions": {("GE-MR-004",c,"split/light") for c in ("lgtm-plain-comment-approval-refusal-rollback-approve-withdraw","actual-close-merge-confirm-cancel-exact-sha-and-state","actual-permission-missing-head-and-server-stale-merge-guards")},
    },
    "GE-MY-007": {
        "repo": {("GE-MY-007","repo-single-global-activity-and-empty-popover",v) for v in ("vertical","compact")},
        "mr-entry": {("GE-MY-007","actual-unread-hover-open-exact-mr-repo-route-and-mark-all",v) for v in ("light","dark")} | {("GE-MY-007","actual-automatic-reconnect-refresh-retains-row-filter-and-document","dark")},
    },
    "GE-MY-001": {
        "mywork": (
            {("GE-MY-001",c,v) for c in ("actual-provider-host-iid-independence-and-group-collapse","actual-settings-opt-out-preserved-across-reload-no-github-requests","actual-team-mentioned-todo-host-scopes-counts-exact-completion") for v in ("light","dark")} |
            {("GE-MY-002",c,v) for c in ("actual-200-unique-pagination-retry-provider-isolated-cursor","actual-late-page-discarded-on-status-change-and-return") for v in ("light","dark")}
        ),
        "desktop": {("GE-MY-001","mentioned-mine-list-geometry-and-collapse",v) for v in ("vertical/light","compact/light","horizontal/light","vertical/dark","compact/dark","horizontal/dark")},
    },
    "GE-MY-003": {
        "mywork": (
            {("GE-MY-002",c,v) for c in ("actual-200-unique-pagination-retry-provider-isolated-cursor","actual-late-page-discarded-on-status-change-and-return") for v in ("light","dark")} |
            {("GE-MY-003",c,v) for c in ("actual-author-label-title-filter-intersection-and-clear","actual-saved-custom-label-queue-validation-dedup-and-reload","actual-saved-queue-transient-filters-retained-across-settings-tab") for v in ("light","dark")}
        ),
    },
    "GE-MR-003": {
        "mr-actions": {
            ("GE-MR-003","private-inline-draft-reload-edit-discard-and-submit-cancel","split/light"),
            ("GE-MR-003","submit-review-posts-one-exact-comment-then-clears-private-draft","split/light"),
            ("GE-MR-003","returned-thread-local-reply-cancel-exact-reply-and-own-comment-edit","split/light"),
        },
    },
    'GE-MY-002': {
        'mywork': {
            ('GE-MY-001', 'actual-provider-host-iid-independence-and-group-collapse', 'light'),
            ('GE-MY-001', 'actual-provider-host-iid-independence-and-group-collapse', 'dark'),
            ('GE-MY-001', 'actual-team-mentioned-todo-host-scopes-counts-exact-completion', 'light'),
            ('GE-MY-001', 'actual-team-mentioned-todo-host-scopes-counts-exact-completion', 'dark'),
            ('GE-MY-001', 'actual-settings-opt-out-preserved-across-reload-no-github-requests', 'light'),
            ('GE-MY-001', 'actual-settings-opt-out-preserved-across-reload-no-github-requests', 'dark'),
            ('GE-MY-002', 'actual-200-unique-pagination-retry-provider-isolated-cursor', 'light'),
            ('GE-MY-002', 'actual-200-unique-pagination-retry-provider-isolated-cursor', 'dark'),
            ('GE-MY-002', 'actual-late-page-discarded-on-status-change-and-return', 'light'),
            ('GE-MY-002', 'actual-late-page-discarded-on-status-change-and-return', 'dark'),
        },
    },
    'GE-MY-006': {
        'clipboard-mr': {
            ('GE-MY-006', 'actual-role-unknown-invalid-account-host-closed-duplicate-suppression', 'light'),
            ('GE-MY-006', 'actual-role-unknown-invalid-account-host-closed-duplicate-suppression', 'dark'),
            ('GE-MY-006', 'actual-slow-qualification-clipboard-and-same-login-account-change-suppression', 'light'),
            ('GE-MY-006', 'actual-slow-qualification-clipboard-and-same-login-account-change-suppression', 'dark'),
            ('GE-MY-006', 'actual-watch-confirm-revalidates-role-account-and-closed-state', 'light'),
            ('GE-MY-006', 'actual-watch-confirm-revalidates-role-account-and-closed-state', 'dark'),
            ('GE-MY-006', 'actual-qualified-merged-explicit-confirm-watch-once-and-reload-no-duplicate', 'light'),
            ('GE-MY-006', 'actual-qualified-merged-explicit-confirm-watch-once-and-reload-no-duplicate', 'dark'),
        },
        'desktop': {
            ('GE-MY-006', 'clipboard-qualifying-decline-duplicate-participant', 'vertical/light'),
            ('GE-MY-006', 'clipboard-qualifying-decline-duplicate-participant', 'compact/dark'),
        },
    },
    'GE-MR-002': {
        'mr-metadata': {
            ('GE-MR-002', 'actual-known-author-distinct-roles-labels-pipeline-approval-exact-branch-mr-copy-wide-compact', 'light'),
            ('GE-MR-002', 'actual-known-author-distinct-roles-labels-pipeline-approval-exact-branch-mr-copy-wide-compact', 'dark'),
            ('GE-MR-002', 'actual-unknown-checks-reviewers-approval-never-as-success-empty-or-not-approved', 'light'),
            ('GE-MR-002', 'actual-unknown-checks-reviewers-approval-never-as-success-empty-or-not-approved', 'dark'),
            ('GE-MR-002', 'actual-failed-pipeline-distinct-from-known-empty-no-success', 'light'),
            ('GE-MR-002', 'actual-failed-pipeline-distinct-from-known-empty-no-success', 'dark'),
            ('GE-MR-007', 'actual-description-code-link-markdown-copy-collapse-focus-discussion', 'light'),
            ('GE-MR-007', 'actual-description-code-link-markdown-copy-collapse-focus-discussion', 'dark'),
        },
    },
}
WORK_CONTRACT_POLICY = {
    "GE-MR-009": {
        ("src/test/myworks-home.test.tsx", "detects a CLI account change independently and clears inactive personal pages"),
        ("src/test/myworks-home.test.tsx", "clears fresh home pages when reconnecting without any repository status query"),
        ("src/test/pr-diff-context.test.tsx", "keeps the partial diff while nearby code waits for the connection"),
        ("src/test/pr-diff-context.test.tsx", "retains the partial patch when the paired versions cannot be read"),
        ("src/test/myworks-home.test.tsx", "shows HTTP 401 as failure not empty, retains exact error details and retries to known empty"),
        ("src/test/myworks-home.test.tsx", "shows HTTP 403 as failure not empty, retains exact error details and retries to known empty"),
        ("src/test/myworks-home.test.tsx", "shows HTTP 429 as failure not empty, retains exact error details and retries to known empty"),
        ("src/test/myworks-home.test.tsx", "shows HTTP 503 as failure not empty, retains exact error details and retries to known empty"),
        ("src/test/myworks-home.test.tsx", "distinguishes incomplete empty provider response from a known empty inbox"),
        ("src/test/myworks-home.test.tsx", "shows offline first read as waiting rather than known empty and reconnects to the actual result"),
        ("src/test/myworks-home.test.tsx", "clears the visible old account MR when a new authenticated account is confirmed and hides it on logout"),
        ("src/test/ai-review-draft-submit.test.tsx", "refuses offline review submit, preserves exact draft on reconnect and never replays until explicit submit"),
        ("src/test/attachment-pr-view.test.tsx", "shows a first-load MR error as retryable and replaces it with the exact pending frame before a successful response"),
        ("src/test/attachment-pr-view.test.tsx", "never paints a slow superseded MR response over the newer exact selected MR after its content is visible"),
        ("src/test/attachment-pr-view.test.tsx", "discloses unknown reviewer and approval reads and never treats unknown pipeline as success or known empty"),
    },
    "GE-MR-010": {
        ("src/test/create-local-issue-drafts.test.tsx", "holds Create with its reason and starts nothing more while its create runs (T19)"),
        ("src/test/create-local-issue-drafts.test.tsx", "holds the newer draft after the older create settles (T20)"),
        ("src/test/create-local-issue-drafts.test.tsx", "keeps the newer draft held when the older create fails, and re-arms on its own failure (T21)"),
        ("src/test/issue-picker-status.test.tsx", "pending reads say Loading…, never No matching issues."),
        ("src/test/issue-picker-status.test.tsx", "one failed read over rows shows the rows and the partial line"),
        ("src/test/issue-picker-status.test.tsx", "both reads failed says Couldn't load issues. with no partial line"),
        ("src/test/issue-picker-status.test.tsx", "reads parked offline say offline, never No matching issues."),
        ("src/test/pr-list-state-tabs.test.tsx", "opens the exact Repo MR row as one host-repository-iid document and deduplicates a repeated selection"),
        ("src/test/pr-list-state-tabs.test.tsx", "shows target branch and My Works status semantics in Repo Detail"),
        ("src/test/pr-list-state-tabs.test.tsx", "files local rows per tab and sends unmerged for Closed"),
        ("src/test/pr-list-state-tabs.test.tsx", "paginates real Repo MR rows, filters loaded results, resets limit and opens the exact remote MR"),
        ("src/test/pr-list-state-tabs.test.tsx", "paginates real Repo Issues, filters loaded results, resets Closed and selects the exact issue"),
        ("src/test/create-pr-preset.test.tsx", "cancels an explicitly filled remote PR draft without any create call"),
        ("src/test/create-pr-preset.test.tsx", "submits the bare base"),
        ("src/test/create-pr-preset.test.tsx", "marks, comments on, triggers and hands off a PR with a number, as before"),
        ("src/test/attachment-issue-create.test.tsx", "cancels an explicitly filled Issue draft then creates only upon the confirmed action with exact wire and fresh row"),
        ("src/test/attachment-issue-create.test.tsx", "starts one create from two submit events in one task (T7b)"),
    },
    "GE-MR-003": {
        ("src/test/pr-review-panel-post.test.tsx", "posts, resets and toasts, then stamps the run's record"),
        ("src/test/pr-review-panel-post.test.tsx", "stamps nothing and keeps the text when the post is refused"),
        ("src/test/review-history-post.test.tsx", "asks before posting a timed-out partial; cancel aborts"),
        ("src/test/review-history-post.test.tsx", "shows a stamped row as posted and asks before posting again"),
        ("src/test/ai-review-draft-submit.test.tsx", "persists private anchored draft across reopen, Cancel writes nothing, explicit submit posts exact MR once after acknowledgement"),
        ("src/test/ai-review-draft-submit.test.tsx", "refuses an older AI anchor before any Forge call and retains the private draft"),
        ("src/test/ai-review-draft-submit.test.tsx", "a refused submit preserves exact draft and reports failure rather than success"),
        ("src/test/attachment-pr-feed-quote.test.tsx", "restores the same reply draft when the inline renderer remounts"),
        ("src/test/mr-comment-actions-contract.test.tsx", "keeps a normal comment private until explicit submit and observes one exact acknowledged write"),
        ("src/test/mr-comment-actions-contract.test.tsx", "retains the exact private normal comment after remote refusal"),
        ("src/test/mr-comment-actions-contract.test.tsx", "cancels a thread reply and an edit privately then posts exact thread and own note IDs once"),
    },
    "GE-MR-007": {
        ("src/test/conversation-code-highlighting.test.tsx", "colors anchored TSX excerpts without losing markers or escaping"),
        ("src/test/conversation-code-highlighting.test.tsx", "leaves unknown file types as readable plain text"),
        ("src/test/conversation-code-highlighting.test.tsx", "colors suggested changes and language-tagged Markdown fences"),
        ("src/test/pr-conversation-description.test.tsx", "collapses the full-width description without hiding its toolbar or losing selection"),
        ("src/test/pr-conversation-description.test.tsx", "copies exact Description Markdown including link and image when collapsed and expanded"),
        ("src/test/pr-conversation-description.test.tsx", "opens a loaded large Conversation image by keyboard with dimensions and toggles fit and actual view"),
        ("src/test/attachment-pr-feed-quote.test.tsx", "filters Conversation to discussions without losing comments and restores all activity with focus"),
        ("src/test/attachment-pr-feed-quote.test.tsx", "puts a GitLab-style line thread and its diff above later events, and hides only system rows"),
        ("src/test/attachment-pr-feed-quote.test.tsx", "copies the specific posted GitLab Conversation comment, not the MR"),
    },
    "GE-MR-008": {
        ("src/test/detached-review-navigation.test.ts", "focuses the registered owner and waits for its exact applied receipt"),
        ("src/test/detached-review-navigation.test.ts", "applies both hints atomically to the focused detached Review without replacing its document"),
        ("src/test/detached-review-navigation.test.ts", "refuses a wrong document or expired request without acknowledging it"),
        ("src/test/mr-section-context-contract.test.tsx", "routes exact earlier commit while retaining selected MR file and head search across Review and Changes"),
        ("src/test/attachment-pr-view.test.tsx", "starts with page search and switches scope without losing the query"),
        ("src/test/attachment-pr-view.test.tsx", "keeps minimized terms across Review sections and clears them when accepting a new head"),
        ("src/test/pr-diff-search.test.tsx", "uses the MR shortcut and searches removed, added and context lines across files"),
        ("src/test/review-window-handoff.test.ts", "transfers only the chosen review's draft, file, scroll, and selected chat"),
        ("src/test/review-window-handoff.test.ts", "docks the exact selected MR revision and file with its draft and native session"),
        ("src/test/review-window-handoff.test.ts", "closing the detached MR returns its private draft and selected session without moving the active sibling"),
        ("src/test/detached-window-chrome.test.tsx", "places the real document controls in the only toolbar and keeps the dock action accessible"),
    },
    "GE-MR-004": {
        ("src/test/local-pr-merge-strip.test.tsx", "names the Approve-then-Merge route and renders no action"),
        ("src/test/local-pr-merge-strip.test.tsx", "drops the Approve step once the PR is approved"),
        ("src/test/pr-review-panel-post.test.tsx", "holds Review, Security audit and Post with the loading reason while stale"),
        ("src/test/mr-state-actions-contract.test.tsx", "keeps LGTM a comment and approval refusal rollback approve withdraw distinct"),
        ("src/test/mr-state-actions-contract.test.tsx", "cancels Close without a write and exact refusal then successful close reopens the same MR"),
        ("src/test/mr-state-actions-contract.test.tsx", "cancels Merge then sends one exact displayed revision strategy and marks only confirmed merge as merged"),
        ("src/test/mr-state-actions-contract.test.tsx", "denies explicit no push or triage and missing head without sending a write"),
        ("src/test/mr-state-actions-contract.test.tsx", "holds merge when the head cannot be read even with push permission"),
        ("src/test/mr-state-actions-contract.test.tsx", "refuses a server moved head without retry fetch or false merged state"),
        ("src/test/mywork-github-pagination.test.tsx", "keeps mixed account My counts and GitLab-only Team Mentioned Todo counts and statuses exact"),
    },
    "GE-MY-007": {
        ("src/test/global-activity-dock.test.tsx", "keeps one available top-right anchor in every layout and on an empty inbox"),
        ("src/test/global-activity-dock.test.tsx", "never reads on hover or opening, then keeps badge and keyboard actions in sync"),
        ("src/test/focus-restore-notifications.test.tsx", "leaves focus where the user moved it during the clear"),
        ("src/test/focus-restore-notifications.test.tsx", "focuses Customize when the last row is cleared"),
        ("src/test/mr-notification-navigation.test.tsx", "opens a notification in a Review tab, closes the menu and reuses the tab"),
        ("src/test/mr-notification-navigation.test.tsx", "opens an exact repository notification target and acknowledges only the applied row"),
        ("src/test/mr-notification-navigation.test.tsx", "does not land an older notification after the user navigates away"),
        ("src/test/mywork-background.test.tsx", "automatically refreshes stale visible My Work on focus without replacing the filter or old rows"),
        ("src/test/mywork-background.test.tsx", "keeps the visible personal rows while an added watch refreshes the list"),
    },
    "GE-MY-001": {
        ("src/test/myworks-home.test.tsx", "loads connected GitLab queues without showing a connection footer"),
        ("src/test/myworks-home.test.tsx", "loads only the selected category and leaves the team query disabled until labels are configured"),
        ("src/test/myworks-home.test.tsx", "completes one host's Todo without removing another host's identically numbered Todo"),
        ("src/test/myworks-home.test.tsx", "retains a Todo after completion fails"),
        ("src/test/mywork-github-pagination.test.tsx", "keeps the Mentioned Me MR table and pipeline columns when every repository is collapsed"),
        ("src/test/mywork-github-pagination.test.tsx", "separates identical repo paths and opt-out removes GitHub rows and prevents new GitHub requests"),
        ("src/test/mywork-github-pagination.test.tsx", "keeps mixed account My counts and GitLab-only Team Mentioned Todo counts and statuses exact"),
    },
    'GE-MY-002': {
        ('src/test/mywork-github-pagination.test.tsx', 'uses independent cursors and appends 200 + 60 unique rows without consuming another repo'),
        ('src/test/mywork-github-pagination.test.tsx', 'continues short native pages until one click appends 200 rows'),
        ('src/test/mywork-github-pagination.test.tsx', 'does not restore a late page if the selection switches away and back'),
        ('src/test/mywork-github-pagination.test.tsx', 'separates identical repo paths and opt-out removes GitHub rows and prevents new GitHub requests'),
        ('src/test/mywork-background.test.tsx', 'keeps work actions in the filter toolbar and discloses partial results there'),
        ('src/test/mywork-background.test.tsx', 'keeps identical GitLab IID and project across different hosts as distinct rows'),
    },
    'GE-MY-003': {
        ('src/test/pr-list-state-tabs.test.tsx', 'renders Open | Merged | Closed in a named group, Open pressed'),
        ('src/test/pr-list-state-tabs.test.tsx', 'sends the wire value on click and moves aria-pressed with the tab'),
        ('src/test/pr-list-state-tabs.test.tsx', "names the tab's label in the empty copy, never the wire value"),
        ('src/test/myworks-home.test.tsx', 'creates, edits, and removes a custom queue without changing Team labels'),
        ('src/test/myworks-home.test.tsx', 'keeps the work category and filter when the Repositories tab is opened'),
        ('src/test/mywork-background.test.tsx', 'uses one personal tab and filters each MR category by status before the search box'),
        ('src/test/mywork-background.test.tsx', 'combines Author and Label with text while retaining grouped navigation'),
        ('src/test/mywork-background.test.tsx', 'shares the selected queue and filter across horizontal list and vertical picker'),
    },
    'GE-MY-006': {
        ('src/test/mywork-watch-dialog.test.tsx', 'does not persist a prefilled clipboard proposal on Not now'),
        ('src/test/mywork-watch-dialog.test.tsx', 'explicit clipboard Watch requires the same verified account and nonparticipation'),
        ('src/test/mywork-watch-dialog.test.tsx', 'qualifies only exact open/merged verified nonparticipant GitLab identity'),
        ('src/test/clipboard-mr-open.test.tsx', 'offers exactly once after a qualifying clipboard MR opens and decline does not reoffer'),
        ('src/test/clipboard-mr-open.test.tsx', 'suppresses a slow proposal when another MR was copied without a focus event'),
        ('src/test/clipboard-mr-open.test.tsx', "suppresses a slow proposal after the same host's authenticated account changes"),
        ('src/test/clipboard-mr-open.test.tsx', 'does not propose for participant'),
        ('src/test/clipboard-mr-open.test.tsx', 'does not propose for unknown'),
        ('src/test/clipboard-mr-open.test.tsx', 'does not propose for already-watched'),
        ('src/test/clipboard-mr-open.test.tsx', 'does not propose for closed'),
        ('src/test/clipboard-mr-activation.test.ts', 'checks on startup and refocus without reopening unchanged clipboard text'),
        ('src/test/clipboard-mr-activation.test.ts', 'ignores denied clipboard reads and invalidates slower work on blur'),
        ('src/test/clipboard-mr-activation.test.ts', 'does not read while a modal is open or navigate over a newer interaction'),
    },
}

def renderer_policy(env):
    if env["level"] != "renderer-e2e" or env["platform"] != "linux":
        return None
    nat_policy = _nat_renderer.nat_renderer_policy(env)
    if nat_policy is not None: return nat_policy
    sec_policy=_sec_renderer.sec001_renderer_policy(env)
    if sec_policy is not None: return sec_policy
    privacy_policy=_privacy_renderer.sec002_renderer_policy(env)
    if privacy_policy is not None: return privacy_policy
    mr_entry_policy = _mr_entry_policy.mr_entry_renderer_policy(env)
    if mr_entry_policy is not None:
        return mr_entry_policy
    app_policy = _app_policy.app_layer_renderer_policy(env)
    if app_policy is not None:
        return app_policy
    ai_policy = _ai_policy.ai_integration_renderer_policy(env)
    if ai_policy is not None:
        return ai_policy
    if env["caseId"] in _diff_renderer_policy.DIFF_RENDERER_POLICY:
        return _diff_renderer_policy.DIFF_RENDERER_POLICY[env["caseId"]]
    if env["caseId"] in _git_policy.GIT_LAYER_RENDERER_POLICY:
        return _git_policy.GIT_LAYER_RENDERER_POLICY[env["caseId"]]
    if env["caseId"] in WORK_RENDERER_POLICY:
        return WORK_RENDERER_POLICY[env["caseId"]]
    if env["caseId"] == "GE-DIF-009":
        return ("preferences", {(c,v) for c in MARKDOWN_CHECKS for v in MARKDOWN_VARIANTS})
    if env["caseId"] == "GE-GIT-001":
        return ("repo", {(c,v) for c in GIT_CHECKS for v in GIT_VARIANTS})
    if env["caseId"] == "GE-REP-003":
        return ("desktop", REPO_GRID_PAIRS)
    if env["caseId"] == "GE-REP-004":
        return ("desktop", REPO_PINS_PAIRS)
    if env["caseId"] == "GE-REP-005":
        return ("desktop", REPO_NAVIGATION_PAIRS)
    if env["caseId"] == "GE-REP-007":
        return ("desktop", REPO_IDENTITY_PAIRS)
    if env["caseId"] == "GE-REP-006":
        return ("desktop", REPO_ACTIONS_PAIRS)
    if env["caseId"] == "GE-MY-004":
        return ("desktop", MY_WORK_ISSUE_PAIRS)
    if env["caseId"] == "GE-MY-005":
        return ("desktop", WATCHED_MR_PAIRS)
    if env["caseId"] == "GE-MR-006":
        return ("review", MR_LOCAL_PAIRS)
    return None

def contract_policy(env):
    if env["level"] != "contract" or env["platform"] != "linux":
        return None
    nat007=_nat007.nat007_contract_policy(env)
    if nat007 is not None:return nat007
    sec002=_sec002.sec002_contract_policy(env)
    if sec002 is not None:return sec002
    sec001=_sec001.sec001_contract_policy(env)
    if sec001 is not None:return sec001
    git003 = _git003_policy.git003_contract_policy(env)
    if git003 is not None: return git003
    wt001 = _wt001_policy.wt001_contract_policy(env)
    if wt001 is not None: return wt001
    mr_metadata_policy = _mr_metadata_policy.mr_metadata_contract_policy(env)
    if mr_metadata_policy is not None:
        return mr_metadata_policy
    app_policy = _app_policy.app_layer_contract_policy(env)
    if app_policy is not None:
        return app_policy
    ai_policy = _ai_policy.ai_integration_contract_policy(env)
    if ai_policy is not None:
        return ai_policy
    if env["caseId"] in _diff_policy.DIFF_LAYER_CONTRACT_POLICY:
        return _diff_policy.DIFF_LAYER_CONTRACT_POLICY[env["caseId"]]
    if env["caseId"] in _git_policy.GIT_LAYER_CONTRACT_POLICY:
        return _git_policy.GIT_LAYER_CONTRACT_POLICY[env["caseId"]]
    if env["caseId"] in WORK_CONTRACT_POLICY:
        return WORK_CONTRACT_POLICY[env["caseId"]]
    if env["caseId"] == "GE-DIF-009":
        return MARKDOWN_CONTRACT
    if env["caseId"] == "GE-GIT-001":
        return GIT_CONTRACT
    if env["caseId"] == "GE-REP-003":
        return REPO_GRID_CONTRACT
    if env["caseId"] == "GE-REP-004":
        return REPO_PINS_CONTRACT
    if env["caseId"] == "GE-REP-005":
        return REPO_NAVIGATION_CONTRACT
    if env["caseId"] == "GE-REP-007":
        return REPO_IDENTITY_CONTRACT
    if env["caseId"] == "GE-REP-006":
        return REPO_ACTIONS_CONTRACT
    if env["caseId"] == "GE-MY-004":
        return MY_WORK_ISSUE_CONTRACT
    if env["caseId"] == "GE-MY-005":
        return WATCHED_MR_CONTRACT
    if env["caseId"] == "GE-MR-006":
        return MR_LOCAL_CONTRACT
    return None


MARKDOWN_CONTRACT = {
    ("src/test/markdown-comparison.test.tsx", "anchors unchanged blocks and aligns list additions and table rows"),
    ("src/test/markdown-comparison.test.tsx", "defaults to New and switches Old, Diff, and Raw, with keyboard resizing"),
    ("src/test/markdown-comparison.test.tsx", "reads exact renamed paths and never paints failed reads as additions"),
    ("src/test/markdown-comparison.test.tsx", "loads the same relative image using each exact revision and renamed directory"),
    ("src/test/view-preferences.test.tsx", "persists every Markdown mode across viewers and fresh mounts"),
    ("src/test/view-preferences.test.tsx", "uses only available exact versions, without overwriting remembered mode"),
    ("src/test/markdown-comparison.test.tsx", "holds rendered comparison until both exact asynchronous snapshots arrive"),
}



GIT_CONTRACT = {
    ("src/test/commit-form-disclosure.test.tsx", "starts compact and never commits just by expanding"),
    ("src/test/commit-form-disclosure.test.tsx", "keeps the draft when collapsed and starts closed in a different worktree"),
    ("src/test/changes-context-menu.test.tsx", "F2: a staged row unstages and offers no Discard"),
    ("src/test/changes-context-menu.test.tsx", "B2: Stage counts the reachable rows and disables at none"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "Stage sends exact checkout and paths offline, invalidating only mutable local reads"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "Unstage sends exact checkout and paths offline, invalidating only mutable local reads"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "Stage and Unstage refetch exact index state while a second changed file remains unstaged"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "an in-flight Stage settles against its original checkout after a view switch"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "Commit awaits fresh working-tree status, returns exact SHA and defers local history refresh"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "a refused Commit never claims success or invalidates another checkout"),
}

REPO_GRID_CONTRACT = {
    ("src/test/repository-folder-grid.test.ts", "defaults to grid and stores the explicit layout and group folds"),
    ("src/test/repo-list-worktrees.test.tsx", "defaults to grid, retains List choice and folder collapse, and shares the linked Worktree menu"),
    ("src/test/repo-list-worktrees.test.tsx", "temporarily opens matching collapsed folders for search, then restores folds; the persisted choice survives remount"),
    ("src/test/repo-list-worktrees.test.tsx", "keeps the repository search instructions accessible without adding visible toolbar text"),
}

REPO_PINS_CONTRACT = {
    ("src/test/repo-list-worktrees.test.tsx", 'keeps Pinned above recent activity and preserves both sections after pinning'),
    ("src/test/repo-list-worktrees.test.tsx", 'pins once at the top in Grid, persists shared fold, retains edit status, filters and unpins'),
    ("src/test/repo-list-worktrees.test.tsx", 'pins once at the top in List, persists shared fold, retains edit status, filters and unpins'),
}

REPO_NAVIGATION_CONTRACT = {
    ("src/test/repository-folder-grid.test.ts", 'navigates by actual rendered column and crosses uneven folder rows'),
    ("src/test/repo-list-worktrees.test.tsx", 'opens the exact keyboard-selected worktree in its own app tab'),
    ("src/test/repo-list-worktrees.test.tsx", 'preserves filter navigation and the Shift-open main-workspace escape'),
    ("src/test/repo-list-reopen-rows.test.tsx", "offers Open in main workspace first on a hinted row's menu, acting on the right-clicked row"),
    ("src/test/repo-list-reopen-rows.test.tsx", 'keeps repository search guidance out of layout while preserving keyboard entry'),
    ("src/test/repo-list-reopen-rows.test.tsx", 'arrows and Enter traverse a hinted list'),
}

REPO_IDENTITY_CONTRACT = {
    ("src/test/review-checkouts.test.ts", 'keeps nested namespaces and ports separate and ignores stale defaults'),
    ("src/test/repository-folder-grid.test.ts", 'groups by full parent path, Windows slash/case, and preserves separate clones'),
    ("src/test/repository-document-tabs.test.tsx", 'keeps case-distinct POSIX checkouts and their selections separate'),
    ("src/test/review-mr-link-tabs.test.tsx", 'opens a different project by its verified clone, not by the MR number alone'),
    ("src/test/review-mr-link-tabs.test.tsx", 'uses the selected default Review clone across projects'),
    ("src/test/review-mr-link-tabs.test.tsx", 'passes only the canonical MR URL when resolving links from another configured host'),
    ("src/test/mywork-existing-checkout.test.tsx", 'requires the full web authority before connecting a manually picked checkout'),
    ("src/test/mywork-existing-checkout.test.tsx", 'opens the matching clone with a automatic code-review preference'),
    ("src/test/mywork-existing-checkout.test.tsx", 'opens the matching clone with a explicit code-review preference'),
    ("src/test/mywork-existing-checkout.test.tsx", 'opens the matching clone with a stale code-review preference'),
}

REPO_ACTIONS_CONTRACT = {
    ("src/test/repository-checkout-tools.test.tsx", 'runs the configured editor and terminal against the active worktree'),
    ("src/test/repository-checkout-tools.test.tsx", 'reveals the current worktree when no editor is configured'),
    ("src/test/repository-checkout-tools.test.tsx", 'uses the same checkout tools in the menu and dialog and reuses the worktree actions when pinned'),
    ("src/test/repo-list-reopen-rows.test.tsx", 'marks the implicit default and moves the badge when choosing another clone'),
    ("src/test/settings-written-publish.test.ts", 'keeps only one explicit clone per origin and preserves it across reopening'),
    ("src/test/settings-written-publish.test.ts", 'persists and clears display alias only for the exact same-name checkout'),
    ("src/test/clipboard-web-write.test.ts", 'writes the identical string through the web API'),
    ("src/test/clipboard-native-write.test.tsx", 'toasts its message on success only'),
    ("src/test/clipboard-native-write.test.tsx", 'rejects when the plugin rejects, without a web fallback'),
}

MY_WORK_ISSUE_CONTRACT = {
    ('src/test/mywork-existing-checkout.test.tsx', 'opens a new Repo tab for the exact issue without probing MR branches'),
    ('src/test/mywork-existing-checkout.test.tsx', 'reuses an already-open matching Repo tab even when that checkout is absent from recents'),
    ('src/test/mywork-existing-checkout.test.tsx', 'uses the explicit default when there are multiple verified clones'),
    ('src/test/mywork-existing-checkout.test.tsx', 'refuses the same repo name on a different host and uses browser fallback without cloning'),
    ('src/test/mywork-existing-checkout.test.tsx', 'opens remote-only issues in the browser when no local checkout is known'),
    ('src/test/mywork-existing-checkout.test.tsx', 'a late origin proof cannot replace a newer issue selection'),
}

WATCHED_MR_CONTRACT = {
    ('src/test/mywork-watch-dialog.test.tsx', 'verifies first, saves only after explicit Watch and persists canonical URL after remount'),
    ('src/test/mywork-watch-dialog.test.tsx', 'refuses duplicate, closed, and failed links without a write'),
    ('src/test/mywork-watch-dialog.test.tsx', 'supports merged MR and actionable 100-watch limit'),
    ('src/test/mywork-watch-dialog.test.tsx', 'serializes add/remove and supports unwatch without a remote request'),
    ('src/test/mywork-watch-dialog.test.tsx', 'rechecks changed state at confirmation'),
    ('src/test/mywork-watch-dialog.test.tsx', 'persists a verified merged MR only after explicit confirmation and rechecks state'),
    ('src/test/mywork-watch-dialog.test.tsx', 'keeps resolver and settings errors inline and retries'),
}
WATCHED_MR_BACKEND = {
    'forge::gitlab_work::tests::watched_mr_urls_require_a_configured_host_and_a_real_mr_path',
    'forge::gitlab_work::tests::watched_mr_responses_validate_identity_state_and_preserve_colors',
    'forge::gitlab_work::tests::watched_reads_filter_states_dedupe_targets_and_keep_normal_rows_on_failure',
    'forge::gitlab_work::tests::watched_reads_validate_hosts_and_limit_requests_before_fetching',
    'forge::gitlab_work::tests::watched_reads_use_bounded_concurrency',
}

CLIPBOARD_MR_BACKEND = {
    "forge::gitlab_work::tests::clipboard_only_exposes_a_bounded_configured_mr_link",
    "forge::gitlab_work::tests::watch_suggestion_requires_exact_account_and_complete_roles",
}

BROWSER_HANDOFF_BACKEND = {
    'browser_integration::tests::manifest_public_key_matches_allowlisted_origin',
    'browser_integration::tests::frame_bounds_and_strict_schema',
    'browser_integration::tests::defaults_enable_configured_hosts_only_and_preserve_disable_choices',
    'browser_integration::tests::legacy_empty_defaults_only_on_explicit_install_and_nonempty_selection_survives',
    'browser_integration::tests::extension_manifest_scopes_required_permissions_to_exact_configured_hosts',
    'browser_integration::tests::exact_host_opt_in_and_canonical_identity',
    'forge::gitlab_work::tests::watched_mr_urls_require_a_configured_host_and_a_real_mr_path',
    'forge::gitlab_work::tests::watched_mr_responses_validate_identity_state_and_preserve_colors',
    'forge::gitlab_work::tests::clipboard_only_exposes_a_bounded_configured_mr_link',
}

TOOLS_BACKEND = {
    'pty::tests::resolve_script_relative_path_joins_cwd',
    'pty::tests::resolve_script_absolute_path_ignores_cwd',
    'pty::tests::resolve_script_command_reports_existing_and_missing_file',
    'pty::tests::task_interp_maps_every_key_the_frontend_offers',
    'pty::tests::task_interp_rejects_unknown_keys',
    'pty::tests::deno_prepends_run_then_the_file',
    'pty::tests::powershell_runs_the_script_file_not_a_command_string',
    'pty::tests::interpreters_pass_the_file_as_a_discrete_arg',
    'research::tests::slug_neutralizes_path_traversal',
    'research::tests::slug_rejects_all_unsafe',
    'research::tests::subdir_defaults_and_accepts_nested_relative',
    'research::tests::subdir_rejects_escape_and_absolute',
    'agent::tests::claude_read_only_web_adds_web_tools_but_no_write_tools',
    'agent::tests::codex_initial_turn_preserves_its_sandbox_and_stdin',
    'agent::tests::opencode_permission_pins_deny_the_write_surface',
    'agent::tests::opencode_session_env_pins_read_only_sessions',
    'agent::tests::copilot_explicit_permissions_keep_denies_or_select_native_all_paths',
}

MR_FAILURE_BACKEND = {
    "forge::gitlab_work::tests::mr_status_query_uses_validated_targets_and_parses_only_matching_results",
    "forge::gitlab_work::tests::partial_hosts_keep_items_and_all_failed_hosts_return_an_error",
    "forge::gitlab_work::tests::personal_mrs_include_assigned_reviewed_and_authored",
}

def backend_tests(env):
    assert env["caseId"] in ("GE-MY-005", "GE-MY-006", "GE-MR-009", "GE-INT-002", "GE-NAT-007", "GE-SEC-001", "GE-SEC-002", "GE-INT-003")
    if env["caseId"] == "GE-MR-009":
        assert env["level"]=="contract" and env["platform"]=="linux"
        return MR_FAILURE_BACKEND
    if env["caseId"] == "GE-NAT-007":
        assert env["level"]=="contract"
        return _nat007.NAT007_BACKEND_NAMES
    if env["caseId"] == "GE-SEC-002":
        assert env["level"]=="contract"
        return _sec002.SEC002_BACKEND_NAMES
    if env["caseId"] == "GE-SEC-001":
        assert env["level"]=="contract"
        return _sec001.SEC001_BACKEND_NAMES
    if env["caseId"] == "GE-INT-003":
        assert env["level"] == "contract"
        return TOOLS_BACKEND
    if env["caseId"] == "GE-INT-002":
        assert env["level"] == "contract"
        return BROWSER_HANDOFF_BACKEND
    return CLIPBOARD_MR_BACKEND if env["caseId"] == "GE-MY-006" else WATCHED_MR_BACKEND

def records(catalog):
    return {(c["id"], r["level"], r["platform"]): r
            for c in catalog["cases"] for r in c["verified_results"]
            if r["conclusion"] == "passed"}


def selected_records(old, new, changed):
    prior = records(old)
    return [(k, r) for k, r in records(new).items()
            if prior.get(k) != r or r["evidence_file"] in changed]


def validate_api(env, run, job, artifact, commit, *, canonical_binding=None):
    if canonical_binding is not None:
        _renderer_canonical.check_binding(env,canonical_binding)
    if _wt_native.native_worktree_policy(env):
        _wt_native.validate_api(env,run,job,artifact,commit)
        return
    assert run["id"] == env["runId"]
    assert run["repository"]["id"] == REPO_ID
    assert run["head_sha"] == env["headSha"]
    assert run["path"].split("@")[0] == ".github/workflows/e2e-regression.yml"
    assert run["status"] == "completed" and run["conclusion"] == "success"
    assert run["run_attempt"] >= env["attempt"]
    assert run["event"] in ("pull_request", "push", "schedule", "workflow_dispatch")
    assert job["id"] == env["jobId"] and job["run_id"] == env["runId"]
    renderer = renderer_policy(env)
    contract = contract_policy(env)
    packaged = package_policy(env)
    assert renderer or contract or packaged or (env["level"] == "native" and env["caseId"] == "GE-GIT-001")
    if packaged:
        assert run["event"] == "pull_request" and run["workflow_id"] == 469074850
        assert run["run_attempt"] == env["attempt"]
        assert job["head_sha"] in (env["headSha"],env["testedSourceSha"])
        assert artifact["size_in_bytes"] <= 8*1024*1024
    assert job["name"] == ("renderer" if renderer else "contract" if contract else "packaged-windows" if packaged else "native-" + env["platform"])
    assert job["status"] == "completed" and job["conclusion"] == "success"
    assert job["run_attempt"] == env["attempt"]
    assert job.get("started_at") and job.get("completed_at")
    assert artifact["id"] == env["artifactId"] and not artifact["expired"]
    artifact_base = ("e2e-renderer-" if renderer else "e2e-contract-" if contract else "e2e-packaged-windows-" if packaged else "e2e-native-" + env["platform"] + "-") + str(env["runId"])
    # Preserve the exact legacy #348 archives (created before attempt-specific
    # names), not a blanket exception for later retry artifacts.
    expected_name = artifact_base if env["runId"] == 51994833981 and not packaged else artifact_base + "-attempt-" + str(env["attempt"])
    assert artifact["name"] == expected_name
    assert artifact["digest"] == "sha256:" + env["artifactSha256"]
    assert artifact["workflow_run"]["id"] == env["runId"]
    assert artifact["workflow_run"]["head_sha"] == env["headSha"]
    assert artifact["workflow_run"]["repository_id"] == REPO_ID
    # Only an independently verified exact canonical Renderer binding can
    # unlock the larger bound. All prior and other layer limits remain 32 MiB.
    limit=128*1024*1024 if canonical_binding is not None else 32*1024*1024
    assert 0 < artifact["size_in_bytes"] <= limit
    assert commit["sha"] == env["testedSourceSha"]
    assert commit["tree"]["sha"] == env["testedTree"]
    if run["event"] == "pull_request":
        assert env["headSha"] == commit["sha"] or env["headSha"] in [p["sha"] for p in commit["parents"]]
    else:
        assert commit["sha"] == env["headSha"]


def validate_package_archive(env, archive, run, job, artifact, commit, *, job_steps, job_logs, pins, manifest):
    """Exact standalone raw package evidence + independent live API/job logs.
    Does not establish landed ancestry; the caller separately gates it."""
    assert package_policy(env)
    validate_api(env,run,job,artifact,commit)
    meta=dict(repository=REPO,jobName=job["name"],jobConclusion=job["conclusion"],
        runId=run["id"],attempt=job["run_attempt"],jobId=job["id"],artifactId=artifact["id"],
        artifactBytes=artifact["size_in_bytes"],artifactName=artifact["name"],artifactDigest=artifact["digest"],
        headSha=env["headSha"],testedSourceSha=env["testedSourceSha"],testedTree=env["testedTree"])
    assert run["repository"]["id"]==REPO_ID
    assert env["baselineSha"]==manifest["merged_sha"] and env["baselineTree"]==manifest["tree"]
    proof=_package_policy.verify_raw_windows_shell(archive,meta=meta,job_steps=job_steps,
        job_logs=job_logs,pins=pins,manifest=manifest)
    assert proof["caseId"]==env["caseId"] and proof["level"]==env["level"] and proof["platform"]==env["platform"]
    assert proof["archiveSha256"]==env["artifactSha256"] and proof["testedTree"]==env["testedTree"]
    # Byte exact report + standalone raw identity and uninstall documents:
    # don't accept reserialized lookalikes, fake scope or unbound values.
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        p=env["packageEvidence"]
        assert set(p)=={"sourceIdentitySha256","sourceIdentityText","uninstallSha256","uninstallText"}
        for name,rawtext,sha in (("packaged-windows-evidence.json",env["reportText"],env["reportSha256"]),
             ("source-identity.json",p["sourceIdentityText"],p["sourceIdentitySha256"]),
             ("uninstall-state.json",p["uninstallText"],p["uninstallSha256"])):
            assert z.namelist().count(name)==1 and z.getinfo(name).file_size<1024*1024
            raw=z.read(name)
            assert hashlib.sha256(raw).hexdigest()==sha
            assert raw==rawtext.encode("utf-8"),"Actual raw package document differs: "+name
    return proof

def audit_package_landed(env, root, admission_base):
    # Use *landed* source pin/manifest bytes, not a potentially modified proof
    # PR manifest. The tested tree must already be an ancestor of master base.
    landed=env["landedSourceSha"]
    assert re.fullmatch("[a-f0-9]{40}",landed) and re.fullmatch("[a-f0-9]{40}",admission_base)
    subprocess.run(["git","merge-base","--is-ancestor",landed,admission_base],cwd=root,check=True)
    def read(name):
        return json.loads(subprocess.check_output(["git","show",landed+":"+name],cwd=root))
    manifest=read("docs/quality/baseline/manifest.json")
    pins=read("test/e2e/packaged/releases.json")
    assert _package_policy.verify_landed_tree(root,meta=env,manifest=manifest,landed_sha=landed)
    return pins,manifest

def validate_archive(env, archive, *, canonical_binding=None):
    if canonical_binding is not None:
        _renderer_canonical.check_binding(env,canonical_binding)
    if _wt_native.native_worktree_policy(env):
        _wt_native.validate_archive(env,archive)
        return
    if canonical_binding is None and len(archive)>32*1024*1024:
        raise AssertionError("Oversized evidence requires independently verified canonical Renderer binding")
    assert hashlib.sha256(archive).hexdigest() == env["artifactSha256"], "Actual artifact ZIP hash differs"
    renderer = renderer_policy(env)
    contract = contract_policy(env)
    assert renderer or contract or (env["level"] == "native" and env["caseId"] == "GE-GIT-001")
    name = "renderer-case-evidence.json" if renderer else "contract-case-evidence.json" if contract else ("native-seeded-case-evidence.json" if env["platform"] == "macos" else "native-case-evidence.json")
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        if renderer and ("artifact-provenance.json" in z.namelist() or "renderer-shard-plan.json" in z.namelist()):
            assert canonical_binding is not None,"Canonical renderer archive requires independent raw shard verification"
        if canonical_binding is not None:
            assert renderer and z.namelist().count("artifact-provenance.json")==1 and z.namelist().count("renderer-shard-plan.json")==1
            assert len(archive)<=128*1024*1024
            provenance=json.loads(z.read("artifact-provenance.json"))
            plan=json.loads(z.read("renderer-shard-plan.json"))
            assert provenance["serial"] is None and provenance["shards"]==canonical_binding["shards"]
            assert plan["planSha256"]==canonical_binding["planSha256"]
        assert z.namelist().count(name) == 1
        assert z.getinfo(name).file_size < 1024 * 1024
        report = z.read(name)
        if renderer:
            # Independently parse the raw actual CI log, not just the summary.
            # Existing policies use a single suite and their own Case. New
            # reviewed requirements can span suites and named prerequisite Cases.
            if isinstance(renderer, dict):
                required = renderer
            else:
                suite_name, expected = renderer
                required = {suite_name: {(env["caseId"],c,v) for c,v in expected}}
            assert z.namelist().count("browser-suite-result.json") == 1
            assert z.getinfo("browser-suite-result.json").file_size <= 24 * 1024 * 1024
            suite = json.loads(z.read("browser-suite-result.json"))
            assert suite["sourceSha"] == env["testedSourceSha"] and suite["sourceTree"] == env["testedTree"]
            assert suite["conclusion"] == "passed" and suite["sourceRun"] == str(env["runId"])
            for suite_name, expected in required.items():
                log_name = suite_name + ".log"
                assert z.namelist().count(log_name) == 1
                assert z.getinfo(log_name).file_size <= 24 * 1024 * 1024
                steps = [s for s in suite["steps"] if s["name"] == suite_name]
                assert len(steps) == 1 and steps[0]["conclusion"] == "passed"
                if _nat_renderer.nat_renderer_policy(env) is not None:
                    _nat_renderer.verify_nat_raw_renderer_log(env,suite_name,z.read(log_name).decode("utf-8"))
                    continue
                if _sec_renderer.sec001_renderer_policy(env) is not None:
                    _sec_renderer.verify_sec001_raw_renderer_log(env,suite_name,z.read(log_name).decode('utf-8'))
                    continue
                if _privacy_renderer.sec002_renderer_policy(env) is not None:
                    _privacy_renderer.verify_sec002_raw_renderer_log(env,suite_name,z.read(log_name).decode('utf-8'))
                    continue
                if _mr_entry_policy.mr_entry_renderer_policy(env) is not None:
                    _mr_entry_policy.verify_mr_entry_raw_renderer_log(env, suite_name, z.read(log_name).decode("utf-8"))
                    continue
                if _app_policy.app_layer_renderer_policy(env) is not None:
                    _app_policy.verify_app_layer_raw_renderer_log(env, suite_name, z.read(log_name).decode("utf-8"))
                    continue
                if _ai_policy.ai_integration_renderer_policy(env) is not None:
                    _ai_policy.verify_ai_integration_raw_renderer_log(env, suite_name, z.read(log_name).decode("utf-8"))
                    continue
                expected_cases = {x[0] for x in expected}
                markers = []
                prefix = "GE_RENDERER_CHECK "
                for line in z.read(log_name).decode("utf-8").splitlines():
                    if line.startswith(prefix):
                        m = json.loads(line[len(prefix):])
                        if m["id"] in expected_cases:
                            assert set(m) == {"id", "check", "variant"}
                            markers.append((m["id"], m["check"], m["variant"]))
                assert len(markers) == len(expected) and set(markers) == expected, "Missing/duplicated/incorrect raw Case marker"
        if contract:
            assert z.namelist().count("vitest-report.json") == 1
            assert z.getinfo("vitest-report.json").file_size <= 32 * 1024 * 1024
            raw = z.read("vitest-report.json")
            summary = json.loads(report)
            assert hashlib.sha256(raw).hexdigest() == summary["reportSha256"]
            actual = json.loads(raw)
            if env["caseId"] in ("GE-DIF-002", "GE-DIF-003", "GE-DIF-012", "GE-DIF-006", "GE-DIF-005", "GE-DIF-010", "GE-DIF-015", "GE-DIF-001", "GE-DIF-008", "GE-DIF-014", "GE-DIF-004"):
                # A failed file can register zero tests while every registered
                # test passes (observed in the first local shared-cache run).
                # These new policies require the raw Vitest suite conclusion.
                assert actual["success"] is True and actual["numFailedTestSuites"] == 0
            if _nat007.nat007_contract_policy(env) is not None:
                _nat007.verify_raw_assertions(actual)
            if _sec002.sec002_contract_policy(env) is not None:
                _sec002.verify_raw_assertions(actual)
            if _sec001.sec001_contract_policy(env) is not None:
                _sec001.verify_raw_assertions(actual)
            if _git003_policy.git003_contract_policy(env) is not None:
                _git003_policy.verify_raw_assertions(actual)
            if _wt001_policy.wt001_contract_policy(env) is not None:
                _wt001_policy.verify_raw_assertions(actual)
            assert actual["numTotalTests"] > 0
            assert actual["numPassedTests"] == actual["numTotalTests"]
            assert actual["numFailedTests"] == 0 and actual["numPendingTests"] == 0
            observed = []
            for file in actual["testResults"]:
                for wanted_path, title in contract:
                    if file["name"].replace("\\", "/").endswith("/" + wanted_path):
                        for a in file["assertionResults"]:
                            if a["title"] == title:
                                assert a["status"] == "passed"
                                observed.append((wanted_path, title))
            assert len(observed) == len(contract) and set(observed) == contract
    assert hashlib.sha256(report).hexdigest() == env["reportSha256"]
    assert report == env["reportText"].encode("utf-8"), "Actual raw report differs"


def validate_watched_backend_api(env, run, job, artifact):
    b = env["backendProof"]
    assert b["runId"] == run["id"] == env["runId"]
    assert b["jobId"] != env["jobId"] and b["artifactId"] != env["artifactId"]
    assert b["jobConclusion"] == "success"
    assert run["repository"]["id"] == REPO_ID and run["head_sha"] == env["headSha"]
    assert run["status"] == "completed" and run["conclusion"] == "success"
    assert run["path"].split("@")[0] == ".github/workflows/e2e-regression.yml"
    assert 0 < b["attempt"] <= run["run_attempt"]
    if env["caseId"] in ("GE-MR-009","GE-NAT-007","GE-SEC-001","GE-SEC-002","GE-INT-003"):
        assert env["level"]=="contract" and env["platform"]=="linux"
        assert b["attempt"]==env["attempt"]==run["run_attempt"]
    assert job["id"] == b["jobId"] and job["run_id"] == b["runId"] and job["run_attempt"] == b["attempt"]
    assert job["name"] == "backend-contract" and job["status"] == "completed" and job["conclusion"] == "success"
    assert job.get("started_at") and job.get("completed_at")
    assert artifact["id"] == b["artifactId"] and not artifact["expired"]
    assert artifact["name"] == f"e2e-backend-contract-{b['runId']}-attempt-{b['attempt']}"
    assert artifact["digest"] == "sha256:" + b["artifactSha256"]
    assert artifact["workflow_run"]["id"] == b["runId"] and artifact["workflow_run"]["head_sha"] == env["headSha"]
    assert artifact["workflow_run"]["repository_id"] == REPO_ID
    assert 0 < artifact["size_in_bytes"] <= 32 * 1024 * 1024

def validate_watched_backend_archive(env, archive):
    b=env["backendProof"]
    expected=backend_tests(env)
    assert hashlib.sha256(archive).hexdigest() == b["artifactSha256"]
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        for name, cap in [("backend-contract-evidence.json", 1024*1024), ("backend-contract.log",24*1024*1024)]:
            assert z.namelist().count(name)==1 and z.getinfo(name).file_size <= cap
        raw=z.read("backend-contract-evidence.json");log=z.read("backend-contract.log")
    assert hashlib.sha256(raw).hexdigest()==b["reportSha256"] and raw==b["reportText"].encode("utf-8")
    report=json.loads(raw)
    assert report["schemaVersion"]==1 and report["platform"]=="linux" and report["layer"]=="backend-contract"
    assert report["exitCode"]==0 and report["outcome"]=="subchecks-passed"
    assert report["githubRunId"]==str(env["runId"]) and report["sourceSha"]==env["testedSourceSha"] and report["sourceTree"]==env["testedTree"]
    ident=report["sourceIdentity"]
    assert ident["sourceSha"]==env["testedSourceSha"] and ident["sourceTree"]==env["testedTree"]
    assert ident["baselineSha"]==env["baselineSha"] and ident["baselineTree"]==env["baselineTree"] and ident["checkedBase"]==env["baselineSha"]
    assert ident["sourceRelation"]=="exact-product-test-only-delta" and ident["productEquivalent"] is True and ident["nonTestChanges"]==[]
    assert hashlib.sha256(log).hexdigest()==report["logSha256"]
    # Independent parsing of actual raw Rust harness output, not its summary.
    lines=log.decode("utf-8").splitlines()
    results=[];observed=[]
    for line in lines:
        m=re.fullmatch(r"test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out; finished in [\d.]+s",line.strip())
        if m:
            assert m[1]=="ok" and int(m[3])==0 and int(m[6])==0
            results.append(dict(outcome=m[1],passed=int(m[2]),failed=int(m[3]),ignored=int(m[4]),measured=int(m[5]),filtered=int(m[6])))
        m=re.fullmatch(r"test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored(?:, .*)?)",line.strip())
        if m and m[1] in expected:
            assert m[2]=="ok"
            observed.append(m[1])
    assert results and sum(r["passed"] for r in results)>=len(expected)
    assert results==report["summaries"]
    assert len(observed)==len(expected) and set(observed)==expected
    cases=[c for c in report["cases"] if c["id"]==env["caseId"]]
    assert len(cases)==1 and len(cases[0]["assertions"])==len(expected)
    assert {a["name"] for a in cases[0]["assertions"]}==expected and all(a["result"]=="passed" for a in cases[0]["assertions"])

def gh(path):
    # Fixed canonical repo only. Read-only GET, no user secret other than CI's
    # normal GITHUB_TOKEN set by the workflow. Do not print any credentials.
    return subprocess.run(["gh", "api", "--method", "GET", f"repos/{REPO}/{path}"],
                          check=True, stdout=subprocess.PIPE, timeout=180).stdout


def main():
    assert os.environ["GITHUB_ACTIONS"] == "true" and os.environ["GITHUB_REPOSITORY"] == REPO
    base = os.environ["GE_E2E_PR_BASE"]
    assert re.fullmatch("[a-f0-9]{40}", base)
    old = json.loads(subprocess.check_output(["git", "show", f"{base}:{CAT}"]))
    new = json.loads(pathlib.Path(CAT).read_text())
    changed = set(subprocess.check_output(["git", "diff", "--name-only", "-z", base, "HEAD"]).decode().split("\0"))
    native_execution_cache={}
    renderer_execution_cache={}
    for key, r in selected_records(old, new, changed):
        assert EVIDENCE.fullmatch(r["evidence_file"])
        env = json.loads(pathlib.Path(r["evidence_file"]).read_text())
        print(f"Verify actual artifact for {key}")
        run = json.loads(gh(f"actions/runs/{env['runId']}"))
        # Query the exact attempt because previously successful artifacts may
        # survive retries of other jobs in the same workflow.
        attempt = json.loads(gh(f"actions/runs/{env['runId']}/attempts/{env['attempt']}/jobs?per_page=100"))
        matches = [j for j in attempt["jobs"] if j["id"] == env["jobId"]]
        assert len(matches) == 1
        artifact = json.loads(gh(f"actions/artifacts/{env['artifactId']}"))
        commit = json.loads(gh(f"git/commits/{env['testedSourceSha']}"))
        canonical_binding=None
        if renderer_policy(env) and _renderer_canonical.is_reviewed_cutover(pathlib.Path.cwd(),env):
            assert attempt["total_count"]==len(attempt["jobs"]),"Incomplete exact renderer attempt job list"
            cache_key=(env["runId"],env["attempt"],env["jobId"],env["artifactId"],env["artifactSha256"],env["testedSourceSha"],env["testedTree"],env["landedSourceSha"])
            if cache_key not in renderer_execution_cache:
                assert 0<artifact["size_in_bytes"]<=128*1024*1024
                archive=gh(f"actions/artifacts/{env['artifactId']}/zip")
                canonical_binding=_renderer_canonical.verify_live(env,run,attempt["jobs"],commit,artifact,archive,pathlib.Path.cwd(),base,gh)
                renderer_execution_cache[cache_key]=(archive,canonical_binding)
            archive,canonical_binding=renderer_execution_cache[cache_key]
            if "rendererExecutionBinding" in env:assert env["rendererExecutionBinding"]==canonical_binding,"Staged canonical binding differs from actual live independent proof"
            validate_api(env,run,matches[0],artifact,commit,canonical_binding=canonical_binding)
        else:
            validate_api(env,run,matches[0],artifact,commit)
            archive=gh(f"actions/artifacts/{env['artifactId']}/zip")
        if package_policy(env):
            pins,manifest=audit_package_landed(env,pathlib.Path.cwd(),base)
            # Read individual actual job object, match exact attempted job;
            # steps/log from the genuine API, never copied from envelope.
            detail=json.loads(gh(f"actions/jobs/{env['jobId']}"))
            for k in ("id","name","run_id","run_attempt","head_sha","status","conclusion","started_at","completed_at"):
                assert detail[k]==matches[0][k],"Package job detail/list mismatch: "+k
            logs=gh(f"actions/jobs/{env['jobId']}/logs")
            assert 0<len(logs)<=32*1024*1024
            validate_package_archive(env,archive,run,detail,artifact,commit,job_steps=detail["steps"],
                job_logs=logs.decode("utf-8"),pins=pins,manifest=manifest)
        else:
            validate_archive(env,archive,canonical_binding=canonical_binding)
        wt_policy = _wt_native.native_worktree_policy(env)
        if wt_policy:
            _,producer_path = wt_policy
            producer = json.loads(gh(f"contents/{producer_path}?ref={env['testedSourceSha']}"))
            subprocess.run(["git","merge-base","--is-ancestor",env["landedSourceSha"],base],check=True)
            _wt_native.verify_landed_source(env,producer,pathlib.Path.cwd())
            _wt_native.verify_live_execution(env,run,attempt["jobs"],commit,pathlib.Path.cwd(),gh,native_execution_cache)
        if (env["caseId"]=="GE-MY-005" and env["level"]=="contract") or env["caseId"]=="GE-MY-006" or (env["caseId"] in ("GE-MR-009","GE-INT-002","GE-NAT-007","GE-SEC-001","GE-SEC-002","GE-INT-003") and env["level"]=="contract"):
            b=env["backendProof"]
            backend_attempt=json.loads(gh(f"actions/runs/{b['runId']}/attempts/{b['attempt']}/jobs?per_page=100"))
            backend_matches=[j for j in backend_attempt["jobs"] if j["id"]==b["jobId"]]
            assert len(backend_matches)==1
            backend_artifact=json.loads(gh(f"actions/artifacts/{b['artifactId']}"))
            validate_watched_backend_api(env,run,backend_matches[0],backend_artifact)
            validate_watched_backend_archive(env,gh(f"actions/artifacts/{b['artifactId']}/zip"))
    print("Live GitHub artifact provenance verified for", len(selected_records(old, new, changed)), "new/changed admissions")


if __name__ == "__main__":
    main()
