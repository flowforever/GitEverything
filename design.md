# GitEverything — Visual design and implementation contract

**Status:** Required for new and modified UI. The reference views approved on 2026-12-26 are the visual acceptance baseline. The final A decision removes the large page titles and explanatory sentences from both My Works and Repositories. Do not silently change a confirmed layout. If a design change is necessary, update the reference, get the new design approved, and implement and verify it in the same change.

本规范是开发约束，不只是视觉建议。后续所有桌面界面使用统一的 Apple-inspired 工作台风格；在保证功能、权限、安全和无障碍的前提下，优先给代码与数据留出空间。先对照各页面的确认图，再开发，最后用应用真实渲染验收。

## 1. Visual language / 视觉体系

- Calm, native macOS-inspired workspace: softly tinted floating navigation, quiet opaque surfaces, subtle rounded panels, restrained accent colors, and compact controls. Use system UI typography (`--font-sans`); reserve monospace for source code, paths, hashes, branch names, and line numbers as appropriate.
- Use the existing active theme and semantic tokens in `src/App.css`, not one-off colors in feature components. Light and White workspace variants share the same geometry; dark mode keeps the same hierarchy. Use the active theme color for selected controls, author and target branch accents. Green is for additions/success, red for deletions/destructive actions, and warning colors for actual warning states; do not overload these colors for decoration. Keep labels/icons in addition to colors.
- All 20 Light and White Workspace themes share the same neutral canvas, titlebar, file-tree, History, table/group header, border and control surfaces. Keep color only in accent/action/selection tokens and the optional softly-tinted floating workspace rail. Never propagate a theme's tinted sidebar palette into secondary panels, separators or entire toolbars. Status and Diff semantic colors remain independent. Verify every theme identity and actual light-mode rendering (especially the red white-workspace variant).
- Dark themes likewise share a calm neutral workspace ramp; Slate is a distinct cool neutral ramp. Dark theme hues are restrained to the floating rail and active/accent controls. Dark Diff rows use distinct semantic green/red surfaces, stronger gutters and intraline highlights; verify exact production vendor stylesheet, readable syntax and line numbers. Audit both Vertical and Compact for every MR/Repo tab, My Works and Repositories.
- Loading skeletons must use the same active workspace toolbar, content panel, compact titlebar, tab selection, table columns, file-rail width/collapse state and row rhythm as the loaded view. Keep neutral, subtly rounded placeholders derived from the theme; never fabricate an Open/Draft badge, counts, permissions, merge/checkout actions, code or diff data. Real navigation/filter controls may remain when their action is safe; hold data-dependent actions until the read settles. Use one loading announcement, aria-busy, and reduced-motion-safe placeholders; delay fast local diff placeholders to avoid flashing.
- A single visual boundary per surface. Remove abrupt title-bar bottom lines, long vertical navigation dividers, heavy panel borders, duplicate separators and nested white rectangles. Use spacing, surfaces and soft shadows instead. Retain subtle table separators, necessary resize targets, thin file-tree guides and meaningful diff boundaries. Do not remove an interaction affordance merely to hide a border.
- The UI must feel consistent across pages. Reuse shared buttons, selects, dialog components, file-list rows, diff controls and semantic badges; avoid inventing a second control system for another page. Preserve accessibility names, keyboard shortcuts and native context menus. Do not modify vendored `src/components/ui/` primitives; use shared theme CSS or call-site components.

### Geometry tokens (CSS pixels, at normal chrome zoom)

| Item | Required value / behavior |
| --- | --- |
| Window titlebar | 38 px tall; one row, no repeated product/page title; native traffic lights and drag space preserved |
| Primary page toolbar | 32 px control height, 7 px radius (`--ge-toolbar-height`, `--ge-control-radius`); segments share one rail and have matched inner heights |
| MR navigation | 36 px, full-width single row; controls do not wrap |
| Diff file toolbar | 32 px (path, copy, counts, navigation, display options on one row) |
| Floating navigation | 16 px outer radius (`--ge-rail-radius`), restrained shadow; 10 px left / 9 px right / 6 px top / 10 px bottom gaps at normal width |
| Compact rail | 58 px content width; same position, icon hit targets, hover and focus behavior as Vertical |
| Content panel | 12 px radius (`--ge-panel-radius`); 8 px workbench split gap, clip the pane background/content to its rounded corners without trapping scrolling or portals |
| Popup | 12 px radius, quiet edge and shadow, avoid stacking multiple borders |

Use named tokens for these dimensions. Allow text to truncate and a toolbar to scroll horizontally at constrained widths; do not stretch rows, hide important actions without a reachable overflow entry, or overlap controls. Preserve the user's resizable rail and remembered preferences.

All Files shows a subtle theme-colored changed-descendant count next to each affected directory, recursively aggregated and visible while collapsed. Unchanged directories keep their neutral appearance.

File-list panel resize separators keep an invisible hit area at rest; show the handle only on hover, keyboard focus or active drag. Do not add a full-height line outside the rounded panel.

## 2. Titlebar and navigation / 单行顶栏

- Horizontal, expanded **Vertical**, and **Compact** are distinct workspace layouts. The switch is always in the top-left position (after the three native macOS window controls when present). Never relocate it by screen or mode. Keep actual native window drag regions on blank space, including a narrow-width drag target, and keep controls clickable. Window title and accessibility identity can exist without a duplicated visual label. Detached MR and Repo windows use the same compact one-row toolbar; reserve native traffic lights and a real drag region; the icon-only Move to Main Window action stays at the far right, with the full title in the window accessibility identity and the MR Conversation.
- In Vertical and Compact, page-specific operations begin at the left edge of the **right-hand content panel**, never above the left navigation rail. Keep that alignment while dragging/resizing the rail, switching layouts, changing zoom, switching tabs and resizing the window. The small native drag reservation takes precedence if the native controls are wider than the compact rail.
- Reuse the active `WorkspaceToolbar` host in `VerticalWorkTitleBar`; dock only the active visible page's controls. Ensure the exact same controls, state and handlers remain available inline in Horizontal or standalone windows. Do not render duplicate toolbars or show an inactive panel's controls. Moving the host must preserve retained search instances, text, focus, selection and popup ownership. GPU or CSS animation must not blur controls or overlap old/new screens.
- Global Activity & notifications: one fixed top-right bell immediately before Keyboard shortcuts, in every workspace layout. Keep a fixed icon footprint; show an unread badge only when applicable and a compact active-task indicator. Click/keyboard opens a downward, right-aligned glass popover. Never allocate a bottom strip or duplicate the bell in the Repo toolbar; detached repository windows keep their own top-header anchor. Hover must not mark notifications read.
- MR Detail: Conversation / Commits / Changes / Review and search on the left; author, source branch, target branch, Open locally, MR link/copy, and Chat on the right. Source branch truncates first, at the end; title tooltip retains the full value. No separate MR title row. Full title is visible in Conversation and tab preview. Preserve the authorized review/merge controls in Conversation and its metadata, not in another duplicated bar.
- Repo Detail: Changes / Merge Requests / Worktrees / Tags / History and pinned actions on the left; checkout/branch, sync, Tools and utility icons on the right. Preserve configurable tools and provider gates. A repo's tab already represents its identity; do not reserve a second large title row.
- My Works: status, search, Author, Label and applicable queue/filter actions in the aligned top bar; Watch MR and utility actions on the right. **No visible large My Work heading or description**. Start directly with overview cards, scope selectors, and the work list. Provide a semantic hidden heading for screen readers.
- Repositories: Open repository, Clone, Create, Auto Scan and More on the left of the content-aligned bar; repository search on the right. Keep search position and width stable while typing/highlighting; Enter/Shift+Enter guidance is a tooltip and accessible description, not conditional visible text that reflows the toolbar. **No visible large Repositories heading or description**. Start directly with repository library and All Worktrees entry/panel. Preserve a semantic hidden heading. Apply the same title omission in Compact.
- Sidebar: Quick search at top, Workspace (My Works and Repositories), then Open tabs. Both Vertical and Compact expose Work queues in the same right-side hover/keyboard popover from My Works; no independent chevron or permanently expanded duplicate queue list. A click on My Works enters the page, and its content toolbar always has the selected queue picker (see the actual [expanded hover](user-manual/assets/screenshots/vertical-tabs-my-works-flyout-expanded.webp) and [Compact dark hover](user-manual/assets/screenshots/vertical-tabs-my-works-flyout-compact-dark.webp)); Help and Settings pinned at the bottom. All workspace tabs (My Work, Repositories, Repo, MR, Settings, Help and Worktrees) share the same active-surface rule. Only the current tab has a soft theme-tinted fill; inactive tabs are transparent at rest, and hover/focus feedback is transient. Keep repository-specific icon/number colors independently of selection. In Horizontal, every open tab fits its icon, key/title and close control intrinsically; cap normal tabs at 132 px (MRs at 208 px) and allow an active MR up to 624 px, but never reserve that maximum for a short title. Tail-truncate long titles, preserve close hit targets and let the document rail scroll instead of stretching tabs or shrinking controls. Vertical and Compact retain their fixed rail geometry. See the actual Horizontal titlebar captures for a [short selected MR](user-manual/assets/screenshots/workspace-horizontal-short-tab.webp) and a [long selected MR in dark mode](user-manual/assets/screenshots/workspace-horizontal-long-tab-dark.webp). Do not use a black fill or individual white tiles for fixed navigation entries. No wrapping queue labels; retain preview and keyboard access. Group one Repo with its MRs, Repo tab first. Compact shows recognizable icons or MR number, with preview of full identity. Resize on the edge without visually introducing a thick divider.

## 3. Code Review and Changes / 代码优先

- Same visual system across MR, Repo, Commit Changes and unchanged-file previews; keep the appropriate stage/discard/review permissions and capabilities. Optimize for visible code lines, not decorative space. The left file rail and right panel start at the same y position; preserve their rounded panels and 8 px spacing. Do not leave white strips above code or unneeded blank search rows.
- File tree: VS Code ordering (directories before files, both alphabetical), consistent indentation, thin directory guides only, different open/closed folder icons, GitLab-like file type icons, tail ellipsis, tooltip with full path, tightly spaced `+n`/`-n`, soft selected row (no heavy left rule). All Files uses an icon toggle, no persistent boxed state; unchanged directories do not expand by default. Reveal current file opens only ancestors and scrolls it into view. Preserve existing selection/filter when possible.
- File header: path + Copy icon adjacent, `+n`/`-n`, prev/next change, Diff/Full File icon group, Single/Continuous file icon group, Syntax and options. Use 32 px height. For Markdown, unified Raw/New/Old/Diff group and full-width preview, Diff default when both versions exist; Diff left/right. Both groups remember the last explicit app-wide choice across compatible files, views and restarts, independently of one another. A single available Markdown version is a temporary fallback; never overwrite the saved choice. Continuous Files mounts only active/nearby bodies, with measured placeholders and anchored scrolling; Single File mounts only the current body. Unchanged Markdown opens Preview by default. Do not waste a whole row on search or Markdown toggle.
- Single File edge paging in Repo and MR Changes: the scroll gesture that reaches a file boundary must stop there. After 160ms of quiet, a fresh pixel-mode push of at least 120 normalized pixels across at least 180ms arms the adjacent file. Show “Release to switch” and commit on release; reverse or an insufficient push returns to the current file. Line/page-mode wheels switch after at least three deliberate notches across 180ms. Cap the elastic pull at 36px, rebound within 200ms, respect reduced motion, and never skip multiple files in one gesture. Space and Shift+Space navigate actual changed regions in the active file, including rendered Markdown Diff, without paging at the boundary. Interactive controls retain their native key behavior.
- Code: use proportional UI chrome and monospace code with properly aligned line numbers, selected text/cursor (read-only file contents), syntax highlighting, exact side/revision and search highlights. Use pale semantic backgrounds for diff additions/removals and stronger inline detail. No saturated wall of green for text. In split mode label Before/After, align gutters and rows; don't show a constant center divider for unchanged content where it is not meaningful. Keep natural scrolling, keyboard navigation and existing search instances; search highlighting must not seize scroll position.
- Unchanged, Markdown, SVG, images, binary/unsupported files must retain their proper preview modes, file identity, code navigation where supported, and accessible fallback. Large discussion images use constrained previews with explicit open/zoom; never consume an entire window by default. Never blur file contents, suppress available lines, or fake data to match a screenshot. Text surfaces support real glyph-positioned read-only caret and keyboard selection/copy, with each split side independent. Pure image, binary, links and controls never receive fake text carets. In the Review Changes File navigation toolbar group (all workspace layouts), unmodified Up/Down move between changed files and Left/Right traverse file history only when the group or its arrow buttons hold focus. The file tree retains its own expand/collapse and row focus; read-only code/Markdown retain caret/selection arrows; inputs and modified shortcuts are untouched. Space/Shift+Space remain hunk navigation.

## 4. Lists, history and conversations

- My Works shows real overview counts: review requests, authored open MRs, recent repository/agent activity, linked worktrees; use a dash for unknown and `+` for incomplete/capped data. Personal scopes really change the query. Group MRs by repo, use restrained rows with author, lifecycle, pipeline and Updated (timestamp + target branch). Reviewed by me means personal approval or LGTM; formal requirements stay in MR detail, not as an extra list column. Filters, counts and buttons use the same sizes and spacing.
- Repositories: default Folder Grid, explicit List/Grid preference and folder collapse persisted locally. Grid groups registered checkouts by full normalized local parent directory (one level; same-named folders stay distinct), with compact three-column cards wrapping to two/one columns at narrower library widths. Folder header shows name, path, count, independent collapse; one expand/collapse-all action. Pinned is a single collapsible group at the top in both Grid and List, never a separate filter/tab. Each pinned checkout appears only there, even during recent agent activity, and keeps its live status. The Pinned fold is shared and persisted across layouts; search temporarily expands matching groups. Use the canonical workspace-tab repo color for icon accents. No persistent Current badge or selected card background in Grid: transient hover and keyboard focus only. Shared row actions via hover ellipsis, context menu and keyboard, including linked Worktrees; spatial arrow navigation and Enter/Shift+Enter preserve checkout semantics. List retains owner groups, recent activity, repo name, local path, branch, worktree count, last opened, actions. No duplicate heading or redundant row decorations. Use data from registered repos; never substitute invented values. The dedicated All Worktrees manager requirement remains separate: entry opens a workspace tab and manages linked checkouts only; do not silently drop existing worktree access.
- Repo Worktrees: consistent table rows, branch, local path, status, HEAD, last updated and compact action controls. Preserve exact checkout identity, remove confirmation, and AI activity/session linkage. Tags: tag, target commit/message and date; no invented creator or author for tags without data. Repository MR list follows My Works typography and lifecycle semantics.
- History: commit graph reflects real parent OIDs of visible commits (missing parents are incomplete, not fictional links), commit/author/date list with lightweight selection, overview with exact commit message and changed files, parent details and Open commit changes. Back returns to overview. The History list, commit overview, changed-file list and diff each stay bounded to the viewport and scroll independently, including resized/detached views. A new commit identity resets its overview scroll position. Commit diffs use the shared review surface. MR Commits remains a compact commit list with drill-in to actual changes; do not invent graph relationships from presentation order.
- MR Conversation: repository/MR breadcrumb, title, status and actions aligned; meaningful metadata, restrained Description card, Discussion timeline and readable comments/composer. Separate unrelated sections by spacing/soft surfaces, not repeated borders. Maintain full-width readable Markdown and constrained media thumbnails. Review tab uses the existing provider/model controls and accurate review/security-audit actions; no fake results or calls in previews.

- **Watched** is a dedicated GitLab My Work queue. Use the shared MR table, repository grouping, status/search filters, row opening and Stop watching action. The main **Watch MR** entry navigates to Watched; only **Add Watch** opens a content-sized popup. It contains one URL/Paste field, verified MR preview and explicit Watch/Cancel action, never the management list. If a saved link is temporarily unavailable, offer an inline local removal fallback without inventing MR rows. Keep watched items in My Merge Requests as before.
- Clipboard auto-open may offer the same add-only popup only when a canonical configured GitLab MR matches the exact authenticated account, the open/merged state and complete Author/Assignee/Reviewer role IDs prove nonparticipation, and it is not already watched. Keep existing auto-open and connection behavior; do not stack dialogs or reopen a dismissed suggestion for the same MR/account. Verify account, roles and MR state again at explicit Watch. Off/unsupported/unknown/closed/partial data fails closed for suggestions; no raw clipboard text, credentials or role identifiers enter diagnostics. Decline/cancel must never mutate the watch list. Re-read the current canonical clipboard URL and reject any newer account identity mismatch immediately before the suggestion opens.
- Actual production-browser evidence: [Watched Light](user-manual/assets/screenshots/watched-queue-light.webp), [Watched Dark](user-manual/assets/screenshots/watched-queue-dark.webp), [Add Light](user-manual/assets/screenshots/watch-add-light.webp), [Add Dark](user-manual/assets/screenshots/watch-add-dark.webp), [Clipboard Light](user-manual/assets/screenshots/watch-clipboard-light.webp), [Clipboard Dark](user-manual/assets/screenshots/watch-clipboard-dark.webp). Synthetic fixture data, not native package screenshots.

## 5. Liquid Glass controls and dialogs

- Glass is for **menus, popovers, selects, comboboxes and control interaction chrome**, not code, discussion text, large table surfaces or the entire application. Derive tint from the theme (`--ge-glass-background`, `--ge-glass-edge`, `--ge-glass-shadow`); light popup tint is 88% opaque with a subtle sheen. If supported, use `backdrop-filter: blur(18px) saturate(115%)` behind a popup, never `filter: blur()` on foreground text. No scale/translate animations that cause blurry or off-screen panels. Use a crisp opaque fallback and respect reduced transparency and motion. Hover, pressed and keyboard focus states remain clear.
- **Motion is a shared system, not independent component animation.** One GlassSelection material per workspace/detail tab group translates and interpolates its measured width/height for 200 ms (shared motion selection/easing tokens). The active tab's intrinsic width, title, hit area, keyboard focus and scroll behavior are owned by the original layout; never scale or animate the label, icon or row geometry. Neutral idle tabs are transparent. Use semantic theme accent and a lower dark tint; check contrast over both the resting material and its actual moving position in every palette.
- Page/section switches use a quick, restrained 100 ms opacity fade on existing visible content only. No outgoing root bitmap, no slide, blur, remount/key changes, duplicate screen, or new loading wait. Apply ordered navigation in the interaction itself, without scheduling a skipped native root snapshot. Retain a visited MR Changes panel behind its Activity boundary (effects and portals disconnected while hidden); restore its scroll offset on the same file, reset for a new path or explicit jump. Preserve the ordered transactions and navigation state. Rapid selection changes retarget the same layer; clipping, scrolling, resizing, and native chrome zoom follow actual geometry immediately.
- Anchored dropdowns, selects and popovers use a 170 ms entrance (anchor-side sheen + subtle opacity) and 120 ms exit. The collision-aware position, focus restoration, hover/keyboard/Escape/outside-dismiss behavior, pointer targets and text dimensions remain untouched; no transform or foreground clipping. Modal panel entrance is 200 ms with a separate restrained dim transition. Buttons use a 100 ms inset/shine press response, not a shrunken hit target. Keep editor, large content, native menus and tray/system widgets outside this motion treatment. Under reduced motion disable all geometric/route effects; reduced transparency and unsupported backdrop filters use opaque theme surfaces. Validate stacked popup/dialog focus and actual motion frames in light/white/dark, Vertical/Compact/Horizontal, narrow and wide.
- Confirmations and dialogs center in the visible window, size to content, have a sensible max height and scroll body, and keep header/footer/actions together. No full-height dialog for short confirmation, off-screen controls, blurred text, or giant empty space. Reopen/close/merge/delete retain original safety and permissions. Inspect every dialog class in light/dark and at small window height; portal overlays must not outlive a hidden tab.

### Motion acceptance evidence (production-component Chromium fixtures)

These are real rendered frames, not mockups. Animated samples use eight
captured compositor positions from 0–199 ms (the final frame pauses for
inspection); they are cropped to the relevant controls, not synthesized.
| Interaction | Light | Dark |
| --- | --- | --- |
| Workspace tab material | [Horizontal motion](user-manual/assets/screenshots/glass-workspace-light-motion.gif) | [Vertical motion](user-manual/assets/screenshots/glass-workspace-dark-motion.gif) |
| MR section tab material | [Vertical motion](user-manual/assets/screenshots/glass-review-light-motion.gif) · [Rest](user-manual/assets/screenshots/glass-review-light.webp) | [Compact motion](user-manual/assets/screenshots/glass-review-dark-motion.gif) · [Rest](user-manual/assets/screenshots/glass-review-dark.webp) |
| Dropdown at moving frame | [Light](user-manual/assets/screenshots/glass-dropdown-light.webp) | [Dark](user-manual/assets/screenshots/glass-dropdown-dark.webp) |
| Modal at moving frame | [Light](user-manual/assets/screenshots/glass-dialog-light.webp) | [Dark](user-manual/assets/screenshots/glass-dialog-dark.webp) |

All 30 theme palettes are checked using actual rendered selection/background
colors, including the moving material over neutral labels (minimum 4.5:1).
Check the exact same geometry before/during/after, rapid keyboard switching,
retained filters, anchored popup, nested select/dialog Escape and reduced
motion. Native macOS/Windows compositor and accessibility preference behavior
still require native installed-app verification.

## 6. Confirmed reference views

The 22 baseline views below are actual UI renders with synthetic repository, MR and worktree data. The homepage screenshots incorporate the final headerless A decisions. The sample content is for layout, not a functional specification for actual counts. Both columns matter: a screenshot from one layout is not evidence for the other. Additional screens (Settings, Help, modal dialogs, AI Chat, source preview, tools) follow Sections 1–5 and the same design tokens.

| Surface | Vertical | Compact |
| --- | --- | --- |
| My Works | [View](user-manual/assets/design-reference/mywork-vertical.webp) | [View](user-manual/assets/design-reference/mywork-compact.webp) |
| Repositories | [View](user-manual/assets/design-reference/repositories-vertical.webp) | [View](user-manual/assets/design-reference/repositories-compact.webp) |
| Repo Changes | [View](user-manual/assets/design-reference/repo-changes-vertical.webp) | [View](user-manual/assets/design-reference/repo-changes-compact.webp) |
| Repo Merge Requests | [View](user-manual/assets/design-reference/repo-pulls-vertical.webp) | [View](user-manual/assets/design-reference/repo-pulls-compact.webp) |
| Repo Worktrees | [View](user-manual/assets/design-reference/repo-worktrees-vertical.webp) | [View](user-manual/assets/design-reference/repo-worktrees-compact.webp) |
| Repo Tags | [View](user-manual/assets/design-reference/repo-tags-vertical.webp) | [View](user-manual/assets/design-reference/repo-tags-compact.webp) |
| Repo History | [View](user-manual/assets/design-reference/repo-history-vertical.webp) | [View](user-manual/assets/design-reference/repo-history-compact.webp) |
| MR Conversation | [View](user-manual/assets/design-reference/mr-conversation-vertical.webp) | [View](user-manual/assets/design-reference/mr-conversation-compact.webp) |
| MR Commits | [View](user-manual/assets/design-reference/mr-commits-vertical.webp) | [View](user-manual/assets/design-reference/mr-commits-compact.webp) |
| MR Changes | [View](user-manual/assets/design-reference/mr-files-vertical.webp) | [View](user-manual/assets/design-reference/mr-files-compact.webp) |
| Global Activity & notifications | [View](user-manual/assets/screenshots/activity-top-vertical.webp) | [View](user-manual/assets/screenshots/activity-top-compact.webp) |
| Loading: Conversation / AI Review | [View](user-manual/assets/screenshots/loading-mr-conversation.webp) | [View](user-manual/assets/screenshots/loading-ai-review-compact.webp) |
| Loading: My Works / Repositories | [View](user-manual/assets/screenshots/loading-mywork.webp) | [View](user-manual/assets/screenshots/loading-repositories-compact.webp) |
| MR Review | [View](user-manual/assets/design-reference/mr-review-vertical.webp) | [View](user-manual/assets/design-reference/mr-review-compact.webp) |

### Dark reference views

All eleven workspace surfaces were rendered in both Vertical and Compact using the stable dark theme, including the vendored Diff stylesheet. The colored dark variants share this neutral ramp with their own accent and subtle navigation tint; Slate retains its separate cool neutral ramp. See [dark reference captures](user-manual/assets/design-reference-dark/).

| Surface | Vertical | Compact |
| --- | --- | --- |
| My Works | [View](user-manual/assets/design-reference-dark/mywork-vertical.webp) | [View](user-manual/assets/design-reference-dark/mywork-compact.webp) |
| Repositories | [View](user-manual/assets/design-reference-dark/repositories-vertical.webp) | [View](user-manual/assets/design-reference-dark/repositories-compact.webp) |
| Repo Changes | [View](user-manual/assets/design-reference-dark/repo-changes-vertical.webp) | [View](user-manual/assets/design-reference-dark/repo-changes-compact.webp) |
| Repo Merge Requests | [View](user-manual/assets/design-reference-dark/repo-pulls-vertical.webp) | [View](user-manual/assets/design-reference-dark/repo-pulls-compact.webp) |
| Repo Worktrees | [View](user-manual/assets/design-reference-dark/repo-worktrees-vertical.webp) | [View](user-manual/assets/design-reference-dark/repo-worktrees-compact.webp) |
| Repo Tags | [View](user-manual/assets/design-reference-dark/repo-tags-vertical.webp) | [View](user-manual/assets/design-reference-dark/repo-tags-compact.webp) |
| Repo History | [View](user-manual/assets/design-reference-dark/repo-history-vertical.webp) | [View](user-manual/assets/design-reference-dark/repo-history-compact.webp) |
| MR Conversation | [View](user-manual/assets/design-reference-dark/mr-conversation-vertical.webp) | [View](user-manual/assets/design-reference-dark/mr-conversation-compact.webp) |
| MR Commits | [View](user-manual/assets/design-reference-dark/mr-commits-vertical.webp) | [View](user-manual/assets/design-reference-dark/mr-commits-compact.webp) |
| MR Changes | [View](user-manual/assets/design-reference-dark/mr-files-vertical.webp) | [View](user-manual/assets/design-reference-dark/mr-files-compact.webp) |
| MR Review | [View](user-manual/assets/design-reference-dark/mr-review-vertical.webp) | [View](user-manual/assets/design-reference-dark/mr-review-compact.webp) |

## 7. Required development and acceptance workflow

1. Read this file, `AGENTS.md`, `CLAUDE.md`, and the conventions skill before changing UI. Locate shared components and the matching reference first; do not add page-specific duplicates. Any deliberate layout departure needs a new approved reference.
2. Implement functional UI and keep real data, permission gates, accessibility, keyboard/mouse interactions, saved preferences, and local diagnostics (UI action and API start/outcome, with no sensitive payloads). No fake controls or sample-only content in production. See `AGENTS.md` diagnostics contract.
3. Render the affected actual production screen(s) using synthetic or scrubbed data. Compare side by side to the approved reference at equivalent viewport, theme, state and layout. Inspect geometry, alignment, text truncation, control heights, panel corners, spacing and visible rows. Exercise both Vertical and Compact plus Horizontal for regressions. At minimum verify 1440×900/1000 and 1024×768, light and dark, narrower panes, rail resize, layout and tab transitions, popup open/close, keyboard focus, scroll, persisted search and selection, and actionable hit targets. Use `test/desktop-layout-browser/`, `test/apple-review-browser/` and `test/apple-repo-browser/` as appropriate; record real captures from the fixtures, not a mockup or DOM-edited screenshot. Use the `GE_TITLEBAR_CONFIRM_DIR` and `GE_DESKTOP_CAPTURE_DIR` fixture options for reference refreshes.
4. Run affected tests, `pnpm run checks`, `pnpm test:vitest:full`, the normal type/lint/build checks and relevant native CI. Browser geometry can verify CSS but not native macOS/Windows dragging, rendering, menu sharpness or installed-app behavior; explicitly distinguish these and verify native behavior when possible. Do not mark visual acceptance from passing functional tests alone.
5. Update README, English and Chinese manual, in-app Help, capability catalog, changelog and affected **actual screenshots** in the same PR. Keep the approved design references stable unless the new visual is explicitly approved. Test manual links and docs build; do not claim an approved visual is shipped before the exact release and its assets are verified.

**Review checklist:** no duplicate heading, no operation above the sidebar, all shared controls the same size, no unintended heavy border or blank row, proper panel radius/clip, real content and correct permissions, correct keyboard/scroll behavior, both layouts compared to the reference, screenshots/docs updated, diagnostics and tests verified.

### Collapsed detail sidebars

- MR, repository and commit detail use a single sidebar icon docked at the left of the file header when collapsed. Do not reserve a secondary rail, create a separate toolbar row if a header already exists, or duplicate tree state. Hover/focus reveals the entire retained left panel as a glass popover without reflowing code; click restores the expanded panel. Escape and outside click dismiss the temporary popover.
- Opened Files stays at the bottom of the same tree, independently collapsible with a capped scroll region, count, current file highlight, relative path and individual close. Include manual unchanged previews and Go to Definition targets under exact checkout/snapshot identity. Preserve sidebar toolbar, filter, expanded folders, selection, scroll and applicable commit draft when folding/unfolding.


### System tray activity (macOS / Windows)

Use a compact anchored popover below the macOS menu icon or above the Windows tray when it is near the bottom of the monitor. Clamp to the actual monitor work area and scale; keep a native right-click menu fallback. The popover opens without loading the full workspace, closes on Escape or focus loss, and scrolls within the available height.

Active Worktrees must be first, regardless of date; recent verified Worktrees use a separate local 1h / 4h / Today / 3 days selector, sorted latest first. New open MR groups have a separate 24h / 3 days / 1 week selector. Never infer a fake active edit, count, or age: use verified events and minimal bounded local history. MR rows show the real number, title, project, author, relative creation age, and draft status if known; tail-truncate long text. Row actions resolve current generation and exact checkout/MR identity. Worktree edit-wave notifications must go through existing Agents notification settings, never repeat per file. Use semantic editing status, restrained separators, shared theme tokens, accessible compact targets, and the existing safe Open/Quit commands.


### AI Review center

Prompt generation must be an explicit provider request for the selected exact
MR comparison; bounded metadata is sent, generated output remains an editable
prompt, and it cannot automatically start a review. Review habit suggestions
are opt-in, inspectable local skill/checklist recency, not inferred author
comments or uploaded history. Selected Finding Re-check starts a separate read-only run pinned to the exact retained comparison, supplies the selected file patch, and appends a bounded private receipt to the original review without changing its findings or eligibility. It cannot post or resolve a finding automatically. Opted-in feedback counts record only user-initiated draft acceptance, dismissal, and prompt edits; inspect, disable, or clear them locally. The Ask AI entry creates a new editable MR Chat question and must not imply native provider session resume.

The Review tab has two cards (Quick Run and Latest Review) with a separate
Review History area. Project/global installed skills use the selected CLI's
existing discovery mechanism; a selected skill is revalidated inside the
isolated exact revision. Saved user prompts remain local; suggestions from the
current MR or saved prompts are editable and never sent until Run. Actual
provider output, completed run metadata, and available context coverage are
shown instead of invented activity/reads/tests.

Findings use explicit structured headings. Only exact comparison refs, an
allowed repository-relative path and an actual side/line in its loaded patch
permit a positional annotation. Do not auto-anchor an older or unverified
location. Drafts retain the verified revision and provider-side checks prevent
rebasing them silently; no model-run result is automatically posted. Ask AI
prepares an explicitly editable MR Chat draft; do not claim a resumed provider
session when the review API has no native session identity.

### Review file-view preference, lazy hydration and read-only text verification
Actual production fixture (test/apple-review-browser/check-preferences.mjs),
104 changed files, persistent Full File, rendered Markdown Diff and exact glyph
selection. Compare the active header, visible rows, side-specific caret,
change indicator and pane alignment in both approved layouts:

| Scenario | Vertical | Compact | Horizontal |
|---|---|---|---|
| Full File, continuous | [View](user-manual/assets/screenshots/review-full-preference-vertical.webp) | [View](user-manual/assets/screenshots/review-full-preference-compact.webp) | [View](user-manual/assets/screenshots/review-full-preference-horizontal.webp) |
| Rendered Markdown Diff | [View](user-manual/assets/screenshots/review-markdown-preference-vertical.webp) | [View](user-manual/assets/screenshots/review-markdown-preference-compact.webp) | [View](user-manual/assets/screenshots/review-markdown-preference-horizontal.webp) |

Continuous-file hydration uses one live viewport anchor across layout and
observer callbacks. A fresh wheel takes control; lazy neighboring cards must
not move the landed code or select an offscreen file, including under a
slower renderer. The nested menu exit test checks immediate pointer release
and the actual bounded fade-out, not a fixed wall-clock sleep.

Explicit file-tree navigation animates only the final viewport leg against the
live file-header position, then keeps the actual header aligned through lazy
hydration. A new wheel, pointer or keyboard interaction takes control promptly.
The Chromium fixture also stresses the Markdown tree jump under 4× CPU
throttling, retaining the six successive anchor/visibility checks.

### Host context on declarative extension surfaces

- Enabled, exact-installed declarative Repo and My Work dashboards may show a compact, read-only **Host context** summary next to the package content. Keep the material neutral and opaque (semantic muted background, thin theme border, normal foreground, tabular numerals). No new tab, heading hierarchy, popup, animation or layout dependency on the plugin. This context is clearly labeled as visible only to the user, not shared with the extension.
- Repo shows existing Core Git status file counts (changed, staged, unstaged); a file changed on both sides counts once in the changed total. My Work shows the current painted visible item count after provider/filter/collapse, not an invented result total; hide it for unknown/pending provider data or unsupported queues. A selected extension review profile shows the exact current comparison's known changed-file count only while the selection is still valid. Never show stale or placeholder values as current, and retire the profile scope on comparison changes until the user explicitly reselects.
- Do not add permission grants, guest reads, arbitrary HTML, commands, callback or executable event ingress. A view's immutable registry identity, slot and current host scope must match at render. The host reads existing screen data only, does not start queries to populate a plugin view, and does not transmit repository/account/review data to an extension. Unsupported MR dashboard locations and external-worker ViewModel publication remain unavailable pending an independently authorized and verified native boundary.
