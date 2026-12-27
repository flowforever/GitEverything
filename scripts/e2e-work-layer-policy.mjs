// Fixed reviewed whole-layer policies; do not derive admission from candidate
// mappings. Additional Case IDs here may supply a named prerequisite rather than
// earn credit themselves (e.g. the same-IID identity check for pagination).
import assert from "node:assert/strict";

const variants = ["light", "dark"];
const rows = (id, suite, names, vs = variants) =>
  names.flatMap((check) =>
    vs.map((variant) => ({ id, suite, check, variant })),
  );
const myworkIdentity = rows("GE-MY-001", "mywork", [
  "actual-provider-host-iid-independence-and-group-collapse",
  "actual-team-mentioned-todo-host-scopes-counts-exact-completion",
  "actual-settings-opt-out-preserved-across-reload-no-github-requests",
]);
const myworkPagination = rows("GE-MY-002", "mywork", [
  "actual-200-unique-pagination-retry-provider-isolated-cursor",
  "actual-late-page-discarded-on-status-change-and-return",
]);
export const WORK_RENDERER_POLICIES = Object.freeze({
  "GE-MR-009": [
    ...rows(
      "GE-MR-009",
      "mywork",
      [
        "actual-cold-http-errors-details-retry-and-incomplete-empty-distinction",
        "actual-active-account-switch-holds-new-result-and-logout-hides-old-rows",
      ],
      ["light"],
    ),
    ...rows(
      "GE-MR-009",
      "mr-refresh",
      [
        "rate-limited-retained-mr-refresh-keeps-draft-and-offers-retry",
        "browser-offline-review-submit-refused-and-reconnect-never-replays",
      ],
      ["split/light"],
    ),
  ],
  "GE-MR-010": rows(
    "GE-MR-010",
    "repo-forge",
    [
      "repo-mr-state-tabs-pagination-filter-and-open-exact-late-page-document",
      "repo-issue-state-tabs-pagination-filter-and-open-exact-late-page-detail",
      "repo-issue-create-cancel-no-write-explicit-confirm-one-write-and-open-created-detail",
      "repo-mr-create-cancel-no-write-explicit-confirm-one-write-and-open-created-detail",
    ],
    ["light"],
  ),
  "GE-MR-007": [
    ...rows(
      "GE-MR-007",
      "review",
      ["actual-large-conversation-image-aspect-fit-100-percent-and-return"],
      ["vertical/light", "compact/dark", "horizontal/dark"],
    ),
    ...rows("GE-MR-007", "mr-metadata", [
      "actual-description-code-link-markdown-copy-collapse-focus-discussion",
    ]),
  ],
  "GE-MR-008": rows(
    "GE-MR-008",
    "mr-sections",
    [
      "commit-exact-revision-review-changes-retains-selected-file-and-minimized-mr-search",
      "actual-detached-review-boot-toolbar-and-dock-exact-context",
    ],
    ["split/light"],
  ),
  "GE-MR-004": rows(
    "GE-MR-004",
    "mr-actions",
    [
      "lgtm-plain-comment-approval-refusal-rollback-approve-withdraw",
      "actual-close-merge-confirm-cancel-exact-sha-and-state",
      "actual-permission-missing-head-and-server-stale-merge-guards",
    ],
    ["split/light"],
  ),
  "GE-MY-007": [
    ...rows(
      "GE-MY-007",
      "repo",
      ["repo-single-global-activity-and-empty-popover"],
      ["vertical", "compact"],
    ),
    ...rows("GE-MY-007", "mr-entry", [
      "actual-unread-hover-open-exact-mr-repo-route-and-mark-all",
    ]),
    ...rows(
      "GE-MY-007",
      "mr-entry",
      ["actual-automatic-reconnect-refresh-retains-row-filter-and-document"],
      ["dark"],
    ),
  ],
  // Existing product provides GitHub in My only; other queues are GitLab
  // account-wide. Verify their actual scope/counts/status rather than invent
  // unsupported Github Team/Mentioned/Todo behavior. The desktop geometry
  // markers ensure list consistency across all three layouts.
  "GE-MY-001": [
    ...myworkIdentity,
    ...myworkPagination,
    ...rows(
      "GE-MY-001",
      "desktop",
      ["mentioned-mine-list-geometry-and-collapse"],
      [
        "vertical/light",
        "compact/light",
        "horizontal/light",
        "vertical/dark",
        "compact/dark",
        "horizontal/dark",
      ],
    ),
  ],
  "GE-MY-002": [...myworkIdentity, ...myworkPagination],
  // Status transitions are already in the pagination journey. The additional
  // production TabPanel journey proves filter/queue retention across Settings.
  "GE-MY-003": [
    ...myworkPagination,
    ...rows("GE-MY-003", "mywork", [
      "actual-author-label-title-filter-intersection-and-clear",
      "actual-saved-custom-label-queue-validation-dedup-and-reload",
      "actual-saved-queue-transient-filters-retained-across-settings-tab",
    ]),
  ],
  // The real renderer checks also cover explicit confirmation and race handling,
  // but the role wire-shape itself is synthetic: require actual Rust proof too.
  "GE-MY-006": [
    ...rows(
      "GE-MY-006",
      "desktop",
      ["clipboard-qualifying-decline-duplicate-participant"],
      ["vertical/light", "compact/dark"],
    ),
    ...rows("GE-MY-006", "clipboard-mr", [
      "actual-role-unknown-invalid-account-host-closed-duplicate-suppression",
      "actual-slow-qualification-clipboard-and-same-login-account-change-suppression",
      "actual-watch-confirm-revalidates-role-account-and-closed-state",
      "actual-qualified-merged-explicit-confirm-watch-once-and-reload-no-duplicate",
    ]),
  ],
  // MR Detail metadata needs the separately named Description check too;
  // successful author/branch/pipeline checks alone cannot establish full MR-002.
  // Fake Forge is explicitly the MR-003 contract. These three real browser
  // journeys together verify private draft/reload/cancel, exactly once submit,
  // and exact returned thread reply/edit; the contract unit layer remains open.
  "GE-MR-003": rows(
    "GE-MR-003",
    "mr-actions",
    [
      "private-inline-draft-reload-edit-discard-and-submit-cancel",
      "submit-review-posts-one-exact-comment-then-clears-private-draft",
      "returned-thread-local-reply-cancel-exact-reply-and-own-comment-edit",
    ],
    ["split/light"],
  ),
  "GE-MR-002": [
    ...rows("GE-MR-002", "mr-metadata", [
      "actual-known-author-distinct-roles-labels-pipeline-approval-exact-branch-mr-copy-wide-compact",
      "actual-unknown-checks-reviewers-approval-never-as-success-empty-or-not-approved",
      "actual-failed-pipeline-distinct-from-known-empty-no-success",
    ]),
    ...rows("GE-MR-007", "mr-metadata", [
      "actual-description-code-link-markdown-copy-collapse-focus-discussion",
    ]),
  ],
});
const titles = (path, names) => names.map((title) => [path, title]);
export const WORK_CONTRACT_POLICIES = Object.freeze({
  "GE-MR-009": [
    [
      "src/test/myworks-home.test.tsx",
      "detects a CLI account change independently and clears inactive personal pages",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "clears fresh home pages when reconnecting without any repository status query",
    ],
    [
      "src/test/pr-diff-context.test.tsx",
      "keeps the partial diff while nearby code waits for the connection",
    ],
    [
      "src/test/pr-diff-context.test.tsx",
      "retains the partial patch when the paired versions cannot be read",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "shows HTTP 401 as failure not empty, retains exact error details and retries to known empty",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "shows HTTP 403 as failure not empty, retains exact error details and retries to known empty",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "shows HTTP 429 as failure not empty, retains exact error details and retries to known empty",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "shows HTTP 503 as failure not empty, retains exact error details and retries to known empty",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "distinguishes incomplete empty provider response from a known empty inbox",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "shows offline first read as waiting rather than known empty and reconnects to the actual result",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "clears the visible old account MR when a new authenticated account is confirmed and hides it on logout",
    ],
    [
      "src/test/ai-review-draft-submit.test.tsx",
      "refuses offline review submit, preserves exact draft on reconnect and never replays until explicit submit",
    ],
    [
      "src/test/attachment-pr-view.test.tsx",
      "shows a first-load MR error as retryable and replaces it with the exact pending frame before a successful response",
    ],
    [
      "src/test/attachment-pr-view.test.tsx",
      "never paints a slow superseded MR response over the newer exact selected MR after its content is visible",
    ],
    [
      "src/test/attachment-pr-view.test.tsx",
      "discloses unknown reviewer and approval reads and never treats unknown pipeline as success or known empty",
    ],
  ],
  "GE-MR-010": [
    [
      "src/test/create-local-issue-drafts.test.tsx",
      "holds Create with its reason and starts nothing more while its create runs (T19)",
    ],
    [
      "src/test/create-local-issue-drafts.test.tsx",
      "holds the newer draft after the older create settles (T20)",
    ],
    [
      "src/test/create-local-issue-drafts.test.tsx",
      "keeps the newer draft held when the older create fails, and re-arms on its own failure (T21)",
    ],
    [
      "src/test/issue-picker-status.test.tsx",
      "pending reads say Loading…, never No matching issues.",
    ],
    [
      "src/test/issue-picker-status.test.tsx",
      "one failed read over rows shows the rows and the partial line",
    ],
    [
      "src/test/issue-picker-status.test.tsx",
      "both reads failed says Couldn't load issues. with no partial line",
    ],
    [
      "src/test/issue-picker-status.test.tsx",
      "reads parked offline say offline, never No matching issues.",
    ],
    [
      "src/test/pr-list-state-tabs.test.tsx",
      "opens the exact Repo MR row as one host-repository-iid document and deduplicates a repeated selection",
    ],
    [
      "src/test/pr-list-state-tabs.test.tsx",
      "shows target branch and My Works status semantics in Repo Detail",
    ],
    [
      "src/test/pr-list-state-tabs.test.tsx",
      "files local rows per tab and sends unmerged for Closed",
    ],
    [
      "src/test/pr-list-state-tabs.test.tsx",
      "paginates real Repo MR rows, filters loaded results, resets limit and opens the exact remote MR",
    ],
    [
      "src/test/pr-list-state-tabs.test.tsx",
      "paginates real Repo Issues, filters loaded results, resets Closed and selects the exact issue",
    ],
    [
      "src/test/create-pr-preset.test.tsx",
      "cancels an explicitly filled remote PR draft without any create call",
    ],
    ["src/test/create-pr-preset.test.tsx", "submits the bare base"],
    [
      "src/test/create-pr-preset.test.tsx",
      "marks, comments on, triggers and hands off a PR with a number, as before",
    ],
    [
      "src/test/attachment-issue-create.test.tsx",
      "cancels an explicitly filled Issue draft then creates only upon the confirmed action with exact wire and fresh row",
    ],
    [
      "src/test/attachment-issue-create.test.tsx",
      "starts one create from two submit events in one task (T7b)",
    ],
  ],
  "GE-MR-003": [
    [
      "src/test/pr-review-panel-post.test.tsx",
      "posts, resets and toasts, then stamps the run's record",
    ],
    [
      "src/test/pr-review-panel-post.test.tsx",
      "stamps nothing and keeps the text when the post is refused",
    ],
    [
      "src/test/review-history-post.test.tsx",
      "asks before posting a timed-out partial; cancel aborts",
    ],
    [
      "src/test/review-history-post.test.tsx",
      "shows a stamped row as posted and asks before posting again",
    ],
    [
      "src/test/ai-review-draft-submit.test.tsx",
      "persists private anchored draft across reopen, Cancel writes nothing, explicit submit posts exact MR once after acknowledgement",
    ],
    [
      "src/test/ai-review-draft-submit.test.tsx",
      "refuses an older AI anchor before any Forge call and retains the private draft",
    ],
    [
      "src/test/ai-review-draft-submit.test.tsx",
      "a refused submit preserves exact draft and reports failure rather than success",
    ],
    [
      "src/test/attachment-pr-feed-quote.test.tsx",
      "restores the same reply draft when the inline renderer remounts",
    ],
    [
      "src/test/mr-comment-actions-contract.test.tsx",
      "keeps a normal comment private until explicit submit and observes one exact acknowledged write",
    ],
    [
      "src/test/mr-comment-actions-contract.test.tsx",
      "retains the exact private normal comment after remote refusal",
    ],
    [
      "src/test/mr-comment-actions-contract.test.tsx",
      "cancels a thread reply and an edit privately then posts exact thread and own note IDs once",
    ],
  ],
  "GE-MR-007": [
    [
      "src/test/conversation-code-highlighting.test.tsx",
      "colors anchored TSX excerpts without losing markers or escaping",
    ],
    [
      "src/test/conversation-code-highlighting.test.tsx",
      "leaves unknown file types as readable plain text",
    ],
    [
      "src/test/conversation-code-highlighting.test.tsx",
      "colors suggested changes and language-tagged Markdown fences",
    ],
    [
      "src/test/pr-conversation-description.test.tsx",
      "collapses the full-width description without hiding its toolbar or losing selection",
    ],
    [
      "src/test/pr-conversation-description.test.tsx",
      "copies exact Description Markdown including link and image when collapsed and expanded",
    ],
    [
      "src/test/pr-conversation-description.test.tsx",
      "opens a loaded large Conversation image by keyboard with dimensions and toggles fit and actual view",
    ],
    [
      "src/test/attachment-pr-feed-quote.test.tsx",
      "filters Conversation to discussions without losing comments and restores all activity with focus",
    ],
    [
      "src/test/attachment-pr-feed-quote.test.tsx",
      "puts a GitLab-style line thread and its diff above later events, and hides only system rows",
    ],
    [
      "src/test/attachment-pr-feed-quote.test.tsx",
      "copies the specific posted GitLab Conversation comment, not the MR",
    ],
  ],
  "GE-MR-008": [
    [
      "src/test/detached-review-navigation.test.ts",
      "focuses the registered owner and waits for its exact applied receipt",
    ],
    [
      "src/test/detached-review-navigation.test.ts",
      "applies both hints atomically to the focused detached Review without replacing its document",
    ],
    [
      "src/test/detached-review-navigation.test.ts",
      "refuses a wrong document or expired request without acknowledging it",
    ],
    [
      "src/test/mr-section-context-contract.test.tsx",
      "routes exact earlier commit while retaining selected MR file and head search across Review and Changes",
    ],
    [
      "src/test/attachment-pr-view.test.tsx",
      "starts with page search and switches scope without losing the query",
    ],
    [
      "src/test/attachment-pr-view.test.tsx",
      "keeps minimized terms across Review sections and clears them when accepting a new head",
    ],
    [
      "src/test/pr-diff-search.test.tsx",
      "uses the MR shortcut and searches removed, added and context lines across files",
    ],
    [
      "src/test/review-window-handoff.test.ts",
      "transfers only the chosen review's draft, file, scroll, and selected chat",
    ],
    [
      "src/test/review-window-handoff.test.ts",
      "docks the exact selected MR revision and file with its draft and native session",
    ],
    [
      "src/test/review-window-handoff.test.ts",
      "closing the detached MR returns its private draft and selected session without moving the active sibling",
    ],
    [
      "src/test/detached-window-chrome.test.tsx",
      "places the real document controls in the only toolbar and keeps the dock action accessible",
    ],
  ],
  "GE-MR-004": [
    [
      "src/test/local-pr-merge-strip.test.tsx",
      "names the Approve-then-Merge route and renders no action",
    ],
    [
      "src/test/local-pr-merge-strip.test.tsx",
      "drops the Approve step once the PR is approved",
    ],
    [
      "src/test/pr-review-panel-post.test.tsx",
      "holds Review, Security audit and Post with the loading reason while stale",
    ],
    [
      "src/test/mr-state-actions-contract.test.tsx",
      "keeps LGTM a comment and approval refusal rollback approve withdraw distinct",
    ],
    [
      "src/test/mr-state-actions-contract.test.tsx",
      "cancels Close without a write and exact refusal then successful close reopens the same MR",
    ],
    [
      "src/test/mr-state-actions-contract.test.tsx",
      "cancels Merge then sends one exact displayed revision strategy and marks only confirmed merge as merged",
    ],
    [
      "src/test/mr-state-actions-contract.test.tsx",
      "denies explicit no push or triage and missing head without sending a write",
    ],
    [
      "src/test/mr-state-actions-contract.test.tsx",
      "holds merge when the head cannot be read even with push permission",
    ],
    [
      "src/test/mr-state-actions-contract.test.tsx",
      "refuses a server moved head without retry fetch or false merged state",
    ],
    [
      "src/test/mywork-github-pagination.test.tsx",
      "keeps mixed account My counts and GitLab-only Team Mentioned Todo counts and statuses exact",
    ],
  ],
  "GE-MY-007": [
    [
      "src/test/global-activity-dock.test.tsx",
      "keeps one available top-right anchor in every layout and on an empty inbox",
    ],
    [
      "src/test/global-activity-dock.test.tsx",
      "never reads on hover or opening, then keeps badge and keyboard actions in sync",
    ],
    [
      "src/test/focus-restore-notifications.test.tsx",
      "leaves focus where the user moved it during the clear",
    ],
    [
      "src/test/focus-restore-notifications.test.tsx",
      "focuses Customize when the last row is cleared",
    ],
    [
      "src/test/mr-notification-navigation.test.tsx",
      "opens a notification in a Review tab, closes the menu and reuses the tab",
    ],
    [
      "src/test/mr-notification-navigation.test.tsx",
      "opens an exact repository notification target and acknowledges only the applied row",
    ],
    [
      "src/test/mr-notification-navigation.test.tsx",
      "does not land an older notification after the user navigates away",
    ],
    [
      "src/test/mywork-background.test.tsx",
      "automatically refreshes stale visible My Work on focus without replacing the filter or old rows",
    ],
    [
      "src/test/mywork-background.test.tsx",
      "keeps the visible personal rows while an added watch refreshes the list",
    ],
  ],
  // Fixed component contracts for existing-provider queue scope and counts.
  "GE-MY-001": [
    [
      "src/test/myworks-home.test.tsx",
      "loads connected GitLab queues without showing a connection footer",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "loads only the selected category and leaves the team query disabled until labels are configured",
    ],
    [
      "src/test/myworks-home.test.tsx",
      "completes one host's Todo without removing another host's identically numbered Todo",
    ],
    ["src/test/myworks-home.test.tsx", "retains a Todo after completion fails"],
    [
      "src/test/mywork-github-pagination.test.tsx",
      "keeps the Mentioned Me MR table and pipeline columns when every repository is collapsed",
    ],
    [
      "src/test/mywork-github-pagination.test.tsx",
      "separates identical repo paths and opt-out removes GitHub rows and prevents new GitHub requests",
    ],
    [
      "src/test/mywork-github-pagination.test.tsx",
      "keeps mixed account My counts and GitLab-only Team Mentioned Todo counts and statuses exact",
    ],
  ],
  "GE-MY-002": [
    ...titles("src/test/mywork-github-pagination.test.tsx", [
      "uses independent cursors and appends 200 + 60 unique rows without consuming another repo",
      "continues short native pages until one click appends 200 rows",
      "does not restore a late page if the selection switches away and back",
      "separates identical repo paths and opt-out removes GitHub rows and prevents new GitHub requests",
    ]),
    ...titles("src/test/mywork-background.test.tsx", [
      "keeps work actions in the filter toolbar and discloses partial results there",
      "keeps identical GitLab IID and project across different hosts as distinct rows",
    ]),
  ],
  // Contract layer has all three statuses, actual My Work status routing,
  // author/label/text intersection, CRUD and state retention across remount.
  // The renderer policy above separately requires actual retention across navigation.
  "GE-MY-003": [
    ...titles("src/test/pr-list-state-tabs.test.tsx", [
      "renders Open | Merged | Closed in a named group, Open pressed",
      "sends the wire value on click and moves aria-pressed with the tab",
      "names the tab's label in the empty copy, never the wire value",
    ]),
    ...titles("src/test/myworks-home.test.tsx", [
      "creates, edits, and removes a custom queue without changing Team labels",
      "keeps the work category and filter when the Repositories tab is opened",
    ]),
    ...titles("src/test/mywork-background.test.tsx", [
      "uses one personal tab and filters each MR category by status before the search box",
      "combines Author and Label with text while retaining grouped navigation",
      "shares the selected queue and filter across horizontal list and vertical picker",
    ]),
  ],
  "GE-MY-006": [
    ...titles("src/test/mywork-watch-dialog.test.tsx", [
      "does not persist a prefilled clipboard proposal on Not now",
      "explicit clipboard Watch requires the same verified account and nonparticipation",
      "qualifies only exact open/merged verified nonparticipant GitLab identity",
    ]),
    ...titles("src/test/clipboard-mr-open.test.tsx", [
      "offers exactly once after a qualifying clipboard MR opens and decline does not reoffer",
      "suppresses a slow proposal when another MR was copied without a focus event",
      "suppresses a slow proposal after the same host's authenticated account changes",
      "does not propose for participant",
      "does not propose for unknown",
      "does not propose for already-watched",
      "does not propose for closed",
    ]),
    ...titles("src/test/clipboard-mr-activation.test.ts", [
      "checks on startup and refocus without reopening unchanged clipboard text",
      "ignores denied clipboard reads and invalidates slower work on blur",
      "does not read while a modal is open or navigate over a newer interaction",
    ]),
  ],
});
export function verifyWorkRendererCase(report, platform, id) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  const expected = WORK_RENDERER_POLICIES[id];
  assert.ok(expected, "no complete renderer policy");
  const prerequisite = (c) =>
    expected.some((e) => e.id === c.id && e.suite === c.suite);
  const matches = report.checks.filter((c) => c.id === id || prerequisite(c));
  assert.equal(matches.length, expected.length, "missing/extra Case markers");
  for (const row of expected) {
    const m = matches.filter((c) =>
      Object.entries(row).every(([k, v]) => c[k] === v),
    );
    assert.equal(
      m.length,
      1,
      "missing/duplicate marker " + JSON.stringify(row),
    );
    assert.equal(m[0].result, "passed");
  }
}
