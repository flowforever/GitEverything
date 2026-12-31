# My Works and Merge Requests

Press **Cmd+R / Ctrl+R** to refresh My Works without losing your place. The existing F5 behavior is unchanged.

![My Works categories, Author and Label, and grouped MRs](../assets/screenshots/core-my-works.webp)

The repository tab opens directly to the search and filter toolbar.

In both Vertical layouts, hover over My Works for the same Work Queues popover,
or click the My Works row to enter the page. Use Right Arrow from the focused
row or use the queue picker in the page toolbar. Moving outside the popover
dismisses it. There is no separate arrow or duplicate inline queue list.

**My Works** combines personal GitHub pull requests and GitLab merge requests across projects. Vertical and Compact layouts place status, search and filter controls in the aligned workspace toolbar; the page begins directly with the existing personal scope filters and work list. Personal scope filters distinguish assigned, reviewing, and authored MRs. It groups personal PRs and MRs by provider, host and repository; team-label matches, custom queues, mentions, To-dos and issues remain GitLab-only. Choose **Work provider** to filter the connected providers. **Settings → General → Include GitHub pull requests in My Works** is on by default. Turn it off and save to stop GitHub work queries and remove its PR rows and counts. Expand a repository group and choose **Load more** at the bottom to fetch up to 200 additional matching rows. Each group has an independent continuation; failures offer Retry and keep loaded rows. The initial discovery list and its totals may be incomplete. Use **Author** or **Label** on the loaded list. **Watch MR** opens the dedicated **Watched** queue. It uses the same repository groups, filters, status tabs and MR list as My Works. Choose **Add Watch**, paste/verify a supported GitLab link and explicitly confirm **Watch MR**. Use **Stop watching** in the queue or row context menu; the popup only adds a watch. Watched items also stay in My Merge Requests.

![Watched queue, light theme](../assets/screenshots/watched-queue-light.webp)

![Add Watch confirmation, dark theme](../assets/screenshots/watch-add-dark.webp)

**Mentioned Me** keeps GitLab's existing mention-record scope, while using
the same grouped MR table, status and pipeline columns, Author/Label filters,
and repository pagination as other MR queues. Collapsing repositories does
not change the table's columns.

![Mentioned Me with the same repository groups, MR columns and status toolbar](../assets/screenshots/core-my-works-mentioned.webp)

[Compact dark view](../assets/screenshots/core-my-works-mentioned-compact-dark.webp)

The GitLab MR list in **My Works** shows **Pipeline** using an icon and short text. In a narrow window it appears under the MR title. A dash means GitLab did not provide a status or the MR has no head pipeline.

**Reviewed by me** appears beside the MR number if your GitLab account
approved the MR or left a recent comment with an LGTM line. Formal approval requirements are shown
in the MR detail. An LGTM comment does not count toward them.

Before the search box, choose **Open**, **Merged**, or **Closed** to filter an MR queue. **Closed** lists MRs closed without merging, including watched MRs in your personal queue. It does not change the Issues or To-dos queues.

**Repo → Merge Requests** is scoped to the selected project. Filter by state, title/number, author, label, or available remote/local scope. The current **Open**, **Merged**, or **Closed** filter is highlighted and marked with a check. **Mine** here means assigned to you or requesting your review, not authored by you. GitHub-only review filters and genuine-fork controls appear only where supported.

**My Works** and **Repo → Merge Requests** show the target branch below the timestamp in **Updated**, when the branch is available. The repository list still shows only the selected project.

The discussion icon beside each MR/PR number shows published inline review threads, matching the MR Detail count. It does not count ordinary comments or draft-only review threads. A dash means the provider could not return a complete count (including unsupported providers), not zero. Clicking a row to open an MR tab leaves no permanent selected-row highlight; keyboard focus and the selected row of an embedded split detail remain available.

![Repository Merge Requests with author, status, updated timestamp and target branch](../assets/screenshots/core-merge-requests.webp)

**Local** appears only when the repository has local pull requests. Otherwise, the provider list stays open under a plain label. Use **New → Local pull request…** even when the Local section is hidden.

Open an issue from **My Works → Issues** to activate its matching Repo tab, switch to **Issues**, and reveal the exact selected issue. A selected issue outside the loaded page or filters is shown separately without changing saved filters. If no matching local checkout can be verified, the app opens the issue in your browser; it does not clone automatically.

![Selected Issue displayed in the repository Issues list and detail pane](../assets/screenshots/core-mywork-issue-revealed.webp)

## Open from a row or a link

A GitLab MR opens in a separate **Review Page** whether you select it from the repository list, **Notifications**, or a related issue or branch. An existing Review tab is focused instead of duplicated. The repository’s **Merge Requests** view stays a list for GitLab MRs. Connect or clone the matching checkout when prompted. GitHub and Bitbucket PRs and local PRs use their respective in-repo details.

Switching back to the app with a copied GitLab MR link can open its review if the host is configured and clipboard access is allowed. If the signed-in account is verified to be neither Author, Assignee nor Reviewer and the MR is open or merged, it may open the same prefilled Add Watch popup. Choose Watch to add it or Not now to dismiss. Clipboard recognition does **not** add it automatically.

![Clipboard Watch confirmation](../assets/screenshots/watch-clipboard-light.webp)

 Configure this behavior under **Settings → General**. Configure **Browser Integration** to open authorized GitLab MRs from Chrome or Edge on macOS and Windows. A new MR arrival in a browser tab brings GitEverything to the foreground and reuses or opens the matching review tab once. Focusing, refreshing or switching views within the same MR does not reopen it; background opening and manual popup handoff remain available. Select an unconnected MR tab to choose a local checkout; nothing is cloned automatically. To close that tab instead, use **⌘W / Ctrl+W** (or your configured Close active tab shortcut) while the connection prompt is open.

### My Works keyboard controls

**Cmd+F / Ctrl+F** focuses search; use **↑ / ↓** to select and **Enter** to open. **F5** refreshes the current queue. By default, My Works uses the **Fetch** binding for this action; set **Refresh My Works** in Keyboard settings to override it. Use the command palette to switch queues, watch an MR, or open the **Author** and **Label** filters.


### Automatic merge

For an eligible open GitHub pull request or GitLab merge request, use **Merge → Auto-merge** and choose an available merge strategy, then explicitly confirm. The hosting provider merges once its required checks and approvals are satisfied; if all checks have already passed it may merge immediately. GitHub's repository setting controls automatic branch deletion; GitLab offers the source-branch option in the confirmation. The current provider status appears beside the Merge control, and **Cancel auto-merge** is available when the provider permits it. A stale or unavailable provider state requires refreshing before trying again. Bitbucket does not offer this action.
