//! Local support diagnostics. Keep this schema allowlisted: never add an
//! arbitrary message, error, URL, CLI argument, path or response body.
use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::{
    fmt::Write as _,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const RETENTION_MS: i64 = 30 * 24 * 60 * 60 * 1_000;
const MAX_RECORDS: usize = 4_096;
const MAX_BYTES: u64 = 512 * 1_024;
const FILE: &str = "support-diagnostics.json";
const REPORT_HEADER: &str = "GitEverything diagnostic report\n";
static STORE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticEvent {
    DetachedReviewDockStarted,
    DetachedReviewDockRequested,
    DetachedReviewDockFailed,
    DetachedReviewDockCancelled,
    DetachedReviewDragStarted,
    DetachedReviewDragEnded,
    DetachedReviewDragFailed,
    DetachedRepoDockStarted,
    DetachedRepoDockRequested,
    DetachedRepoDockFailed,
    DetachedRepoDockCancelled,
    AgentActivityReadFailed,
    AgentActivityReadEmpty,
    AgentActivityReadFiles,
    AgentActivityReadObserved,
    AgentActivityReadSessionOnly,
    AgentSessionOpenStarted,
    AgentSessionOpenSucceeded,
    AgentSessionOpenFailed,
    AgentTrayActivityShown,
    AgentTrayActivityCleared,
    AgentTrayMenuFailed,
    AgentTrayPopoverFailed,
    ExtensionManagerStarted,
    ExtensionManagerSucceeded,
    ExtensionManagerFailed,
    ExtensionManagerCancelled,
    PiObservationSucceeded,
    PiObservationCancelled,
    PiObservationFailed,
    PiObservationRevoked,
    OpenCodeObservationSucceeded,
    OpenCodeObservationCancelled,
    OpenCodeObservationFailed,
    OpenCodeObservationRevoked,
    ReviewWorkbenchRunStarted,
    ReviewWorkbenchRunCompleted,
    ReviewWorkbenchRunFailed,
    ReviewSkillDiscoveryStarted,
    ReviewSkillDiscoveryLoaded,
    ReviewSkillDiscoveryFailed,
    ReviewPromptSaveStarted,
    ReviewPromptSaved,
    ReviewPromptSaveFailed,
    ReviewPromptSuggested,
    ReviewQuickRunRequested,
    ReviewFindingOpenStarted,
    ReviewFindingOpenRequested,
    ReviewFindingOpenBlocked,
    ReviewFindingDraftStarted,
    ReviewFindingDraftAdded,
    ReviewFindingDraftFailed,
    AgentTrayReadFailed,
    AgentTrayIconFailed,
    RailPopoverOpenStarted,
    RailPopoverTreeOpened,
    RailPopoverCommitOpened,
    RailPopoverOpenedFilesOpened,
    RailPopoverCloseStarted,
    RailPopoverClosed,
    OpenedFileSelectStarted,
    OpenedFileSelected,
    OpenedFileCloseStarted,
    OpenedFileClosed,
    OpenedFilesGroupToggleStarted,
    OpenedFilesGroupToggled,
    FileScopeChangesStarted,
    FileScopeAllStarted,
    FileScopeSelected,
    FileScopeBlocked,
    FileTreeExpandStarted,
    FileTreeCollapseStarted,
    FileTreeRevealStarted,
    FileTreeRevealMissing,
    FileTreeUpdated,
    FileTreeFilterStarted,
    FileTreeFilterApplied,
    FileTreeFilterCleared,
    RepoSidebarCollapseStarted,
    RepoSidebarExpandStarted,
    RepoSidebarSaved,
    RepoSidebarSaveFailed,
    WorkLayoutHorizontalStarted,
    WorkLayoutVerticalStarted,
    WorkLayoutCompactStarted,
    WorkLayoutSaved,
    WorkLayoutSaveFailed,
    WorkspaceSearchStarted,
    GlobalSearchReadStarted,
    GlobalSearchReadCompleted,
    GlobalSearchReadPartial,
    GlobalSearchNavigationStarted,
    GlobalSearchNavigationRequested,
    GlobalSearchNavigationBlocked,
    WorkspaceHelpStarted,
    WorkspaceSettingsStarted,
    WorkspaceNavigationRequested,
    WorkspaceNavigationBlocked,
    WorkspaceThemeStarted,
    WorkspaceThemeSaved,
    WorkspaceThemeSaveFailed,
    HistoryOverviewReadStarted,
    HistoryOverviewReadFailed,
    HistoryOverviewReadSucceeded,
    HistoryChangesOpenStarted,
    HistoryChangesOpenRequested,
    HistoryHashCopyStarted,
    HistoryHashCopySucceeded,
    HistoryHashCopyFailed,
    HistoryOverviewReturnStarted,
    HistoryOverviewReturnRequested,
    WorkOverviewScopeStarted,
    WorkOverviewScopeRequested,
    WorkOverviewWorktreesStarted,
    WorkOverviewWorktreesPartial,
    WorkOverviewWorktreesLoaded,
    ActivityPanelOpenStarted,
    ActivityPanelOpened,
    ActivityPanelCloseStarted,
    ActivityPanelClosed,
    MrLocalAssociationStarted,
    MrLocalAssociationMatched,
    MrLocalAssociationAmbiguous,
    MrLocalAssociationMissing,
    MrLocalAssociationUnavailable,
    MrLocalTreeCollapseStarted,
    MrLocalTreeExpandStarted,
    MrLocalTreeToggled,
    MrLocalDiffStarted,
    MrLocalDiffLoaded,
    MrLocalDiffFailed,
    MrLocalDiffSideStarted,
    MrLocalDiffSideSelected,
    MrLocalFileSelectStarted,
    MrLocalFileSelected,
    MrConnectionTabCloseStarted,
    MrConnectionTabClosed,
    MrConnectionTabCloseCancelled,
    MrTabAttachmentCloseBlocked,
    MrLocalFileCloseStarted,
    MrLocalFileClosed,
    GithubWorkAccountsStarted,
    GithubWorkAccountsLoaded,
    GithubWorkAccountsFailed,
    GithubWorkItemsStarted,
    GithubWorkItemsLoaded,
    GithubWorkItemsFailed,
    WorkRepoPageStarted,
    WorkRepoPageLoaded,
    WorkRepoPageFailed,
    WorkRepoLoadRequested,
    WorkRepoLoadSucceeded,
    WorkRepoLoadFailed,
    GithubWorkPreferenceRequested,
    WorkProviderFilterRequested,
    WorkIssueOpenStarted,
    WorkIssueOpenBrowser,
    WorkIssueOpenFailed,
    WorkIssueOpenCancelled,
    WorkIssueRevealStarted,
    WorkIssueOpenedRepo,
    WorkIssueRevealed,
    WorkQueuePopoverOpened,
    WorkQueuePopoverClosed,
    WorkQueuePopoverSelected,
    WorkIssueRevealFailed,
    WorkOverviewApiStarted,
    WorkOverviewApiLoaded,
    WorkOverviewApiFailed,
    RepositoryLayoutStarted,
    RepositoryLayoutSaved,
    RepositoryLayoutSaveFailed,
    RepositoryScopeStarted,
    RepositoryScopeSelected,
    FileEdgePushStarted,
    FileEdgeSwitchRequested,
    FileEdgeCancelled,
    FileHeightSingleStarted,
    FileHeightContinuousStarted,
    FileHeightSaved,
    FileHeightStorageFailed,
    DiffToolbarFullStarted,
    DiffToolbarDiffStarted,
    DiffToolbarSelectionRequested,
    DiffToolbarPreferenceBlocked,
    DiffToolbarPreferenceStorageFailed,
    DiffToolbarPreferenceSaved,
    ReviewChangeNavigationBoundary,
    ReviewChangeNavigationLanded,
    ReviewChangeNavigationStarted,
    DiffToolbarSyntaxStarted,
    DiffToolbarSyntaxSaved,
    DiffToolbarSyntaxFailed,
    DiffToolbarOptionsStarted,
    DiffToolbarOptionsOpened,
    DiffToolbarLayoutStarted,
    DiffToolbarLayoutSaved,
    DiffToolbarLayoutFailed,
    DiffToolbarWhitespaceStarted,
    DiffToolbarWhitespaceSaved,
    DiffToolbarWhitespaceFailed,
    DiffToolbarCopyStarted,
    DiffToolbarCopySucceeded,
    DiffToolbarCopyFailed,
    SourceImageZoomStarted,
    SourceImageZoomOpened,
    SourceSvgTextStarted,
    SourceSvgImageStarted,
    SourceSvgViewSelected,
    FileFindOpenStarted,
    FileFindOpened,
    FileFindOpenBlocked,
    CommandPaletteOpenStarted,
    CommandPaletteFocusRestoreRequested,
    CommandPaletteFocusRestoreSkipped,
    SourceCaretFocusStarted,
    SourceCaretFocusReady,
    ConversationImagePreviewStarted,
    ConversationImagePreviewOpened,
    ConversationDescriptionCollapseStarted,
    ConversationDescriptionExpandStarted,
    ConversationDescriptionToggled,
    ReviewNavBranchCopyStarted,
    ReviewNavBranchCopySucceeded,
    ReviewNavBranchCopyFailed,
    ConversationDescriptionCopyStarted,
    ConversationDescriptionCopySucceeded,
    ConversationDescriptionCopyFailed,
    ConversationDiscussionsStarted,
    ConversationActivityStarted,
    ConversationScopeSelected,
    ConversationThreadCollapseStarted,
    ConversationThreadExpandStarted,
    ConversationThreadToggled,
    ConversationThreadCopyStarted,
    ConversationThreadCopySucceeded,
    ConversationThreadCopyFailed,
    AppStarted,
    UpdateAvailable,
    UpdateNotAvailable,
    UpdateCheckFailed,
    UpdateInstallStarted,
    UpdateInstallerReady,
    UpdateInstallFailed,
    ReleaseNotesApiLoaded,
    ReleaseNotesApiRateLimited,
    ReleaseNotesApiTimeout,
    ReleaseNotesApiFailed,
    ReleaseNotesFeedLoaded,
    ReleaseNotesFeedFailed,
    WhatsNewOpened,
    WhatsNewOpenFailed,
    WhatsNewIncomplete,
    WhatsNewAcknowledgeStarted,
    WhatsNewAcknowledged,
    WhatsNewStoreFailed,
    HelpTabOpenStarted,
    HelpTabOpened,
    HelpTabCloseStarted,
    HelpTabClosed,
    HelpSectionSelected,
    HelpSearchStarted,
    HelpSearchResults,
    HelpSearchEmpty,
    HelpSearchCleared,
    WorktreeRemoveStarted,
    WorktreeRemoveSucceeded,
    WorktreeRemoveFailed,
    AllWorktreesTabOpenStarted,
    AllWorktreesTabOpened,
    AllWorktreesTabCloseStarted,
    AllWorktreesTabClosed,
    AllWorktreesListingLoaded,
    AllWorktreesListingPartial,
    AllWorktreesListingFailed,
    AllWorktreesRefreshStarted,
    AllWorktreesRefreshSucceeded,
    AllWorktreesRefreshPartial,
    AllWorktreesRefreshFailed,
    AllWorktreesFilterStarted,
    AllWorktreesFilterApplied,
    AllWorktreesStatusLoaded,
    AllWorktreesStatusPartial,
    AllWorktreesStatusFailed,
    AllWorktreesMoreShown,
    RepoWorktreesMoreShown,
    AllWorktreesOpenStarted,
    AllWorktreesOpenSucceeded,
    AllWorktreesOpenFailed,
    AllWorktreesRemovalPreviewStarted,
    AllWorktreesRemovalPreviewClosed,
    UiError,
    BrowserHostsApiLoaded,
    BrowserHostsApiFailed,
    BrowserMrApiLoaded,
    BrowserMrApiFailed,
    BrowserHandoffCancelled,
    BrowserInstallStarted,
    BrowserInstallSucceeded,
    BrowserInstallFailed,
    BrowserRemoveStarted,
    BrowserRemoveSucceeded,
    BrowserRemoveFailed,
    BrowserSettingsStarted,
    BrowserSettingsSucceeded,
    BrowserSettingsFailed,
    BrowserHandoffStarted,
    BrowserHandoffSucceeded,
    BrowserHandoffFailed,
    ShellFolderReceived,
    ShellFolderRejected,
    ShellFolderOpenStarted,
    ShellFolderOpenRequested,
    ShellFolderOpenNotRequested,
    ShellFolderOpenFailed,
    ShellFolderApiFailed,
    BrowserStatusLoaded,
    BrowserStatusFailed,
    BrowserCopyStarted,
    BrowserCopySucceeded,
    BrowserCopyFailed,
    GitlabAttachmentApiLoaded,
    GitlabAttachmentApiFailed,
    GitlabAttachmentApiRefused,
    GitlabAttachmentApiTooLarge,
    GitlabAttachmentApiNotImage,
    DiffRender(DiffRenderDiagnostic),
    MarkdownImage(MarkdownImageDiagnostic),
    MarkdownPreview(MarkdownPreviewDiagnostic),
    Navigation(NavigationDiagnostic),
}

impl DiagnosticEvent {
    fn code(self) -> &'static str {
        match self {
            Self::AgentActivityReadFailed => "agent_activity.read_failed",
            Self::AgentActivityReadEmpty => "agent_activity.read_empty",
            Self::AgentActivityReadFiles => "agent_activity.read_files",
            Self::AgentActivityReadObserved => "agent_activity.read_observed",
            Self::AgentActivityReadSessionOnly => "agent_activity.read_session_only",
            Self::AgentSessionOpenStarted => "agent_activity.session_open_started",
            Self::AgentSessionOpenSucceeded => "agent_activity.session_open_succeeded",
            Self::AgentSessionOpenFailed => "agent_activity.session_open_failed",
            Self::AgentTrayActivityShown => "agent_activity.tray_shown",
            Self::AgentTrayActivityCleared => "agent_activity.tray_cleared",
            Self::AgentTrayMenuFailed => "agent_activity.tray_menu_failed",
            Self::AgentTrayPopoverFailed => "agent_activity.tray_popover_failed",
            Self::ExtensionManagerStarted => "extension_manager.started",
            Self::ExtensionManagerSucceeded => "extension_manager.succeeded",
            Self::ExtensionManagerFailed => "extension_manager.failed",
            Self::ExtensionManagerCancelled => "extension_manager.cancelled",
            Self::PiObservationSucceeded => "pi_observation.succeeded",
            Self::PiObservationCancelled => "pi_observation.cancelled",
            Self::PiObservationFailed => "pi_observation.failed",
            Self::PiObservationRevoked => "pi_observation.revoked",
            Self::OpenCodeObservationSucceeded => "open_code_observation.succeeded",
            Self::OpenCodeObservationCancelled => "open_code_observation.cancelled",
            Self::OpenCodeObservationFailed => "open_code_observation.failed",
            Self::OpenCodeObservationRevoked => "open_code_observation.revoked",
            Self::ReviewWorkbenchRunStarted => "review_workbench.run_started",
            Self::ReviewWorkbenchRunCompleted => "review_workbench.run_completed",
            Self::ReviewWorkbenchRunFailed => "review_workbench.run_failed",
            Self::ReviewSkillDiscoveryStarted => "review_workbench.skill_discovery_started",
            Self::ReviewSkillDiscoveryLoaded => "review_workbench.skill_discovery_loaded",
            Self::ReviewSkillDiscoveryFailed => "review_workbench.skill_discovery_failed",
            Self::ReviewPromptSaveStarted => "review_workbench.prompt_save_started",
            Self::ReviewPromptSaved => "review_workbench.prompt_saved",
            Self::ReviewPromptSaveFailed => "review_workbench.prompt_save_failed",
            Self::ReviewPromptSuggested => "review_workbench.prompt_suggested",
            Self::ReviewQuickRunRequested => "review_workbench.quick_run_requested",
            Self::ReviewFindingOpenStarted => "review_workbench.finding_open_started",
            Self::ReviewFindingOpenRequested => "review_workbench.finding_open_requested",
            Self::ReviewFindingOpenBlocked => "review_workbench.finding_open_blocked",
            Self::ReviewFindingDraftStarted => "review_workbench.finding_draft_started",
            Self::ReviewFindingDraftAdded => "review_workbench.finding_draft_added",
            Self::ReviewFindingDraftFailed => "review_workbench.finding_draft_failed",
            Self::AgentTrayReadFailed => "agent_activity.tray_read_failed",
            Self::AgentTrayIconFailed => "agent_activity.tray_icon_failed",
            Self::RailPopoverOpenStarted => "rail.popover_open_started",
            Self::RailPopoverTreeOpened => "rail.popover_tree_opened",
            Self::RailPopoverCommitOpened => "rail.popover_commit_opened",
            Self::RailPopoverOpenedFilesOpened => "rail.popover_opened_files_opened",
            Self::RailPopoverCloseStarted => "rail.popover_close_started",
            Self::RailPopoverClosed => "rail.popover_closed",
            Self::OpenedFileSelectStarted => "opened.file_select_started",
            Self::OpenedFileSelected => "opened.file_selected",
            Self::OpenedFileCloseStarted => "opened.file_close_started",
            Self::OpenedFileClosed => "opened.file_closed",
            Self::OpenedFilesGroupToggleStarted => "opened.files_group_toggle_started",
            Self::OpenedFilesGroupToggled => "opened.files_group_toggled",
            Self::FileScopeChangesStarted => "file_scope.changes_started",
            Self::FileScopeAllStarted => "file_scope.all_started",
            Self::FileScopeSelected => "file_scope.selected",
            Self::FileScopeBlocked => "file_scope.blocked",
            Self::FileTreeExpandStarted => "file_tree.expand_started",
            Self::FileTreeCollapseStarted => "file_tree.collapse_started",
            Self::FileTreeRevealStarted => "file_tree.reveal_started",
            Self::FileTreeRevealMissing => "file_tree.reveal_missing",
            Self::FileTreeUpdated => "file_tree.updated",
            Self::FileTreeFilterStarted => "file_tree.filter_started",
            Self::FileTreeFilterApplied => "file_tree.filter_applied",
            Self::FileTreeFilterCleared => "file_tree.filter_cleared",
            Self::RepoSidebarCollapseStarted => "repo_sidebar.collapse_started",
            Self::RepoSidebarExpandStarted => "repo_sidebar.expand_started",
            Self::RepoSidebarSaved => "repo_sidebar.saved",
            Self::RepoSidebarSaveFailed => "repo_sidebar.save_failed",
            Self::WorkLayoutHorizontalStarted => "work_layout.horizontal_started",
            Self::WorkLayoutVerticalStarted => "work_layout.vertical_started",
            Self::WorkLayoutCompactStarted => "work_layout.compact_started",
            Self::WorkLayoutSaved => "work_layout.saved",
            Self::WorkLayoutSaveFailed => "work_layout.save_failed",
            Self::WorkspaceSearchStarted => "workspace.search_started",
            Self::GlobalSearchReadStarted => "global_search.read_started",
            Self::GlobalSearchReadCompleted => "global_search.read_completed",
            Self::GlobalSearchReadPartial => "global_search.read_partial",
            Self::GlobalSearchNavigationStarted => "global_search.navigation_started",
            Self::GlobalSearchNavigationRequested => "global_search.navigation_requested",
            Self::GlobalSearchNavigationBlocked => "global_search.navigation_blocked",
            Self::WorkspaceHelpStarted => "workspace.help_started",
            Self::WorkspaceSettingsStarted => "workspace.settings_started",
            Self::WorkspaceNavigationRequested => "workspace.navigation_requested",
            Self::WorkspaceNavigationBlocked => "workspace.navigation_blocked",
            Self::WorkspaceThemeStarted => "workspace.theme_started",
            Self::WorkspaceThemeSaved => "workspace.theme_saved",
            Self::WorkspaceThemeSaveFailed => "workspace.theme_save_failed",
            Self::HistoryOverviewReadStarted => "history.overview_read_started",
            Self::HistoryOverviewReadFailed => "history.overview_read_failed",
            Self::HistoryOverviewReadSucceeded => "history.overview_read_succeeded",
            Self::HistoryChangesOpenStarted => "history.changes_open_started",
            Self::HistoryChangesOpenRequested => "history.changes_open_requested",
            Self::HistoryHashCopyStarted => "history.hash_copy_started",
            Self::HistoryHashCopySucceeded => "history.hash_copy_succeeded",
            Self::HistoryHashCopyFailed => "history.hash_copy_failed",
            Self::HistoryOverviewReturnStarted => "history.overview_return_started",
            Self::HistoryOverviewReturnRequested => "history.overview_return_requested",
            Self::WorkOverviewScopeStarted => "work_overview.scope_started",
            Self::WorkOverviewScopeRequested => "work_overview.scope_requested",
            Self::WorkOverviewWorktreesStarted => "work_overview.worktrees_started",
            Self::WorkOverviewWorktreesPartial => "work_overview.worktrees_partial",
            Self::WorkOverviewWorktreesLoaded => "work_overview.worktrees_loaded",
            Self::ActivityPanelOpenStarted => "activity.panel_open_started",
            Self::ActivityPanelOpened => "activity.panel_opened",
            Self::ActivityPanelCloseStarted => "activity.panel_close_started",
            Self::ActivityPanelClosed => "activity.panel_closed",
            Self::DetachedReviewDockStarted => "detached.review.dock.started",
            Self::DetachedReviewDockRequested => "detached.review.dock.requested",
            Self::DetachedReviewDockFailed => "detached.review.dock.failed",
            Self::DetachedReviewDockCancelled => "detached.review.dock.cancelled",
            Self::DetachedReviewDragStarted => "detached.review.drag.started",
            Self::DetachedReviewDragEnded => "detached.review.drag.ended",
            Self::DetachedReviewDragFailed => "detached.review.drag.failed",
            Self::DetachedRepoDockStarted => "detached.repo.dock.started",
            Self::DetachedRepoDockRequested => "detached.repo.dock.requested",
            Self::DetachedRepoDockFailed => "detached.repo.dock.failed",
            Self::DetachedRepoDockCancelled => "detached.repo.dock.cancelled",
            Self::MrLocalAssociationStarted => "mr_local.association.started",
            Self::MrLocalAssociationMatched => "mr_local.association.matched",
            Self::MrLocalAssociationAmbiguous => "mr_local.association.ambiguous",
            Self::MrLocalAssociationMissing => "mr_local.association.missing",
            Self::MrLocalAssociationUnavailable => "mr_local.association.unavailable",
            Self::MrLocalTreeCollapseStarted => "mr_local.tree_collapse.started",
            Self::MrLocalTreeExpandStarted => "mr_local.tree_expand.started",
            Self::MrLocalTreeToggled => "mr_local.tree.toggled",
            Self::MrLocalDiffStarted => "mr_local.diff.started",
            Self::MrLocalDiffLoaded => "mr_local.diff.loaded",
            Self::MrLocalDiffFailed => "mr_local.diff.failed",
            Self::MrLocalDiffSideStarted => "mr_local.diff_side.started",
            Self::MrLocalDiffSideSelected => "mr_local.diff_side.selected",
            Self::MrLocalFileSelectStarted => "mr_local.file_select.started",
            Self::MrLocalFileSelected => "mr_local.file.selected",
            Self::MrConnectionTabCloseStarted => "mr_connection.tab_close_started",
            Self::MrConnectionTabClosed => "mr_connection.tab_closed",
            Self::MrConnectionTabCloseCancelled => "mr_connection.tab_close_cancelled",
            Self::MrTabAttachmentCloseBlocked => "mr_tab.attachment_close_blocked",
            Self::MrLocalFileCloseStarted => "mr_local.file_close.started",
            Self::MrLocalFileClosed => "mr_local.file.closed",
            Self::GithubWorkAccountsStarted => "github_work_accounts.started",
            Self::GithubWorkAccountsLoaded => "github_work_accounts.loaded",
            Self::GithubWorkAccountsFailed => "github_work_accounts.failed",
            Self::GithubWorkItemsStarted => "github_work_items.started",
            Self::GithubWorkItemsLoaded => "github_work_items.loaded",
            Self::GithubWorkItemsFailed => "github_work_items.failed",
            Self::WorkRepoPageStarted => "work_repo_page.started",
            Self::WorkRepoPageLoaded => "work_repo_page.loaded",
            Self::WorkRepoPageFailed => "work_repo_page.failed",
            Self::WorkRepoLoadRequested => "work_repo_load.requested",
            Self::WorkRepoLoadSucceeded => "work_repo_load.succeeded",
            Self::WorkRepoLoadFailed => "work_repo_load.failed",
            Self::GithubWorkPreferenceRequested => "github_work_preference.requested",
            Self::WorkProviderFilterRequested => "work_provider_filter.requested",
            Self::WorkIssueOpenStarted => "work_issue_open.started",
            Self::WorkIssueOpenBrowser => "work_issue_open.browser",
            Self::WorkIssueOpenFailed => "work_issue_open.failed",
            Self::WorkIssueOpenCancelled => "work_issue_open.cancelled",
            Self::WorkIssueRevealStarted => "work_issue_reveal.started",
            Self::WorkIssueOpenedRepo => "work_issue_open.repo",
            Self::WorkIssueRevealed => "work_issue_reveal.succeeded",
            Self::WorkQueuePopoverOpened => "work_queue_popover.opened",
            Self::WorkQueuePopoverClosed => "work_queue_popover.closed",
            Self::WorkQueuePopoverSelected => "work_queue_popover.selected",
            Self::WorkIssueRevealFailed => "work_issue_reveal.failed",
            Self::WorkOverviewApiStarted => "work_overview.api_started",
            Self::WorkOverviewApiLoaded => "work_overview.api_loaded",
            Self::WorkOverviewApiFailed => "work_overview.api_failed",
            Self::RepositoryLayoutStarted => "repository.layout_started",
            Self::RepositoryLayoutSaved => "repository.layout_saved",
            Self::RepositoryLayoutSaveFailed => "repository.layout_save_failed",
            Self::RepositoryScopeStarted => "repository.scope_started",
            Self::RepositoryScopeSelected => "repository.scope_selected",
            Self::FileEdgePushStarted => "file_edge.push_started",
            Self::FileEdgeSwitchRequested => "file_edge.switch_requested",
            Self::FileEdgeCancelled => "file_edge.cancelled",
            Self::FileHeightSingleStarted => "file_height.single_started",
            Self::FileHeightContinuousStarted => "file_height.continuous_started",
            Self::FileHeightSaved => "file_height.saved",
            Self::FileHeightStorageFailed => "file_height.storage_failed",
            Self::DiffToolbarFullStarted => "diff_toolbar.full_started",
            Self::DiffToolbarDiffStarted => "diff_toolbar.diff_started",
            Self::DiffToolbarSelectionRequested => "diff_toolbar.selection_requested",
            Self::DiffToolbarPreferenceBlocked => "diff_toolbar.preference_blocked",
            Self::DiffToolbarPreferenceStorageFailed => "diff_toolbar.preference_storage_failed",
            Self::DiffToolbarPreferenceSaved => "diff_toolbar.preference_saved",
            Self::ReviewChangeNavigationBoundary => "review_change_navigation.boundary",
            Self::ReviewChangeNavigationLanded => "review_change_navigation.landed",
            Self::ReviewChangeNavigationStarted => "review_change_navigation.started",
            Self::DiffToolbarSyntaxStarted => "diff_toolbar.syntax_started",
            Self::DiffToolbarSyntaxSaved => "diff_toolbar.syntax_saved",
            Self::DiffToolbarSyntaxFailed => "diff_toolbar.syntax_failed",
            Self::DiffToolbarOptionsStarted => "diff_toolbar.options_started",
            Self::DiffToolbarOptionsOpened => "diff_toolbar.options_opened",
            Self::DiffToolbarLayoutStarted => "diff_toolbar.layout_started",
            Self::DiffToolbarLayoutSaved => "diff_toolbar.layout_saved",
            Self::DiffToolbarLayoutFailed => "diff_toolbar.layout_failed",
            Self::DiffToolbarWhitespaceStarted => "diff_toolbar.whitespace_started",
            Self::DiffToolbarWhitespaceSaved => "diff_toolbar.whitespace_saved",
            Self::DiffToolbarWhitespaceFailed => "diff_toolbar.whitespace_failed",
            Self::DiffToolbarCopyStarted => "diff_toolbar.copy_started",
            Self::DiffToolbarCopySucceeded => "diff_toolbar.copy_succeeded",
            Self::DiffToolbarCopyFailed => "diff_toolbar.copy_failed",
            Self::SourceImageZoomStarted => "source.image_zoom_started",
            Self::SourceImageZoomOpened => "source.image_zoom_opened",
            Self::SourceSvgTextStarted => "source.svg_text_started",
            Self::SourceSvgImageStarted => "source.svg_image_started",
            Self::SourceSvgViewSelected => "source.svg_view_selected",
            Self::FileFindOpenStarted => "file_find.open_started",
            Self::FileFindOpened => "file_find.opened",
            Self::FileFindOpenBlocked => "file_find.open_blocked",
            Self::CommandPaletteOpenStarted => "command_palette.open_started",
            Self::CommandPaletteFocusRestoreRequested => "command_palette.focus_restore_requested",
            Self::CommandPaletteFocusRestoreSkipped => "command_palette.focus_restore_skipped",
            Self::SourceCaretFocusStarted => "source.caret_focus_started",
            Self::SourceCaretFocusReady => "source.caret_focus_ready",
            Self::ConversationImagePreviewStarted => "conversation.image_preview_started",
            Self::ConversationImagePreviewOpened => "conversation.image_preview_opened",
            Self::ConversationDescriptionCollapseStarted => "conversation.description_collapse_started",
            Self::ConversationDescriptionExpandStarted => "conversation.description_expand_started",
            Self::ConversationDescriptionToggled => "conversation.description_toggled",
            Self::ReviewNavBranchCopyStarted => "review.nav_branch_copy_started",
            Self::ReviewNavBranchCopySucceeded => "review.nav_branch_copy_succeeded",
            Self::ReviewNavBranchCopyFailed => "review.nav_branch_copy_failed",
            Self::ConversationDescriptionCopyStarted => "conversation.description_copy_started",
            Self::ConversationDescriptionCopySucceeded => "conversation.description_copy_succeeded",
            Self::ConversationDescriptionCopyFailed => "conversation.description_copy_failed",
            Self::ConversationDiscussionsStarted => "conversation.discussions_started",
            Self::ConversationActivityStarted => "conversation.activity_started",
            Self::ConversationScopeSelected => "conversation.scope_selected",
            Self::ConversationThreadCollapseStarted => "conversation.thread_collapse_started",
            Self::ConversationThreadExpandStarted => "conversation.thread_expand_started",
            Self::ConversationThreadToggled => "conversation.thread_toggled",
            Self::ConversationThreadCopyStarted => "conversation.thread_copy_started",
            Self::ConversationThreadCopySucceeded => "conversation.thread_copy_succeeded",
            Self::ConversationThreadCopyFailed => "conversation.thread_copy_failed",
            Self::AppStarted => "app.started",
            Self::UpdateAvailable => "updater.update_available",
            Self::UpdateNotAvailable => "updater.no_update",
            Self::UpdateCheckFailed => "updater.check_failed",
            Self::UpdateInstallStarted => "updater.install_started",
            Self::UpdateInstallerReady => "updater.installer_ready",
            Self::UpdateInstallFailed => "updater.install_failed",
            Self::ReleaseNotesApiLoaded => "updater.release_notes_api_loaded",
            Self::ReleaseNotesApiRateLimited => "updater.release_notes_api_rate_limited",
            Self::ReleaseNotesApiTimeout => "updater.release_notes_api_timeout",
            Self::ReleaseNotesApiFailed => "updater.release_notes_api_failed",
            Self::ReleaseNotesFeedLoaded => "updater.release_notes_feed_loaded",
            Self::ReleaseNotesFeedFailed => "updater.release_notes_feed_failed",
            Self::WhatsNewOpened => "updater.whats_new_opened",
            Self::WhatsNewOpenFailed => "updater.whats_new_open_failed",
            Self::WhatsNewIncomplete => "updater.whats_new_incomplete",
            Self::WhatsNewAcknowledgeStarted => "updater.whats_new_acknowledge_started",
            Self::WhatsNewAcknowledged => "updater.whats_new_acknowledged",
            Self::WhatsNewStoreFailed => "updater.whats_new_store_failed",
            Self::HelpTabOpenStarted => "help.tab_open_started",
            Self::HelpTabOpened => "help.tab_opened",
            Self::HelpTabCloseStarted => "help.tab_close_started",
            Self::HelpTabClosed => "help.tab_closed",
            Self::HelpSectionSelected => "help.section_selected",
            Self::HelpSearchStarted => "help.search_started",
            Self::HelpSearchResults => "help.search_results",
            Self::HelpSearchEmpty => "help.search_empty",
            Self::HelpSearchCleared => "help.search_cleared",
            Self::WorktreeRemoveStarted => "worktree.remove_started",
            Self::WorktreeRemoveSucceeded => "worktree.remove_succeeded",
            Self::WorktreeRemoveFailed => "worktree.remove_failed",
            Self::AllWorktreesTabOpenStarted => "all_worktrees.tab_open_started",
            Self::AllWorktreesTabOpened => "all_worktrees.tab_opened",
            Self::AllWorktreesTabCloseStarted => "all_worktrees.tab_close_started",
            Self::AllWorktreesTabClosed => "all_worktrees.tab_closed",
            Self::AllWorktreesListingLoaded => "all_worktrees.listing_loaded",
            Self::AllWorktreesListingPartial => "all_worktrees.listing_partial",
            Self::AllWorktreesListingFailed => "all_worktrees.listing_failed",
            Self::AllWorktreesRefreshStarted => "all_worktrees.refresh_started",
            Self::AllWorktreesRefreshSucceeded => "all_worktrees.refresh_succeeded",
            Self::AllWorktreesRefreshPartial => "all_worktrees.refresh_partial",
            Self::AllWorktreesRefreshFailed => "all_worktrees.refresh_failed",
            Self::AllWorktreesFilterStarted => "all_worktrees.filter_started",
            Self::AllWorktreesFilterApplied => "all_worktrees.filter_applied",
            Self::AllWorktreesStatusLoaded => "all_worktrees.status_loaded",
            Self::AllWorktreesStatusPartial => "all_worktrees.status_partial",
            Self::AllWorktreesStatusFailed => "all_worktrees.status_failed",
            Self::AllWorktreesMoreShown => "all_worktrees.more_shown",
            Self::RepoWorktreesMoreShown => "repo_worktrees.more_shown",
            Self::AllWorktreesOpenStarted => "all_worktrees.open_started",
            Self::AllWorktreesOpenSucceeded => "all_worktrees.open_succeeded",
            Self::AllWorktreesOpenFailed => "all_worktrees.open_failed",
            Self::AllWorktreesRemovalPreviewStarted => "all_worktrees.removal_preview_started",
            Self::AllWorktreesRemovalPreviewClosed => "all_worktrees.removal_preview_closed",
            Self::UiError => "ui.error",
            Self::BrowserHostsApiLoaded => "browser.hosts_api_loaded",
            Self::BrowserHostsApiFailed => "browser.hosts_api_failed",
            Self::BrowserMrApiLoaded => "browser.mr_api_loaded",
            Self::BrowserMrApiFailed => "browser.mr_api_failed",
            Self::BrowserHandoffCancelled => "browser.handoff_cancelled",
            Self::BrowserInstallStarted => "browser.install_started",
            Self::BrowserInstallSucceeded => "browser.install_succeeded",
            Self::BrowserInstallFailed => "browser.install_failed",
            Self::BrowserRemoveStarted => "browser.remove_started",
            Self::BrowserRemoveSucceeded => "browser.remove_succeeded",
            Self::BrowserRemoveFailed => "browser.remove_failed",
            Self::BrowserSettingsStarted => "browser.settings_started",
            Self::BrowserSettingsSucceeded => "browser.settings_succeeded",
            Self::BrowserSettingsFailed => "browser.settings_failed",
            Self::BrowserHandoffStarted => "browser.handoff_started",
            Self::BrowserHandoffSucceeded => "browser.handoff_succeeded",
            Self::BrowserHandoffFailed => "browser.handoff_failed",
            Self::ShellFolderReceived => "shell_folder.received",
            Self::ShellFolderRejected => "shell_folder.rejected",
            Self::ShellFolderOpenStarted => "shell_folder.open_started",
            Self::ShellFolderOpenRequested => "shell_folder.open_requested",
            Self::ShellFolderOpenNotRequested => "shell_folder.open_not_requested",
            Self::ShellFolderOpenFailed => "shell_folder.open_failed",
            Self::ShellFolderApiFailed => "shell_folder.api_failed",
            Self::BrowserStatusLoaded => "browser.status_loaded",
            Self::BrowserStatusFailed => "browser.status_failed",
            Self::BrowserCopyStarted => "browser.copy_started",
            Self::BrowserCopySucceeded => "browser.copy_succeeded",
            Self::BrowserCopyFailed => "browser.copy_failed",
            Self::GitlabAttachmentApiLoaded => "gitlab_attachment.api_loaded",
            Self::GitlabAttachmentApiFailed => "gitlab_attachment.api_failed",
            Self::GitlabAttachmentApiRefused => "gitlab_attachment.api_refused",
            Self::GitlabAttachmentApiTooLarge => "gitlab_attachment.api_too_large",
            Self::GitlabAttachmentApiNotImage => "gitlab_attachment.api_not_image",
            Self::DiffRender(_) => "diff_render",
            Self::MarkdownImage(_) => "markdown_image",
            Self::MarkdownPreview(_) => "markdown_preview",
            Self::Navigation(_) => "navigation",
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum DiffRenderLayout {
    Split,
    Unified,
    Source,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum DiffRenderMode {
    Diff,
    FullFile,
    Source,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum DiffRenderOutcome {
    Ready,
    NotPainted,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum DiffRenderSize {
    Small,
    Medium,
    Large,
    VeryLarge,
}

/// One bounded local aggregate. No path, file identity, content or error.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct DiffRenderDiagnostic {
    layout: DiffRenderLayout,
    mode: DiffRenderMode,
    outcome: DiffRenderOutcome,
    size: DiffRenderSize,
    elapsed_ms: u32,
    commit_ms: u32,
}

impl DiffRenderDiagnostic {
    fn bounded(mut self) -> Self {
        self.elapsed_ms = self.elapsed_ms.min(3_600_000);
        self.commit_ms = self.commit_ms.min(self.elapsed_ms);
        self
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum MarkdownImageStage {
    Start,
    Result,
    Cancelled,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct MarkdownImageDiagnostic {
    stage: MarkdownImageStage,
    elapsed_ms: u32,
    total: u32,
    loaded: u32,
}

impl MarkdownImageDiagnostic {
    fn bounded(mut self) -> Self {
        self.elapsed_ms = self.elapsed_ms.min(3_600_000);
        self.total = self.total.min(16_384);
        self.loaded = self.loaded.min(self.total);
        self
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum MarkdownPreviewStage {
    Switch,
    Read,
    Resize,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum MarkdownPreviewMode {
    Raw,
    Preview,
    Old,
    Diff,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum MarkdownPreviewOutcome {
    Started,
    Success,
    Failed,
    TooLarge,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct MarkdownPreviewDiagnostic {
    stage: MarkdownPreviewStage,
    mode: MarkdownPreviewMode,
    outcome: MarkdownPreviewOutcome,
}

/// All strings in navigation diagnostics are fixed schema codes, and the only
/// optional payloads are bounded numeric counts/timing. This is not an API
/// request/response log; never accept raw errors, source or repository details.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum NavigationMode {
    Definition,
    Import,
    References,
    QuickOpen,
    Peek,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum NavigationStage {
    Hover,
    Start,
    Snapshot,
    Read,
    Resolve,
    Worker,
    Source,
    Result,
    ApiListing,
    ApiFile,
    ApiComparison,
    ApiSettings,
    ApiPackageSource,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum NavigationOutcome {
    Started,
    Progress,
    Success,
    Failed,
    Partial,
    Cancelled,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum NavigationReason {
    Timeout,
    FileLimit,
    ManifestLimit,
    CharLimit,
    RoundLimit,
    NoProgress,
    SnapshotUnavailable,
    SnapshotMismatch,
    Unsupported,
    WorkerFailed,
    ReadFailed,
    NoDefinition,
    NoReferences,
    WorkspacePackageUnavailable,
    ExternalSourceUnavailable,
    SourcePicker,
    Unknown,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct NavigationDiagnostic {
    mode: NavigationMode,
    stage: NavigationStage,
    outcome: NavigationOutcome,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<NavigationReason>,
    #[serde(skip_serializing_if = "Option::is_none")]
    elapsed_ms: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reads: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    manifests: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    chars: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    rounds: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    targets: Option<u32>,
}

impl NavigationDiagnostic {
    fn bounded(mut self) -> Self {
        self.elapsed_ms = self.elapsed_ms.map(|v| v.min(3_600_000));
        self.reads = self.reads.map(|v| v.min(16_384));
        self.manifests = self.manifests.map(|v| v.min(16_384));
        self.chars = self.chars.map(|v| v.min(20_000_000));
        self.rounds = self.rounds.map(|v| v.min(1024));
        self.targets = self.targets.map(|v| v.min(16_384));
        self
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Record {
    at: i64,
    event: DiagnosticEvent,
}

fn store_path(app: &AppHandle) -> Result<PathBuf, &'static str> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join(FILE))
        .map_err(|_| "Diagnostics storage is unavailable.")
}

fn read(path: &Path) -> io::Result<Vec<Record>> {
    let file = match File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "Diagnostic store too large"));
    }
    serde_json::from_slice(&bytes).map_err(io::Error::other)
}

fn write(path: &Path, records: &[Record]) -> io::Result<()> {
    let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(dir)?;
    let mut replacement = tempfile::NamedTempFile::new_in(dir)?;
    let bytes = serde_json::to_vec(records).map_err(io::Error::other)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Diagnostic store too large",
        ));
    }
    replacement.write_all(&bytes)?;
    replacement.flush()?;
    replacement.persist(path).map_err(|error| error.error)?;
    Ok(())
}

fn clean(records: &mut Vec<Record>, now: i64) {
    records.retain(|record| record.at >= now.saturating_sub(RETENTION_MS) && record.at <= now);
    records.sort_by_key(|record| record.at);
    let excess = records.len().saturating_sub(MAX_RECORDS);
    records.drain(..excess);
}

// The existing record cap alone is not enough once navigation events carry
// structured counters. Keep the most recent records and enforce the byte cap
// before persisting so a busy session cannot make its own store unreadable.
fn bound_bytes(records: &mut Vec<Record>) -> io::Result<()> {
    let mut size = serde_json::to_vec(records).map_err(io::Error::other)?.len() as u64;
    if size <= MAX_BYTES {
        return Ok(());
    }
    let mut excess = 0;
    for record in records.iter() {
        if size <= MAX_BYTES {
            break;
        }
        size = size.saturating_sub(
            serde_json::to_vec(record).map_err(io::Error::other)?.len() as u64 + 1,
        );
        excess += 1;
    }
    records.drain(..excess);
    Ok(())
}

fn access(path: &Path, now: i64, event: Option<DiagnosticEvent>) -> io::Result<Vec<Record>> {
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| io::Error::other("Diagnostic storage lock unavailable"))?;
    let mut records = read(path)?;
    let old_len = records.len();
    clean(&mut records, now);
    let mut changed = old_len != records.len();
    if let Some(event) = event {
        let event = match event {
            DiagnosticEvent::DiffRender(details) => DiagnosticEvent::DiffRender(details.bounded()),
            DiagnosticEvent::Navigation(details) => DiagnosticEvent::Navigation(details.bounded()),
            DiagnosticEvent::MarkdownImage(details) => DiagnosticEvent::MarkdownImage(details.bounded()),
            event => event,
        };
        // Distinct user navigation attempts and aggregate API outcomes should
        // remain distinguishable even when repeated within thirty seconds.
        // Keep the original coalescing behaviour for other event types.
        let duplicate = !matches!(event, DiagnosticEvent::AppStarted | DiagnosticEvent::DiffRender(_) | DiagnosticEvent::Navigation(_) | DiagnosticEvent::MarkdownImage(_) | DiagnosticEvent::MarkdownPreview(_))
            && records.iter().rev().take_while(|r| r.at >= now - 30_000).any(|r| r.event == event);
        if !duplicate {
            records.push(Record { at: now, event });
            if records.len() > MAX_RECORDS {
                records.remove(0);
            }
            changed = true;
        }
    }
    if changed {
        bound_bytes(&mut records)?;
        write(path, &records)?;
    }
    Ok(records)
}

fn format_timestamp(value: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(value)
        .map(|time| time.to_rfc3339_opts(SecondsFormat::Millis, true))
        .unwrap_or_default()
}

fn render_report(
    records: &[Record],
    version: &str,
    start_ms: i64,
    end_ms: i64,
    now: i64,
) -> Result<String, &'static str> {
    if start_ms >= end_ms || end_ms <= now.saturating_sub(RETENTION_MS) || end_ms > now {
        return Err("Invalid diagnostic report time range.");
    }
    let start_ms = start_ms.max(now.saturating_sub(RETENTION_MS));
    let mut text = String::from(REPORT_HEADER);
    let _ = writeln!(
        text,
        "App version at export: {version}\nPlatform: {} ({})\nRange (UTC): {} to {}\n",
        std::env::consts::OS,
        std::env::consts::ARCH,
        format_timestamp(start_ms),
        format_timestamp(end_ms)
    );
    const TRUNCATED: &str = "Older events omitted at the diagnostic report size limit.\n";
    let mut lines = Vec::new();
    let mut size = text.len() + TRUNCATED.len();
    let mut truncated = false;
    for r in records.iter().rev().filter(|r| (start_ms..=end_ms).contains(&r.at)) {
        let mut line = format!("{}  {}", format_timestamp(r.at), r.event.code());
        if let DiagnosticEvent::Navigation(details) = r.event {
            // Serialization is only the fixed schema above; never format raw
            // errors or an opaque request/response string into a report.
            let json = serde_json::to_string(&details.bounded())
                .map_err(|_| "Could not render navigation diagnostics.")?;
            line.push(' ');
            line.push_str(&json);
        }
        if let DiagnosticEvent::DiffRender(details) = r.event {
            let json = serde_json::to_string(&details.bounded())
                .map_err(|_| "Could not render diff diagnostics.")?;
            line.push(' ');
            line.push_str(&json);
        }
        if let DiagnosticEvent::MarkdownImage(details) = r.event {
            let json = serde_json::to_string(&details.bounded())
                .map_err(|_| "Could not render image diagnostics.")?;
            line.push(' ');
            line.push_str(&json);
        }
        if let DiagnosticEvent::MarkdownPreview(details) = r.event {
            let json = serde_json::to_string(&details)
                .map_err(|_| "Could not render Markdown preview diagnostics.")?;
            line.push(' ');
            line.push_str(&json);
        }
        line.push('\n');
        if (size + line.len()) as u64 > MAX_BYTES {
            truncated = true;
            break;
        }
        size += line.len();
        lines.push(line);
    }
    if truncated {
        text.push_str(TRUNCATED);
    } else if lines.is_empty() {
        text.push_str("No diagnostic events in this range.\n");
    }
    for line in lines.iter().rev() {
        text.push_str(line);
    }
    Ok(text)
}

pub fn start(app: &AppHandle) {
    let Ok(path) = store_path(app) else { return };
    tauri::async_runtime::spawn(async move {
        let mut event = Some(DiagnosticEvent::AppStarted);
        loop {
            let path = path.clone();
            let _ = tauri::async_runtime::spawn_blocking(move || {
                access(&path, Utc::now().timestamp_millis(), event)
            })
            .await;
            event = None;
            tokio::time::sleep(Duration::from_secs(3_600)).await;
        }
    });
}

#[tauri::command]
pub async fn record_diagnostic_event(app: AppHandle, event: DiagnosticEvent) -> Result<(), String> {
    let path = store_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        access(&path, Utc::now().timestamp_millis(), Some(event))
            .map(|_| ())
            .map_err(|_| "Could not write local diagnostics.".to_owned())
    })
    .await
    .map_err(|_| "Could not write local diagnostics.".to_owned())?
}

#[tauri::command]
pub async fn create_diagnostic_report(
    app: AppHandle,
    start_ms: i64,
    end_ms: i64,
) -> Result<String, String> {
    let path = store_path(&app)?;
    let version = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let now = Utc::now().timestamp_millis();
        let records = access(&path, now, None).map_err(|_| "Could not read local diagnostics.")?;
        render_report(&records, &version, start_ms, end_ms, now).map_err(str::to_owned)
    })
    .await
    .map_err(|_| "Could not read local diagnostics.".to_owned())?
}

#[tauri::command]
pub async fn save_diagnostic_report(app: AppHandle, report: String) -> Result<bool, String> {
    if report.len() as u64 > MAX_BYTES || !report.starts_with(REPORT_HEADER) {
        return Err("Invalid diagnostic report.".to_owned());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // The native save dialog supplies the path, not the webview.
        let Some(file) = app
            .dialog()
            .file()
            .set_file_name("GitEverything-diagnostics.txt")
            .add_filter("Plain text", &["txt"])
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|_| "Invalid report path.")?;
        fs::write(path, report).map_err(|_| "Could not save diagnostic report.")?;
        Ok(true)
    })
    .await
    .map_err(|_| "Could not save diagnostic report.".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000_000;
    fn event(at: i64) -> Record {
        Record { at, event: DiagnosticEvent::UpdateCheckFailed }
    }

    #[test]
    fn prunes_disk_and_reopens_without_expired_events() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        write(&path, &[event(NOW - RETENTION_MS - 1), event(NOW - RETENTION_MS), event(NOW - 1)]).unwrap();
        assert_eq!(access(&path, NOW, None).unwrap().len(), 2);
        assert_eq!(read(&path).unwrap()[0].at, NOW - RETENTION_MS);
    }

    #[test]
    fn bounds_storage_and_suppresses_repeated_events() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        let records: Vec<_> = (0..MAX_RECORDS as i64 + 2).map(|i| event(NOW - i)).collect();
        write(&path, &records).unwrap();
        assert_eq!(access(&path, NOW, Some(DiagnosticEvent::UpdateCheckFailed)).unwrap().len(), MAX_RECORDS);
        let records = read(&path).unwrap();
        assert_eq!(records[0].at, NOW - MAX_RECORDS as i64 + 1);
        assert_eq!(records.last().unwrap().at, NOW);
    }

    #[test]
    fn report_filters_exact_bounds_and_rejects_invalid_ranges() {
        let report = render_report(&[event(NOW - 4), event(NOW - 3), event(NOW - 2), event(NOW - 1)], "0.15.67", NOW - 3, NOW - 2, NOW).unwrap();
        assert_eq!(report.matches("updater.check_failed").count(), 2);
        assert!(!report.lines().any(|line| line.starts_with(&format_timestamp(NOW - 4))));
        assert!(render_report(&[], "0.15.67", NOW, NOW - 1, NOW).is_err());
        assert!(render_report(&[], "0.15.67", NOW - RETENTION_MS - 2, NOW - RETENTION_MS - 1, NOW).is_err());
    }

    #[test]
    fn activity_panel_report_contains_only_allowlisted_codes() {
        let codes = [
            ("activity_panel_open_started", "activity.panel_open_started"),
            ("activity_panel_opened", "activity.panel_opened"),
            ("activity_panel_close_started", "activity.panel_close_started"),
            ("activity_panel_closed", "activity.panel_closed"),
        ];
        for (code, expected) in codes {
            let event: DiagnosticEvent = serde_json::from_value(serde_json::json!(code)).unwrap();
            assert_eq!(event.code(), expected);
        }
        assert!(serde_json::from_str::<DiagnosticEvent>(r#"{"activity_panel_opened":{"path":"secret"}}"#).is_err());
    }

    #[test]
    fn extension_manager_diagnostics_are_fixed_codes_only() {
        for (wire, code) in [
            ("extension_manager_started", "extension_manager.started"),
            ("pi_observation_succeeded", "pi_observation.succeeded"),
            ("pi_observation_cancelled", "pi_observation.cancelled"),
            ("pi_observation_failed", "pi_observation.failed"),
            ("pi_observation_revoked", "pi_observation.revoked"),
            ("open_code_observation_succeeded", "open_code_observation.succeeded"),
            ("open_code_observation_cancelled", "open_code_observation.cancelled"),
            ("open_code_observation_failed", "open_code_observation.failed"),
            ("open_code_observation_revoked", "open_code_observation.revoked"),
            ("extension_manager_succeeded", "extension_manager.succeeded"),
            ("extension_manager_failed", "extension_manager.failed"),
            ("extension_manager_cancelled", "extension_manager.cancelled"),
        ] {
            let encoded = serde_json::to_string(wire).unwrap();
            assert_eq!(
                serde_json::from_str::<DiagnosticEvent>(&encoded)
                    .unwrap()
                    .code(),
                code
            );
        }
        assert!(serde_json::from_str::<DiagnosticEvent>(
            r#"{"extension_manager_failed":{"path":"private","manifest":"private"}}"#
        ).is_err());
    }

    #[test]
    fn review_workbench_diagnostic_codes_do_not_admit_private_content() {
        assert_eq!(serde_json::from_str::<DiagnosticEvent>(r#""review_workbench_run_started""#).unwrap().code(), "review_workbench.run_started");
        assert!(serde_json::from_str::<DiagnosticEvent>(r#"{"review_workbench_run_started":{"prompt":"private"}}"#).is_err());
        assert!(serde_json::from_str::<DiagnosticEvent>(r#"{"review_finding_draft_added":{"path":"private"}}"#).is_err());
    }

    #[test]
    fn agent_activity_report_contains_only_allowlisted_codes() {
        let codes = ["agent_activity_read_files", "agent_activity_read_session_only", "agent_activity_read_observed", "agent_activity_read_failed", "agent_session_open_started", "agent_session_open_succeeded", "agent_tray_activity_shown", "agent_tray_activity_cleared"];
        let records: Vec<_> = codes.iter().map(|code| Record { at: NOW, event: serde_json::from_value(serde_json::json!(code)).unwrap() }).collect();
        let report = render_report(&records, "0.15.104", NOW - 1, NOW, NOW).unwrap();
        assert!(report.contains("agent_activity.read_session_only"));
        assert!(report.contains("agent_activity.tray_shown"));
        assert!(report.contains("agent_activity.session_open_succeeded"));
        assert!(serde_json::from_str::<DiagnosticEvent>(r#"{"agent_activity_read_files":{"path":"secret"}}"#).is_err());
    }

    #[test]
    fn browser_handoff_report_has_only_allowlisted_codes() {
        let event = serde_json::from_str::<DiagnosticEvent>(r#""browser_handoff_failed""#).unwrap();
        let report = render_report(&[Record { at: NOW, event }], "0.15.103", NOW - 1, NOW, NOW).unwrap();
        assert!(report.contains("browser.handoff_failed"));
        assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({"browser_handoff_failed":{"url":"private"}})).is_err());
    }

    #[test]
    fn shell_folder_report_has_only_allowlisted_codes() {
        let codes = [
            ("shell_folder_received", "shell_folder.received"),
            ("shell_folder_rejected", "shell_folder.rejected"),
            ("shell_folder_open_started", "shell_folder.open_started"),
            ("shell_folder_open_requested", "shell_folder.open_requested"),
            ("shell_folder_open_not_requested", "shell_folder.open_not_requested"),
            ("shell_folder_open_failed", "shell_folder.open_failed"),
            ("shell_folder_api_failed", "shell_folder.api_failed"),
        ];
        let records: Vec<_> = codes.iter().map(|(code, _)| Record {
            at: NOW,
            event: serde_json::from_value(serde_json::json!(code)).unwrap(),
        }).collect();
        let report = render_report(&records, "0.15.107", NOW - 1, NOW, NOW).unwrap();
        for (code, rendered) in codes {
            assert!(report.contains(rendered));
            assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({(code): {"path": "private"}})).is_err());
        }
    }

    #[test]
    fn all_worktrees_report_contains_only_allowlisted_codes() {
        let codes = [
            "all_worktrees_tab_open_started",
            "all_worktrees_tab_opened",
            "all_worktrees_listing_loaded",
            "all_worktrees_listing_partial",
            "all_worktrees_refresh_failed",
            "all_worktrees_status_partial",
            "all_worktrees_more_shown",
            "repo_worktrees_more_shown",
            "all_worktrees_filter_applied",
            "all_worktrees_removal_preview_started",
            "worktree_remove_succeeded",
            "worktree_remove_failed",
        ];
        let records: Vec<_> = codes.iter().map(|code| Record {
            at: NOW,
            event: serde_json::from_value(serde_json::json!(code)).unwrap(),
        }).collect();
        let report = render_report(&records, "0.15.104", NOW - 1, NOW, NOW).unwrap();
        assert!(report.contains("all_worktrees.listing_partial"));
        assert!(report.contains("all_worktrees.refresh_failed"));
        assert!(report.contains("worktree.remove_succeeded"));
        assert!(report.contains("all_worktrees.more_shown"));
        assert!(report.contains("repo_worktrees.more_shown"));
        assert!(serde_json::from_value::<DiagnosticEvent>(
            serde_json::json!({"all_worktrees_filter_applied": {"query": "private"}})
        ).is_err());
    }

    #[test]
    fn diff_render_diagnostics_allow_only_bounded_aggregate_fields() {
        let event: DiagnosticEvent = serde_json::from_value(serde_json::json!({
            "diff_render": {
                "layout": "split", "mode": "full_file", "outcome": "ready",
                "size": "large", "elapsed_ms": 4_000_000, "commit_ms": 5_000_000
            }
        })).unwrap();
        let records = [Record { at: NOW, event }];
        let report = render_report(&records, "0.15.107", NOW - 1, NOW, NOW).unwrap();
        assert!(report.contains("diff_render"));
        assert!(report.contains("\"elapsed_ms\":3600000"));
        assert!(report.contains("\"commit_ms\":3600000"));
        assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({
            "diff_render": {
                "layout": "split", "mode": "full_file", "outcome": "ready",
                "size": "large", "elapsed_ms": 1, "commit_ms": 1, "path": "private"
            }
        })).is_err());
    }

    #[test]
    fn file_edge_report_has_only_allowlisted_codes() {
        let codes = [
            ("file_edge_push_started", "file_edge.push_started"),
            ("file_edge_switch_requested", "file_edge.switch_requested"),
            ("file_edge_cancelled", "file_edge.cancelled"),
        ];
        let records: Vec<_> = codes.iter().map(|(code, _)| Record {
            at: NOW,
            event: serde_json::from_value(serde_json::json!(code)).unwrap(),
        }).collect();
        let report = render_report(&records, "0.15.107", NOW - 1, NOW, NOW).unwrap();
        for (code, rendered) in codes {
            assert!(report.contains(rendered));
            assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({(code): {"path": "private"}})).is_err());
        }
    }

    #[test]
    fn whats_new_events_are_allowlisted_without_user_content() {
        for code in ["opened", "open_failed", "incomplete", "acknowledge_started", "acknowledged", "store_failed"] {
            let key = format!("whats_new_{code}");
            let event: DiagnosticEvent = serde_json::from_value(serde_json::json!(key)).unwrap();
            assert_eq!(event.code(), format!("updater.whats_new_{code}"));
            assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({(key): {"body": "private"}})).is_err());
        }
    }

    #[test]
    fn review_nav_branch_copy_events_do_not_accept_branch_values() {
        for suffix in ["started", "succeeded", "failed"] {
            let key = format!("review_nav_branch_copy_{suffix}");
            let event: DiagnosticEvent = serde_json::from_value(serde_json::json!(key)).unwrap();
            assert_eq!(event.code(), format!("review.nav_branch_copy_{suffix}"));
            assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({(key): {"branch": "private"}})).is_err());
        }
    }

    #[test]
    fn diagnostic_schema_refuses_unstructured_text() {
        assert!(serde_json::from_str::<DiagnosticEvent>(r#""token=value""#).is_err());
        assert!(serde_json::from_str::<Record>(
            r#"{"at":1,"event":"ui_error","payload":"personal data"}"#
        ).is_err());
    }

    #[test]
    fn compact_toolbar_report_has_only_allowlisted_events() {
        let codes = [
            ("source_image_zoom_started", "source.image_zoom_started"),
            ("source_image_zoom_opened", "source.image_zoom_opened"),
            ("source_svg_text_started", "source.svg_text_started"),
            ("source_svg_image_started", "source.svg_image_started"),
            ("source_svg_view_selected", "source.svg_view_selected"),
            ("file_find_open_started", "file_find.open_started"),
            ("file_find_opened", "file_find.opened"),
            ("file_find_open_blocked", "file_find.open_blocked"),
            ("command_palette_open_started", "command_palette.open_started"),
            ("command_palette_focus_restore_requested", "command_palette.focus_restore_requested"),
            ("command_palette_focus_restore_skipped", "command_palette.focus_restore_skipped"),
            ("source_caret_focus_started", "source.caret_focus_started"),
            ("source_caret_focus_ready", "source.caret_focus_ready"),
            ("diff_toolbar_copy_started", "diff_toolbar.copy_started"),
            ("diff_toolbar_copy_succeeded", "diff_toolbar.copy_succeeded"),
            ("diff_toolbar_copy_failed", "diff_toolbar.copy_failed"),
            ("diff_toolbar_full_started", "diff_toolbar.full_started"),
            ("diff_toolbar_diff_started", "diff_toolbar.diff_started"),
            ("diff_toolbar_selection_requested", "diff_toolbar.selection_requested"),
            ("diff_toolbar_preference_blocked", "diff_toolbar.preference_blocked"),
            ("diff_toolbar_preference_storage_failed", "diff_toolbar.preference_storage_failed"),
            ("diff_toolbar_preference_saved", "diff_toolbar.preference_saved"),
            ("review_change_navigation_boundary", "review_change_navigation.boundary"),
            ("review_change_navigation_landed", "review_change_navigation.landed"),
            ("review_change_navigation_started", "review_change_navigation.started"),
            ("diff_toolbar_syntax_started", "diff_toolbar.syntax_started"),
            ("diff_toolbar_syntax_saved", "diff_toolbar.syntax_saved"),
            ("diff_toolbar_syntax_failed", "diff_toolbar.syntax_failed"),
            ("diff_toolbar_options_started", "diff_toolbar.options_started"),
            ("diff_toolbar_options_opened", "diff_toolbar.options_opened"),
            ("diff_toolbar_layout_started", "diff_toolbar.layout_started"),
            ("diff_toolbar_layout_saved", "diff_toolbar.layout_saved"),
            ("diff_toolbar_layout_failed", "diff_toolbar.layout_failed"),
            ("diff_toolbar_whitespace_started", "diff_toolbar.whitespace_started"),
            ("diff_toolbar_whitespace_saved", "diff_toolbar.whitespace_saved"),
            ("diff_toolbar_whitespace_failed", "diff_toolbar.whitespace_failed"),
        ];
        let records: Vec<_> = codes.iter().map(|(event, _)| Record {
            at: NOW - 1,
            event: serde_json::from_value(serde_json::json!(event)).unwrap(),
        }).collect();
        let report = render_report(&records, "0.15.104", NOW - 2, NOW, NOW).unwrap();
        for (_, code) in codes {
            assert!(report.contains(code));
        }
        assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({"diff_toolbar_syntax_started":{"language":"private"}})).is_err());
    }

    #[test]
    fn conversation_diagnostics_report_only_allowlisted_events() {
        let codes = [
            ("conversation_image_preview_started", "conversation.image_preview_started"),
            ("conversation_image_preview_opened", "conversation.image_preview_opened"),
            ("conversation_description_collapse_started", "conversation.description_collapse_started"),
            ("conversation_description_expand_started", "conversation.description_expand_started"),
            ("conversation_description_toggled", "conversation.description_toggled"),
            ("conversation_description_copy_started", "conversation.description_copy_started"),
            ("conversation_description_copy_succeeded", "conversation.description_copy_succeeded"),
            ("conversation_description_copy_failed", "conversation.description_copy_failed"),
            ("conversation_discussions_started", "conversation.discussions_started"),
            ("conversation_activity_started", "conversation.activity_started"),
            ("conversation_scope_selected", "conversation.scope_selected"),
            ("conversation_thread_collapse_started", "conversation.thread_collapse_started"),
            ("conversation_thread_expand_started", "conversation.thread_expand_started"),
            ("conversation_thread_toggled", "conversation.thread_toggled"),
            ("conversation_thread_copy_started", "conversation.thread_copy_started"),
            ("conversation_thread_copy_succeeded", "conversation.thread_copy_succeeded"),
            ("conversation_thread_copy_failed", "conversation.thread_copy_failed"),
        ];
        let records: Vec<_> = codes.iter().map(|(event, _)| Record {
            at: NOW - 1,
            event: serde_json::from_value(serde_json::json!(event)).unwrap(),
        }).collect();
        let report = render_report(&records, "0.15.67", NOW - 2, NOW, NOW).unwrap();
        for (_, code) in codes {
            assert!(report.contains(code));
        }
        assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({"conversation_description_toggled":{"body":"private"}})).is_err());
    }

    #[test]
    fn file_controls_report_only_allowlisted_modes_and_outcomes() {
        let codes = [
            ("file_scope_changes_started", "file_scope.changes_started"),
            ("file_scope_all_started", "file_scope.all_started"),
            ("rail_popover_open_started", "rail.popover_open_started"),
            ("rail_popover_tree_opened", "rail.popover_tree_opened"),
            ("rail_popover_commit_opened", "rail.popover_commit_opened"),
            ("rail_popover_opened_files_opened", "rail.popover_opened_files_opened"),
            ("rail_popover_close_started", "rail.popover_close_started"),
            ("rail_popover_closed", "rail.popover_closed"),
            ("opened_file_select_started", "opened.file_select_started"),
            ("opened_file_selected", "opened.file_selected"),
            ("opened_file_close_started", "opened.file_close_started"),
            ("opened_file_closed", "opened.file_closed"),
            ("opened_files_group_toggle_started", "opened.files_group_toggle_started"),
            ("opened_files_group_toggled", "opened.files_group_toggled"),
            ("file_scope_selected", "file_scope.selected"),
            ("file_scope_blocked", "file_scope.blocked"),
            ("file_tree_expand_started", "file_tree.expand_started"),
            ("file_tree_collapse_started", "file_tree.collapse_started"),
            ("file_tree_reveal_started", "file_tree.reveal_started"),
            ("file_tree_reveal_missing", "file_tree.reveal_missing"),
            ("file_tree_updated", "file_tree.updated"),
            ("file_tree_filter_started", "file_tree.filter_started"),
            ("file_tree_filter_applied", "file_tree.filter_applied"),
            ("file_tree_filter_cleared", "file_tree.filter_cleared"),
            ("repo_sidebar_collapse_started", "repo_sidebar.collapse_started"),
            ("repo_sidebar_expand_started", "repo_sidebar.expand_started"),
            ("repo_sidebar_saved", "repo_sidebar.saved"),
            ("repo_sidebar_save_failed", "repo_sidebar.save_failed"),
            ("work_layout_horizontal_started", "work_layout.horizontal_started"),
            ("work_layout_vertical_started", "work_layout.vertical_started"),
            ("work_layout_compact_started", "work_layout.compact_started"),
            ("work_layout_saved", "work_layout.saved"),
            ("work_layout_save_failed", "work_layout.save_failed"),
            ("workspace_search_started", "workspace.search_started"),
            ("global_search_read_started", "global_search.read_started"),
            ("global_search_read_completed", "global_search.read_completed"),
            ("global_search_read_partial", "global_search.read_partial"),
            ("global_search_navigation_started", "global_search.navigation_started"),
            ("global_search_navigation_requested", "global_search.navigation_requested"),
            ("global_search_navigation_blocked", "global_search.navigation_blocked"),
            ("workspace_help_started", "workspace.help_started"),
            ("workspace_settings_started", "workspace.settings_started"),
            ("workspace_navigation_requested", "workspace.navigation_requested"),
            ("workspace_navigation_blocked", "workspace.navigation_blocked"),
            ("workspace_theme_started", "workspace.theme_started"),
            ("workspace_theme_saved", "workspace.theme_saved"),
            ("workspace_theme_save_failed", "workspace.theme_save_failed"),
            ("history_overview_read_started", "history.overview_read_started"),
            ("history_overview_read_failed", "history.overview_read_failed"),
            ("history_overview_read_succeeded", "history.overview_read_succeeded"),
            ("history_changes_open_started", "history.changes_open_started"),
            ("history_changes_open_requested", "history.changes_open_requested"),
            ("history_hash_copy_started", "history.hash_copy_started"),
            ("history_hash_copy_succeeded", "history.hash_copy_succeeded"),
            ("history_hash_copy_failed", "history.hash_copy_failed"),
            ("history_overview_return_started", "history.overview_return_started"),
            ("history_overview_return_requested", "history.overview_return_requested"),
            ("work_overview_scope_started", "work_overview.scope_started"),
            ("work_overview_scope_requested", "work_overview.scope_requested"),
            ("work_overview_worktrees_started", "work_overview.worktrees_started"),
            ("work_overview_worktrees_partial", "work_overview.worktrees_partial"),
            ("work_overview_worktrees_loaded", "work_overview.worktrees_loaded"),
            ("detached_review_dock_started", "detached.review.dock.started"),
            ("detached_review_dock_requested", "detached.review.dock.requested"),
            ("detached_review_dock_failed", "detached.review.dock.failed"),
            ("detached_review_dock_cancelled", "detached.review.dock.cancelled"),
            ("detached_review_drag_started", "detached.review.drag.started"),
            ("detached_review_drag_ended", "detached.review.drag.ended"),
            ("detached_review_drag_failed", "detached.review.drag.failed"),
            ("detached_repo_dock_started", "detached.repo.dock.started"),
            ("detached_repo_dock_requested", "detached.repo.dock.requested"),
            ("detached_repo_dock_failed", "detached.repo.dock.failed"),
            ("detached_repo_dock_cancelled", "detached.repo.dock.cancelled"),
            ("mr_local_association_started", "mr_local.association.started"),
            ("mr_local_association_matched", "mr_local.association.matched"),
            ("mr_local_association_ambiguous", "mr_local.association.ambiguous"),
            ("mr_local_association_missing", "mr_local.association.missing"),
            ("mr_local_association_unavailable", "mr_local.association.unavailable"),
            ("mr_local_tree_collapse_started", "mr_local.tree_collapse.started"),
            ("mr_local_tree_expand_started", "mr_local.tree_expand.started"),
            ("mr_local_tree_toggled", "mr_local.tree.toggled"),
            ("mr_local_diff_started", "mr_local.diff.started"),
            ("mr_local_diff_loaded", "mr_local.diff.loaded"),
            ("mr_local_diff_failed", "mr_local.diff.failed"),
            ("mr_local_diff_side_started", "mr_local.diff_side.started"),
            ("mr_local_diff_side_selected", "mr_local.diff_side.selected"),
            ("mr_local_file_select_started", "mr_local.file_select.started"),
            ("mr_local_file_selected", "mr_local.file.selected"),
            ("mr_connection_tab_close_started", "mr_connection.tab_close_started"),
            ("mr_connection_tab_closed", "mr_connection.tab_closed"),
            ("mr_connection_tab_close_cancelled", "mr_connection.tab_close_cancelled"),
            ("mr_tab_attachment_close_blocked", "mr_tab.attachment_close_blocked"),
            ("mr_local_file_close_started", "mr_local.file_close.started"),
            ("mr_local_file_closed", "mr_local.file.closed"),
            ("github_work_accounts_started", "github_work_accounts.started"),
            ("github_work_accounts_loaded", "github_work_accounts.loaded"),
            ("github_work_accounts_failed", "github_work_accounts.failed"),
            ("github_work_items_started", "github_work_items.started"),
            ("github_work_items_loaded", "github_work_items.loaded"),
            ("github_work_items_failed", "github_work_items.failed"),
            ("work_repo_page_started", "work_repo_page.started"),
            ("work_repo_page_loaded", "work_repo_page.loaded"),
            ("work_repo_page_failed", "work_repo_page.failed"),
            ("work_repo_load_requested", "work_repo_load.requested"),
            ("work_repo_load_succeeded", "work_repo_load.succeeded"),
            ("work_repo_load_failed", "work_repo_load.failed"),
            ("github_work_preference_requested", "github_work_preference.requested"),
            ("work_provider_filter_requested", "work_provider_filter.requested"),
            ("work_issue_open_started", "work_issue_open.started"),
            ("work_issue_open_browser", "work_issue_open.browser"),
            ("work_issue_open_failed", "work_issue_open.failed"),
            ("work_issue_open_cancelled", "work_issue_open.cancelled"),
            ("work_issue_reveal_started", "work_issue_reveal.started"),
            ("work_issue_opened_repo", "work_issue_open.repo"),
            ("work_issue_revealed", "work_issue_reveal.succeeded"),
            ("work_queue_popover_opened", "work_queue_popover.opened"),
            ("work_queue_popover_closed", "work_queue_popover.closed"),
            ("work_queue_popover_selected", "work_queue_popover.selected"),
            ("work_issue_reveal_failed", "work_issue_reveal.failed"),
            ("work_overview_api_started", "work_overview.api_started"),
            ("work_overview_api_loaded", "work_overview.api_loaded"),
            ("work_overview_api_failed", "work_overview.api_failed"),
            ("repository_layout_started", "repository.layout_started"),
            ("repository_layout_saved", "repository.layout_saved"),
            ("repository_layout_save_failed", "repository.layout_save_failed"),
            ("repository_scope_started", "repository.scope_started"),
            ("repository_scope_selected", "repository.scope_selected"),
            ("file_height_single_started", "file_height.single_started"),
            ("file_height_continuous_started", "file_height.continuous_started"),
            ("file_height_saved", "file_height.saved"),
            ("file_height_storage_failed", "file_height.storage_failed"),
        ];
        let records: Vec<_> = codes.iter().map(|(event, _)| Record {
            at: NOW - 1,
            event: serde_json::from_value(serde_json::json!(event)).unwrap(),
        }).collect();
        let report = render_report(&records, "0.15.67", NOW - 2, NOW, NOW).unwrap();
        for (_, code) in codes {
            assert!(report.contains(code));
        }
        assert!(serde_json::from_value::<DiagnosticEvent>(
            serde_json::json!({"work_layout_compact_started":{"path":"private"}})
        ).is_err());
    }

    #[test]
    fn markdown_image_report_uses_only_bounded_fields() {
        let value = serde_json::json!({"markdown_image":{"stage":"result","elapsed_ms":4000000,"total":20000,"loaded":20001}});
        let event: DiagnosticEvent = serde_json::from_value(value).unwrap();
        let DiagnosticEvent::MarkdownImage(details) = event else { panic!("wrong event"); };
        assert_eq!(details.bounded().total, 16384);
        assert_eq!(details.bounded().loaded, 16384);
        assert_eq!(details.bounded().elapsed_ms, 3600000);
        assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({"markdown_image":{"stage":"result","elapsed_ms":1,"total":1,"loaded":0,"url":"private"}})).is_err());
    }

    #[test]
    fn markdown_preview_schema_rejects_user_content() {
        let event: DiagnosticEvent = serde_json::from_value(serde_json::json!({
            "markdown_preview": {"stage":"read","mode":"diff","outcome":"failed"}
        })).unwrap();
        let report = render_report(&[Record { at: NOW, event }], "0.15", NOW - 20, NOW, NOW).unwrap();
        assert!(report.contains(r#"markdown_preview {"stage":"read","mode":"diff","outcome":"failed"}"#));
        assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({"markdown_preview":{"stage":"read","mode":"diff","outcome":"failed","path":"private"}})).is_err());
    }

    fn navigation_event() -> DiagnosticEvent {
        serde_json::from_value(serde_json::json!({
            "navigation": {
                "mode": "definition",
                "stage": "result",
                "outcome": "failed",
                "reason": "file_limit",
                "elapsed_ms": 999999999_u32,
                "reads": 49,
                "manifests": 12,
                "chars": 1_250_400,
                "rounds": 10,
                "targets": 0
            }
        }))
        .unwrap()
    }

    #[test]
    fn navigation_logs_preserve_attempts_and_export_typed_failure_details() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        // Legacy unit-string records still deserialize after the schema update.
        fs::write(
            &path,
            format!(r#"[{{"at":{},"event":"ui_error"}}]"#, NOW - 10),
        )
        .unwrap();
        assert_eq!(access(&path, NOW - 1, Some(navigation_event())).unwrap().len(), 2);
        let records = access(&path, NOW, Some(navigation_event())).unwrap();
        assert_eq!(records.len(), 3);
        let report = render_report(&records, "0.15", NOW - 20, NOW, NOW).unwrap();
        assert_eq!(report.matches("navigation {").count(), 2);
        assert!(report.contains("ui.error"));
        assert!(report.contains(r#""mode":"definition""#));
        assert!(report.contains(r#""reason":"file_limit""#));
        assert!(report.contains(r#""elapsed_ms":3600000"#));
        assert!(report.contains(r#""reads":49"#));
        assert!(!report.contains("999999999"));
    }

    #[test]
    fn hover_navigation_stage_keeps_only_typed_affordance_outcome() {
        let event: DiagnosticEvent = serde_json::from_value(serde_json::json!({
            "navigation": {"mode":"definition","stage":"hover","outcome":"success"}
        })).unwrap();
        assert_eq!(event.code(), "navigation");
    }

    #[test]
    fn import_navigation_uses_same_bounded_schema() {
        let event = serde_json::from_value::<DiagnosticEvent>(serde_json::json!({
            "navigation": {"mode":"import","stage":"result","outcome":"failed","reason":"no_definition","reads":21,"targets":0}
        })).unwrap();
        assert_eq!(event.code(), "navigation");
        assert!(serde_json::from_value::<DiagnosticEvent>(serde_json::json!({"navigation":{"mode":"import","stage":"result","outcome":"failed","specifier":"private"}})).is_err());
    }

    #[test]
    fn navigation_schema_rejects_paths_raw_errors_and_unknown_codes() {
        for value in [
            serde_json::json!({"navigation":{"mode":"definition","stage":"result","outcome":"failed","path":"/secret"}}),
            serde_json::json!({"navigation":{"mode":"definition","stage":"result","outcome":"failed","reason":"error details /secret"}}),
            serde_json::json!({"navigation":{"mode":"company/project","stage":"result","outcome":"failed"}}),
            serde_json::json!({"navigation":{"mode":"definition","stage":"result","outcome":"failed","reads":"/secret"}}),
        ] {
            assert!(serde_json::from_value::<DiagnosticEvent>(value).is_err());
        }
    }

    #[test]
    fn structured_navigation_storage_respects_byte_cap_and_retains_newest() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        let mut records: Vec<_> = (0..MAX_RECORDS as i64)
            .map(|i| Record { at: NOW - MAX_RECORDS as i64 + i, event: navigation_event() })
            .collect();
        let before = records.len();
        bound_bytes(&mut records).unwrap();
        assert!(records.len() < before);
        assert_eq!(records.last().unwrap().at, NOW - 1);
        write(&path, &records).unwrap();
        assert!(fs::metadata(&path).unwrap().len() <= MAX_BYTES);
        let stored = access(&path, NOW, Some(navigation_event())).unwrap();
        assert_eq!(stored.last().unwrap().at, NOW);
        assert!(fs::metadata(&path).unwrap().len() <= MAX_BYTES);
        assert_eq!(read(&path).unwrap().len(), stored.len());
        let report = render_report(&stored, "0.15", NOW - MAX_RECORDS as i64, NOW, NOW).unwrap();
        assert!(report.len() as u64 <= MAX_BYTES);
        assert!(report.contains(&format_timestamp(NOW)));
    }

}
