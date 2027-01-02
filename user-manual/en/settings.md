# Settings, keyboard and navigation

Open **Settings** from the gear, the command palette, or **⌘,** on macOS / **Ctrl+,** on Windows and Linux. All entry points share one Settings tab, including links that go directly to a section. When you switch work tabs, Settings stays open and remembers its section. Close it from the tab or with **⌘W / Ctrl+W** while it is active. If you tab to the close button of an inactive Settings tab and press Enter, focus returns to the selected work tab. Switching away or closing still prompts if there are unsaved changes. The section rail sits directly beneath the app tab bar. The breadcrumb names the selected section without a repeated page heading.

The fixed sidebar groups all sections under **Application**, **Git & tools**, **AI & automation**, and **Help**. If AI features are hidden, the AI group is hidden too. Appearance changes (theme, language, zoom and workspace layout) apply immediately; staged changes such as keyboard bindings show a bottom **Save changes** / **Discard** bar.

![General settings and the settings sidebar (layout reference)](../assets/screenshots/core-settings-general.webp)

| Module | Where to change it |
| --- | --- |
| Behavior and visible features | **General**: for example, hide AI or open copied GitLab MR links |
| Theme and presentation | **Appearance** |
| Models and extensions | **AI**, **Slash Commands**, **MCP Servers**, **Automations** |
| Git and tools | **Accounts**, **Git**, **Syntax**, **External editor**, **Terminal** |
| Notifications, version and diagnostics | **Notifications**, **About**; About checks for updates when opened |

![In-app keyboard shortcut overlay](../assets/screenshots/shortcuts-readable.webp)


## Privacy

GitEverything releases with the analytics removal do not send product usage analytics, session recordings or automatic crash reports. Diagnostics can be exported manually from **About**. Remote operations, update checks, configured AI and service integrations still contact the services they need. **General → Fetch link previews** controls whether hovering or focusing an external link contacts its destination to show a preview. See the [privacy policy](https://github.com/flowforever/GitEverything/blob/master/PRIVACY.md) for details and version scope.

## Workspace layout

In **Settings → Appearance → Workspace layout**, select **Horizontal tabs**, **Expanded vertical tabs**, or **Compact vertical tabs**. This updates the same saved preference as the title-bar layout button. Open tabs, current selections and the expanded rail width are retained. Horizontal tabs fit their icon, title and close control; long active MR titles can expand within a cap, and overflowing tabs scroll horizontally.

Drag the expanded Workspace Sidebar divider to its minimum width to enter Compact Mode. Drag the compact divider outward to expand and keep resizing. The layout switch retains the last expanded width; focus the divider and use Home to collapse, Right to expand, or Left/Right to resize.

![Horizontal workspace: short active MR tab fits its title and close control](../assets/screenshots/workspace-horizontal-short-tab.webp)

[Long active MR, dark mode](../assets/screenshots/workspace-horizontal-long-tab-dark.webp)

## Interface language

In **Settings → Appearance → Interface language**, select **System**, **English**, or **简体中文**. The interface updates once the preference saves; no restart is needed. System selects Simplified Chinese where supported and otherwise uses English. Untranslated app strings stay in English, and the app does not translate native system dialogs, code, branch names, comments, or tool output.

Choose one of **22 themes**: eleven light themes and eleven dark themes, including **Apple Neutral Light** and **Apple Neutral Dark**. New installations default to **Follow system** using the Apple Neutral pair; existing saved themes and remembered choices remain unchanged. The 20 existing palettes keep their accent colors; all built-in themes use a continuous window surface and flat selected document tabs. If you previously selected a white-workspace variant, the corresponding light palette is restored automatically. **Follow system** remembers light and dark choices independently across restarts. Status and diff colors are unchanged.



**Dark theme examples**

![MR Changes · Dark](../assets/design-reference-dark/mr-files-compact.webp)

![Repositories · Rose Dark](../assets/screenshots/repositories-rose-dark.webp)

![My Works · Deep Ocean](../assets/screenshots/mywork-deep-ocean-dark.webp)

![Appearance settings with the theme, Workspace layout, language and zoom controls](../assets/screenshots/core-settings-appearance.webp)

## Keyboard shortcuts

The shortcuts reference uses a dimmed backdrop and keeps shortcut keys visually distinct from action names.

![Keyboard settings for viewing and editing bindings](../assets/screenshots/core-settings-keyboard.webp)

See **Settings → Keyboard** for current bindings. Defaults vary by platform and can be remapped. **⌘W** on macOS and **Ctrl+W** on Windows/Linux close the active repository, Review, or Settings tab by default. The command palette can find an available action and show its current binding. Press **Esc** to dismiss it and return keyboard focus to the control you were using, including a changed-file row or editable field, if it is still available.

**About** shows your version and tooling status. GitEverything checks for updates immediately when you open this page, reusing any check already running. **Check for updates** remains available to retry.

![About with the automatic update interval and installed version](../assets/screenshots/core-settings-about.webp)

In the stable app, use **Automatic update check frequency** on this page to choose 1, 2, 4, 8, or 24 hours. The default is 4 hours. Changes are saved immediately and only affect background checks while the app is running; opening About still checks immediately.

In the stable update dialog, expand **View release notes** to read the releases after your installed version, through the offered update, newest first. The notes load on demand. When the full history is unavailable, the app can show recent releases instead. Use **Open GitHub Releases** for the complete list. Notes do not affect the signed download.

After launching a newer installed stable version, **What's New** opens with changes since the last version that ran, including releases you skipped. **Continue** or close after complete notes load to acknowledge the range; it will not repeat. If the notes are incomplete or unavailable, **Later** dismisses the dialog without marking them read. Retry or reopen from **Settings → About → What's New**. The first observed installation, an unchanged version and a downgrade do not open a new update notice. Previously loaded complete notes remain available offline.

A missing CLI login affects its forge features, but the GitEverything stable updater does not require a `gh` login. See [troubleshooting](troubleshooting.md).

### Diagnostic logs

In **Settings → About → Diagnostic logs**, choose **Last 2 hours**, **Last 24 hours**, or a **Custom range** in local time. Select **Generate log report** and review the plain text, then copy it or save a `.txt` file. You can attach the file to a GitHub issue yourself. GitEverything never uploads or attaches it automatically.

The desktop app retains up to 30 days of selected startup, update, UI-error, and code-navigation events, subject to a storage limit. For Go to Definition, Find References, Quick Open, and Peek, diagnostic records include operation and stage codes, outcomes and failure categories, and bounded timing and read counts when available. The report includes timestamps in UTC, app version, and platform. It contains no raw error messages, credentials, paths, repository or symbol names, API request/response bodies, code, or chat content. Reproduce a navigation failure before generating the report so it includes the latest attempt. Large visible Diff views can also record coarse rendering readiness and bounded elapsed times. An action without a readiness entry can help investigate a freeze, but does not identify its cause. A blocked or terminated renderer may not finish writing its diagnostic event.

## Activity & notifications

Click the **Activity & notifications** bell immediately after Global search at the top-right of the window, in Horizontal, Vertical or Compact layout. The unread badge appears only when there are unread notifications; a small spinner indicates an active task. Hovering does not mark notifications read. Click or use the command palette to open the inbox, and press Escape to dismiss it. There is no separate bottom activity bar. The repository’s own **Notifications…** settings remain available in its Tools menu.

![Activity inbox in Vertical My Works](../assets/screenshots/activity-top-vertical.webp)

![Activity inbox in Compact dark Repositories](../assets/screenshots/activity-top-compact.webp)

![Empty inbox stays reachable in Repo Changes](../assets/screenshots/activity-top-repo.webp)

## Work tab navigation

Press **Cmd+/ / Ctrl+/** (or your configured shortcut), or use the command palette, to see current shortcuts; there is no separate titlebar shortcut icon. Hover a tab or its close button to see its assigned key. Use **Cmd+Shift+[ / ]** on Mac or **Ctrl+Shift+[ / ]** on Windows/Linux to switch work tabs. With focus on a tab, use **← / →**. The app scrolls the selected tab into view. **Cmd+Shift+M / Ctrl+Shift+M** opens **My Works**; **Cmd+T / Ctrl+T** opens **Repositories**. Repository-level **Cmd/Ctrl+number** shortcuts are unchanged.

## Local agent integrations

![Connected agents and the enabled automatic tracking switch in Agent integrations](../assets/screenshots/settings-agent-01543.webp)

In **Settings → Agent integrations**, choose **Connect** for Codex or Claude Code. Review the configuration path and the proposed hooks before confirming. Existing hooks are kept. In Codex, review and trust the installed hook in **Settings → Hooks** (desktop) or `/hooks` (CLI). You can specify a custom Codex Home if the agent uses one. The connection shows the last event only after an opted-in local repository receives real activity. Choose a tracking mode below before running an edit; **Disconnect** removes only the GitEverything hook entries. Automatic setup requires the agent and GitEverything on the same machine. Codex setup is available on macOS, Windows, and Linux. Claude Code setup is available on macOS and Linux.

Under **Tracked repositories**, turn on **Automatically track added repositories** to see edits in your GitEverything repositories and their linked worktrees, including repositories added later. Removing a repository excludes it unless another checkout from that same Git worktree group is still listed. The switch is off by default; turning it off restores your previous manual selections. An edit event never adds a repository.

## Extension platform preview

For extension authors, see the [Extension developer guide](extension-development.md). It describes the integrated Preview source and explicit unavailable runtime/Harness boundaries, not a stable release feature.

The separate refactor Preview's **Settings → Extensions → Host-managed
Harness integrations** lists the fixed OpenCode and Pi Agent readiness entries.
Pi Agent shows **Pi Agent activation unavailable**; it has no executable
integration or default-harness action yet. **Open AI settings** remains the
existing OpenCode configuration entry. Preparing **Local companion context**
uses the native checkout picker only, and expires after ten minutes or window
closure. It does not verify a provider account, establish a connection, launch
a process, or cancel a run. After preparing the context, choose **Refresh Pi
observation** and **Select executable** in the Pi Agent row. The native picker
and a separate **Observe only** confirmation retain metadata for the selected
candidate; they do not certify that it is Pi or its Node dependencies. Refresh
rechecks the exact candidate and checkout. **Revoke Pi observation** removes
that observation. No process, provider or permission is enabled. This section
applies to the isolated Preview, not to the stable version.

In the OpenCode row, **Refresh OpenCode observation**, **Select OpenCode executable**
and **Revoke OpenCode observation** provide the same metadata-only Preview
flow. The native **Observe only** confirmation is independent of Pi; revoking
one does not revoke the other. No Provider verification, connection or run
is authorized, and the existing Core OpenCode integration and AI Settings
remain unchanged.

## Browser Integration

On macOS and Windows, choose **Settings → Browser Integration → Install** for
Chrome or Edge. GitEverything prepares the local extension directory, registers
the native host, copies its path and attempts to open the browser's extension
page. Enable **Developer mode**, choose **Load unpacked**, and select that
folder. No browser store account is needed; a managed browser may block
unpacked extensions. GitEverything does not change browser security policies.

Configured GitLab hosts are enabled by default. The prepared extension asks
for permission for those exact hosts at setup, and connects automatically after
**Load unpacked**. A newly visited MR in a browser tab is sent to GitEverything
once; returning to, refreshing, commenting on or switching views within the
same MR does not send it again. Navigating to another MR sends that MR once.
No popup action is needed for a new MR. **Open MR in GitEverything** still
supports manual handoff, including an already open MR. Turn individual hosts off in
Settings. **Automatically open GitLab MRs** is on by default and brings
GitEverything to the foreground. Enable **Open in background** to avoid switching
apps. MR URLs are canonicalized and sent only to the
local app. No tokens, cookies, page text, source files, or unrelated browsing
history are collected. To prevent repeated handoffs after the browser service
worker idles, the extension keeps a hash of the current MR identity per tab
in browser-session memory only, clearing it when the tab closes or leaves the
MR and when the browser session ends. It does not save or sync MR history.
Non-default service ports are not supported.

After upgrading an older extension or adding a GitLab host, choose **Update
extension**, then reload it in the browser and allow the browser's requested
permissions. Older installations with no selected hosts adopt the new defaults
when the extension is updated; an existing nonempty selection is preserved.
The first update from the old extension also adopts foreground opening; you can
enable background opening again.
Click **Refresh** in Settings to check the last native host contact.
**Disconnect** revokes GitEverything's native host
authorization; remove the extension separately in the browser. The extension
cannot silently install itself or bypass enterprise policies.

## Jira connections

Under **Settings → Jira connections**, select **Add Jira connection** and choose Jira Cloud (site, email and API token) or Jira Data Center (HTTPS base URL such as `https://jira.example.com/jira` and a personal access token). **Test and save** verifies the account and encrypts Jira credentials locally. They remain available after restart. If you previously saved your token in Keychain, open **Edit**, enter the existing token once (and your account email for Jira Cloud), and select **Test and save**. GitEverything does not read or remove old Keychain entries. The encrypted record and its key are stored separately from your settings. Someone with access to both the encrypted record and its separate local key could still read it. Projects are loaded through the API and cached on this device. GitEverything refreshes them every six hours while running and catches up after reopening or waking. **Set as default** breaks ties when more than one connected instance has the same project key. **Disconnect Jira** deletes the saved credential and clears the current account’s issue views. **Remove from list** leaves explicit repository links and their stored credentials intact. Data Center requires direct network or VPN access and trusted TLS; redirects are not followed.
