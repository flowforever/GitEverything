// Exact security contracts, paired mandatory actual Rust proof; no native/physical credit.
import assert from "node:assert/strict";
export const SEC001_CONTRACT_POLICY = Object.freeze([
  [
    "src/test/ai-review-store-refusal.test.ts",
    "ends a refused review in error with no text and nothing saved"
  ],
  [
    "src/test/ai-review-store-refusal.test.ts",
    "keeps failed streamed evidence as private partial and never marks the newer revision reviewed"
  ],
  [
    "src/test/ai-review-store-refusal.test.ts",
    "cancels the exact pinned CLI run, releases it and rejects late events from overwriting a successor"
  ],
  [
    "src/test/mr-chat-file-links.test.tsx",
    "does not make a sanitized scheme link executable"
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "requires explicit source identity and rejects malformed names"
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "rejects exact branch in a different source identity: {\"path\":\"other/sub/source\"}"
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "rejects exact branch in a different source identity: {\"path\":\"group/sub/target\"}"
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "rejects exact branch in a different source identity: {\"authority\":\"git.example.test\"}"
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "rejects exact branch in a different source identity: {\"host\":\"evil.example.test\"}"
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "rejects exact branch in a different source identity: {\"provider\":\"github\"}"
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "does not guess amongst distinct matching worktrees"
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "does not display stale status after a branch switch, deletion or replacement"
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "rejects a local branch with a conflicting tracking route"
  ],
  [
    "src/test/mywork-watch-dialog.test.tsx",
    "refuses duplicate, closed, and failed links without a write"
  ],
  [
    "src/test/mywork-watch-dialog.test.tsx",
    "rechecks changed state at confirmation"
  ],
  [
    "src/test/mywork-watch-dialog.test.tsx",
    "explicit clipboard Watch requires the same verified account and nonparticipation"
  ],
  [
    "src/test/mywork-watch-dialog.test.tsx",
    "qualifies only exact open/merged verified nonparticipant GitLab identity"
  ],
  [
    "src/test/pr-conversation-description.test.tsx",
    "keeps untrusted MR description script form event and unsafe authorities inert without opening or dispatching actions"
  ],
  [
    "src/test/repo-identity-unmemoized.test.ts",
    "answers from git and never touches the memo"
  ],
  [
    "src/test/repo-identity-unmemoized.test.ts",
    "rejects as the resolver does"
  ],
  [
    "src/test/repo-list-reopen-rows.test.tsx",
    "gives same-sanitized paths distinct description ids"
  ],
  [
    "src/test/review-definition.test.ts",
    "does not reuse text or line positions from a different commit"
  ],
  [
    "src/test/review-definition.test.ts",
    "does not search outside tracked source when a dependency is missing"
  ],
  [
    "src/test/review-definition.test.ts",
    "does not pick an arbitrary duplicate package"
  ],
  [
    "src/test/review-workbench.test.ts",
    "reads only explicit structured headings, never code-fenced examples or path escapes"
  ],
  [
    "src/test/review-workbench.test.ts",
    "validates actual side and hunk ranges, not a nearby guessed line"
  ],
  [
    "src/test/review-workbench.test.ts",
    "requires all exact GitLab refs, exact same comparison, and allowed path"
  ],
["src/test/repo-list-reopen-rows.test.tsx", "renders hostile repo aliases and names only as text and opens only their exact explicit checkout"]
]);
export const SEC001_BACKEND_NAMES = Object.freeze([
  "git::diff::tests::preview_worktree_refuses_linked_ancestors_including_huge_targets",
  "git::diff::tests::preview_worktree_refuses_leaf_symlinks_before_target_size_checks",
  "git::blob_sizes::tests::a_leaf_symlink_never_leaks_the_target_size",
  "git::blob_sizes::tests::worktree_paths_outside_the_tree_are_refused",
  "git::ops::tests::discard_paths_refuses_an_outside_path_and_discards_nothing",
  "git::ops::tests::discard_paths_refuses_an_entry_beyond_a_link",
  "git::ops::tests::mixed_reset_refuses_stale_expected_head",
  "mcp_server::read_git::tests::file_history_refuses_a_path_outside_the_bound_directory",
  "mcp_server::write_git::tests::mcp_amend_refuses_on_stale_expected_head",
  "forge::gitlab_work::tests::watch_suggestion_requires_exact_account_and_complete_roles",
  "forge::gitlab_work::tests::watched_mr_urls_require_a_configured_host_and_a_real_mr_path",
  "forge::gitlab_work::tests::watched_mr_responses_validate_identity_state_and_preserve_colors",
  "browser_integration::tests::exact_host_opt_in_and_canonical_identity",
  "github::pr::tests::divergence_compare_path_refuses_hostile_refs_in_every_field",
  "github::pr::tests::header_only_sections_keep_hostile_names_quoted"
]);
export function sec001ContractPolicy(env) {
  return env?.caseId === "GE-SEC-001" &&
    env.level === "contract" &&
    env.platform === "linux"
    ? SEC001_CONTRACT_POLICY
    : null;
}
export function verifySec001ContractCase(report, platform, id) {
  assert.equal(id, "GE-SEC-001");
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  const t = report.actualTests;
  assert.ok(
    Number.isSafeInteger(t.total) && t.total >= SEC001_CONTRACT_POLICY.length,
  );
  assert.equal(t.passed, t.total);
  assert.equal(t.failed, 0);
  assert.equal(t.pending, 0);
  const cases = report.cases.filter((c) => c.id === id);
  assert.equal(cases.length, 1);
  const c = cases[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(c.assertions.length, SEC001_CONTRACT_POLICY.length);
  for (const [path, title] of SEC001_CONTRACT_POLICY) {
    const a = c.assertions.filter((r) => r.path === path && r.title === title);
    assert.equal(a.length, 1, "Missing/duplicate contract " + title);
    assert.equal(a[0].status, "passed");
    assert.ok(a[0].fullName?.endsWith(title));
  }
}
