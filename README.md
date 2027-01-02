<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="GitEverything icon" width="80" height="80">
</p>

# GitEverything

An open-source AI workbench for GitLab reviews and Git worktrees, with live
activity from Codex and Claude Code.

[Download the latest release](https://github.com/flowforever/GitEverything/releases/latest)
· [English user manual](https://flowforever.github.io/GitEverything/en/)
· [简体中文用户手册](https://flowforever.github.io/GitEverything/)
· [Extension developer portal / 插件开发者文档](https://flowforever.github.io/GitEverything/developers/) (Refactor Preview)
· [Extension development source guide](docs/extension-development.md)
· [Privacy policy](PRIVACY.md)

## What you can do

- **Review GitLab MRs across projects.** Open a review from My Works, a
  notification, or an MR link. Activity & notifications stay at the top-right next to keyboard shortcuts in every workspace layout. On macOS and Windows, install the local Chrome or Edge
  integration to open newly visited MRs from configured GitLab sites once per
  browser-tab arrival, without a browser store. Returning to or refreshing the
  same MR does not bring the app forward again. Close an unconnected Review
  tab from its checkout prompt using the normal close-tab shortcut.
  My Works combines personal GitHub PRs with GitLab MRs by default (Settings → General to opt out), with a provider filter and per-repository Load more batches of 200. Mentioned Me uses the same grouped MR table and stable columns as other MR queues. My Works Issues opens the matched Repo tab and reveals the selected issue, with browser fallback when no verified checkout exists. See pipeline and approval status in My Works. Scroll through Changes with sticky file headers,
  search across the MR, preview changed images, and share direct links to inline discussions.
  The Review tab offers Quick Run for installed CLI skills and locally saved
  prompts, with private results and recorded revision/coverage context. Verified
  GitLab MR findings link to exact Changes anchors and can be added as local
  review drafts; one-click rechecks of a selected finding preserve the original private review. Nothing is posted automatically.
  The dedicated Watched queue shares the MR list; Add Watch previews a verified GitLab link and only saves on explicit confirmation. Clipboard suggestions exclude the current author, assignee and reviewer.
  A single theme-aware glass highlight follows workspace, MR and Repo tabs; menus and dialogs use restrained motion with reduced-motion support. [Actual light/dark motion examples](design.md#motion-acceptance-evidence-production-component-chromium-fixtures).
  Loading views keep the same neutral workspace and section geometry without inventing merge status or controls. Open Review tabs refresh in place; load a changed GitLab comparison when you're ready. When one local Worktree matches the MR source repository and branch, review its staged and unstaged files in a separate Local Changes tree.
  Find TS/JS references in the selected diff and open dependencies in a read-only Repo tab pinned to the source commit.
  Fold the entire file sidebar into one hoverable header icon without losing its filter or scroll position.
  Revisit unchanged files opened from All files or definition navigation in the
  collapsible Opened Files list.
  Open Jira tickets in your browser from review text, or hover for a resizable preview. Configure Cloud or self-hosted Data Center once, without repo setup.
- **Watch an AI coding session from the worktree.** See files Codex or Claude
  Code is editing. Follow latest opens each Git-confirmed file in turn and
  briefly highlights changed lines, so you can watch a multi-file edit without
  clicking through the list. Open the associated Codex session from the activity
  strip. On macOS and Windows, the tray offers an anchored activity popover with pinned active Worktrees, independently filtered recent Worktree history and new GitLab MRs, plus edit-wave notifications governed by your existing notification settings.
- **Keep your workbench organized.** Pin frequently used clones, find recent
  agent edits in Repositories, and bulk-add main worktrees with Auto Scan. Repositories defaults to a responsive local-parent Folder Grid; switch to List at any time, with remembered layout and collapsible groups, a top Pinned group, search, and the same repository/worktree actions.
  Manage linked worktrees across all registered repositories in a dedicated tab,
  with repository, branch, path and status filters.
  Open a checkout directly from Finder Services or the Windows Explorer folder menu.
  Choose Horizontal, Vertical, or Compact tabs in Settings → Appearance or cycle them using the fixed top-left layout button. Horizontal tabs fit their content; long active MR titles can expand up to a bounded width and truncate at the end. Vertical navigation has grouped tabs; Global search is the titlebar-right magnifier in all three layouts. Open Settings or Help through the command palette or their shortcuts; each reuses one tab without duplicate sidebar buttons. Hover My Works in either Vertical layout to open its Work Queues popover, or click to enter the page. MR and Repo detail, My Works and Repositories share a one-row workspace toolbar aligned with the content; duplicate window titles are removed, including in detached MR and repository windows. Use the Move to Main Window icon near the right edge to return the tab; in Review the collapsed AI Chat button sits last. Keyboard shortcuts remain available from their configured binding or command palette without a separate titlebar icon.
  All Light themes share neutral work surfaces, with a subtle floating navigation tint and theme-colored active tabs only.
  Floating vertical navigation, native interface typography, and compact review
  toolbars keep the workbench focused on your code. Customize the top-row
  Tools menu, and use Full file to see context around
  supported text diffs. The Diff / Full file preference follows compatible files across views and restarts; continuous scrolling loads only nearby file bodies, and MR Full file comparisons prioritize the active file before preparing nearby ones. Repo Changes and MR Changes share continuous and single-file scrolling, with elastic paging that stops a fling at the current file's edge; a new deliberate push and release switches files.
  Markdown remembers its independent Raw / New / Old / Diff mode, defaulting to side-by-side rendered Diff when both versions are available.
  All Files highlights changed folders with recursively aggregated changed-file counts.
  Right-click unchanged files in All Files, or browse the exact snapshot from Commit Changes.
  Scroll History, Commit details, the changed-file list and diff independently in resized windows.
  Focus code or rendered Markdown Diff and use Space or Shift+Space to review changes within the active file. Click real text to place a read-only caret and select or copy on either comparison side. [Review screenshot](user-manual/assets/screenshots/review-markdown-preference-vertical.webp).
- **Find help without leaving your work.** The dedicated User Guide tab has
  searchable, grouped topics and current shortcuts.
- **Keep feedback with the review.** MR AI Chat keeps its conversation with the
  MR. Compatible Codex sessions also accept follow-ups during the active turn.

![GitEverything Changes follows two files after a sample Codex edit](user-manual/assets/demos/follow-latest.gif)

*Actual GitEverything interface with synthetic Codex edit events, Git-confirmed file changes and their diffs.*

## Workspace layouts

Use **Settings → Appearance → Workspace layout** to switch between Horizontal,
Expanded vertical and Compact vertical tabs. [Horizontal content-fit tabs](user-manual/assets/screenshots/workspace-horizontal-short-tab.webp) preserve space for other open documents. The following screenshots are actual
GitEverything views using synthetic repository and MR data. Development follows the [visual design contract](design.md), including the approved reference layouts.

**Expanded vertical tabs**

![My Works with expanded floating navigation, queue picker, and grouped merge requests](user-manual/assets/screenshots/core-my-works.webp)

![Repositories Folder Grid with a top Pinned group, 24 registered repositories and All Worktrees](user-manual/assets/screenshots/core-repositories.webp)

![MR Review with its separately associated local Worktree changes](user-manual/assets/screenshots/mr-local-changes-compact.webp)

![AI Review center with installed skills, saved prompts, and private findings (actual fixture)](user-manual/assets/screenshots/ai-review-center-compact-light.webp)

![Verified AI Review findings in Changes (actual fixture)](user-manual/assets/screenshots/ai-review-findings-compact-light.webp)

![Detached MR Review with a single compact toolbar (synthetic browser rendering; native controls are not captured)](user-manual/assets/screenshots/detached-mr-compact-header.webp)

**Compact vertical tabs**

![My Works with the compact icon rail and the same grouped merge requests](user-manual/assets/readme/workspace-compact.webp)

[Work Queues hover in expanded Vertical](user-manual/assets/screenshots/vertical-tabs-my-works-flyout-expanded.webp).

[The same MR table in Mentioned Me](user-manual/assets/screenshots/core-my-works-mentioned.webp).

**Dark workspace**

![MR Changes with neutral dark surfaces and semantic Diff highlighting](user-manual/assets/design-reference-dark/mr-files-compact.webp)

**Searchable Help in its own workspace tab**

![Searchable Help workspace in Compact layout](user-manual/assets/screenshots/help-compact.webp)

**All Worktrees manager**

![All linked worktrees with unified table controls and automatic paging](user-manual/assets/screenshots/all-worktrees-compact.webp)

**Single file boundary preview**

![MR Changes after a deliberate outward push, showing Release to switch](user-manual/assets/screenshots/review-single-file-release-compact.webp)

## Install

Choose a macOS universal DMG, Windows x64 installer, or Linux x86_64 AppImage
from the [release assets](https://github.com/flowforever/GitEverything/releases/latest).
See the [installation guide](https://flowforever.github.io/GitEverything/en/quick-start/)
for setup and platform-specific signing notes. AI features are optional. In the
app, expand **View release notes** before updating to see what changed since
your installed version. After an upgrade, **What's New** shows the release notes
across skipped stable versions, and can be reopened from About. To troubleshoot, generate a local text report from
**Settings → About → Diagnostic logs** and share it only if you choose.

## Project

A fork of [GitDesktop](https://github.com/theBGuy/GitDesktop).
[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) ·
[Apache License 2.0](LICENSE) · [Attribution](NOTICE)
