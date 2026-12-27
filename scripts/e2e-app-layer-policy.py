"""Immutable App raw-log requirements, independent of mutable Case registry.
The live artifact auditor must retain exact archive, source, job, suite and log
provenance. These maps cover Linux renderer/contract ONLY.
"""
import json
from types import MappingProxyType

def _markers(case, names, variant):
    return frozenset((case, name, variant) for name in names)

def _titles(path, names):
    return frozenset((path, name) for name in names)

APP_LAYER_RENDERER_POLICY = MappingProxyType({
    "GE-APP-001": MappingProxyType({"profile-startup": _markers("GE-APP-001", (
        "real-app-fresh-profile-git-retry-empty-welcome",
        "real-app-repository-picker-reload-reopen-no-duplicate-recents",
    ), "light/1440")}),
    "GE-APP-002": MappingProxyType({"profile-startup": _markers("GE-APP-002", (
        "real-app-legacy-alias-pin-worktree-malformed-record-preserved",
        "real-app-corrupt-settings-refuses-alias-overwrite-visible-error",
    ), "dark/1440")}),
    "GE-APP-003": MappingProxyType({"global-workspace": _markers("GE-APP-003", (
        "real-layout-picker-titlebar-pointer-keyboard-and-reload",
        "real-interface-zoom-persist-reload-native-boundary-reset",
    ), "light/1440-to-900")}),
    "GE-APP-004": MappingProxyType({
        "desktop": frozenset(("GE-APP-004", "active-content-fit-close-and-narrow-layout", variant) for variant in (
            "horizontal/light/1440", "horizontal/dark/1440", "horizontal/light/640", "vertical/light/1440", "compact/dark/1440",
        )),
        "global-workspace": _markers("GE-APP-004", ("real-settings-help-tab-dedupe-close-and-selection",), "light/1440-to-900"),
        "profile-startup": _markers("GE-APP-004", ("actual-app-workspace-tabs-open-restore-dedup-close-inactive-glass",), "light/horizontal-compact-vertical"),
    }),
    "GE-APP-005": MappingProxyType({
        "desktop": frozenset(("GE-APP-005", "queue-hover-pointer-keyboard-and-selection", variant) for variant in ("vertical/light", "compact/light", "vertical/dark", "compact/dark")),
        "repo": frozenset(("GE-APP-005", "nested-dialog-select-escape-pointer-release", variant) for variant in ("vertical/light", "compact/dark", "horizontal/dark")),
        "review": frozenset(("GE-APP-005", "review-file-tree-hover-escape-focus-pin-retained-panel", variant) for variant in ("vertical", "compact", "horizontal")),
    }),
    "GE-APP-006": MappingProxyType({
        "repo": frozenset(("GE-APP-006", "detached-repo-compact-frame-and-dock-action", variant) for variant in ("mac/1440", "mac/640", "native/1024")),
        "repo-window": _markers("GE-APP-006", (
            "real-detached-repository-boot-wrong-checkout-refused",
            "real-detached-repository-draft-diff-reload-cancel-retry",
            "real-main-window-wrong-checkout-return-deduplicated-refused",
            "real-main-recovered-return-restores-exact-checkout-diff-draft",
        ), "light/1440"),
        "profile-startup": _markers("GE-APP-006", ("actual-detached-mr-close-cancel-dock-selected-file-draft-session",), "light/1440"),
    }),
    "GE-APP-007": MappingProxyType({
        "repo": frozenset(("GE-APP-007", "repo-tab-liquid-glass-transition", variant) for variant in ["vertical/light/pulls", "vertical/light/worktrees", "vertical/light/changes", "compact/dark/pulls", "compact/dark/worktrees", "compact/dark/changes", "horizontal/dark/pulls", "horizontal/dark/worktrees", "horizontal/dark/changes"]) |
            frozenset(("GE-APP-007", "repo-compact-toolbar-and-viewport-fit", variant) for variant in ["tags/1440", "tags/1024", "pulls/1440", "pulls/1024", "worktrees/1440", "worktrees/1024", "history/1440", "history/1024"]) |
            frozenset(("GE-APP-007", "repo-neutral-surface-across-light-palettes", variant) for variant in ["vertical/history", "vertical/changes", "compact/history", "compact/changes"]) |
            frozenset(("GE-APP-007", "repo-rendered-theme-neutral-contrast-diff-geometry", variant) for variant in ["vertical/history/light", "vertical/history/light-white", "vertical/history/dark", "vertical/history/slate", "vertical/changes/light", "vertical/changes/light-white", "vertical/changes/dark", "vertical/changes/slate", "compact/history/light", "compact/history/light-white", "compact/history/dark", "compact/history/slate", "compact/changes/light", "compact/changes/warm-paper", "compact/changes/mist-blue", "compact/changes/sage", "compact/changes/soft-lavender", "compact/changes/teal", "compact/changes/indigo", "compact/changes/amber", "compact/changes/rose", "compact/changes/ink-gray", "compact/changes/light-white", "compact/changes/warm-paper-white", "compact/changes/mist-blue-white", "compact/changes/sage-white", "compact/changes/soft-lavender-white", "compact/changes/teal-white", "compact/changes/indigo-white", "compact/changes/amber-white", "compact/changes/rose-white", "compact/changes/ink-gray-white", "compact/changes/dark", "compact/changes/slate", "compact/changes/warm-graphite", "compact/changes/deep-ocean", "compact/changes/smoked-violet", "compact/changes/teal-dark", "compact/changes/indigo-dark", "compact/changes/amber-dark", "compact/changes/rose-dark", "compact/changes/ink-gray-dark"]),
        "global-workspace": frozenset(("GE-APP-007", "real-scheme-setting-persist-reload-dark-help-contrast-and-light-return", variant) for variant in ["dark/900"]),
        "desktop": frozenset(("GE-APP-007", "workspace-glass-popover-dropdown-and-reduced-motion", variant) for variant in ["horizontal/light/motion", "vertical/light/motion", "compact/dark/motion", "vertical/dark/motion", "compact/light/reduced"]) |
            frozenset(("GE-APP-007", "desktop-rendered-theme-neutral-contrast-geometry", variant) for variant in ["mywork/compact/light", "mywork/compact/warm-paper", "mywork/compact/mist-blue", "mywork/compact/sage", "mywork/compact/soft-lavender", "mywork/compact/teal", "mywork/compact/indigo", "mywork/compact/amber", "mywork/compact/rose", "mywork/compact/ink-gray", "mywork/compact/light-white", "mywork/compact/warm-paper-white", "mywork/compact/mist-blue-white", "mywork/compact/sage-white", "mywork/compact/soft-lavender-white", "mywork/compact/teal-white", "mywork/compact/indigo-white", "mywork/compact/amber-white", "mywork/compact/rose-white", "mywork/compact/ink-gray-white", "mywork/compact/dark", "mywork/compact/slate", "mywork/compact/warm-graphite", "mywork/compact/deep-ocean", "mywork/compact/smoked-violet", "mywork/compact/teal-dark", "mywork/compact/indigo-dark", "mywork/compact/amber-dark", "mywork/compact/rose-dark", "mywork/compact/ink-gray-dark", "mywork/vertical/light", "mywork/vertical/light-white", "mywork/vertical/dark", "mywork/vertical/slate", "repositories/compact/light", "repositories/compact/warm-paper", "repositories/compact/mist-blue", "repositories/compact/sage", "repositories/compact/soft-lavender", "repositories/compact/teal", "repositories/compact/indigo", "repositories/compact/amber", "repositories/compact/rose", "repositories/compact/ink-gray", "repositories/compact/light-white", "repositories/compact/warm-paper-white", "repositories/compact/mist-blue-white", "repositories/compact/sage-white", "repositories/compact/soft-lavender-white", "repositories/compact/teal-white", "repositories/compact/indigo-white", "repositories/compact/amber-white", "repositories/compact/rose-white", "repositories/compact/ink-gray-white", "repositories/compact/dark", "repositories/compact/slate", "repositories/compact/warm-graphite", "repositories/compact/deep-ocean", "repositories/compact/smoked-violet", "repositories/compact/teal-dark", "repositories/compact/indigo-dark", "repositories/compact/amber-dark", "repositories/compact/rose-dark", "repositories/compact/ink-gray-dark", "repositories/vertical/light", "repositories/vertical/light-white", "repositories/vertical/dark", "repositories/vertical/slate"]),
        "review": frozenset(("GE-APP-007", "mr-real-tab-glass-transitions", variant) for variant in ["vertical/light", "compact/dark", "horizontal/dark"]) |
            frozenset(("GE-APP-007", "mr-rendered-theme-neutral-contrast-diff-geometry", variant) for variant in ["compact/light", "compact/warm-paper", "compact/mist-blue", "compact/sage", "compact/soft-lavender", "compact/teal", "compact/indigo", "compact/amber", "compact/rose", "compact/ink-gray", "compact/light-white", "compact/warm-paper-white", "compact/mist-blue-white", "compact/sage-white", "compact/soft-lavender-white", "compact/teal-white", "compact/indigo-white", "compact/amber-white", "compact/rose-white", "compact/ink-gray-white", "compact/dark", "compact/slate", "compact/warm-graphite", "compact/deep-ocean", "compact/smoked-violet", "compact/teal-dark", "compact/indigo-dark", "compact/amber-dark", "compact/rose-dark", "compact/ink-gray-dark", "vertical/light", "vertical/light-white", "vertical/dark", "vertical/slate"]),
    }),
    "GE-APP-009": MappingProxyType({
        "desktop": frozenset(("GE-APP-009", "unknown-loading-not-empty-and-stable-geometry", variant) for variant in (
            "mywork/vertical", "repositories/compact", "repositories/vertical", "all-worktrees/horizontal", "repositories/horizontal",
        )),
        "review": frozenset(("GE-APP-009", "real-mr-pending-no-fake-status-and-stable-toolbar", variant) for variant in (
            "conversation/vertical", "commits/compact", "design-diff/vertical", "review-center/compact", "design-diff/horizontal", "detached/horizontal",
        )),
        "repo": frozenset(("GE-APP-009", "repo-loading-no-false-empty-stable-toolbar", variant) for variant in (
            "changes/vertical", "pulls/compact", "worktrees/vertical", "tags/compact", "history/vertical",
        )),
        "profile-startup": _markers("GE-APP-009", ("actual-app-empty-mr-error-retry-out-of-order-tab-isolation",), "light/1440"),
    }),
    "GE-APP-010": MappingProxyType({"global-workspace": frozenset((
        ("GE-APP-010", "real-language-persistence-localized-help-search-narrow-and-return", "light/1440-to-900"),
        ("GE-APP-010", "real-bilingual-online-manual-boundary-localized-topic-and-minimum-width", "zh-CN/en-900-to-640"),
    ))}),
    "GE-NAT-003": MappingProxyType({
        "updater-wake": _markers("GE-NAT-003", (
            "real-updater-wake-native-focus-dedup-saved-frequency",
            "real-updater-offline-backoff-reconnect-replaces-passive-candidate",
            "real-updater-unmount-retires-wake-timer-listeners-resource",
        ), "light/1440"),
        "mr-refresh": _markers("GE-NAT-003", ("actual-browser-offline-no-mr-detail-poll-reconnect-exact-held-comparison",), "split/light"),
        "mr-entry": _markers("GE-NAT-003", ("actual-browser-offline-mywork-no-poll-single-reconnect-held-row",), "dark"),
        "mr-chat": _markers("GE-NAT-003", ("actual-chat-freeze-offline-reconnect-keeps-draft-explicit-resume-one-session",), "light"),
    }),
    "GE-NAT-004": MappingProxyType({
        "profile-startup": frozenset(("GE-NAT-004","actual-app-about-version-change-preserves-persisted-profile-and-worktree",variant) for variant in ["dark/1440"]),
        "stable-updater": frozenset(("GE-NAT-004","actual-about-new-version-only-after-synthetic-install-and-fresh-renderer",variant) for variant in ["light", "dark"]),
    }),
    "GE-NAT-005": MappingProxyType({
        "stable-updater": frozenset(("GE-NAT-005","stable-passive-later-about-no-update-disposes-resource",variant) for variant in ["light", "dark"]) |
            frozenset(("GE-NAT-005","check-failure-generic-error-manual-recovery",variant) for variant in ["light", "dark"]) |
            frozenset(("GE-NAT-005","release-history-bounds-credentials-omit-read-only-disclosure",variant) for variant in ["light", "dark"]) |
            frozenset(("GE-NAT-005","explicit-download-duplicate-resource-bounded-failure-retry",variant) for variant in ["light", "dark"]) |
            frozenset(("GE-NAT-005","upstream-identifier-no-check-no-update-controls",variant) for variant in ["wrong-identifier"]) |
            frozenset(("GE-NAT-005","stable-success-no-repeat-install-or-auto-restart-new-version-on-fresh-renderer",variant) for variant in ["light", "dark"]) |
            frozenset(("GE-NAT-005","mac-platform-signed-dmg-exact-version-consent-refusal-and-guarded-handoff",variant) for variant in ["deferred/light", "quitting/dark"]),
    }),
    "GE-REP-001": MappingProxyType({
        "desktop": frozenset(("GE-REP-001", check, variant) for check in (
            "real-picker-cancel-invalid-no-row-then-exact-open",
            "real-url-clone-cancel-refusal-and-exact-retry-opens",
        ) for variant in ("vertical/light", "compact/dark")),
    }),

})
APP_LAYER_CONTRACT_POLICY = MappingProxyType({
    "GE-APP-001": (
        _titles("src/test/welcome-layout.test.tsx", (
            "preserves the empty state and leaves the primary actions usable",
        )) |
        _titles("src/test/app-update-removal.test.tsx", (
            "gates the real App until the offline local Git probe succeeds, retries explicitly, and remounts a fresh profile without duplicate probes or repository rows",
        )) |
        _titles("src/test/open-clone-contract.test.tsx", (
            "picker Cancel and invalid folder do not register a checkout; valid retry lands the exact new tab",
        )) |
        _titles("src/test/repository-document-tabs.test.tsx", (
            "opens and reuses a closable tab for each chosen checkout",
            "opens a new Repo on Changes, respects explicit destinations and restores an existing tab",
        )) |
        _titles("src/test/settings-written-publish.test.ts", (
            "keeps case-distinct and linked directories on registration and reopen",
        )) |
        _titles("src/test/last-checkout-store.test.ts", (
            "round-trips a worktree landing under its identity",
            "records a main landing too",
            "re-reads after a failed first load",
        )) |
        _titles("src/test/reopen-redirect.test.tsx", (
            "reopens the remembered worktree from the welcome screen",
            "opens main when a different repo now lives at the remembered path",
            "a newer click retires a redirect still waiting on readiness, which records and re-reads nothing",
        ))
    ),
    "GE-APP-002": (
        _titles("src/test/profile-settings-contract.test.ts", (
            "heals missing preferences and malformed optional list entries without rewriting the legacy settings or altering exact saved repositories",
            "refuses nonempty truncated or unreadable settings before staging any mutation and recovers only after a valid reread",
            "rolls a failed forced save back to the last valid disk snapshot without publishing a failed alias or clearing sibling records",
            "bootstraps a provably absent settings file without discarding the existing in-memory snapshot or other saved keys",
        )) |
        _titles("src/test/last-checkout-store.test.ts", (
            "skips malformed entries without blanking the rest",
            "leaves the snapshot alone when the save fails",
            "keeps an existing record's mainPath when the list read fails",
            "resolves through a failed re-read, keeping the snapshot, and recovers",
        ))
    ),
    "GE-APP-003": (
        _titles("src/test/workspace-layout-picker.test.tsx", (
            "selects the existing layout and synchronizes the titlebar cycle with persisted choices",
            "keeps the selected mode in this window and logs a bounded storage failure",
        )) |
        _titles("src/test/work-document-tabs.test.tsx", (
            "remembers a keyboard-adjusted width without losing it when collapsed",
        )) |
        _titles("src/test/appearance-zoom.test.tsx", (
            "drives the controller with the settings source",
            "blocks zoom in at the display's maximum with its own reason",
            "keeps Reset live for a clamped saved level, as Ctrl+0 does",
        )) |
        _titles("src/test/zoom-controller.test.ts", (
            "counter-scales only window chrome after native zoom is applied",
            "applies the mirror before the store answers, then reconciles",
            "persists the saved level when a monitor hop clamps after keyboard zoom",
            "rolls the cache and saved level back when a write rejects",
        )) |
        _titles("src/test/zoom-settings-draft.test.tsx", (
            "a form Save carries the live zoom, not the seed-time one",
        ))
    ),
    "GE-APP-004": (
        _titles("src/test/work-document-tabs.test.tsx", (
            "opens once, keeps its entry on another work tab, and closes without changing the current view when inactive",
            "opens once, survives switching tabs, participates in cycling and closes independently",
            "leaves MR tabs open when switching between the chooser and My works",
            "reuses the same MR document after switching queues and closes only its active identity",
            "closes through the existing shortcut and restores the active MR",
            "uses the normal leave guard for the close shortcut and returns to the active review",
        )) |
        _titles("src/test/repository-document-tabs.test.tsx", (
            "opens and reuses a closable tab for each chosen checkout",
            "restores each repository tab's selections and navigation history",
            "closes a background repository without moving the focused tab",
            "closes active repository tabs through their ordered neighbors, then home",
            "drops a pending repository activation after a newer navigation",
        ))
    ),

    "GE-APP-005": (
        _titles("src/test/work-document-tabs.test.tsx", (
            "restores keyboard focus when the inactive Settings close button is removed",
            "does not let navigation keys on a close button activate a fixed tab",
            "does not open the compact queue menu from pointer focus or a click",
            "keeps a hovered menu usable without letting icon focus pin it",
            "keeps the portalled queue reachable during a slow diagonal move",
            "still opens the compact queue menu with the keyboard",
            "dismisses the compact queue menu on an active or different MR and outside press",
            "separates work and document navigation and moves through tabs with up/down",
        )) |
        _titles("src/test/repo-global-search.test.tsx", (
            "keeps the actual repository file tree toolbar in a hover popover, with its retained commit form",
            "restores focus on Escape and pins the real sidebar without remounting or changing the repository section",
        )) |
        _titles("src/test/pr-files-tree.test.tsx", (
            "keeps the actual filter and rows attached when collapsed; the hover flyout exposes the real toolbar and Escape closes it",
        ))
    ),
    "GE-APP-006": (
        _titles("src/test/repo-window-lifecycle.test.tsx", (
            "waits for native ready before relinquishing, then returns the newer draft once",
            "restores the source draft if the native window cannot activate",
            "waits for the Settings leave decision before focusing the owner on Changes",
            "lands on Changes in the existing detached window and preserves the draft after a refused return",
            "recovers an in-flight return while the main store remounts",
        )) |
        _titles("src/test/repo-window-store-handoff.test.ts", (
            "relinquishes only the chosen background checkout",
            "does not remove a tab if the move is refused or the tab kind mismatches",
            "restores the transferred view, but never applies that view to another checkout",
            "imports draft changes only when the owning checkout accepts the landing",
            "recovers a local snapshot only for the registered window and checkout",
        )) |
        _titles("src/test/review-window-handoff.test.ts", (
            "transfers only the chosen review's draft, file, scroll, and selected chat",
            "protects a running agent channel during handoff",
            "focuses the one detached owner regardless of URL case until it closes",
            "restores the detached owner while Settings is dirty, then docks on retry",
            "docks the exact selected MR revision and file with its draft and native session",
            "closing the detached MR returns its private draft and selected session without moving the active sibling",
            "keeps the detached owner during warm-up and restores it after a superseded move",
            "waits for the deferred WebView transition before releasing the selected MR",
            "does not switch pages when moving a background MR",
        ))
    ),
    "GE-APP-007": (
        _titles("src/test/theme-preferences.test.ts", (
            "lists ten light, ten independent white workspace and ten dark presets",
            "shares Classic White surfaces and changes only first-group accent tokens",
            "keeps every white-workspace surface neutral except the navigation tint",
            "shares neutral dark workspace surfaces and retains every accent identity",
            "changes only the chosen family and does not overwrite either on Follow system",
            "follows the OS using each remembered palette on startup and on changes",
            "restores a new white workspace and dark pair after restarting",
        )) |
        _titles("src/test/glass-motion.test.tsx", (
            "keeps a single decorative layer, real labels and focus; no duplicate controls",
            "fades only the existing content node after navigation and cancels a superseded animation",
            "does not animate routed content when reduced motion is requested",
        ))
    ),
    "GE-APP-009": (
        _titles("src/test/workspace-loading.test.tsx", (
            "uses the requested conversation shape with no fake data or write controls",
            "uses the requested commits shape with no fake data or write controls",
            "uses the requested files shape with no fake data or write controls",
            "uses the requested review shape with no fake data or write controls",
            "does not allocate a second rail when the saved file sidebar is collapsed",
        )) |
        _titles("src/test/diff-pane-fallback.test.tsx", (
            "GitDiffView keeps its blank fallback (its hosts draw their own headers)",
        )) |
        _titles("src/test/attachment-pr-view.test.tsx", (
            "keeps the compact title controls in place while the MR is loading",
            "shows a first-load MR error as retryable and replaces it with the exact pending frame before a successful response",
            "never paints a slow superseded MR response over the newer exact selected MR after its content is visible",
            "discloses unknown reviewer and approval reads and never treats unknown pipeline as success or known empty",
        )) |
        _titles("src/test/repo-list-worktrees.test.tsx", (
            "shows loading until the local read answers",
            "shows a local-read failure and offers Retry",
            "explains an empty worktree list without guessing a main checkout",
        )) |
        _titles("src/test/repo-lens-state.test.tsx", (
            "answers on a new observer over stale cached reads, before they settle",
            "has not answered while a lens input has nothing cached",
        )) |
        _titles("src/test/mywork-background.test.tsx", (
            "automatically refreshes stale visible My Work on focus without replacing the filter or old rows",
            "does not let a failed background category blank the selected list",
            "keeps work actions in the filter toolbar and discloses partial results there",
        )) |
        _titles("src/test/mywork-github-pagination.test.tsx", (
            "does not restore a late page if the selection switches away and back",
        )) |
        _titles("src/test/pr-full-file-loading.test.tsx", (
            "shows native pair loading explicitly with one filename until both versions arrive",
            "shows MR head preparation explicitly before requesting the native pair",
        ))
    ),
    "GE-APP-010": (
        _titles("src/test/app-language.test.tsx", (
            "changes the mounted UI and lang only once the store commits",
            "does not change the UI when the settings write fails",
        )) |
        _titles("src/test/help-screen.test.tsx", (
            "groups topics, searches article content and restores navigation when cleared",
        )) |
        _titles("src/test/help-content.test.ts", (
            "uses unique section IDs and current branding",
            "makes current workflows independently discoverable",
            "resolves shortcut and inline AI tokens in every section",
        ))
    ),

    "GE-NAT-003": (
        _titles("src/test/preview-update.test.tsx", (
            "uses the saved interval for the background check after wake",
            "reveals a passive reminder at four hours, handles offline checks, and clears its timer",
            "checks once on overdue focus after sleep and resets the interval on success",
            "recovers on the next clock poll without focus and keeps the saved success on failure",
            "coalesces repeated manual checks but reports their result",
        )) |
        _titles("src/test/watch-pr-heads.test.tsx", (
            "never reads an inherited member as the tip of a head named like an Object.prototype key",
            "pins, with no fix to revert: a tips read that rejects after a success fires nothing more",
            "a first tips read that rejects fires nothing and reads once per poll",
            "pauses hidden-window polling and coalesces simultaneous wake and reconnect into one exact local tip read",
        )) |
        _titles("src/test/compare-remote-panel.test.tsx", (
            "parks an offline pick and re-fires it once on reconnect",
        )) |
        _titles("src/test/mywork-background.test.tsx", (
            "automatically refreshes stale visible My Work on focus without replacing the filter or old rows",
        )) |
        _titles("src/test/agent-session-resume.test.ts", (
            "resumes a specific host thread",
        )) |
        _titles("src/test/mr-chat-persistence.test.ts", (
            "restores the same MR/native session and marks an interrupted turn idle",
            "reloads acknowledged follow-ups without reviving the live steering handle",
            "merges another window's sessions when saving a completed current chat",
        )) |
        _titles("src/test/mr-chat-recovery.test.ts", (
            "recovers only once when an invocation rejects with the exact missing-thread error",
            "waits for the rejected channel to settle and ignores its late events during recovery",
            "rebuilds saved Codex messages without resuming an unrelated last thread when no ID was persisted",
        ))
    ),
    "GE-NAT-005": (
        _titles("src/test/preview-update.test.tsx",("checks on launch but waits for a click before downloading and installing","requests the verified macOS handoff and guarded quit only after consent","reports installation errors and lets the user explicitly retry","leaves the macOS app running on open failure, and dismisses into quit guidance if the guard defers exit","allows only the separate fork stable app in fork stable mode","dismisses with Later, suppresses the same version on remount, and allows an explicit recheck","coalesces repeated manual checks but reports their result","ignores an unavailable feed without showing an install option","loads the offered release range only when expanded without blocking download","reveals a passive reminder at four hours, handles offline checks, and clears its timer","keeps a running stable installer non-dismissible and a successful handle restart-only without repeating checks or downloads","keeps the reminder after Later and hands off the signed Mac installer only on Download","does not query or show a manual check when unsigned builds disable updates","never checks in a browser","never checks a stable app even when mounted","loads recent public notes through native HTTP when GitHub rate-limits the update popup","offers the same collapsed release notes from the passive title-bar reminder",)) |
        _titles("src/test/app-update-removal.test.tsx",("checks at launch, on every About entry, and on manual retry",)) |
        _titles("src/test/release-history.test.ts",("applies exact version bounds across pages regardless of publication order","rejects an invalid or non-increasing range before sending a request",))
    ),
    "GE-NAT-006": (
        _titles("src/test/repo-window-store-handoff.test.ts", (
            "restores the transferred view, but never applies that view to another checkout",
            "imports draft changes only when the owning checkout accepts the landing",
            "recovers a local snapshot only for the registered window and checkout",
        )) |
        _titles("src/test/last-checkout-store.test.ts", (
            "writes in landing order even when an earlier list read settles last",
            "skips a write when another instance recorded a newer landing",
        )) |
        _titles("src/test/repo-profile-migration-contract.test.ts", (
            "migrates exact registered repository identity and Review records while preserving newer collisions Watch preferences and saved MR session",
            "preserves unreadable and failed-save store snapshots while migrating healthy sibling stores without an unlocked or duplicate migration write",
        )) |
        _titles("src/test/profile-settings-contract.test.ts", (
            "refuses nonempty truncated or unreadable settings before staging any mutation and recovers only after a valid reread",
            "rolls a failed forced save back to the last valid disk snapshot without publishing a failed alias or clearing sibling records",
        )) |
        _titles("src/test/settings-written-publish.test.ts", (
            "keeps watched merge requests saved after a bulk settings snapshot was taken",
        )) |
        _titles("src/test/mr-chat-persistence.test.ts", (
            "merges another window's sessions when saving a completed current chat",
            "preserves a newer transcript from another window when an unrelated local chat changes",
            "refuses to write over a top-level format it cannot read",
        )) |
        _titles("src/test/review-window-handoff.test.ts", (
            "docks the exact selected MR revision and file with its draft and native session",
            "closing the detached MR returns its private draft and selected session without moving the active sibling",
        )) |
        _titles("src/test/deleted-branches-relocate.test.ts", (
            "lists and folds the record a relocate left under the raw path when the identity failed",
        ))
    ),
    "GE-REP-001": (
        _titles("src/test/repo-list-worktrees.test.tsx", (
            "keeps row order and blocks competing opens while exact navigation is pending",
        )) |
        _titles("src/test/repo-list-reopen-rows.test.tsx", (
            "offers Open in main workspace first on a hinted row's menu, acting on the right-clicked row",
            "asks about no path once the menu's row left recents",
        )) |
        _titles("src/test/open-clone-contract.test.tsx", (
            "picker Cancel and invalid folder do not register a checkout; valid retry lands the exact new tab",
            "actual URL clone rejects failure and invalid result without registering; exact retry records and lands once",
        ))
    ),

})

def app_layer_renderer_policy(env):
    if env.get("level") != "renderer-e2e" or env.get("platform") != "linux":
        return None
    p = APP_LAYER_RENDERER_POLICY.get(env.get("caseId"))
    return dict(p) if p else None

def app_layer_contract_policy(env):
    if env.get("level") != "contract" or env.get("platform") != "linux":
        return None
    return APP_LAYER_CONTRACT_POLICY.get(env.get("caseId"))

def verify_app_layer_raw_renderer_log(env, suite_name, log_text):
    policy = app_layer_renderer_policy(env)
    assert policy is not None and suite_name in policy
    expected = policy[suite_name]
    found = []
    prefix = "GE_RENDERER_CHECK "
    for line in log_text.splitlines():
        if not line.startswith(prefix):
            continue
        row = json.loads(line[len(prefix):])
        if row["id"] != env["caseId"]:
            continue
        assert set(row) == {"id", "check", "variant"}
        found.append((row["id"], row["check"], row["variant"]))
    assert len(found) == len(expected) and set(found) == expected, "Missing/duplicated/incorrect raw App Case marker"
