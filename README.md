<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="GitEverything icon" width="80" height="80">
</p>

# GitEverything

An open-source AI workbench for GitLab reviews and Git worktrees, with live
activity from Codex and Claude Code.

[Download the latest release](https://github.com/flowforever/GitEverything/releases/latest)
· [English user manual](https://flowforever.github.io/GitEverything/en/)
· [简体中文用户手册](https://flowforever.github.io/GitEverything/)

## What you can do

- **Review GitLab MRs across projects.** Open a review from My Works, a
  notification, or an MR link. On macOS and Windows, install the local Chrome or Edge
  integration to automatically open MRs from configured GitLab sites after
  local extension setup, without a browser store.
  See pipeline and approval status in My Works. Scroll through Changes with sticky file headers,
  search across the MR, preview changed images, and share direct links to inline discussions.
  Open Review tabs refresh in place; load a changed GitLab comparison when you're ready. When one local Worktree matches the MR source repository and branch, review its staged and unstaged files in a separate Local Changes tree.
  Find TS/JS references in the selected diff and open dependencies in a read-only Repo tab pinned to the source commit.
  Fold the entire file sidebar into one hoverable header icon without losing its filter or scroll position.
  Revisit unchanged files opened from All files or definition navigation in the
  collapsible Opened Files list.
  Open Jira tickets in your browser from review text, or hover for a resizable preview. Configure Cloud or self-hosted Data Center once, without repo setup.
- **Watch an AI coding session from the worktree.** See files Codex or Claude
  Code is editing. Follow latest opens each Git-confirmed file in turn and
  briefly highlights changed lines, so you can watch a multi-file edit without
  clicking through the list. Open the associated Codex session from the activity
  strip; the tray also catches recently completed edits.
- **Keep your workbench organized.** Pin frequently used clones, find recent
  agent edits in Repositories, and bulk-add main worktrees with Auto Scan.
  Manage linked worktrees across all registered repositories in a dedicated tab,
  with repository, branch, path and status filters.
  Open a checkout directly from Finder Services or the Windows Explorer folder menu.
  Choose Horizontal, Vertical, or Compact tabs in Settings → Appearance or cycle them using the fixed top-left layout button. Vertical navigation has Quick search, grouped tabs, and persistent Help and Settings entries. MR and Repo detail, My Works and Repositories share a one-row workspace toolbar aligned with the content; duplicate window titles are removed.
  Floating vertical navigation, native interface typography, and compact review
  toolbars keep the workbench focused on your code. Customize the top-row
  Tools menu, and use Full file to see context around
  supported local text diffs. Repo Changes and MR Changes share continuous and single-file scrolling, with elastic paging that stops a fling at the current file's edge; a new deliberate push and release switches files.
  Preview Markdown at the new or old revision, or compare rendered documents side by side when both versions are available.
  All Files highlights changed folders with recursively aggregated changed-file counts.
  Right-click unchanged files in All Files, or browse the exact snapshot from Commit Changes.
  Focus the diff and use Space or Shift+Space to review changes without the mouse. A gutter marker shows where you landed.
- **Find help without leaving your work.** The dedicated User Guide tab has
  searchable, grouped topics and current shortcuts.
- **Keep feedback with the review.** MR AI Chat keeps its conversation with the
  MR. Compatible Codex sessions also accept follow-ups during the active turn.

![GitEverything Changes follows two files after a sample Codex edit](user-manual/assets/demos/follow-latest.gif)

*Actual GitEverything interface with synthetic Codex edit events, Git-confirmed file changes and their diffs.*

## Workspace layouts

Use **Settings → Appearance → Workspace layout** to switch between Horizontal,
Expanded vertical and Compact vertical tabs. The following screenshots are actual
GitEverything views using synthetic repository and MR data. Development follows the [visual design contract](design.md), including the approved reference layouts.

**Expanded vertical tabs**

![My Works with expanded floating navigation, work queues, and grouped merge requests](user-manual/assets/screenshots/core-my-works.webp)

![MR Review with its separately associated local Worktree changes](user-manual/assets/screenshots/mr-local-changes-compact.webp)

**Compact vertical tabs**

![My Works with the compact icon rail and the same grouped merge requests](user-manual/assets/readme/workspace-compact.webp)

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
your installed version. To troubleshoot, generate a local text report from
**Settings → About → Diagnostic logs** and share it only if you choose.

## Project

A fork of [GitDesktop](https://github.com/theBGuy/GitDesktop).
[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) ·
[Apache License 2.0](LICENSE) · [Attribution](NOTICE)
