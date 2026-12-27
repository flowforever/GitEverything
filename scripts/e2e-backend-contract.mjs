// The backend previously ran only when Rust files changed. The E2E baseline
// needs actual stable-source Rust adapter/test evidence on each regression.
// The parser never grants a matrix cell; it records exact passed subchecks.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sourceIdentity } from "./e2e-source-identity.mjs";

const module = "forge::gitlab_work::tests::";
export const BACKEND_CHECKS = Object.freeze({
  "GE-MY-005": [
    "watched_mr_urls_require_a_configured_host_and_a_real_mr_path",
    "watched_mr_responses_validate_identity_state_and_preserve_colors",
    "watched_reads_filter_states_dedupe_targets_and_keep_normal_rows_on_failure",
    "watched_reads_validate_hosts_and_limit_requests_before_fetching",
    "watched_reads_use_bounded_concurrency",
  ].map((name) => module + name),
  "GE-MY-006": [
    "clipboard_only_exposes_a_bounded_configured_mr_link",
    "watch_suggestion_requires_exact_account_and_complete_roles",
  ].map((name) => module + name),
  "GE-MR-004": [
    "lgtm_accepts_the_appended_line_without_matching_quotes_or_code",
    "personal_review_requires_the_same_viewer_and_prefers_formal_approval",
  ].map((name) => module + name),
  "GE-MR-009": [
    "mr_status_query_uses_validated_targets_and_parses_only_matching_results",
    "partial_hosts_keep_items_and_all_failed_hosts_return_an_error",
    "personal_mrs_include_assigned_reviewed_and_authored",
  ].map((name) => module + name),
  "GE-INT-002": [
    "browser_integration::tests::manifest_public_key_matches_allowlisted_origin",
    "browser_integration::tests::frame_bounds_and_strict_schema",
    "browser_integration::tests::defaults_enable_configured_hosts_only_and_preserve_disable_choices",
    "browser_integration::tests::legacy_empty_defaults_only_on_explicit_install_and_nonempty_selection_survives",
    "browser_integration::tests::extension_manifest_scopes_required_permissions_to_exact_configured_hosts",
    "browser_integration::tests::exact_host_opt_in_and_canonical_identity",
    "forge::gitlab_work::tests::watched_mr_urls_require_a_configured_host_and_a_real_mr_path",
    "forge::gitlab_work::tests::watched_mr_responses_validate_identity_state_and_preserve_colors",
    "forge::gitlab_work::tests::clipboard_only_exposes_a_bounded_configured_mr_link",
  ],
  "GE-NAT-007": [
    "diagnostics::tests::prunes_disk_and_reopens_without_expired_events",
    "diagnostics::tests::bounds_storage_and_suppresses_repeated_events",
    "diagnostics::tests::report_filters_exact_bounds_and_rejects_invalid_ranges",
    "diagnostics::tests::diagnostic_schema_refuses_unstructured_text",
    "diagnostics::tests::review_workbench_diagnostic_codes_do_not_admit_private_content",
    "diagnostics::tests::agent_activity_report_contains_only_allowlisted_codes",
    "diagnostics::tests::markdown_image_report_uses_only_bounded_fields",
    "diagnostics::tests::markdown_preview_schema_rejects_user_content",
    "diagnostics::tests::navigation_logs_preserve_attempts_and_export_typed_failure_details",
    "diagnostics::tests::navigation_schema_rejects_paths_raw_errors_and_unknown_codes",
    "diagnostics::tests::structured_navigation_storage_respects_byte_cap_and_retains_newest",
    "diagnostics::tests::import_navigation_uses_same_bounded_schema"
  ],
  "GE-SEC-001": [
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
  ],
  "GE-SEC-002": [
    "hosted_image::tests::production_client_does_not_follow_redirects",
    "hosted_image::tests::credential_is_absent_on_every_redirect_hop",
    "hosted_image::tests::a_refused_redirect_target_is_never_requested",
    "hosted_image::tests::fourth_redirect_is_refused_after_exactly_four_requests",
    "link_preview::tests::ip_is_blocked_covers_every_private_range",
    "link_preview::tests::validate_url_rejects_non_http_schemes",
    "link_preview::tests::a_private_network_image_url_is_refused_before_any_request",
    "forge::http::tests::resolve_url_refuses_absolute_urls_off_the_api_base",
    "forge::glab::account_hosts_tests::explicit_token_mismatch_or_missing_host_removes_the_whole_family",
    "forge::glab::account_hosts_tests::explicit_api_token_pins_its_host_independently_of_origin",
    "forge::session::tests::redact_all_token_prefixes",
    "forge::session::tests::sanitize_line_redacts_before_truncating",
    "forge::gitlab_findings::tests::the_leaked_secret_never_reaches_the_wire",
    "diagnostics::tests::diagnostic_schema_refuses_unstructured_text",
    "diagnostics::tests::navigation_schema_rejects_paths_raw_errors_and_unknown_codes",
    "diagnostics::tests::review_workbench_diagnostic_codes_do_not_admit_private_content"
],
  "GE-INT-003": [
  "pty::tests::resolve_script_relative_path_joins_cwd",
  "pty::tests::resolve_script_absolute_path_ignores_cwd",
  "pty::tests::resolve_script_command_reports_existing_and_missing_file",
  "pty::tests::task_interp_maps_every_key_the_frontend_offers",
  "pty::tests::task_interp_rejects_unknown_keys",
  "pty::tests::deno_prepends_run_then_the_file",
  "pty::tests::powershell_runs_the_script_file_not_a_command_string",
  "pty::tests::interpreters_pass_the_file_as_a_discrete_arg",
  "research::tests::slug_neutralizes_path_traversal",
  "research::tests::slug_rejects_all_unsafe",
  "research::tests::subdir_defaults_and_accepts_nested_relative",
  "research::tests::subdir_rejects_escape_and_absolute",
  "agent::tests::claude_read_only_web_adds_web_tools_but_no_write_tools",
  "agent::tests::codex_initial_turn_preserves_its_sandbox_and_stdin",
  "agent::tests::opencode_permission_pins_deny_the_write_surface",
  "agent::tests::opencode_session_env_pins_read_only_sessions",
  "agent::tests::copilot_explicit_permissions_keep_denies_or_select_native_all_paths",
],
});
export function evaluateBackend(log, exitCode) {
  const lines = log.split(/\r?\n/);
  const summaries = lines.flatMap((line) => {
    const match =
      /^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out; finished in [\d.]+s$/.exec(
        line.trim(),
      );
    return match
      ? [
          {
            outcome: match[1],
            passed: Number(match[2]),
            failed: Number(match[3]),
            ignored: Number(match[4]),
            measured: Number(match[5]),
            filtered: Number(match[6]),
          },
        ]
      : [];
  });
  const observed = new Map();
  for (const line of lines) {
    const match =
      /^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored(?:, .*)?)$/.exec(
        line.trim(),
      );
    if (!match) continue;
    const found = observed.get(match[1]) ?? [];
    found.push(match[2]);
    observed.set(match[1], found);
  }
  const cases = Object.entries(BACKEND_CHECKS).map(([id, names]) => ({
    id,
    assertions: names.map((name) => ({
      name,
      result:
        JSON.stringify(observed.get(name)) === '["ok"]' ? "passed" : "failed",
    })),
  }));
  const full =
    exitCode === 0 &&
    summaries.length > 0 &&
    summaries.reduce((total, s) => total + s.passed, 0) >=
      new Set(Object.values(BACKEND_CHECKS).flat()).size &&
    summaries.every(
      (s) => s.outcome === "ok" && s.failed === 0 && s.filtered === 0,
    );
  return {
    outcome:
      full &&
      cases.every((c) => c.assertions.every((a) => a.result === "passed"))
        ? "subchecks-passed"
        : "failed",
    summaries,
    cases,
  };
}
function main() {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.GITHUB_REPOSITORY, "flowforever/GitEverything");
  assert.equal(process.env.RUNNER_OS, "Linux");
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const identity = sourceIdentity(root);
  assert.equal(identity.sourceSha, process.env.GITHUB_SHA);
  const out = path.resolve(process.env.GE_E2E_OUTPUT_DIR);
  const runner = path.resolve(process.env.RUNNER_TEMP);
  assert.ok(
    out.startsWith(runner + path.sep),
    "Backend evidence must be in disposable runner temp",
  );
  mkdirSync(out, { recursive: true });
  assert.ok(
    !existsSync(path.join(out, "backend-contract.log")),
    "Refuse stale backend test evidence",
  );
  const home = mkdtempSync(path.join(runner, "ge-e2e-backend-home-"));
  for (const dir of ["config", "cache", "data"])
    mkdirSync(path.join(home, dir));
  const args = [
    "test",
    "--locked",
    "--color",
    "never",
    "--manifest-path",
    "src-tauri/Cargo.toml",
  ];
  // Same actual Rust suite as the normal repository CI, with a disposable
  // home and no user Git config. Preserve runner toolchain/cargo locations.
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, "config"),
    XDG_CACHE_HOME: path.join(home, "cache"),
    XDG_DATA_HOME: path.join(home, "data"),
    CARGO_HOME: process.env.CARGO_HOME ?? path.join(process.env.HOME, ".cargo"),
    RUSTUP_HOME:
      process.env.RUSTUP_HOME ?? path.join(process.env.HOME, ".rustup"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    CARGO_TERM_COLOR: "never",
  };
  const run = spawnSync("cargo", args, {
    cwd: root,
    env,
    timeout: 55 * 60 * 1000,
    maxBuffer: 24 * 1024 * 1024,
    encoding: "utf8",
  });
  const log = (run.stdout ?? "") + "\n" + (run.stderr ?? "");
  writeFileSync(path.join(out, "backend-contract.log"), log);
  const result = evaluateBackend(log, run.status);
  const report = {
    schemaVersion: 1,
    layer: "backend-contract",
    platform: "linux",
    sourceSha: identity.sourceSha,
    sourceTree: identity.sourceTree,
    sourceIdentity: identity,
    githubRunId: process.env.GITHUB_RUN_ID,
    exitCode: run.status,
    logSha256: createHash("sha256").update(log).digest("hex"),
    scope:
      "Actual complete cargo test --locked; fixed named assertions are partial evidence, not matrix admission",
    ...result,
  };
  if (run.signal || run.error) report.outcome = "failed";
  writeFileSync(
    path.join(out, "backend-contract-evidence.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    "Backend suite " +
      report.outcome +
      "; observed " +
      result.cases
        .flatMap((c) => c.assertions)
        .filter((a) => a.result === "passed").length +
      "/" +
      result.cases.flatMap((c) => c.assertions).length +
      " named checks; " +
      result.summaries.reduce((a, s) => a + s.passed, 0) +
      " Rust tests passed.",
  );
  if (report.outcome !== "subchecks-passed") process.exitCode = 1;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  main();
