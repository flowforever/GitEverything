# History, blame and stash

In Tree view, file and folder icons align at each displayed directory level, including compacted paths. Indentation and thin directory guides adapt to the pane width. Long names truncate at the end; hover a row for the full path. The selected file is highlighted without a heavy edge stripe.

In **Tree** view, use **Collapse all directories** or **Expand all directories** next to the tree icon without changing the open file. **Reveal current file** scrolls to the open file in either layout; in Tree view it expands only the folders on that path.

![Selected commit, metadata, and changed paths in History](../assets/screenshots/core-history.webp)

Repository tabs open directly into their content without a separate descriptive banner. Choose **History** for the commit list.

For a repository tab that shows a list and detail side by side, drag the divider to adjust the list width. You can also focus the divider and use the Left and Right arrow keys. Full-width views do not show a divider.

Select a branch and search commits in **History**. The graph connects exact Git parents present in the loaded history; a dashed continuation indicates a parent outside the visible results. Select a commit to see its author, message, changed files, and parent commits in the right-hand **Commit details** panel. Click **Open commit changes** or a changed file to open the Diff, then **Back to commit details** to return. In supported file views, open **Blame** to trace a line back to its commit.

Scroll the History list, Commit details, Commit Changes file list, and diff independently, even in a smaller window. Scrolling does not change the selected commit or file. Selecting a different commit starts its details at the top.


Commit and stash diffs use the same gutter marker: the first change is marked by default, click a row to focus it, and use the arrows or Space / Shift+Space from the code area to navigate changes in the file.

Right-click a TS/JS symbol in a commit’s code diff and choose **Find References**. The right pane reads the selected commit or its parent, not the current checkout. Select a result to open it in Peek.

Use **Go to definition** in the same menu. A uniquely resolved unchanged file at the displayed revision opens in **All files**, with its row selected and the definition line revealed. Other local results use Peek; cross-repository results use a pinned, read-only Repo tab. Internal workspace packages use the current revision without a repository or branch picker. The [Review guide](review.md) explains how to choose an external source and version.

The **Opened Files** section at the bottom of the sidebar keeps unchanged files opened from **All files** or **Go to definition**. Expand or collapse it independently; select a path to revisit it, or use the X beside the path to close it. When the sidebar is collapsed, hover or focus the single sidebar icon in the file header to reveal the original toolbar, filter, tree, and Opened Files without resizing the code pane. Click it to restore the expanded sidebar; Escape or an outside click dismisses the temporary popover. The normal sidebar keeps its filter, expanded folders and scroll when collapsed.

Hold **Cmd** (macOS) or **Ctrl** (Windows/Linux) and hover over a potential TS/JS definition identifier to see its underline. The underline indicates a navigation candidate, not a confirmed resolution; click to resolve the actual definition. This also works in Peek and unchanged source files. Release the modifier or move away to clear it.

Unchanged TS/JS files opened from **All files** also support **Go to definition** and **Find References**, using the selected commit. The shared resolver can map unbuilt workspace declaration entries from an explicit child TypeScript project layout even when a shared build config is unavailable; references remain partial.

## Acting on commits

- **Revert** creates a new inverse commit. It is usually the better fit for shared history.
- **Cherry-pick** applies the selected commit to a target branch. Verify the target and resolve any conflicts.
- **Reset / Rebase** can move or rewrite branch history. Check team conventions and backups before using them on a shared or pushed branch.

Use **Stash** to inspect and reapply saved changes. Confirm the current branch and worktree first. If applying fails or conflicts, inspect your checkout before dropping the original stash.

Open a commit to use the same single layout toggle as MR Changes, with GitLab file-type icons and open/closed folder outlines. **All files** lists the selected commit, not your current checkout. Open an unchanged file for read-only preview, or right-click to copy its repository-relative path or inspect history and blame. Blame is pinned to the selected commit. The All files view requires that the commit be available locally.

In a changed Markdown file, the compact **Raw / New / Old / Diff** group directly switches between the code diff and rendered versions. The independent choice survives restarts, and defaults to rendered **Diff** when both exact versions exist. If a counterpart is unavailable, the available snapshot is shown without changing the preference. **New** renders the new document at full pane width. When both exact versions are available, choose **Old** or **Diff** to compare aligned rendered blocks side by side (old in red, new in green). Both columns scroll together; drag the divider or focus it and use the arrow keys. Complex blocks may compare as a whole. A deleted file defaults to its previous version if available; a single available snapshot only offers that snapshot.

Click actual text to place a read-only caret in code Diff, Full file, source or rendered Markdown. In split comparisons the caret and keyboard selection/copy stay on the chosen Old or New side; links, images and controls remain interactive.

The file-scope button changes glyphs between Changes only and All files rather than keeping a selected background.

Unchanged Markdown opens in **Preview** by default; the file header contains **Source / Preview** and **Find in file**. Exceptionally large Markdown and explicit line navigation use Source.

Markdown **Preview** renders common Mermaid `flowchart` and `graph` fences (nodes, arrows, directions, and branch labels). Unsupported syntax stays visible as source. Switch to **Source** to read the original Markdown.

The selected commit's **Search commit changes** control or **Cmd/Ctrl+Shift+F**
searches its changed files. **Include unchanged files** extends the search to
the exact selected commit, without reading the current checkout. Results open
their file and matching line. Minimized searches keep their results and
highlight visible code; selecting a different commit retires that commit's
search sessions.

The file toolbar uses compact icon buttons for **Diff / Full file** and **Single file / Continuous files** where available. Hover over the icons to identify the current mode. Use the copy icon beside the file path to copy the complete repository-relative path; the compact language picker and sliders icon open Syntax and Diff options.
Unchanged text files show source line numbers; rendered Markdown and images do not have a source gutter.
Source previews remain read-only. Code uses fixed line numbers and horizontal scrolling; Markdown retains rendered preview, raster images show on a transparency grid with dimensions and fullscreen zoom, and SVG can switch between inert image and text.
Click text to position the source caret. Arrow keys, Home/End and Shift-selection work normally; copy selected code without changing the file.

History displays locally generated author initials. Browsing commits does not send author emails or their hashes to avatar services, or fetch remote profile pictures.
