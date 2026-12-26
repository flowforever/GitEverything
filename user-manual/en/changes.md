# Changes, diffs and commits

In Tree view, file and folder icons align at each displayed directory level, including compacted paths. Indentation and thin directory guides adapt to the pane width. Long names truncate at the end; hover a row for the full path. The selected file is highlighted without a heavy edge stripe.

![Changes with a file selection, line-level staging and a code diff](../assets/screenshots/core-changes.webp)

![History, Explorer and terminal shortcuts in the Tools menu](../assets/screenshots/changes-tools-01543.webp)

Under **Tools → Code & history**, open the current checkout in your configured editor or terminal, or select **View history**. With no editor configured, choose **Show in Explorer** instead. These actions are available even when the current worktree has local changes.

1. Opening a new Repo detail starts in **Changes**. A clean checkout initially shows **All files**; a dirty checkout shows changes. The scope stays as chosen during status refreshes. GitLab file-type icons, neutral open/closed folder outlines, compact directories, name ordering, expand/collapse all, and reveal current file follow the MR Changes list. In **Changes**, click the layout icon to switch between Flat and Tree. **All files** changes the scope, not the layout. Search by path to narrow a large list.
2. Select a file for its diff. New and deleted text files open in **Unified** (inline). Choose **Split** in **Diff options** for that file without changing your saved layout for modified files. Stage a file, a hunk, or selected lines where supported, then verify **Staged**.
3. Expand **Commit** at the bottom of Changes to enter a title and message, then check the destination branch. The form starts collapsed and shows the staged-file count; collapsing it does not clear your draft. The adjacent button still opens the full commit dialog. A commit includes staged changes. AI-generated messages are drafts for you to review.
4. **Discard** changes working files; it does not just unstage them. Confirm the selection and available recovery options first. Save edits you may need.

Focus the code area (click it or use Tab), then press **Space** for the next change or **Shift+Space** for the previous change. At either boundary the shortcut stays within the active file, including rendered Markdown Diff. The shortcut does not wrap around or take over text inputs and buttons.

For supported text diffs, click **Full file** to reveal all unchanged lines around the changes in one step. Click **Diff** to return to the compact diff. Staged compares HEAD with the index; unstaged compares the index with the current worktree. The control is unavailable when the full text cannot be safely rendered; it does not stage or discard anything.

Right-click a TS/JS code symbol in the diff and choose **Find References**. The right pane labels the source as **HEAD**, **Index**, or **Working copy**, depending on which side you clicked. Choose a reference to read it in Peek without leaving Changes. The analysis is read-only and can report partial results.

Use **Go to definition** in the same menu. A uniquely resolved unchanged file at the displayed revision opens in **All files**, with its row selected and the definition line revealed. Other local results use Peek; cross-repository results use a pinned, read-only Repo tab. Internal workspace packages use the current revision without a repository or branch picker. The [Review guide](review.md) explains how to choose an external source and version.


In **All files**, a theme-colored count beside each affected folder shows the number of unique changed files in its descendants, even when the folder is collapsed. Unchanged folders have no count.

The **Opened Files** section at the bottom of the sidebar keeps unchanged files opened from **All files** or **Go to definition**. Expand or collapse it independently; select a path to revisit it, or use the X beside the path to close it. When the sidebar is collapsed, hover or focus the single sidebar icon in the file header to reveal the original toolbar, filter, tree, and Opened Files without resizing the code pane. Click it to restore the expanded sidebar; Escape or an outside click dismisses the temporary popover. The normal sidebar keeps its filter, expanded folders and scroll when collapsed. The repository Changes popover includes the existing commit controls and draft.

Hold **Cmd** (macOS) or **Ctrl** (Windows/Linux) and hover over a potential TS/JS definition identifier to see its underline. The underline indicates a navigation candidate, not a confirmed resolution; click to resolve the actual definition. This also works in Peek and unchanged source files. Release the modifier or move away to clear it.

Unchanged TS/JS files opened from **All files** also support **Go to definition** and **Find References**, using the working copy. The shared resolver can map unbuilt workspace declaration entries from an explicit child TypeScript project layout even when a shared build config is unavailable; references remain partial.

In Split mode, text selection and copying stay in the column where you start, in both Diff and Full file.

The All files / Changes only button uses two different icons with no persistent selected background. When All files opens, directories start collapsed except the current file’s ancestors. Manually expanded folders are remembered for this checkout while the Repo view is open; filtering reveals matching paths without changing the saved expansion. Opening an unchanged source from elsewhere reveals and scrolls to its row. The rightmost icon in this same toolbar collapses the sidebar.

A file can have both staged and unstaged changes. Select the right side. With **All files** on, select an unchanged file to open a read-only worktree preview. Markdown opens in **Preview** by default; switch to **Source** in the same file header. Exceptionally large Markdown opens in Source. Code has syntax highlighting; PNG, JPEG, GIF, WebP, and SVG display as images. Unknown text formats are still readable; unsupported binary files and oversized files show a message. Changed files still open their diff. To inspect a past commit without switching branches, use [History](history.md).

The two **Fit file height** icons use the same setting as MR Changes. Choose **Continuous files** for continuous scrolling past sticky file headers. Choose **Single file** to scroll within one file and keep the file toolbar above the scrollbar. A fast scroll stops at the current file’s edge. Pause briefly, then make a new outward trackpad push to preview the neighboring file. Release at **Release to switch** to open it, or release earlier or reverse to spring back. A line-mode mouse wheel switches after three deliberate notches; pixel-mode wheels use the continuous push-and-release behavior. If a short file has no scrollbar, swipe over the code area or the blank space below it, not over the toolbar. Reversing even after the cue is armed keeps you in the current file. The same **Diff** / **Full file** preference applies across compatible files and survives restarts. Continuous Files loads and renders only active or nearby file bodies. Conflict editors and submodule panes keep their own controls.

The diff opens with a marker on the first change. Use the change arrows or Space / Shift+Space from the code area to move the marker, or click a code row to mark just that row. A stripe beside the icon spans a multi-line change.


For an unchanged text file opened from **All files**, use the file header’s **Find in file** button or **Cmd/Ctrl+F**. Enter moves to the next match and Shift+Enter moves to the previous one. In Markdown, search looks at the selected **Source** or **Preview** view.
Search highlights remain during manual scrolling; only a new search or explicit match navigation moves the viewport.

In a changed Markdown file, the compact **Raw / New / Old / Diff** group directly switches between the code diff and rendered versions. The independent choice survives restarts, and defaults to rendered **Diff** when both exact versions exist. If a counterpart is unavailable, the available snapshot is shown without changing the preference. **New** renders the new document at full pane width. When both exact versions are available, choose **Old** or **Diff** to compare aligned rendered blocks side by side (old in red, new in green). Both columns scroll together; drag the divider or focus it and use the arrow keys. Complex blocks may compare as a whole. A deleted file defaults to its previous version if available; a single available snapshot only offers that snapshot.

Click actual text to place a read-only caret in code Diff, Full file, source or rendered Markdown. In split comparisons the caret and keyboard selection/copy stay on the chosen Old or New side; links, images and controls remain interactive.

Markdown **Preview** renders common Mermaid `flowchart` and `graph` fences (nodes, arrows, directions, and branch labels). Unsupported syntax stays visible as source. Switch to **Source** to read the original Markdown.


## Hide files from the list

Right-click a file or folder in **Working changes** and choose **Hide file in Changes** or **Hide folder in Changes**. The toolbar has separate icons for layout, **All files**, and **Show hidden files**. Turn on **Show hidden files**, then right-click an eye-marked item to unhide it. A folder rule includes all descendants; the same rules apply to the main checkout and its linked worktrees, not other clones.

Hiding does not edit files, change the index, or add a Git ignore rule. **Stage all** skips hidden files even when they are shown; you can still stage a revealed file individually. **Unstage all** uses the listed staged files. A commit still includes already-staged files, including hidden ones. **Discard all** and **Stash all** still apply to the entire checkout and require confirmation.

## Local agent activity

In [Agent integrations](settings.md), connect Codex or Claude Code, then select a repository or turn on **Automatically track added repositories**. Changes labels files the connected agent is editing. An edit may appear in the activity strip before it reaches Git. **Agent reported · Git change** means a matching hook event and a Git change are both present; it does not prove who authored the entire diff. For opaque Codex shell tools, **Observed Git change** means a real local change appeared during the tool call; it does not prove agent authorship. Overlapping or uncertain events are not attributed to a single agent. Click **Open Codex session** in the activity strip to open the recorded conversation in the Codex app (if installed). File actions are still based on actual Git status.

Expand **Recent activity** to open a file with a confirmed Git diff. **Follow latest** is on by default. It opens and briefly highlights each newly confirmed file, one at a time, with about 2.5 seconds between files. Added and deleted lines in the displayed Git diff briefly brighten; unchanged lines stay still. This highlights the displayed diff, not proof of which lines an individual Agent call authored. Reduced-motion settings disable the line animation. Clicking a file, scrolling or pressing a key stops the current sequence without turning off **Follow latest**. The next new batch follows automatically. Use the switch to turn it off.

![Follow latest highlighting an opened file after a sample Codex edit](../assets/screenshots/changes-follow-latest.webp)

[Watch the two-file demo](../assets/demos/follow-latest.gif).

In a changed SVG file, choose **Text** for the source diff or **Image** for the rendered comparison. Image mode does not show line-staging controls.

In **All files**, right-click an unchanged file for its copy-path, open, reveal, and visibility actions. Tracked files can also open history and blame. Unchanged files don't offer staging or discard actions.

**Search working changes** in the Repo toolbar or **Cmd/Ctrl+Shift+F** searches
staged and unstaged diff text for the current checkout by default. To include
unchanged tracked files, check **Include unchanged files**. Choosing a match
opens its file and the matching side/line; if the working copy has changed since
the search, run the search again instead of navigating to a stale result.
**Search repository** in the current-file find box opens the same global search.
Minimize a search to keep its query, options and results as a toolbar chip.
Use the shortcut for a new search; restore or close each chip independently.
Minimized terms highlight visible code without scrolling. Changing the checkout
or its changed-file inventory retires its prior sessions. Large searches are
bounded; continue searching changed or unchanged files for additional results. Incomplete coverage is reported.

The file toolbar uses compact icon buttons for **Diff / Full file** and **Single file / Continuous files** where available. Hover over the icons to identify the current mode. Use the copy icon beside the file path to copy the complete repository-relative path; the compact language picker and sliders icon open Syntax and Diff options.
Unchanged text files show source line numbers; rendered Markdown and images do not have a source gutter.
Source previews remain read-only. Code uses fixed line numbers and horizontal scrolling; Markdown retains rendered preview, raster images show on a transparency grid with dimensions and fullscreen zoom, and SVG can switch between inert image and text.
Click text to position the source caret. Arrow keys, Home/End and Shift-selection work normally; copy selected code without changing the file.
