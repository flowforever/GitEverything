# Repositories and discovery

In a detached repository window, the compact toolbar starts after the native window controls. Drag its blank region to move the window; the **Move to Main Window** icon stays at the far right.

![A detached repository window with a single compact toolbar (synthetic browser rendering; native controls are outside the capture)](../assets/screenshots/detached-repo-compact-header.webp)

![Folder Grid and All worktrees sorted by commit time](../assets/screenshots/core-repositories.webp)

**Repositories** is the entry point for local repositories and does not close open review pages. Open a directory, clone a remote, or create a repo from the top of the list. Vertical and Compact layouts place these controls and repository search in the shared window toolbar aligned with the library. Use the worktree and last-opened columns in wider List windows. Search by name, owner, or path. The two lists use the full available width in a wide window and stack in a narrow window. Removing an entry from the recent list does not delete it from disk.

**Grid** is the default. Cards group registered repositories by their actual local parent folder (the full path distinguishes folders with the same name). Grid shows the branch and linked Worktree count, with three responsive columns in a wide library. Collapse a folder by its heading, or expand/collapse all from the library toolbar. Switch to **List** for the original owner-grouped table. Your choice and folder collapse state survive restarts. Search temporarily reveals matching groups. Open cards directly or hover their ellipsis, right-click, or use the keyboard menu to reach the same repository and linked Worktree actions.

In List, **Recent activity** shows registered repositories with tracked AI file edits in the last four hours, newest first. **AI editing** means an edit is still active. This section uses local agent integration events, not open times or commit times, and is hidden when AI features are hidden.

Use **Pin repository** in a row’s menu to move that checkout into the collapsible **Pinned** group at the very top of both Grid and List. There is no separate Pinned filter. The group remembers its shared collapse state across both layouts and participates in expand/collapse all. Pinned checkouts appear exactly once, even when AI editing is active; their edit badge remains visible. **Unpin repository** moves the checkout back to its ordinary group. Unpinned List rows group by owner and sort by repository name, then local path, ignoring case.

The compact toolbar’s **User guide** opens a dedicated Help tab. Search the guide by a feature, action, or shortcut, or browse its grouped topics. Switching back to a Repo or Review tab preserves the open guide and search. **Online manual** opens the matching English or Chinese website.

![Dedicated Help tab with searchable topics in Vertical layout](../assets/screenshots/help-vertical.webp)

![Pinned group at the top of List in Dark mode](../assets/screenshots/repositories-pinned-list-dark.webp)

![Grid card actions and linked Worktrees](../assets/screenshots/repositories-grid-actions.webp)

## Open a checkout in another window

Right-click an open repository or worktree tab and choose **Open in New Window**. The detached window keeps the repository workbench, including **Changes**, **Merge Requests**, and **Worktrees**. The **Repositories** hub and separate GitLab Review tabs stay in the main window. Opening the same checkout again focuses its existing window. If the action opens **Changes**, that existing window switches to **Changes**. Use **Move to Main Window** or close the detached window to bring its repository tab back. Finish any pending repository action before moving it.

## All worktrees

The sidebar lists linked worktrees in your added local repositories, with no 20-row cap. Main checkouts are excluded from the list and its count; open them from the repository list on the left. It fills the available height and scrolls independently in a wide window. Rows are sorted by their HEAD commit’s committer time, newest first, with unavailable times last. Staged files or agent activity do not affect the order. Open a row to open that exact checkout. Internal agent-session worktrees stay hidden.

Select **Refresh worktrees** beside the heading to check for local changes to the worktree list without losing the current view.

For long lists, scroll to the bottom or select **Show more worktrees** to reveal the next batch. The sort order stays the same.

Choose **Manage** beside Refresh in the All worktrees card to open a separate **Worktrees** application tab. It shows linked checkouts from all added repositories, with the repository name, branch, local path, update time, working status, and recent local agent activity. The default order is newest HEAD commit first. Search the repository, branch or path; filter by repository and Clean, Changed, or Locked status; and refresh without closing the tab. If a status cannot be read, the page reports incomplete results.

**Open worktree** opens that checkout's repository tab; **View changes** from active agent activity opens its Changes. **Remove** uses the same file-preview confirmation as the repository Worktrees page, keeps the Git branch, and deletes the entire worktree directory only after confirmation. Current and locked checkouts are protected. Main and internal agent-session worktrees are excluded.

## Default checkout for code review

When the same remote has more than one local clone, open the row menu and choose **Use as default Review clone**. The **Review default** badge marks the clone used when opening a new review from **My Works** or from a GitLab MR link on the clipboard. If you haven't chosen one, the first matching clone in recent-open order is used. Choose **Reset Review clone to automatic** to clear your choice. Existing review tabs keep their checkout. Opening a review from inside a particular repository instead uses that repository.

## Switching, aliases and submodules

Check the path in **Repositories**, especially when several checkouts have the same name. The toolbar inside a project no longer has a project switcher. An alias changes the app display, not the folder or remote. You can open a submodule as a separate repository. Before committing or pushing, confirm whether you are in the parent or the submodule.

## Find repositories in a folder
![Auto Scan results for an example folder](../assets/screenshots/repository-auto-scan.webp)

Click **Auto Scan** at the top of **Repositories** and pick a local folder. GitEverything searches that folder and its subfolders for main worktrees with their own `.git` directory. Results show each new checkout’s name and path. Linked worktrees, Git metadata pointers, bare repositories, and already registered checkouts are omitted. Separate clones still appear as separate rows. Choose **Add all** to register all results, or select specific rows and choose **Add selected**. To see linked checkouts, open the repository’s **Worktrees** page. Adding does not open any repository tabs. If a checkout cannot be added, it remains selected for retry. When the list is almost full, choose a smaller batch so existing repositories are not removed.

The results dialog opens at its final size. Scroll inside it to view longer lists.

Scanning is local and read-only. It skips symbolic links and Git's internal storage. If paths cannot be read or the scan reaches a limit, results are marked as incomplete. Choose a smaller folder to continue.

## Explore

![Explore forges and selected repository details](../assets/screenshots/core-explore.webp)

Open **Repositories → Explore repositories** and choose a connected forge. Search GitHub repositories, public GitLab projects, or your own Bitbucket workspaces. Select a result to preview its README or use Clone, Fork, or Star as the forge allows. This is separate from searching your local list.

### Open from the keyboard

**Cmd+F / Ctrl+F** focuses the repository filter. Use **↑ / ↓** to highlight a row (Grid also uses **← / →**, and vertical arrows follow the nearest column) and **Enter** to open it, or **Shift+Enter** to open its main workspace. The filter’s tooltip and accessible description explain this distinction without shifting the toolbar as you type. Grid also shows it in its footer.

## Open a folder from Finder or Explorer

With the installed stable desktop app, on macOS, right-click one folder in Finder and choose **Services → Open in GitEverything**. If the action is hidden, enable it under **System Settings → Keyboard → Keyboard Shortcuts → Services**. On Windows, right-click a folder in File Explorer and choose **Open in GitEverything**. On Windows 11, look under **Show more options** if it is not in the first menu.

A folder inside a repo opens the checkout that contains it, including a linked Worktree. GitEverything does not change branches, create a repo, or scan subfolders. If the folder is outside a Git checkout, it reports that it is not a repository.
