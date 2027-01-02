# Review Page

While an MR is loading, Conversation, Commits, Changes and AI Review retain their compact section layout and neutral placeholder shapes. The loading view does not pretend that an MR is open, a pipeline passed, or a Merge / Checkout action is available. Actual status, counts and actions appear after their data resolves.

![MR Conversation loading](../assets/screenshots/loading-mr-conversation.webp)

![AI Review in dark Compact layout while loading](../assets/screenshots/loading-ai-review-compact.webp)

![Changes loading with split diff placeholders](../assets/screenshots/loading-mr-changes.webp)


Detached MR windows use the same compact toolbar as the main workbench. The full title stays in Conversation and in the native window identity. Drag the blank toolbar region to move the window, or use the **Move to Main Window** icon at the right edge (also draggable onto the main title bar) to dock the review.

![A detached MR with one compact toolbar (synthetic browser rendering; native controls are outside the capture)](../assets/screenshots/detached-mr-compact-header.webp)

In Tree view, file and folder icons align at each displayed directory level, including compacted paths. Indentation and thin directory guides adapt to the pane width. Long names truncate at the end; hover a row for the full path. The selected file is highlighted without a heavy edge stripe.

In **Tree** view, use **Collapse all directories** or **Expand all directories** next to the tree icon without changing the open file. **Reveal current file** scrolls to the open file in either layout; in Tree view it expands only the folders on that path.

In the Review toolbar, the **Open locally** folder icon opens a menu that separates **Main Worktree** and **MR Worktree**, shows each local path, and offers **Open in GitEverything** and **Open in VS Code** in both sections. Hover a truncated path to see it in full. If the MR Worktree has not been created yet, select an app and confirm the destination before creating and opening it.

When the MR has one verified linked Worktree in your registered repositories,
Conversation indicates **Local worktree linked**. It matches the source
repository's full provider identity and exact branch; ambiguous or unknown
matches are not automatically selected. In Changes, the separate collapsible
**Local Changes** tree shows that checkout's uncommitted files. Open a file to
read its **Staged** or **Unstaged** diff and choose **Back to MR changes** to
return to the original remote comparison. Local file diffs do not carry MR
comment anchors or staging controls. Opening an MR does not change the checkout;
the local status refreshes while the detail is visible.

Press **Cmd+R / Ctrl+R** to refresh the open MR. The current review stays on screen while fresh data loads.

When you return to an open Review tab, the current section, selected file, and draft stay in place. A small spinner after the section tabs indicates background work. With GitLab, same-revision updates can appear in place. A changed comparison, such as a new commit or target branch, waits until the verified diff is ready; choose **Load new changes** to switch. If a refresh fails, use **Retry refresh** without leaving the page.

![Local Changes in an MR, separate from the remote review tree (Vertical)](../assets/screenshots/mr-local-changes-vertical.webp)

![Local Changes in an MR, separate from the remote review tree (Compact)](../assets/screenshots/mr-local-changes-compact.webp)

![The Changes diff and docked chat](../assets/screenshots/core-review-files-chat.webp)

![Conversation timeline, context, and LGTM in Review Page](../assets/screenshots/core-conversation.webp)

![An inline discussion expanded inside the Changes diff](../assets/screenshots/review-discussion-01543.webp)

![The active file header puts navigation and the view switch after the line counts](../assets/screenshots/review-inline-file-header.webp)

![Merge, split Checkout and Conversation actions](../assets/screenshots/review-action-buttons.webp)

![Provider/model pickers and AI review actions](../assets/screenshots/review-ai-pickers.webp)

Review actions use the same rounded controls as the repository toolbar. **Checkout** and its menu are joined but remain two separate keyboard targets. The **Review** tab's provider and model pickers share the same style; you can type a custom model without picking a predefined entry.

The grouped tabs are always at the top of the Review Page. Default shortcuts follow the inspection workflow: **Option/Alt+1–4** select the MR sections, **Cmd/Ctrl+P** opens Quick Open, **Cmd/Ctrl+F** searches the current surface, and **Cmd/Ctrl+Shift+F** searches the current MR or repository before falling back to GitEverything search. **Space / Shift+Space** navigate changes only in the focused diff, including Markdown. **Cmd/Ctrl+Shift+P** or **Cmd/Ctrl+K** opens the command palette. Use **Ctrl+Tab** for recent work tabs and release Control to switch. All user-assigned and explicitly unbound keys are retained; review the effective key and aliases in Settings → Keyboard. Push, Pull and MR approval/merge/submit have no conflicting new default. **Changes** (previously **Files**) shows the changed-file count when the full list is known.

The compact Review toolbar puts the author, source branch, and target branch beside the section tabs and search, before the icon-only local-open and browser-link actions. As space shrinks, the source branch name truncates first; the author and target branch use the current theme accent. Click either branch label to copy the full name (including a truncated source); hover to see its full value and Copy branch name. Keyboard users can press Enter or Space on a focused label. In a narrow pane select **Author and branches** to see and copy them without a second toolbar row. The collapsed MR chat button sits at the far right of the main or detached Review titlebar, after the other controls; the open chat still collapses from its pane. The file-tree and code-view headers use aligned, compact controls; line numbers, syntax colors and semantic diff colors stay unchanged.

- **Conversation**: read the description and metadata, then the discussion timeline below it. Assignees, reviewers, and labels are always visible. Assignee and reviewer names appear without outlines; select the field label to edit when permitted. Request actions share the top row with the repository and request number; scroll the buttons sideways in a narrow pane. Pipeline Status has its own row above Stack. Labels use the same rounded, color-coded style as My Works. If a merge is blocked, the reason appears directly below the branch names, even when the pipeline has passed. The header warns about conflicts without showing a clean confirmation. Click the Stack summary anywhere to show or hide its members. Use the copy icon beside either branch to copy its full name. Hide non-discussion events if needed. Inline threads include a diff excerpt when the referenced revision can be verified. For supported file types, excerpts and suggested changes use syntax colors while keeping their `+`/`−` markers. To highlight a Markdown code block in a comment, specify its language after the opening backticks.
  In a GitLab MR, **Reviewed by me** beside the request number marks your own
  approval or recent LGTM comment. **Approval requirements** shows the GitLab
  status for the whole MR separately.
- **Commits**: keep the commit list visible in the left rail above the selected commit’s changed-file tree. Select a commit to update only its details, exact diff and comments on the right; expand or collapse either section, drag their divider to resize, or use its Up/Down keys. Both lists scroll independently. Selecting a commit does not change the checkout. **Changes**: use the file list and diff, switch changed/all files, and open relevant file context without checking out a different branch. Added and deleted text files open in **Unified** (inline); selecting **Split** in **Diff options** for one of these files does not change your saved layout.
- **LGTM** adds a line to a nonempty comment draft, or posts a comment directly if the draft is empty. It is not GitLab **Approve**.

The **Description** card is full width and can be collapsed with the caret; its
copy icon copies the Markdown. In **Discussion**, each code thread groups the
author, file and line, diff, comments and replies. Conversation uses one rounded reading surface for MR details, Pipeline, Stack, Description and the full-width, individually distinguished threads. Select the unresolved count to expand and focus the first unresolved thread; repeat to visit the next unresolved thread, wrapping at the end. The activity filter and unsent drafts are preserved; jumping never resolves a thread. Use **Discussion only** to
hide system events and **All activity** to restore them. Large images in
Description and Discussion stay within a compact preview; selecting an
unlinked image opens the full-resolution viewer and its fit / 100% toggle.
Linked images retain their link destination.

In Conversation, selecting **Close** opens a centered confirmation with the MR number and an explanation. Select **Cancel** to leave the MR open, or **Close merge request** to close it. The prompt can scroll in a short window.

In Conversation, open **Labels** and type in **Search labels** to filter by name. Scroll the results to reach more labels. Filtering preserves your selections; changes apply when you close the picker.

In **Changes**, click the layout icon to switch between full paths and folders. The icon shows the current layout. The **All files / Changes only** icon changes the file scope independently and shows a different glyph for each scope. Changing the layout keeps the selected file and diff. Right-click a file and choose **Copy file path** to copy its path relative to the repository. Both scopes use GitLab’s file-type icons and filename mapping. A neutral open or closed folder outline shows whether a directory is expanded. Hover or focus a row to see its full path. Unchanged files open a read-only source preview and have no added/deleted line totals.

Return to **Changes** after visiting another section to continue reviewing the same file and its scroll position. A different file or an explicit navigation request still moves the view to its target.

Keep multiple MRs open. To compare them side by side, use **Open in New Window** from a review tab's context menu; reopening the same MR should focus the existing view. An Activity notification for a detached MR focuses that window and opens the requested Review section or conversation instead of creating another tab. The selected Review tab grows to show more of its title and scrolls into view. The available rail width caps how far it can grow. Keep unsent comments and check the MR, pipelines, and project permissions before posting, approving, or merging. Staged comment or edit images remain with their own MR tab when switching tabs. Finish posting or remove staged images before closing that review tab.

Click a GitLab MR link in Conversation or elsewhere in the app to open its Review tab. In a Review, same-project references such as `!42` work too. GitEverything focuses an existing tab or window and uses the project's default Review clone for a new tab. If no checkout is connected, the app prompts you to connect one instead of opening your browser. To open the current MR in your browser, click the **MR Link** external-link icon in the Review toolbar. Use the copy icon next to it to share the MR URL. In **Conversation** or an expanded inline discussion in **Changes**, open a posted comment’s **⋯** menu and select **Copy link** to share that exact comment.

Use [MR AI Chat](ai-chat.md) for review prompts, attachments and saved conversation history.

In a TypeScript, JavaScript, TSX or JSX file, **Cmd-click** (macOS), **Ctrl-click** (Windows or Linux), or use **Go to definition** from the code context menu. Click the decorated import path to open the resolved module at its start in the MR head; use **Go to definition** on an imported name to locate its definition at the selected side. Path links and semantic navigation both resolve missing package build outputs from tracked source. A uniquely resolved unchanged file at the MR head opens in **All files**, with its row selected and the definition line revealed. Old-side, same-file, changed-file, partial or ambiguous results remain in Peek. A definition in another repository opens in a separate read-only Repo tab at the exact file and commit. Neither path changes your checkout. **Back to review** restores the original diff. The selected side supplies the revision; old-side jumps require a verified GitLab comparison. Files or dependencies missing from that revision cannot be resolved. Confirmed same-file variables and explicitly declared class members do not require unrelated dependencies to finish loading.


In **All files**, a theme-colored count beside each affected folder shows the number of unique changed files in its descendants, even when the folder is collapsed. Unchanged folders have no count.

The **Opened Files** section at the bottom of the sidebar keeps unchanged files opened from **All files** or **Go to definition**. Expand or collapse it independently; select a path to revisit it, or use the X beside the path to close it. When the sidebar is collapsed, hover or focus the single sidebar icon in the file header to reveal the original toolbar, filter, tree, and Opened Files without resizing the code pane. Click it to restore the expanded sidebar; Escape or an outside click dismisses the temporary popover. The normal sidebar keeps its filter, expanded folders and scroll when collapsed.

![Opened Files retained at the bottom of the normal sidebar](../assets/screenshots/review-opened-files.webp)

![One sidebar button reveals the original tree in a popover](../assets/screenshots/review-sidebar-popover.webp)

Hold **Cmd** (macOS) or **Ctrl** (Windows/Linux) and hover over a potential TS/JS definition identifier to see its underline. The underline indicates a navigation candidate, not a confirmed resolution; click to resolve the actual definition. This also works in Peek and unchanged source files. Release the modifier or move away to clear it.

Unchanged TS/JS files opened from **All files** also support **Go to definition** and **Find References**, using the verified MR head.

Right-click a TS/JS symbol and choose **Find References**. Results appear in Peek, grouped into changed and unchanged files. Analysis runs on demand using the selected MR side; the old side requires a verified GitLab comparison. References can cross workspace packages when their tracked source and configuration resolve. Go to Definition and Find References resolve unbuilt package entries from tracked source: the TypeScript project’s output layout, inherited configuration and project references identify the source without building. For packages without a TypeScript config, an explicit source entry or a unique matching path under src may be used for missing es, lib or dist entries. Ambiguous or unverifiable output mappings are not substituted. An external config may be read from an already-added package at its pinned commit or matched version tag. If that build config is missing, a child config with explicit declaration-only output, source root, and inclusion/exclusion can still identify the tracked declaration source. Reference coverage remains partial in this case. For a private npm registry, a unique local version-tag candidate is labeled as inferred; GitEverything does not send private package names to the public registry. References remain limited to the analyzed snapshot and report incomplete coverage. A partial results notice means some files or dependencies could not be analyzed. For a dependency locked to a full Git commit in an npm package-lock, GitEverything can look for the matching remote among Repositories already added on this device. It reads only the pinned commit; an unverified registry version, ambiguous origin or missing commit is not substituted with a clone’s working copy. There is no separate setup page.

Drag the left edge of the **Find References** drawer to resize it. You can also focus that edge and use **Left / Right**. Your chosen width is remembered.

Workspace packages in the same monorepo use the same file navigation or Peek rules when their source resolves in the selected revision. If a known workspace package cannot be resolved, GitEverything reports that instead of asking for a different repository or branch. GitEverything indexes tracked npm package manifests in the background when you add a repository. For an exact dependency locked to the public npm registry, **Go to definition** can open the local source directly when the registry metadata matches the lock and a unique local tag matches the version. This does not install dependencies or switch branches. Otherwise, **Choose source revision** offers repositories already added on this device. After you choose the source repository, **Use matching version tag** checks the selected snapshot’s exact npm version against local tags and the package manifest. If no unique match can be opened, select **Branch**, **Tag**, or **Commit** yourself. The read-only tab stays pinned to the resolved commit. Tag matches and manual selections help you read definitions; they do not count as verified references. An unresolved external import path in the verified MR head can also open **Choose source revision**. A unique Yarn Classic v1 locked version is a hint for a local tag after you explicitly select a repository; Yarn Berry, conflicting locks, and unverified versions still require manual selection. Sibling TypeScript configuration is read at that selected commit, relative to the declaring config, without falling back to the working copy. A unique static star re-export can navigate without loading unrelated implementation dependencies; ambiguous exports and incomplete snapshots remain unresolved.

Open **Quick Open** from the Changes file toolbar or press **Cmd+Option+O** (macOS) / **Ctrl+Alt+O** (Windows or Linux). Choose changed files or the full MR head snapshot; type a path or file name and optionally append `:line`. In a TS, JS, TSX, or JSX preview, use `@` to find symbols in the current file, or Cmd/Ctrl-click another symbol to follow its definition in the same revision. Use the Peek history arrows to navigate and **Back to review** to return without losing your place or draft. For a direct imported symbol, the resolver follows an unambiguous named re-export and can locate a directly exported declaration without reading unrelated imports. Ambiguous exports still require normal semantic resolution. Large lookups can read more snapshot files in batches, within bounded time and size limits. If navigation fails, use **Settings → About → Diagnostics** to export operation stages and limit reasons; no source text or private paths are included. Press **Cmd/Ctrl+F** in Peek or its read-only Repo source tab to search the full displayed file. Enter and Shift+Enter move between highlighted matches, including matches on other pages. Esc closes Find before closing Peek.

Inline discussions appear under the matching code line in **Diff** and **Full file** when the comparison is available. A collapsed discussion adds no row; click the participant avatars by the line number to reopen it. Hover or focus the control to identify the participants. Expanded comments and replies show local author initials; profile images are not fetched automatically. Switching Diff / Full file retains expansion and draft replies. The global Diff / Full file choice follows compatible files across views and restarts; continuous scrolling renders only active and nearby bodies. For Full file, the active review file takes priority; nearby comparisons may display **Full file queued…** while they wait to load one at a time. The saved mode is applied when you return to an inactive review. Only the active file header shows the full set of review controls: **Previous / Next Change** and **Diff / Full file** on the same line, after the line counts. The syntax language picker and **Diff options** are at the far right. Older, outdated anchors remain in **Conversation** instead of being moved to a different line.

If a file exceeds the Full file comparison limit, Review shows one read-only source version at a time when available. Use **Before source** or **After source** to switch versions, or **Back to Diff** to return to the changes. The source preview is not a line-by-line comparison.

If a changed GitLab file’s diff was not loaded with the merge request, open the file to automatically compare the MR’s verified base and head versions. This can happen with generated files or when the merge request’s combined patch hits its size limit. The file list fills in verified line counts as each patch becomes available; a dash means the counts aren’t known yet. The recovered Diff can still show changes when Full file can only show one source version at a time. Only the selected file is loaded; the app does not change your checkout. If the comparison cannot be loaded or safely displayed, use **MR Link** to check the file in GitLab.

Use **Filter files by path** above the file tree to narrow the current Changes or All files list without changing the open file. Matching folders expand while filtering; clearing the filter restores your folder state. Locate current file clears a filter and reveals the selected path.

In **Conversation**, supported GitLab discussion image attachments load inline through your existing GitLab CLI sign-in. This requires GitLab 17.4 or newer and access to the project upload; unavailable or oversized images show a reason. No repository checkout is changed.


![Actual MR tab highlight motion in Vertical Light layout](../assets/screenshots/glass-review-light-motion.gif)

![Actual MR tab highlight motion in Compact Dark layout](../assets/screenshots/glass-review-dark-motion.gif)

## Review keyboard controls

Focus the code area (click it or use Tab), then press **Space** for the next change or **Shift+Space** for the previous change. At either boundary the shortcut stays within the active file, including rendered Markdown Diff. The shortcut does not wrap around or take over text inputs and buttons.

Opening a changed file marks its first change. The icon beside the line number follows the change arrows and Space / Shift+Space; a thin stripe indicates a multi-line change. In Split it marks the target side only. Click a code line to focus just that row. Reduce Motion removes the icon’s vertical movement. Hover the icon for the Space and Shift+Space shortcuts.

In Split, drag to select and copy code from one column at a time in both Diff and Full file. Crossing the divider does not select the other side. When both versions have identical text, Split Full file keeps both columns but hides the center divider.


**Option+1/2/3/4** on Mac or **Alt+1/2/3/4** on Windows/Linux selects **Conversation / Commits / Changes / Review**. The Review key is inactive when the tab is unavailable. Hover a section button to see its current binding.

The Review toolbar search icon and **Cmd+F / Ctrl+F** find loaded text in the current section; in Changes they search the visible diff. **Option/Alt+↑ / ↓** moves to the previous/next loaded change in the selected file. **Cmd/Ctrl+Shift+L** toggles the file list. Focus **MR chat** and **Comment box** actions can be found in the command palette and assigned keys. These commands do not submit comments or change review state.

Search highlights stay visible during manual scrolling. Enter / Shift+Enter or the next/previous match buttons move to a result; loading more content does not jump back to it.

Choose the **Search entire MR** link in the find box to open the existing MR-wide search dialog with the same query. **Back to current page search** returns to the original search scope. **Cmd+Shift+F** on Mac (**Ctrl+Shift+F** on Windows/Linux by default) still opens the MR-wide search directly.

**Include unchanged files** extends a global search to unchanged text files at the
exact MR head. It is off by default. Large repositories are scanned in bounded
batches; choose **Continue searching unchanged files** for additional results.
Unavailable or oversized files are reported as incomplete. Unchanged matches
are labeled **Unchanged**, and open the head revision at the matching line.
Minimize the search with the minus button or choose a result to return to Review.
The compact search chips in the toolbar remember each query, case and scope,
results and list position. Start a fresh search with the shortcut or plus button,
restore a saved search from its chip, and close individual searches with X.
Minimized queries highlight matching visible text throughout the same MR
without scrolling the current view. Closing a chip removes its highlights;
changing the MR revision clears its search sessions.

Select a single line of text in the current Review pane before using either shortcut to start with that text in the search field. Without a selection, a new MR-wide search starts empty.

In **Changes**, with the **Single file** icon selected, the file toolbar stays above the current file’s code scrollbar. In **Diff** or **Full file**, a fast scroll stops at the top or bottom of the current file. Pause briefly, then make a new outward trackpad swipe to preview the adjacent filename. Release only when **Release to switch** appears to open the neighbor. Releasing early or reversing springs back without switching. A line-mode mouse wheel switches after three deliberate notches; pixel-mode wheels use the continuous push-and-release behavior. If a short file has no scrollbar, swipe over the code area or the blank space below it, not over the toolbar. Coasting or a slight wobble does not advance the file. The file toolbar and code move together slightly while you push. At the top, continuing upward pulls the toolbar and code down, and the previous file enters from above. At the bottom, continuing downward lifts the viewer and the next file enters from below. Releasing before the hint says **Release to switch**, or reversing even after it appears, makes the viewer spring back and hides the hint, with no progress bar. The next file opens at the top and the previous file opens at the bottom. Choose the **Continuous files** icon beside **Diff / Full file** for continuous scrolling with spacing and sticky file headings. The arrows beside the line counts move within the current file, including **Full file**. Click a path or use the arrows in the file list to switch files directly. In **All files**, an unchanged file opens a read-only preview you can close from its header. Markdown opens in **Preview** by default; use **Source / Preview** in the file header to switch, at the MR head. Exceptionally large Markdown opens in Source; an explicit line link switches to Source. These files do not become part of the MR changes.

![A deliberate Single file push shows the adjacent file and Release to switch cue](../assets/screenshots/review-single-file-release-vertical.webp)

In a changed Markdown file, the compact **Raw / New / Old / Diff** group directly switches between the code diff and rendered versions. The independent choice survives restarts, and defaults to rendered **Diff** when both exact versions exist. If a counterpart is unavailable, the available snapshot is shown without changing the preference. **New** renders the new document at full pane width. When both exact versions are available, choose **Old** or **Diff** to compare aligned rendered blocks side by side (old in red, new in green). Both columns scroll together; drag the divider or focus it and use the arrow keys. Complex blocks may compare as a whole. A deleted file defaults to its previous version if available; a single available snapshot only offers that snapshot.

Click actual text to place a read-only caret in code Diff, Full file, source or rendered Markdown. In split comparisons the caret and keyboard selection/copy stay on the chosen Old or New side; links, images and controls remain interactive.

![Continuous Files with Full file remembered across visible file bodies](../assets/screenshots/review-full-preference-vertical.webp)

![Rendered Markdown Diff with actual caret on New and second changed region marked](../assets/screenshots/review-markdown-preference-vertical.webp)

![Compact dark Full file](../assets/screenshots/review-full-preference-compact.webp)

![Compact dark Markdown Diff](../assets/screenshots/review-markdown-preference-compact.webp)

Markdown **Preview** renders common Mermaid `flowchart` and `graph` fences (nodes, arrows, directions, and branch labels). Unsupported syntax stays visible as source. Switch to **Source** to read the original Markdown.

When an unchanged text file from **All files** is active in **Changes**, the Review search icon or **Cmd/Ctrl+F** searches only that file. Markdown search follows **Source** or **Preview**. **Search entire MR** searches changed files by default.

![Search across the MR’s changed files](../assets/screenshots/review-keyboard-search.webp)

![A minimized search stays in the MR toolbar while reviewing code](../assets/screenshots/review-minimized-search.webp)

In the **Changes** tab of a GitLab MR on origin, supported binary images show directly in Diff. Added or deleted images show only their available side. Choose **Text** or **Image** for SVG. An unavailable or oversized image shows a message instead of an empty viewer.

## Open Jira tickets from a review

Once Jira is connected in **Settings → Jira connections**, keys in the MR title, description, discussion, inline comments, and commits link to Jira without repo configuration. For a key present on more than one site, the matching default wins; without one the key stays plain. Click a ticket key or press Enter on it to open Jira directly in your browser. Hover or move keyboard focus to a key to preview the issue in a larger card that adapts to your window. If Jira provides a parent, choose **Parent ticket** to open it in the same card, then **Back to previous Jira ticket** to return. Long descriptions scroll inside the card; drag its bottom-right corner to resize it, or focus the resize handle and press the arrow keys. The title and **Open in Jira** stay visible. Common Jira formatting, including tables and code, is preserved. Open Jira to view attachments or macros the preview cannot display. Move away or press Esc to dismiss the card. Existing links and code are preserved.

Right-clicking a file in **All files** also works for unchanged files. Use **Copy file path** for a repository-relative path; file history and revision-pinned blame are offered where a repository is available. **Commits → commit details** uses the same rail and can show **All files** when the commit is available locally.

The file toolbar uses compact icon buttons for **Diff / Full file** and **Single file / Continuous files** where available. Hover over the icons to identify the current mode. Use the copy icon beside the file path to copy the complete repository-relative path; the compact language picker and sliders icon open Syntax and Diff options.
Unchanged text files show source line numbers; rendered Markdown and images do not have a source gutter.
Source previews remain read-only. Code uses fixed line numbers and horizontal scrolling; Markdown retains rendered preview, raster images show on a transparency grid with dimensions and fullscreen zoom, and SVG can switch between inert image and text.
Click text to position the source caret. Arrow keys, Home/End and Shift-selection work normally; copy selected code without changing the file.


## AI Review center

Open **Review** to find **Quick Run**, **Latest Review**, and **Review History**.
Select a CLI provider to discover its real Project and Global skills. Run a
skill directly, or create, save, edit and reuse a personal prompt. Suggested
prompts from this MR or your saved checklists can be edited or dismissed without
sending anything. Generate prompt with AI explicitly sends bounded MR metadata to the selected provider; the editable result never runs automatically. Review habits are opt-in and display local skill choices and saved prompts; comments are not imported. The selected skill must be available in the isolated review
checkout; if it cannot be resolved there, the run fails clearly.

Results show actual revision, provider, duration and the files supplied as
review context, not inferred reads or tests. Earlier free-form results are
preserved. In a retained GitLab MR with exact diff refs, structured findings
with exact file, side and line appear as private Changes annotations.
The Findings panel can be closed, and its previous/next buttons navigate
verified findings. **Add review draft** creates a pending local comment only;
the draft is bound to the original comparison and cannot be submitted against
a different comparison. **Ask AI in MR Chat** prepares an editable question
without sending it. The CLI review runner does not expose a resumable provider
session; the chat is a new context, not a claimed resume. Select **Re-check finding** to explicitly send that finding and its exact selected-file patch through the read-only review provider. A separate receipt is saved on the original review; the finding is never resolved or posted automatically. While opted in, personal feedback tracks only local counts for accepted drafts, dismissed findings and edited prompts; inspect or clear these counts in Review habits.

Actual rendered Review center with illustrative data (Compact, Vertical, and dark theme):

![Review center — Compact](../assets/screenshots/ai-review-center-compact-light.webp)

![Review center — Vertical](../assets/screenshots/ai-review-center-vertical-light.webp)

![Review center — Dark](../assets/screenshots/ai-review-center-compact-dark.webp)

![Review center — Horizontal](../assets/screenshots/ai-review-center-horizontal-light.webp)

![Findings in Changes — Compact](../assets/screenshots/ai-review-findings-compact-light.webp)

With keyboard focus in the code diff, **Ctrl+G** opens Go to source line. Pick Before or After and enter an exact painted source line; collapsed or truncated lines require Full file or expanded context. **Option/Alt+Z** toggles Word wrap (also in Diff options), remembered across views. F12 opens the resolved source preview; there is no distinct inline Peek command or per-file Reviewed state yet.

**Workspace Page Tab history:** Cmd+Option+Left/Right on macOS or Ctrl+Alt+[ / ] on Windows/Linux traverses visited workspace tabs (not adjacent tabs or Diff file history). The matching titlebar arrows show the effective shortcuts; Settings → Keyboard can customize or unbind them. Closed tabs are skipped and a new visit clears the forward history.
