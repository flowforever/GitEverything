import { invoke, isTauri } from "@tauri-apps/api/core";

// Only allowlisted event codes and bounded local diagnostic values cross this boundary;
// never an error message, file path, source code or API payload.
type DiagnosticEvent =
  | "extension_manager_started"
  | "extension_manager_succeeded"
  | "extension_manager_failed"
  | "extension_manager_cancelled"
  | "review_workbench_run_started"
  | "review_workbench_run_completed"
  | "review_workbench_run_failed"
  | "review_skill_discovery_started"
  | "review_skill_discovery_loaded"
  | "review_skill_discovery_failed"
  | "review_prompt_save_started"
  | "review_prompt_saved"
  | "review_prompt_save_failed"
  | "review_prompt_suggested"
  | "review_quick_run_requested"
  | "review_finding_open_started"
  | "review_finding_open_requested"
  | "review_finding_open_blocked"
  | "review_finding_draft_started"
  | "review_finding_draft_added"
  | "review_finding_draft_failed"
  | "activity_panel_open_started"
  | "activity_panel_opened"
  | "activity_panel_close_started"
  | "activity_panel_closed"
  | "detached_review_dock_started"
  | "detached_review_dock_requested"
  | "detached_review_dock_failed"
  | "detached_review_dock_cancelled"
  | "detached_review_drag_started"
  | "detached_review_drag_ended"
  | "detached_review_drag_failed"
  | "detached_repo_dock_started"
  | "detached_repo_dock_requested"
  | "detached_repo_dock_failed"
  | "detached_repo_dock_cancelled"
  | "mr_connection_tab_close_started"
  | "mr_connection_tab_closed"
  | "mr_connection_tab_close_cancelled"
  | "mr_tab_attachment_close_blocked"
  | "mr_local_association_started"
  | "mr_local_association_matched"
  | "mr_local_association_ambiguous"
  | "mr_local_association_missing"
  | "mr_local_association_unavailable"
  | "mr_local_tree_collapse_started"
  | "mr_local_tree_expand_started"
  | "mr_local_tree_toggled"
  | "mr_local_diff_started"
  | "mr_local_diff_loaded"
  | "mr_local_diff_failed"
  | "mr_local_diff_side_started"
  | "mr_local_diff_side_selected"
  | "mr_local_file_select_started"
  | "mr_local_file_selected"
  | "mr_local_file_close_started"
  | "mr_local_file_closed"
  | "agent_activity_read_failed"
  | "agent_activity_read_empty"
  | "agent_activity_read_files"
  | "agent_activity_read_observed"
  | "agent_activity_read_session_only"
  | "agent_session_open_started"
  | "agent_session_open_succeeded"
  | "agent_session_open_failed"
  | "rail_popover_open_started"
  | "rail_popover_tree_opened"
  | "rail_popover_commit_opened"
  | "rail_popover_opened_files_opened"
  | "rail_popover_close_started"
  | "rail_popover_closed"
  | "opened_file_select_started"
  | "opened_file_selected"
  | "opened_file_close_started"
  | "opened_file_closed"
  | "opened_files_group_toggle_started"
  | "opened_files_group_toggled"
  | "file_scope_changes_started"
  | "file_scope_all_started"
  | "file_scope_selected"
  | "file_scope_blocked"
  | "file_tree_expand_started"
  | "file_tree_collapse_started"
  | "file_tree_reveal_started"
  | "file_tree_reveal_missing"
  | "file_tree_updated"
  | "file_tree_filter_started"
  | "file_tree_filter_applied"
  | "file_tree_filter_cleared"
  | "repo_sidebar_collapse_started"
  | "repo_sidebar_expand_started"
  | "repo_sidebar_saved"
  | "repo_sidebar_save_failed"
  | "work_layout_horizontal_started"
  | "work_layout_vertical_started"
  | "work_layout_compact_started"
  | "work_layout_saved"
  | "work_layout_save_failed"
  | "workspace_search_started"
  | "global_search_read_started"
  | "global_search_read_completed"
  | "global_search_read_partial"
  | "global_search_navigation_started"
  | "global_search_navigation_requested"
  | "global_search_navigation_blocked"
  | "workspace_help_started"
  | "workspace_settings_started"
  | "workspace_navigation_requested"
  | "workspace_navigation_blocked"
  | "workspace_theme_started"
  | "workspace_theme_saved"
  | "workspace_theme_save_failed"
  | "history_overview_read_started"
  | "history_overview_read_failed"
  | "history_overview_read_succeeded"
  | "history_changes_open_started"
  | "history_changes_open_requested"
  | "history_hash_copy_started"
  | "history_hash_copy_succeeded"
  | "history_hash_copy_failed"
  | "history_overview_return_started"
  | "history_overview_return_requested"
  | "work_overview_scope_started"
  | "work_overview_scope_requested"
  | "work_overview_worktrees_started"
  | "work_overview_worktrees_partial"
  | "work_overview_worktrees_loaded"
  | "github_work_accounts_started"
  | "github_work_accounts_loaded"
  | "github_work_accounts_failed"
  | "github_work_items_started"
  | "github_work_items_loaded"
  | "github_work_items_failed"
  | "work_repo_page_started"
  | "work_repo_page_loaded"
  | "work_repo_page_failed"
  | "work_repo_load_requested"
  | "work_repo_load_succeeded"
  | "work_repo_load_failed"
  | "github_work_preference_requested"
  | "work_provider_filter_requested"
  | "work_issue_open_started"
  | "work_issue_open_browser"
  | "work_issue_open_failed"
  | "work_issue_open_cancelled"
  | "work_issue_reveal_started"
  | "work_issue_opened_repo"
  | "work_issue_revealed"
  | "work_queue_popover_opened"
  | "work_queue_popover_closed"
  | "work_queue_popover_selected"
  | "work_issue_reveal_failed"
  | "work_overview_api_started"
  | "work_overview_api_loaded"
  | "work_overview_api_failed"
  | "repository_layout_started"
  | "repository_layout_saved"
  | "repository_layout_save_failed"
  | "repository_scope_started"
  | "repository_scope_selected"
  | "file_edge_push_started"
  | "file_edge_switch_requested"
  | "file_edge_cancelled"
  | "file_height_single_started"
  | "file_height_continuous_started"
  | "file_height_saved"
  | "file_height_storage_failed"
  | "diff_toolbar_full_started"
  | "diff_toolbar_diff_started"
  | "diff_toolbar_selection_requested"
  | "review_change_navigation_started"
  | "review_change_navigation_landed"
  | "review_change_navigation_boundary"
  | "diff_toolbar_preference_saved"
  | "diff_toolbar_preference_storage_failed"
  | "diff_toolbar_preference_blocked"
  | "diff_toolbar_syntax_started"
  | "diff_toolbar_syntax_saved"
  | "diff_toolbar_syntax_failed"
  | "diff_toolbar_options_started"
  | "diff_toolbar_options_opened"
  | "diff_toolbar_layout_started"
  | "diff_toolbar_layout_saved"
  | "diff_toolbar_layout_failed"
  | "diff_toolbar_whitespace_started"
  | "diff_toolbar_whitespace_saved"
  | "diff_toolbar_whitespace_failed"
  | "diff_toolbar_copy_started"
  | "diff_toolbar_copy_succeeded"
  | "diff_toolbar_copy_failed"
  | "source_image_zoom_started"
  | "source_image_zoom_opened"
  | "source_svg_text_started"
  | "source_svg_image_started"
  | "source_svg_view_selected"
  | "file_find_open_started"
  | "file_find_opened"
  | "file_find_open_blocked"
  | "command_palette_open_started"
  | "command_palette_focus_restore_requested"
  | "command_palette_focus_restore_skipped"
  | "source_caret_focus_started"
  | "source_caret_focus_ready"
  | "conversation_image_preview_started"
  | "conversation_image_preview_opened"
  | "conversation_description_collapse_started"
  | "conversation_description_expand_started"
  | "conversation_description_toggled"
  | "review_nav_branch_copy_started"
  | "review_nav_branch_copy_succeeded"
  | "review_nav_branch_copy_failed"
  | "conversation_description_copy_started"
  | "conversation_description_copy_succeeded"
  | "conversation_description_copy_failed"
  | "conversation_discussions_started"
  | "conversation_activity_started"
  | "conversation_scope_selected"
  | "conversation_thread_collapse_started"
  | "conversation_thread_expand_started"
  | "conversation_thread_toggled"
  | "conversation_thread_copy_started"
  | "conversation_thread_copy_succeeded"
  | "conversation_thread_copy_failed"
  | "update_available"
  | "update_not_available"
  | "update_check_failed"
  | "update_install_started"
  | "update_installer_ready"
  | "update_install_failed"
  | "release_notes_api_loaded"
  | "release_notes_api_rate_limited"
  | "release_notes_api_timeout"
  | "release_notes_api_failed"
  | "release_notes_feed_loaded"
  | "release_notes_feed_failed"
  | "whats_new_opened"
  | "whats_new_open_failed"
  | "whats_new_incomplete"
  | "whats_new_acknowledge_started"
  | "whats_new_acknowledged"
  | "whats_new_store_failed"
  | "help_tab_open_started"
  | "help_tab_opened"
  | "help_tab_close_started"
  | "help_tab_closed"
  | "help_section_selected"
  | "help_search_started"
  | "help_search_results"
  | "help_search_empty"
  | "help_search_cleared"
  | "worktree_remove_started"
  | "worktree_remove_succeeded"
  | "worktree_remove_failed"
  | "all_worktrees_tab_open_started"
  | "all_worktrees_tab_opened"
  | "all_worktrees_tab_close_started"
  | "all_worktrees_tab_closed"
  | "all_worktrees_listing_loaded"
  | "all_worktrees_listing_partial"
  | "all_worktrees_listing_failed"
  | "all_worktrees_refresh_started"
  | "all_worktrees_refresh_succeeded"
  | "all_worktrees_refresh_partial"
  | "all_worktrees_refresh_failed"
  | "all_worktrees_filter_started"
  | "all_worktrees_filter_applied"
  | "all_worktrees_status_loaded"
  | "all_worktrees_status_partial"
  | "all_worktrees_status_failed"
  | "all_worktrees_more_shown"
  | "repo_worktrees_more_shown"
  | "all_worktrees_open_started"
  | "all_worktrees_open_succeeded"
  | "all_worktrees_open_failed"
  | "all_worktrees_removal_preview_started"
  | "all_worktrees_removal_preview_closed"
  | "ui_error"
  | "browser_hosts_api_loaded"
  | "browser_hosts_api_failed"
  | "browser_mr_api_loaded"
  | "browser_mr_api_failed"
  | "browser_handoff_cancelled"
  | "browser_install_started"
  | "browser_install_succeeded"
  | "browser_install_failed"
  | "browser_remove_started"
  | "browser_remove_succeeded"
  | "browser_remove_failed"
  | "browser_settings_started"
  | "browser_settings_succeeded"
  | "browser_settings_failed"
  | "browser_handoff_started"
  | "browser_handoff_succeeded"
  | "browser_handoff_failed"
  | "shell_folder_received"
  | "shell_folder_rejected"
  | "shell_folder_open_started"
  | "shell_folder_open_requested"
  | "shell_folder_open_not_requested"
  | "shell_folder_open_failed"
  | "shell_folder_api_failed"
  | "browser_status_loaded"
  | "browser_status_failed"
  | "browser_copy_started"
  | "browser_copy_succeeded"
  | "browser_copy_failed"
  | "gitlab_attachment_api_loaded"
  | "gitlab_attachment_api_failed"
  | "gitlab_attachment_api_refused"
  | "gitlab_attachment_api_too_large"
  | "gitlab_attachment_api_not_image";

export function recordDiagnostic(event: DiagnosticEvent) {
  if (!isTauri()) return;
  void invoke("record_diagnostic_event", { event }).catch(() => undefined);
}

const navigationModes = [
  "definition",
  "import",
  "references",
  "quick_open",
  "peek",
] as const;
const navigationStages = [
  "hover",
  "start",
  "snapshot",
  "read",
  "resolve",
  "worker",
  "source",
  "result",
  "api_listing",
  "api_file",
  "api_comparison",
  "api_settings",
  "api_package_source",
] as const;
const navigationOutcomes = [
  "started",
  "progress",
  "success",
  "failed",
  "partial",
  "cancelled",
] as const;
const navigationReasons = [
  "timeout",
  "file_limit",
  "manifest_limit",
  "char_limit",
  "round_limit",
  "no_progress",
  "snapshot_unavailable",
  "snapshot_mismatch",
  "unsupported",
  "worker_failed",
  "read_failed",
  "no_definition",
  "no_references",
  "workspace_package_unavailable",
  "external_source_unavailable",
  "source_picker",
  "unknown",
] as const;

export type NavigationDiagnostic = {
  mode: (typeof navigationModes)[number];
  stage: (typeof navigationStages)[number];
  outcome: (typeof navigationOutcomes)[number];
  reason?: (typeof navigationReasons)[number];
  elapsedMs?: number;
  reads?: number;
  manifests?: number;
  chars?: number;
  rounds?: number;
  targets?: number;
};

function bounded(value: number | undefined, max: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(0, Math.floor(value)))
    : undefined;
}

const diffRenderLayouts = ["split", "unified", "source"] as const;
const diffRenderModes = ["diff", "full_file", "source"] as const;
const diffRenderOutcomes = ["ready", "not_painted"] as const;

/** A local aggregate from a visible large renderer, never source/path or an
 * arbitrary error. Use coarse row-count buckets instead of source length. */
export function recordDiffRenderDiagnostic(input: {
  layout: (typeof diffRenderLayouts)[number];
  mode: (typeof diffRenderModes)[number];
  outcome: (typeof diffRenderOutcomes)[number];
  elapsedMs: number;
  commitMs: number;
  rows: number;
}) {
  if (!isTauri()) return;
  const { layout, mode, outcome, rows } = input;
  if (
    !diffRenderLayouts.includes(layout) ||
    !diffRenderModes.includes(mode) ||
    !diffRenderOutcomes.includes(outcome) ||
    !Number.isFinite(rows) ||
    rows < 0
  )
    return;
  const elapsed_ms = bounded(input.elapsedMs, 3_600_000);
  const commit = bounded(input.commitMs, 3_600_000);
  if (elapsed_ms === undefined || commit === undefined) return;
  const size =
    rows < 1000
      ? "small"
      : rows < 5000
        ? "medium"
        : rows < 20000
          ? "large"
          : "very_large";
  const diff_render = {
    layout,
    mode,
    outcome,
    size,
    elapsed_ms,
    commit_ms: Math.min(elapsed_ms, commit),
  };
  void invoke("record_diagnostic_event", { event: { diff_render } }).catch(
    () => undefined,
  );
}

/**
 * Record a navigation action or an aggregate API stage, never a file-by-file
 * payload. Explicitly project known fields so an object with extra properties
 * cannot leak source text or repository paths into the native IPC.
 */
export function recordNavigationDiagnostic(diagnostic: NavigationDiagnostic) {
  if (!isTauri()) return;
  const { mode, stage, outcome, reason } = diagnostic;
  if (
    !navigationModes.includes(mode) ||
    !navigationStages.includes(stage) ||
    !navigationOutcomes.includes(outcome) ||
    (reason !== undefined && !navigationReasons.includes(reason))
  )
    return;
  const navigation = {
    mode,
    stage,
    outcome,
    reason,
    elapsed_ms: bounded(diagnostic.elapsedMs, 3_600_000),
    reads: bounded(diagnostic.reads, 16_384),
    manifests: bounded(diagnostic.manifests, 16_384),
    chars: bounded(diagnostic.chars, 20_000_000),
    rounds: bounded(diagnostic.rounds, 1024),
    targets: bounded(diagnostic.targets, 16_384),
  };
  void invoke("record_diagnostic_event", { event: { navigation } }).catch(
    () => undefined,
  );
}

/** One aggregate per Markdown image loading pass, not one record per image. */
export function recordMarkdownImageDiagnostic(
  stage: "start" | "result" | "cancelled",
  elapsedMs: number,
  total: number,
  loaded: number,
) {
  if (!isTauri()) return;
  const markdown_image = {
    stage,
    elapsed_ms: bounded(elapsedMs, 3_600_000),
    total: bounded(total, 16_384),
    loaded: bounded(loaded, 16_384),
  };
  void invoke("record_diagnostic_event", { event: { markdown_image } }).catch(
    () => undefined,
  );
}

const previewStages = ["switch", "read", "resize"] as const;
const previewModes = ["raw", "preview", "old", "diff"] as const;
const previewOutcomes = ["started", "success", "failed", "too_large"] as const;
/** Fixed schema; no repository data or Markdown bytes cross IPC. */
export function recordMarkdownPreviewDiagnostic(
  stage: (typeof previewStages)[number],
  mode: (typeof previewModes)[number],
  outcome: (typeof previewOutcomes)[number],
) {
  if (
    !isTauri() ||
    !previewStages.includes(stage) ||
    !previewModes.includes(mode) ||
    !previewOutcomes.includes(outcome)
  )
    return;
  void invoke("record_diagnostic_event", {
    event: { markdown_preview: { stage, mode, outcome } },
  }).catch(() => undefined);
}
