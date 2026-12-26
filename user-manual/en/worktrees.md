# Worktrees: switch and remove

![Worktrees showing last updated times and live Codex and Claude Code activity](../assets/screenshots/core-worktrees.webp)

Use the toolbar above the list to search, refresh, manage worktrees, or create one.

A Git worktree is an additional checkout directory, with its own working files and index. You can keep local edits in one checkout while working on a branch in another.

1. In **Worktrees**, confirm the target path and branch.
2. Select the desired checkout, or use the worktree picker at the top of the repo. Uncommitted changes stay in the old directory.
3. Confirm the active worktree before editing or committing. Its branch is displayed in the header without a dropdown. To change branches or check out a commit/tag, return to the main workspace.

The Worktrees table uses the full width of the repository content area.

For a long list, scroll within the Worktrees table. The next batch appears automatically near the bottom.

To manage worktrees across repositories, use **Repositories → All worktrees → Manage**. The separate **Worktrees** tab shows linked worktrees only, defaults to newest HEAD commit first, and shares the per-repository Open worktree and Remove actions. Search by repository, branch or path, and filter by repository or working status.

![All linked worktrees in a separate tab; the table scrolls automatically](../assets/screenshots/all-worktrees-vertical.webp)

## Remove an unused checkout

Choose **Remove** next to a linked worktree. Confirm the checkout path and
review the list of staged, unstaged and untracked files. If the list changes
while you confirm, review the refreshed list and confirm again. Choose
**Force remove** only if you are ready to discard those changes.

Removing the worktree keeps its branch and deletes the whole folder, including
ignored files that Git does not show in the list. Save anything you need first.
The primary, current, locked or busy worktree is still protected. Switch away
from the current worktree or unlock it before removing it.

## See local agent activity

After you connect Codex or Claude Code and opt the repository in under **Settings → Agent integrations**, the **Working status** column shows recent agent activity for each checkout without changing its Git status. Choose **View changes** to see that exact worktree, including edits still waiting for Git to detect them.

Each row shows **Last updated** in its own column, using your local date and time. This is also the newest-first sort key: the latest observed Git or agent activity for that worktree. If neither is known, the row shows **Unavailable**. A soft pulse marks active edits in the list and in Changes. It stops when editing ends and stays static if reduced motion is enabled.

Repository tabs show a static dot and file count while a connected local agent is editing that checkout. The compact sidebar uses only a dot; hover or focus the tab to see the agent and file count.

## Tray worktree activity

On macOS and Windows, a dot marks active editing or a recently reported or observed edit (15 seconds). Left-click the icon to open the anchored activity popover; right-click retains the native menu fallback.

- **Active Worktrees** are pinned first and never filtered by time. Choose a row to open that verified checkout’s **Changes**.
- **Recent Worktrees** are sorted newest-first, with a separate **1h**, **4h**, **Today** (local midnight), or **3 days** selector. Counts refer to the latest recorded change, not all dirty files. The bounded local summary collects activity while GitEverything runs and does not reconstruct older activity from before the upgrade.
- **Merge Requests** lists new open GitLab MRs in My Merge Requests and Team Merge Requests. Its own **24h**, **3 days**, and **1 week** selection does not change Worktree history. Click a row to open Review, or View all to open the matching My Works queue.
- A new continuous edit wave produces an Agents notification, not one notification per file. Existing global and repository notification preferences determine delivery.
- Escape or clicking away dismisses the popover. **Open GitEverything** and **Quit** remain available with no activity; quitting retains the normal safeguards.

![Tray activity in a light theme, using sample Worktrees and MRs (actual rendered component).](../assets/screenshots/tray-activity-light.webp)

![Tray activity in a dark theme, using the same sample data.](../assets/screenshots/tray-activity-dark.webp)
