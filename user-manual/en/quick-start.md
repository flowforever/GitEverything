# Install, sign in and update

Loading My Works, Repositories and repository details uses the same workspace toolbar, list and panel geometry as the settled page. A neutral skeleton indicates the wait rather than a false zero count or an empty repository.

![My Works loading](../assets/screenshots/loading-mywork.webp)

![Repositories loading in Compact layout](../assets/screenshots/loading-repositories-compact.webp)


![Open, clone, or create a repository](../assets/screenshots/core-repositories.webp)

Download your platform's package under **Assets** on the [official GitEverything release](https://github.com/flowforever/GitEverything/releases/latest). Files ending in `.sig` are updater signatures, not installers.

After installing, look for the Paper Red GitEverything icon: a red branch and a dark AI spark on a warm ivory tile. The icon is the same in light and dark system appearances.

| Platform | Installer |
| --- | --- |
| Mac (Apple Silicon or Intel) | Open the universal DMG and drag the app to Applications. |
| Windows x64 | Run the EXE installer. |
| Linux x86_64 | Make the AppImage executable and launch it. |

The Mac app is ad hoc signed and not Apple-notarized. Windows installers are not Authenticode-signed. Follow your device's security policy rather than disabling system checks. Updater signature verification is separate from operating-system trust.

On macOS, drag the blank space in the title bar to move the main window, even when no repository or review tabs are open.


The workspace, MR and repository tab groups share a restrained theme-aware selection highlight. Page content changes without sliding, scaling text or duplicating screens. Menus and dialogs use subtle anchored motion and keep their keyboard/Escape behavior. System reduced-motion and reduced-transparency preferences are respected.


![Actual workspace tab motion in Light theme](../assets/screenshots/glass-workspace-light-motion.gif)

![Actual workspace tab motion in Dark theme](../assets/screenshots/glass-workspace-dark-motion.gif)

![Actual Light anchored menu](../assets/screenshots/glass-dropdown-light.webp)

![Actual Dark modal while opening](../assets/screenshots/glass-dialog-dark.webp)

## Arrange work tabs

In the collapsed rail, right-click a repository or Review tab and choose **Close Tab**. A normal click only switches tabs. Press **⌘W** on macOS or **Ctrl+W** on Windows/Linux to close the active repository or Review tab, including an unconnected GitLab MR tab while its local-checkout prompt is open.

![Vertical tabs with My Works and its queue selector](../assets/screenshots/vertical-tabs-my-works.webp)

![Collapsed vertical navigation with the MR controls aligned to the workspace](../assets/screenshots/vertical-tabs-review-compact.webp)

![My Works queue menu over Repositories while the sidebar remains collapsed](../assets/screenshots/vertical-tabs-my-works-flyout.webp)

![Expanded Vertical uses the same Work Queues hover popover](../assets/screenshots/vertical-tabs-my-works-flyout-expanded.webp)

[Compact dark queue hover](../assets/screenshots/vertical-tabs-my-works-flyout-compact-dark.webp)

Open tabs belonging to the same remote repository stay together, with its Repo tabs before its MR tabs in all three layouts.

The title bar defaults to horizontal tabs. Use **Use vertical tabs** next to the window controls to move My Works, Repositories, and open tabs to the left. In Vertical and Compact layouts, MR and repository detail, My Works, and Repositories use the window title bar for the active page’s controls, aligned with the content area rather than the navigation rail. The full MR title remains in Conversation and in the tab preview. Hover a repository or MR tab for its full title and path or MR reference. The preview also appears on keyboard focus. My Works and Repositories show their shortcuts. Collapsed repository tabs show the repository’s first letter inside a folder icon; review tabs show a compact MR number. Longer numbers drop the exclamation mark or show their ending digits to fit. The preview always shows the full number. On macOS the empty title bar still moves the window.

Repository names and MR numbers share a fixed accent based on the full remote repository path, not the local clone location. The same accent applies in all three layouts. The active project tab uses a tinted background; tabs without a remote identity stay neutral. Vertical and Compact use a softly tinted floating sidebar instead of a hard divider. Interface text uses the system font, while code stays monospaced. Switching workspace screens replaces the old view without overlapping old and new text.

Each click of the layout button cycles horizontal → expanded vertical → collapsed vertical → horizontal. In both vertical layouts, Work queues use the same hover popover from My Works, with a queue picker in the page toolbar. Manage GitLab connections in Settings. There is no separate arrow or persistent duplicate queue list. The popover is available from any workspace page. Switching layout does not close tabs or reset the current queue or filters. The app remembers the layout and rail width.

The layout button stays at the top left in all three layouts, immediately after the macOS window controls. Its icon shows the current layout. Global search is the magnifier in the right side of the titlebar in all three layouts. Press Cmd/Ctrl+K to search available work, repositories, branches, commits, file paths, committed content and local changes, sessions, extensions, settings and the user guide, as well as commands. Results are grouped and ranked; search uses the added repositories and connected accounts. Source code search is literal (at the current committed snapshot); large changes and provider page limits may yield partial results. Search additional remote pages continues actual GitHub/GitLab work pages and Bitbucket Cloud pull requests (titles, descriptions and metadata), including open, merged and declined PRs. Bitbucket Cloud has no issue tracker. Optionally include discussions. Continue remote pages to search later GitHub comments, review comments, GitLab discussion threads/replies, and published Bitbucket Cloud PR comment pages (excluding pending/deleted comments). Unreadable, changed, oversized or unsupported continuation pages may still be partial; Bitbucket discussion reads advance in bounded waves of pending PRs. Hydrated local sessions support searching prompts/follow-ups/narration with direct turn landing; external CLI histories, every file revision and a complete historical repository index remain outside scope. Settings controls open directly and briefly highlight; hidden or conditional controls may not be available. Use Cmd/Ctrl+P for Quick Open and the contextual search shortcuts for deeper file/changes search. The expanded and compact rails have no duplicate User guide or Settings footer. Open either through the command palette or its shortcut; the macOS application menu also opens Settings. Reopening selects the existing tab. Expanded tabs also separate Workspace and Open tabs. You can also select it directly in **Settings → Appearance → Workspace layout**. Drag the right edge of an expanded vertical
sidebar to resize it. The app remembers the width. In either vertical layout,
hover over **My Works** to reveal its queues. Move straight or diagonally into
the menu to select a queue. Moving away from both dismisses it. Clicking the My Works row only switches to My Works.
Keyboard focus or Right Arrow opens the menu; use the arrow keys and Enter
to select a queue. Escape, an outside click, or opening an MR closes it.

**Team Merge Requests** is the default label-based custom filter. Its existing labels carry over. In My Works, choose **Add filter**, name it, and enter up to six GitLab labels (one per line). A request matches if it has any of those labels. Select a custom queue and choose **Edit filter** to rename, update, or remove it. In Vertical and Compact, **Add filter** is next to the queue picker in My Works.

Page zoom only scales the page content. It does not change the size of the title bar or the vertical sidebar. Cmd/Ctrl + mouse wheel and trackpad pinch do not zoom the page. Two-finger scrolling and the existing zoom in, zoom out, and reset shortcuts still work.

When a vertical tab group has keyboard focus, use Up/Down or Home/End to switch tabs in that group. App-wide next/previous tab shortcuts and **Open in New Window** work in either layout.

## Open a repo and connect a forge

1. Verify system Git with `git --version`, then open or clone a checkout from **Repositories**.
2. For GitLab, run `glab auth login` against the correct instance. Check `glab auth status`.
3. For GitHub, run `gh auth login`. For GitHub Enterprise, use `gh auth login --hostname <host>` matching the remote.
4. For Bitbucket Cloud, configure your account under **Settings → Accounts**. Some features require a repository link or specific host permissions.

![Version and Check for updates in About](../assets/screenshots/core-settings-about.webp)

## Update the stable app

The stable app checks at launch. While it runs, the next check is due after the selected interval has elapsed since the last successful one (four hours by default; change it in **Settings → About**). If the computer sleeps, the app catches up after it wakes or when you return to GitEverything, but it never wakes the computer just to check. A failed check does not reset that interval. Look for **Update available** in the title bar, or use **Settings → About → Check for updates**.

The updater verifies the signed download. On macOS, it opens the DMG and quits the current instance. Drag the new app to Applications and reopen it from there. Verify the version in **About**. Preview and stable use different update channels.
