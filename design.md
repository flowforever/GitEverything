# GitEverything — Visual design and implementation contract

**Status:** Required for new and modified UI. The reference views approved on 2026-12-26 are the visual acceptance baseline. The final A decision removes the large page titles and explanatory sentences from both My Works and Repositories. Do not silently change a confirmed layout. If a design change is necessary, update the reference, get the new design approved, and implement and verify it in the same change.

本规范是开发约束，不只是视觉建议。后续所有桌面界面使用统一的 Apple-inspired 工作台风格；在保证功能、权限、安全和无障碍的前提下，优先给代码与数据留出空间。先对照各页面的确认图，再开发，最后用应用真实渲染验收。

## 1. Visual language / 视觉体系

- Calm, native macOS-inspired workspace: softly tinted floating navigation, quiet opaque surfaces, subtle rounded panels, restrained accent colors, and compact controls. Use system UI typography (`--font-sans`); reserve monospace for source code, paths, hashes, branch names, and line numbers as appropriate.
- Use the existing active theme and semantic tokens in `src/App.css`, not one-off colors in feature components. Light and White workspace variants share the same geometry; dark mode keeps the same hierarchy. Use the active theme color for selected controls, author and target branch accents. Green is for additions/success, red for deletions/destructive actions, and warning colors for actual warning states; do not overload these colors for decoration. Keep labels/icons in addition to colors.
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

- Horizontal, expanded **Vertical**, and **Compact** are distinct workspace layouts. The switch is always in the top-left position (after the three native macOS window controls when present). Never relocate it by screen or mode. Keep actual native window drag regions on blank space, including a narrow-width drag target, and keep controls clickable. Window title and accessibility identity can exist without a duplicated visual label.
- In Vertical and Compact, page-specific operations begin at the left edge of the **right-hand content panel**, never above the left navigation rail. Keep that alignment while dragging/resizing the rail, switching layouts, changing zoom, switching tabs and resizing the window. The small native drag reservation takes precedence if the native controls are wider than the compact rail.
- Reuse the active `WorkspaceToolbar` host in `VerticalWorkTitleBar`; dock only the active visible page's controls. Ensure the exact same controls, state and handlers remain available inline in Horizontal or standalone windows. Do not render duplicate toolbars or show an inactive panel's controls. Moving the host must preserve retained search instances, text, focus, selection and popup ownership. GPU or CSS animation must not blur controls or overlap old/new screens.
- MR Detail: Conversation / Commits / Changes / Review and search on the left; author, source branch, target branch, Open locally, MR link/copy, and Chat on the right. Source branch truncates first, at the end; title tooltip retains the full value. No separate MR title row. Full title is visible in Conversation and tab preview. Preserve the authorized review/merge controls in Conversation and its metadata, not in another duplicated bar.
- Repo Detail: Changes / Merge Requests / Worktrees / Tags / History and pinned actions on the left; checkout/branch, sync, Tools and utility icons on the right. Preserve configurable tools and provider gates. A repo's tab already represents its identity; do not reserve a second large title row.
- My Works: status, search, Author, Label and applicable queue/filter actions in the aligned top bar; Watch MR and utility actions on the right. **No visible large My Work heading or description**. Start directly with overview cards, scope selectors, and the work list. Provide a semantic hidden heading for screen readers.
- Repositories: Open repository, Clone, Create, Auto Scan and More on the left of the content-aligned bar; repository search on the right. **No visible large Repositories heading or description**. Start directly with repository library and All Worktrees entry/panel. Preserve a semantic hidden heading. Apply the same title omission in Compact.
- Sidebar: Quick search at top, Workspace then collapsible Work queues, Repositories directly below queues, then Open tabs; Help and Settings pinned at the bottom. Selected main navigation item has a soft solid active surface, active document uses its repository accent. No wrapping queue labels; retain preview and keyboard access. Group one Repo with its MRs, Repo tab first. Compact shows recognizable icons or MR number, with preview of full identity. Resize on the edge without visually introducing a thick divider.

## 3. Code Review and Changes / 代码优先

- Same visual system across MR, Repo, Commit Changes and unchanged-file previews; keep the appropriate stage/discard/review permissions and capabilities. Optimize for visible code lines, not decorative space. The left file rail and right panel start at the same y position; preserve their rounded panels and 8 px spacing. Do not leave white strips above code or unneeded blank search rows.
- File tree: VS Code ordering (directories before files, both alphabetical), consistent indentation, thin directory guides only, different open/closed folder icons, GitLab-like file type icons, tail ellipsis, tooltip with full path, tightly spaced `+n`/`-n`, soft selected row (no heavy left rule). All Files uses an icon toggle, no persistent boxed state; unchanged directories do not expand by default. Reveal current file opens only ancestors and scrolls it into view. Preserve existing selection/filter when possible.
- File header: path + Copy icon adjacent, `+n`/`-n`, prev/next change, Diff/Full File icon group, Single/Continuous file icon group, Syntax and options. Use 32 px height. For Markdown, unified Raw/New/Old/Diff group and full-width preview, New default; Diff left/right. Unchanged Markdown opens Preview by default. Do not waste a whole row on search or Markdown toggle.
- Single File edge paging in Repo and MR Changes: the scroll gesture that reaches a file boundary must stop there. After 160ms of quiet, a fresh pixel-mode push of at least 120 normalized pixels across at least 180ms arms the adjacent file. Show “Release to switch” and commit on release; reverse or an insufficient push returns to the current file. Line/page-mode wheels switch after at least three deliberate notches across 180ms. Cap the elastic pull at 36px, rebound within 200ms, respect reduced motion, and never skip multiple files in one gesture. Continuous Files and keyboard navigation are unchanged.
- Code: use proportional UI chrome and monospace code with properly aligned line numbers, selected text/cursor (read-only file contents), syntax highlighting, exact side/revision and search highlights. Use pale semantic backgrounds for diff additions/removals and stronger inline detail. No saturated wall of green for text. In split mode label Before/After, align gutters and rows; don't show a constant center divider for unchanged content where it is not meaningful. Keep natural scrolling, keyboard navigation and existing search instances; search highlighting must not seize scroll position.
- Unchanged, Markdown, SVG, images, binary/unsupported files must retain their proper preview modes, file identity, code navigation where supported, and accessible fallback. Large discussion images use constrained previews with explicit open/zoom; never consume an entire window by default. Never blur file contents, suppress available lines, or fake data to match a screenshot.

## 4. Lists, history and conversations

- My Works shows real overview counts: review requests, authored open MRs, recent repository/agent activity, linked worktrees; use a dash for unknown and `+` for incomplete/capped data. Personal scopes really change the query. Group MRs by repo, use restrained rows with author, lifecycle, pipeline and Updated (timestamp + target branch). Reviewed by me means personal approval or LGTM; formal requirements stay in MR detail, not as an extra list column. Filters, counts and buttons use the same sizes and spacing.
- Repositories: owner groups and pinned filter, repo name, local path, branch, worktree count, last opened, actions. No duplicate heading or redundant row decorations. Use data from registered repos; never substitute invented values. The dedicated All Worktrees manager requirement remains separate: entry opens a workspace tab and manages linked checkouts only; do not silently drop existing worktree access.
- Repo Worktrees: consistent table rows, branch, local path, status, HEAD, last updated and compact action controls. Preserve exact checkout identity, remove confirmation, and AI activity/session linkage. Tags: tag, target commit/message and date; no invented creator or author for tags without data. Repository MR list follows My Works typography and lifecycle semantics.
- History: commit graph reflects real parent OIDs of visible commits (missing parents are incomplete, not fictional links), commit/author/date list with lightweight selection, overview with exact commit message and changed files, parent details and Open commit changes. Back returns to overview. Commit diffs use the shared review surface. MR Commits remains a compact commit list with drill-in to actual changes; do not invent graph relationships from presentation order.
- MR Conversation: repository/MR breadcrumb, title, status and actions aligned; meaningful metadata, restrained Description card, Discussion timeline and readable comments/composer. Separate unrelated sections by spacing/soft surfaces, not repeated borders. Maintain full-width readable Markdown and constrained media thumbnails. Review tab uses the existing provider/model controls and accurate review/security-audit actions; no fake results or calls in previews.

## 5. Liquid Glass controls and dialogs

- Glass is for **menus, popovers, selects, comboboxes and control interaction chrome**, not code, discussion text, large table surfaces or the entire application. Derive tint from the theme (`--ge-glass-background`, `--ge-glass-edge`, `--ge-glass-shadow`); light popup tint is 88% opaque with a subtle sheen. If supported, use `backdrop-filter: blur(18px) saturate(115%)` behind a popup, never `filter: blur()` on foreground text. No scale/translate animations that cause blurry or off-screen panels. Use a crisp opaque fallback and respect reduced transparency and motion. Hover, pressed and keyboard focus states remain clear.
- Confirmations and dialogs center in the visible window, size to content, have a sensible max height and scroll body, and keep header/footer/actions together. No full-height dialog for short confirmation, off-screen controls, blurred text, or giant empty space. Reopen/close/merge/delete retain original safety and permissions. Inspect every dialog class in light/dark and at small window height; portal overlays must not outlive a hidden tab.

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
| MR Review | [View](user-manual/assets/design-reference/mr-review-vertical.webp) | [View](user-manual/assets/design-reference/mr-review-compact.webp) |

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
