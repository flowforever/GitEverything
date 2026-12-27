// Fixed, reviewed renderer/contract requirements for App startup and layout.
// The caller MUST retain independently verified actual archive SHA, run/job,
// source/landed tree and exact-product/test-only-delta gates. Renderer evidence
// cannot establish a native OS restart, process single-instance, filesystem
// migration, installer or native WebView zoom. Never derive admission from the
// mutable registry or aggregate counts.
import assert from "node:assert/strict";

const rows = (id, suite, names, variant) =>
  Object.freeze(
    names.map((check) => Object.freeze({ id, suite, check, variant })),
  );
const titles = (path, names) =>
  names.map((title) => Object.freeze([path, title]));

export const APP_LAYER_RENDERER_POLICIES = Object.freeze({
  // Actual App source entry (not a welcome component seeded in isolation):
  // missing Git + Retry, empty profile, exact picker/open, persisted recent
  // checkout/reload/reopen, repeat open does not duplicate the row or tab.
  // The separate native matrix still proves actual OS restart/single instance.
  "GE-APP-001": rows(
    "GE-APP-001",
    "profile-startup",
    [
      "real-app-fresh-profile-git-retry-empty-welcome",
      "real-app-repository-picker-reload-reopen-no-duplicate-recents",
    ],
    "light/1440",
  ),
  // Actual legacy profile with optional stores absent and malformed sibling
  // record, restored alias/pin/exact linked worktree and bytes, then a genuine
  // alias dialog save over corrupt/truncated storage visibly fails without
  // writing/clearing the preserved settings. Native on-disk migration remains
  // separate; this renderer layer owns UI recovery and loss prevention.
  "GE-APP-002": rows(
    "GE-APP-002",
    "profile-startup",
    [
      "real-app-legacy-alias-pin-worktree-malformed-record-preserved",
      "real-app-corrupt-settings-refuses-alias-overwrite-visible-error",
    ],
    "dark/1440",
  ),
  // All 3 layout modes, real pointer+keyboard rail resize, collapse/expand
  // and reload width preservation; real zoom settings save, native boundary
  // request, startup/reload chrome compensation and reset.
  "GE-APP-003": rows(
    "GE-APP-003",
    "global-workspace",
    [
      "real-layout-picker-titlebar-pointer-keyboard-and-reload",
      "real-interface-zoom-persist-reload-native-boundary-reset",
    ],
    "light/1440-to-900",
  ),
  // Actual App workspace open/switch/restore/close, real selected panels
  // and transparent inactive wrappers/single glass layer in all three layouts.
  // Intrinsic horizontal content fit and narrow overflow across existing
  // desktop light/dark variants; exact Settings/Help keyboard identity.
  "GE-APP-004": Object.freeze([
    ...[
      "horizontal/light/1440",
      "horizontal/dark/1440",
      "horizontal/light/640",
      "vertical/light/1440",
      "compact/dark/1440",
    ].flatMap((variant) =>
      rows(
        "GE-APP-004",
        "desktop",
        ["active-content-fit-close-and-narrow-layout"],
        variant,
      ),
    ),
    ...rows(
      "GE-APP-004",
      "global-workspace",
      ["real-settings-help-tab-dedupe-close-and-selection"],
      "light/1440-to-900",
    ),
    ...rows(
      "GE-APP-004",
      "profile-startup",
      ["actual-app-workspace-tabs-open-restore-dedup-close-inactive-glass"],
      "light/horizontal-compact-vertical",
    ),
  ]),
  // Real queue hover, keyboard focus/escape/End+Enter and precise selection;
  // real nested modal dismissal; actual MR tree hover, Escape focus restore,
  // Pin, same filter node and content geometry. Not Command Palette focus.
  "GE-APP-005": Object.freeze([
    ...[
      "vertical/light",
      "compact/light",
      "vertical/dark",
      "compact/dark",
    ].flatMap((variant) =>
      rows(
        "GE-APP-005",
        "desktop",
        ["queue-hover-pointer-keyboard-and-selection"],
        variant,
      ),
    ),
    ...["vertical/light", "compact/dark", "horizontal/dark"].flatMap(
      (variant) =>
        rows(
          "GE-APP-005",
          "repo",
          ["nested-dialog-select-escape-pointer-release"],
          variant,
        ),
    ),
    ...["vertical", "compact", "horizontal"].flatMap((variant) =>
      rows(
        "GE-APP-005",
        "review",
        ["review-file-tree-hover-escape-focus-pin-retained-panel"],
        variant,
      ),
    ),
  ]),
  // Actual Repo and MR detached UI handoffs, exact checkout/selected diff,
  // draft and selected AI Session identity, cancellation and confirmed close.
  // Native OS window placement/drag/close and live provider sessions are
  // separate proofs (renderer only synthetic native ownership boundary).
  "GE-APP-006": Object.freeze([
    ...["mac/1440", "mac/640", "native/1024"].flatMap((variant) =>
      rows(
        "GE-APP-006",
        "repo",
        ["detached-repo-compact-frame-and-dock-action"],
        variant,
      ),
    ),
    ...rows(
      "GE-APP-006",
      "repo-window",
      [
        "real-detached-repository-boot-wrong-checkout-refused",
        "real-detached-repository-draft-diff-reload-cancel-retry",
        "real-main-window-wrong-checkout-return-deduplicated-refused",
        "real-main-recovered-return-restores-exact-checkout-diff-draft",
      ],
      "light/1440",
    ),
    ...rows(
      "GE-APP-006",
      "profile-startup",
      ["actual-detached-mr-close-cancel-dock-selected-file-draft-session"],
      "light/1440",
    ),
  ]),
  // Actual product theme sweep: all 30 palette identities on each key
  // compact surface, base Light/Dark variants in vertical/History, real
  // neutral surface, text contrast, geometry and semantic diff assertions.
  // Reduced motion/real glass controls separately exercised. Not an exhaustive
  // pixel-perfect visual approval or native system accent assertion.
  "GE-APP-007": Object.freeze([
    ...[
      "vertical/light/pulls",
      "vertical/light/worktrees",
      "vertical/light/changes",
      "compact/dark/pulls",
      "compact/dark/worktrees",
      "compact/dark/changes",
      "horizontal/dark/pulls",
      "horizontal/dark/worktrees",
      "horizontal/dark/changes",
    ].flatMap((variant) =>
      rows("GE-APP-007", "repo", ["repo-tab-liquid-glass-transition"], variant),
    ),
    ...[
      "tags/1440",
      "tags/1024",
      "pulls/1440",
      "pulls/1024",
      "worktrees/1440",
      "worktrees/1024",
      "history/1440",
      "history/1024",
    ].flatMap((variant) =>
      rows(
        "GE-APP-007",
        "repo",
        ["repo-compact-toolbar-and-viewport-fit"],
        variant,
      ),
    ),
    ...[
      "vertical/history",
      "vertical/changes",
      "compact/history",
      "compact/changes",
    ].flatMap((variant) =>
      rows(
        "GE-APP-007",
        "repo",
        ["repo-neutral-surface-across-light-palettes"],
        variant,
      ),
    ),
    ...["dark/900"].flatMap((variant) =>
      rows(
        "GE-APP-007",
        "global-workspace",
        [
          "real-scheme-setting-persist-reload-dark-help-contrast-and-light-return",
        ],
        variant,
      ),
    ),
    ...[
      "horizontal/light/motion",
      "vertical/light/motion",
      "compact/dark/motion",
      "vertical/dark/motion",
      "compact/light/reduced",
    ].flatMap((variant) =>
      rows(
        "GE-APP-007",
        "desktop",
        ["workspace-glass-popover-dropdown-and-reduced-motion"],
        variant,
      ),
    ),
    ...["vertical/light", "compact/dark", "horizontal/dark"].flatMap(
      (variant) =>
        rows(
          "GE-APP-007",
          "review",
          ["mr-real-tab-glass-transitions"],
          variant,
        ),
    ),
    ...[
      "mywork/compact/light",
      "mywork/compact/warm-paper",
      "mywork/compact/mist-blue",
      "mywork/compact/sage",
      "mywork/compact/soft-lavender",
      "mywork/compact/teal",
      "mywork/compact/indigo",
      "mywork/compact/amber",
      "mywork/compact/rose",
      "mywork/compact/ink-gray",
      "mywork/compact/light-white",
      "mywork/compact/warm-paper-white",
      "mywork/compact/mist-blue-white",
      "mywork/compact/sage-white",
      "mywork/compact/soft-lavender-white",
      "mywork/compact/teal-white",
      "mywork/compact/indigo-white",
      "mywork/compact/amber-white",
      "mywork/compact/rose-white",
      "mywork/compact/ink-gray-white",
      "mywork/compact/dark",
      "mywork/compact/slate",
      "mywork/compact/warm-graphite",
      "mywork/compact/deep-ocean",
      "mywork/compact/smoked-violet",
      "mywork/compact/teal-dark",
      "mywork/compact/indigo-dark",
      "mywork/compact/amber-dark",
      "mywork/compact/rose-dark",
      "mywork/compact/ink-gray-dark",
      "mywork/vertical/light",
      "mywork/vertical/light-white",
      "mywork/vertical/dark",
      "mywork/vertical/slate",
      "repositories/compact/light",
      "repositories/compact/warm-paper",
      "repositories/compact/mist-blue",
      "repositories/compact/sage",
      "repositories/compact/soft-lavender",
      "repositories/compact/teal",
      "repositories/compact/indigo",
      "repositories/compact/amber",
      "repositories/compact/rose",
      "repositories/compact/ink-gray",
      "repositories/compact/light-white",
      "repositories/compact/warm-paper-white",
      "repositories/compact/mist-blue-white",
      "repositories/compact/sage-white",
      "repositories/compact/soft-lavender-white",
      "repositories/compact/teal-white",
      "repositories/compact/indigo-white",
      "repositories/compact/amber-white",
      "repositories/compact/rose-white",
      "repositories/compact/ink-gray-white",
      "repositories/compact/dark",
      "repositories/compact/slate",
      "repositories/compact/warm-graphite",
      "repositories/compact/deep-ocean",
      "repositories/compact/smoked-violet",
      "repositories/compact/teal-dark",
      "repositories/compact/indigo-dark",
      "repositories/compact/amber-dark",
      "repositories/compact/rose-dark",
      "repositories/compact/ink-gray-dark",
      "repositories/vertical/light",
      "repositories/vertical/light-white",
      "repositories/vertical/dark",
      "repositories/vertical/slate",
    ].flatMap((variant) =>
      rows(
        "GE-APP-007",
        "desktop",
        ["desktop-rendered-theme-neutral-contrast-geometry"],
        variant,
      ),
    ),
    ...[
      "compact/light",
      "compact/warm-paper",
      "compact/mist-blue",
      "compact/sage",
      "compact/soft-lavender",
      "compact/teal",
      "compact/indigo",
      "compact/amber",
      "compact/rose",
      "compact/ink-gray",
      "compact/light-white",
      "compact/warm-paper-white",
      "compact/mist-blue-white",
      "compact/sage-white",
      "compact/soft-lavender-white",
      "compact/teal-white",
      "compact/indigo-white",
      "compact/amber-white",
      "compact/rose-white",
      "compact/ink-gray-white",
      "compact/dark",
      "compact/slate",
      "compact/warm-graphite",
      "compact/deep-ocean",
      "compact/smoked-violet",
      "compact/teal-dark",
      "compact/indigo-dark",
      "compact/amber-dark",
      "compact/rose-dark",
      "compact/ink-gray-dark",
      "vertical/light",
      "vertical/light-white",
      "vertical/dark",
      "vertical/slate",
    ].flatMap((variant) =>
      rows(
        "GE-APP-007",
        "review",
        ["mr-rendered-theme-neutral-contrast-diff-geometry"],
        variant,
      ),
    ),
    ...[
      "vertical/history/light",
      "vertical/history/light-white",
      "vertical/history/dark",
      "vertical/history/slate",
      "vertical/changes/light",
      "vertical/changes/light-white",
      "vertical/changes/dark",
      "vertical/changes/slate",
      "compact/history/light",
      "compact/history/light-white",
      "compact/history/dark",
      "compact/history/slate",
      "compact/changes/light",
      "compact/changes/warm-paper",
      "compact/changes/mist-blue",
      "compact/changes/sage",
      "compact/changes/soft-lavender",
      "compact/changes/teal",
      "compact/changes/indigo",
      "compact/changes/amber",
      "compact/changes/rose",
      "compact/changes/ink-gray",
      "compact/changes/light-white",
      "compact/changes/warm-paper-white",
      "compact/changes/mist-blue-white",
      "compact/changes/sage-white",
      "compact/changes/soft-lavender-white",
      "compact/changes/teal-white",
      "compact/changes/indigo-white",
      "compact/changes/amber-white",
      "compact/changes/rose-white",
      "compact/changes/ink-gray-white",
      "compact/changes/dark",
      "compact/changes/slate",
      "compact/changes/warm-graphite",
      "compact/changes/deep-ocean",
      "compact/changes/smoked-violet",
      "compact/changes/teal-dark",
      "compact/changes/indigo-dark",
      "compact/changes/amber-dark",
      "compact/changes/rose-dark",
      "compact/changes/ink-gray-dark",
    ].flatMap((variant) =>
      rows(
        "GE-APP-007",
        "repo",
        ["repo-rendered-theme-neutral-contrast-diff-geometry"],
        variant,
      ),
    ),
  ]),
  // Exact workspace/MR/Repo pending geometry, safety and actual settled state.
  // The real App journey proves retry and an older detail result cannot paint
  // over a newly selected MR. No actual provider/native network claims.
  "GE-APP-009": Object.freeze([
    ...[
      "mywork/vertical",
      "repositories/compact",
      "repositories/vertical",
      "all-worktrees/horizontal",
      "repositories/horizontal",
    ].flatMap((variant) =>
      rows(
        "GE-APP-009",
        "desktop",
        ["unknown-loading-not-empty-and-stable-geometry"],
        variant,
      ),
    ),
    ...[
      "conversation/vertical",
      "commits/compact",
      "design-diff/vertical",
      "review-center/compact",
      "design-diff/horizontal",
      "detached/horizontal",
    ].flatMap((variant) =>
      rows(
        "GE-APP-009",
        "review",
        ["real-mr-pending-no-fake-status-and-stable-toolbar"],
        variant,
      ),
    ),
    ...[
      "changes/vertical",
      "pulls/compact",
      "worktrees/vertical",
      "tags/compact",
      "history/vertical",
    ].flatMap((variant) =>
      rows(
        "GE-APP-009",
        "repo",
        ["repo-loading-no-false-empty-stable-toolbar"],
        variant,
      ),
    ),
    ...rows(
      "GE-APP-009",
      "profile-startup",
      ["actual-app-empty-mr-error-retry-out-of-order-tab-isolation"],
      "light/1440",
    ),
  ]),
  // Actual locale controls and persisted settings, localized Help label search,
  // same supported shared guide body, compact minimum-width viewport and both
  // locale-aware Online manual native requests. No translated in-app body,
  // live external website or actual native WebView zoom proof.
  "GE-APP-010": Object.freeze([
    ...rows(
      "GE-APP-010",
      "global-workspace",
      ["real-language-persistence-localized-help-search-narrow-and-return"],
      "light/1440-to-900",
    ),
    ...rows(
      "GE-APP-010",
      "global-workspace",
      [
        "real-bilingual-online-manual-boundary-localized-topic-and-minimum-width",
      ],
      "zh-CN/en-900-to-640",
    ),
  ]),
  // Actual Chromium freeze/resume and browser offline/online, real renderer
  // updater wake timer/native focus input, bounded MR/My Work refetch and
  // exact persisted chat resumed only on explicit user input.
  // OS sleep/real native process and live provider boundaries remain separate.
  "GE-NAT-003": Object.freeze([
    ...rows(
      "GE-NAT-003",
      "updater-wake",
      [
        "real-updater-wake-native-focus-dedup-saved-frequency",
        "real-updater-offline-backoff-reconnect-replaces-passive-candidate",
        "real-updater-unmount-retires-wake-timer-listeners-resource",
      ],
      "light/1440",
    ),
    ...rows(
      "GE-NAT-003",
      "mr-refresh",
      [
        "actual-browser-offline-no-mr-detail-poll-reconnect-exact-held-comparison",
      ],
      "split/light",
    ),
    ...rows(
      "GE-NAT-003",
      "mr-entry",
      ["actual-browser-offline-mywork-no-poll-single-reconnect-held-row"],
      "dark",
    ),
    ...rows(
      "GE-NAT-003",
      "mr-chat",
      [
        "actual-chat-freeze-offline-reconnect-keeps-draft-explicit-resume-one-session",
      ],
      "light",
    ),
  ]),
  // Real picker/clone UI and exact synthetic API requests, valid branch
  // row and actual Changes tab identity; actual Git contents/OS picker
  // are separate native layers.
  // Renderer only: exact running/new-version About and synthetic profile
  // preservation, not actual package install, signature, upgrade or uninstall.
  "GE-NAT-004": Object.freeze([
    ...["dark/1440"].flatMap((variant) =>
      rows(
        "GE-NAT-004",
        "profile-startup",
        [
          "actual-app-about-version-change-preserves-persisted-profile-and-worktree",
        ],
        variant,
      ),
    ),
    ...["light", "dark"].flatMap((variant) =>
      rows(
        "GE-NAT-004",
        "stable-updater",
        [
          "actual-about-new-version-only-after-synthetic-install-and-fresh-renderer",
        ],
        variant,
      ),
    ),
  ]),
  "GE-NAT-005": Object.freeze([
    ...["light", "dark"].flatMap((variant) =>
      rows(
        "GE-NAT-005",
        "stable-updater",
        ["stable-passive-later-about-no-update-disposes-resource"],
        variant,
      ),
    ),
    ...["light", "dark"].flatMap((variant) =>
      rows(
        "GE-NAT-005",
        "stable-updater",
        ["check-failure-generic-error-manual-recovery"],
        variant,
      ),
    ),
    ...["light", "dark"].flatMap((variant) =>
      rows(
        "GE-NAT-005",
        "stable-updater",
        ["release-history-bounds-credentials-omit-read-only-disclosure"],
        variant,
      ),
    ),
    ...["light", "dark"].flatMap((variant) =>
      rows(
        "GE-NAT-005",
        "stable-updater",
        ["explicit-download-duplicate-resource-bounded-failure-retry"],
        variant,
      ),
    ),
    ...["wrong-identifier"].flatMap((variant) =>
      rows(
        "GE-NAT-005",
        "stable-updater",
        ["upstream-identifier-no-check-no-update-controls"],
        variant,
      ),
    ),
    ...["light", "dark"].flatMap((variant) =>
      rows(
        "GE-NAT-005",
        "stable-updater",
        [
          "stable-success-no-repeat-install-or-auto-restart-new-version-on-fresh-renderer",
        ],
        variant,
      ),
    ),
    ...["deferred/light", "quitting/dark"].flatMap((variant) =>
      rows(
        "GE-NAT-005",
        "stable-updater",
        [
          "mac-platform-signed-dmg-exact-version-consent-refusal-and-guarded-handoff",
        ],
        variant,
      ),
    ),
  ]),
  "GE-REP-001": Object.freeze(
    ["vertical/light", "compact/dark"].flatMap((variant) =>
      rows(
        "GE-REP-001",
        "desktop",
        [
          "real-picker-cancel-invalid-no-row-then-exact-open",
          "real-url-clone-cancel-refusal-and-exact-retry-opens",
        ],
        variant,
      ),
    ),
  ),
});
export const APP_LAYER_CONTRACT_POLICIES = Object.freeze({
  // Actual App Git startup gate, bounded local retry, logical fresh runtime
  // remount, exact picker/recents/reopen and deduplicated checkout UI state.
  // Actual native process restart/single-instance remains a separate gate.
  "GE-APP-001": Object.freeze([
    ...titles("src/test/welcome-layout.test.tsx", [
      "preserves the empty state and leaves the primary actions usable",
    ]),
    ...titles("src/test/app-update-removal.test.tsx", [
      "gates the real App until the offline local Git probe succeeds, retries explicitly, and remounts a fresh profile without duplicate probes or repository rows",
    ]),
    ...titles("src/test/open-clone-contract.test.tsx", [
      "picker Cancel and invalid folder do not register a checkout; valid retry lands the exact new tab",
    ]),
    ...titles("src/test/repository-document-tabs.test.tsx", [
      "opens and reuses a closable tab for each chosen checkout",
      "opens a new Repo on Changes, respects explicit destinations and restores an existing tab",
    ]),
    ...titles("src/test/settings-written-publish.test.ts", [
      "keeps case-distinct and linked directories on registration and reopen",
    ]),
    ...titles("src/test/last-checkout-store.test.ts", [
      "round-trips a worktree landing under its identity",
      "records a main landing too",
      "re-reads after a failed first load",
    ]),
    ...titles("src/test/reopen-redirect.test.tsx", [
      "reopens the remembered worktree from the welcome screen",
      "opens main when a different repo now lives at the remembered path",
      "a newer click retires a redirect still waiting on readiness, which records and re-reads nothing",
    ]),
  ]),
  // Actual settings loader/heal and serialized mutation/rollback over a synthetic
  // native disk boundary; last-checkout sibling records survive read failures.
  // Physical config upgrade/on-disk migration is a separate native gate.
  "GE-APP-002": Object.freeze([
    ...titles("src/test/profile-settings-contract.test.ts", [
      "heals missing preferences and malformed optional list entries without rewriting the legacy settings or altering exact saved repositories",
      "refuses nonempty truncated or unreadable settings before staging any mutation and recovers only after a valid reread",
      "rolls a failed forced save back to the last valid disk snapshot without publishing a failed alias or clearing sibling records",
      "bootstraps a provably absent settings file without discarding the existing in-memory snapshot or other saved keys",
    ]),
    ...titles("src/test/last-checkout-store.test.ts", [
      "skips malformed entries without blanking the rest",
      "leaves the snapshot alone when the save fails",
      "keeps an existing record's mainPath when the list read fails",
      "resolves through a failed re-read, keeping the snapshot, and recovers",
    ]),
  ]),
  // Contract layer owns layout preference roundtrip, width bounds/lifetime,
  // accessible zoom action and display clamp, native request and mirror/cache
  // persistence/rollback. Actual pointer drag, visual geometry and native
  // WebView zoom are not claimed by contract.
  "GE-APP-003": Object.freeze([
    ...titles("src/test/workspace-layout-picker.test.tsx", [
      "selects the existing layout and synchronizes the titlebar cycle with persisted choices",
      "keeps the selected mode in this window and logs a bounded storage failure",
    ]),
    ...titles("src/test/work-document-tabs.test.tsx", [
      "remembers a keyboard-adjusted width without losing it when collapsed",
    ]),
    ...titles("src/test/appearance-zoom.test.tsx", [
      "drives the controller with the settings source",
      "blocks zoom in at the display's maximum with its own reason",
      "keeps Reset live for a clamped saved level, as Ctrl+0 does",
    ]),
    ...titles("src/test/zoom-controller.test.ts", [
      "counter-scales only window chrome after native zoom is applied",
      "applies the mirror before the store answers, then reconciles",
      "persists the saved level when a monitor hop clamps after keyboard zoom",
      "rolls the cache and saved level back when a write rejects",
    ]),
    ...titles("src/test/zoom-settings-draft.test.tsx", [
      "a form Save carries the live zoom, not the seed-time one",
    ]),
  ]),
  // Functional workspace contract only: real WorkDocumentBar + UI store
  // deduplication, exact MR/repo state restoration, active/background close,
  // Settings/Help/fixed tabs, a stale pending activation. Actual fit/paint
  // and inactive surface semantics remain an unresolved renderer gate.
  "GE-APP-004": Object.freeze([
    ...titles("src/test/work-document-tabs.test.tsx", [
      "opens once, keeps its entry on another work tab, and closes without changing the current view when inactive",
      "opens once, survives switching tabs, participates in cycling and closes independently",
      "leaves MR tabs open when switching between the chooser and My works",
      "reuses the same MR document after switching queues and closes only its active identity",
      "closes through the existing shortcut and restores the active MR",
      "uses the normal leave guard for the close shortcut and returns to the active review",
    ]),
    ...titles("src/test/repository-document-tabs.test.tsx", [
      "opens and reuses a closable tab for each chosen checkout",
      "restores each repository tab's selections and navigation history",
      "closes a background repository without moving the focused tab",
      "closes active repository tabs through their ordered neighbors, then home",
      "drops a pending repository activation after a newer navigation",
    ]),
  ]),
  // Workspace queues and retained rail popover contract. This is not
  // Command Palette Escape restoration, actual compositor geometry, or OS focus.
  "GE-APP-005": Object.freeze([
    ...titles("src/test/work-document-tabs.test.tsx", [
      "restores keyboard focus when the inactive Settings close button is removed",
      "does not let navigation keys on a close button activate a fixed tab",
      "does not open the compact queue menu from pointer focus or a click",
      "keeps a hovered menu usable without letting icon focus pin it",
      "keeps the portalled queue reachable during a slow diagonal move",
      "still opens the compact queue menu with the keyboard",
      "dismisses the compact queue menu on an active or different MR and outside press",
      "separates work and document navigation and moves through tabs with up/down",
    ]),
    ...titles("src/test/repo-global-search.test.tsx", [
      "keeps the actual repository file tree toolbar in a hover popover, with its retained commit form",
      "restores focus on Escape and pins the real sidebar without remounting or changing the repository section",
    ]),
    ...titles("src/test/pr-files-tree.test.tsx", [
      "keeps the actual filter and rows attached when collapsed; the hover flyout exposes the real toolbar and Escape closes it",
    ]),
  ]),
  // Actual detached ownership, snapshot and store contracts with synthetic
  // native bridge. No actual OS window, drag, process migration or physical proof.
  "GE-APP-006": Object.freeze([
    ...titles("src/test/repo-window-lifecycle.test.tsx", [
      "waits for native ready before relinquishing, then returns the newer draft once",
      "restores the source draft if the native window cannot activate",
      "waits for the Settings leave decision before focusing the owner on Changes",
      "lands on Changes in the existing detached window and preserves the draft after a refused return",
      "recovers an in-flight return while the main store remounts",
    ]),
    ...titles("src/test/repo-window-store-handoff.test.ts", [
      "relinquishes only the chosen background checkout",
      "does not remove a tab if the move is refused or the tab kind mismatches",
      "restores the transferred view, but never applies that view to another checkout",
      "imports draft changes only when the owning checkout accepts the landing",
      "recovers a local snapshot only for the registered window and checkout",
    ]),
    ...titles("src/test/review-window-handoff.test.ts", [
      "transfers only the chosen review's draft, file, scroll, and selected chat",
      "protects a running agent channel during handoff",
      "focuses the one detached owner regardless of URL case until it closes",
      "restores the detached owner while Settings is dirty, then docks on retry",
      "docks the exact selected MR revision and file with its draft and native session",
      "closing the detached MR returns its private draft and selected session without moving the active sibling",
      "keeps the detached owner during warm-up and restores it after a superseded move",
      "waits for the deferred WebView transition before releasing the selected MR",
      "does not switch pages when moving a background MR",
    ]),
  ]),
  // Theme contracts cover all three families, persistence and follow-system
  // preferences, GlassSelection's single semantic control layer, reduced
  // motion and cancellation. No evidence of real per-page visual fidelity.
  "GE-APP-007": Object.freeze([
    ...titles("src/test/theme-preferences.test.ts", [
      "lists ten light, ten independent white workspace and ten dark presets",
      "shares Classic White surfaces and changes only first-group accent tokens",
      "keeps every white-workspace surface neutral except the navigation tint",
      "shares neutral dark workspace surfaces and retains every accent identity",
      "changes only the chosen family and does not overwrite either on Follow system",
      "follows the OS using each remembered palette on startup and on changes",
      "restores a new white workspace and dark pair after restarting",
    ]),
    ...titles("src/test/glass-motion.test.tsx", [
      "keeps a single decorative layer, real labels and focus; no duplicate controls",
      "fades only the existing content node after navigation and cancels a superseded animation",
      "does not animate routed content when reduced motion is requested",
    ]),
  ]),
  // Localization and Help behavior/guide contents. Visual text clipping
  // and actual zoomed Help layout remain renderer proof, not this layer.
  // Real shared loading shapes, MR error/retry/late response, Repo empty/error,
  // My Work refresh isolation and full-file preparation at synthetic I/O.
  // Pixel geometry and compositor are still independent renderer gates.
  "GE-APP-009": Object.freeze([
    ...titles("src/test/workspace-loading.test.tsx", [
      "uses the requested conversation shape with no fake data or write controls",
      "uses the requested commits shape with no fake data or write controls",
      "uses the requested files shape with no fake data or write controls",
      "uses the requested review shape with no fake data or write controls",
      "does not allocate a second rail when the saved file sidebar is collapsed",
    ]),
    ...titles("src/test/diff-pane-fallback.test.tsx", [
      "GitDiffView keeps its blank fallback (its hosts draw their own headers)",
    ]),
    ...titles("src/test/attachment-pr-view.test.tsx", [
      "keeps the compact title controls in place while the MR is loading",
      "shows a first-load MR error as retryable and replaces it with the exact pending frame before a successful response",
      "never paints a slow superseded MR response over the newer exact selected MR after its content is visible",
      "discloses unknown reviewer and approval reads and never treats unknown pipeline as success or known empty",
    ]),
    ...titles("src/test/repo-list-worktrees.test.tsx", [
      "shows loading until the local read answers",
      "shows a local-read failure and offers Retry",
      "explains an empty worktree list without guessing a main checkout",
    ]),
    ...titles("src/test/repo-lens-state.test.tsx", [
      "answers on a new observer over stale cached reads, before they settle",
      "has not answered while a lens input has nothing cached",
    ]),
    ...titles("src/test/mywork-background.test.tsx", [
      "automatically refreshes stale visible My Work on focus without replacing the filter or old rows",
      "does not let a failed background category blank the selected list",
      "keeps work actions in the filter toolbar and discloses partial results there",
    ]),
    ...titles("src/test/mywork-github-pagination.test.tsx", [
      "does not restore a late page if the selection switches away and back",
    ]),
    ...titles("src/test/pr-full-file-loading.test.tsx", [
      "shows native pair loading explicitly with one filename until both versions arrive",
      "shows MR head preparation explicitly before requesting the native pair",
    ]),
  ]),
  "GE-APP-010": Object.freeze([
    ...titles("src/test/app-language.test.tsx", [
      "changes the mounted UI and lang only once the store commits",
      "does not change the UI when the settings write fails",
    ]),
    ...titles("src/test/help-screen.test.tsx", [
      "groups topics, searches article content and restores navigation when cleared",
    ]),
    ...titles("src/test/help-content.test.ts", [
      "uses unique section IDs and current branding",
      "makes current workflows independently discoverable",
      "resolves shortcut and inline AI tokens in every section",
    ]),
  ]),
  // Open and Clone component/route contract only. Real Git remote/branch
  // contents and actual OS picker remain independent native proof.
  // Logical lifecycle contract: simulated wall-clock/focus/reconnect events,
  // local query coalescing and exact cached data, parked remote reads, persisted
  // session identity and single bounded recovery with stale channel rejection.
  // Native sleep/resume, network hardware and OS focus remain separate.
  "GE-NAT-003": Object.freeze([
    ...titles("src/test/preview-update.test.tsx", [
      "uses the saved interval for the background check after wake",
      "reveals a passive reminder at four hours, handles offline checks, and clears its timer",
      "checks once on overdue focus after sleep and resets the interval on success",
      "recovers on the next clock poll without focus and keeps the saved success on failure",
      "coalesces repeated manual checks but reports their result",
    ]),
    ...titles("src/test/watch-pr-heads.test.tsx", [
      "never reads an inherited member as the tip of a head named like an Object.prototype key",
      "pins, with no fix to revert: a tips read that rejects after a success fires nothing more",
      "a first tips read that rejects fires nothing and reads once per poll",
      "pauses hidden-window polling and coalesces simultaneous wake and reconnect into one exact local tip read",
    ]),
    ...titles("src/test/compare-remote-panel.test.tsx", [
      "parks an offline pick and re-fires it once on reconnect",
    ]),
    ...titles("src/test/mywork-background.test.tsx", [
      "automatically refreshes stale visible My Work on focus without replacing the filter or old rows",
    ]),
    ...titles("src/test/agent-session-resume.test.ts", [
      "resumes a specific host thread",
    ]),
    ...titles("src/test/mr-chat-persistence.test.ts", [
      "restores the same MR/native session and marks an interrupted turn idle",
      "reloads acknowledged follow-ups without reviving the live steering handle",
      "merges another window's sessions when saving a completed current chat",
    ]),
    ...titles("src/test/mr-chat-recovery.test.ts", [
      "recovers only once when an invocation rejects with the exact missing-thread error",
      "waits for the rejected channel to settle and ignores its late events during recovery",
      "rebuilds saved Codex messages without resuming an unrelated last thread when no ID was persisted",
    ]),
  ]),
  // Supported profile and window-state contract: exact per-store identity
  // merge and rollback, old unreadable bytes retained, unique healthy migration
  // writes, Watch preferences and MR chat/draft/tab ownership. Native session
  // files, automatic orphan recovery, same-process races during relocation and
  // packaged on-disk migration remain outside this logical test boundary.
  // Actual updater component contract: explicit consent, Later before
  // download, non-dismissible live install, guarded native handoff and
  // successful restart guidance. Invalid native signature is a synthetic
  // rejection here; cryptographic proof belongs to package/native layers.
  "GE-NAT-005": Object.freeze([
    ...titles("src/test/preview-update.test.tsx", [
      "checks on launch but waits for a click before downloading and installing",
      "requests the verified macOS handoff and guarded quit only after consent",
      "reports installation errors and lets the user explicitly retry",
      "leaves the macOS app running on open failure, and dismisses into quit guidance if the guard defers exit",
      "allows only the separate fork stable app in fork stable mode",
      "dismisses with Later, suppresses the same version on remount, and allows an explicit recheck",
      "coalesces repeated manual checks but reports their result",
      "ignores an unavailable feed without showing an install option",
      "loads the offered release range only when expanded without blocking download",
      "reveals a passive reminder at four hours, handles offline checks, and clears its timer",
      "keeps a running stable installer non-dismissible and a successful handle restart-only without repeating checks or downloads",
      "keeps the reminder after Later and hands off the signed Mac installer only on Download",
      "does not query or show a manual check when unsigned builds disable updates",
      "never checks in a browser",
      "never checks a stable app even when mounted",
      "loads recent public notes through native HTTP when GitHub rate-limits the update popup",
      "offers the same collapsed release notes from the passive title-bar reminder",
    ]),
    ...titles("src/test/app-update-removal.test.tsx", [
      "checks at launch, on every About entry, and on manual retry",
    ]),
    ...titles("src/test/release-history.test.ts", [
      "applies exact version bounds across pages regardless of publication order",
      "rejects an invalid or non-increasing range before sending a request",
    ]),
  ]),
  "GE-NAT-006": Object.freeze([
    ...titles("src/test/repo-window-store-handoff.test.ts", [
      "restores the transferred view, but never applies that view to another checkout",
      "imports draft changes only when the owning checkout accepts the landing",
      "recovers a local snapshot only for the registered window and checkout",
    ]),
    ...titles("src/test/last-checkout-store.test.ts", [
      "writes in landing order even when an earlier list read settles last",
      "skips a write when another instance recorded a newer landing",
    ]),
    ...titles("src/test/repo-profile-migration-contract.test.ts", [
      "migrates exact registered repository identity and Review records while preserving newer collisions Watch preferences and saved MR session",
      "preserves unreadable and failed-save store snapshots while migrating healthy sibling stores without an unlocked or duplicate migration write",
    ]),
    ...titles("src/test/profile-settings-contract.test.ts", [
      "refuses nonempty truncated or unreadable settings before staging any mutation and recovers only after a valid reread",
      "rolls a failed forced save back to the last valid disk snapshot without publishing a failed alias or clearing sibling records",
    ]),
    ...titles("src/test/settings-written-publish.test.ts", [
      "keeps watched merge requests saved after a bulk settings snapshot was taken",
    ]),
    ...titles("src/test/mr-chat-persistence.test.ts", [
      "merges another window's sessions when saving a completed current chat",
      "preserves a newer transcript from another window when an unrelated local chat changes",
      "refuses to write over a top-level format it cannot read",
    ]),
    ...titles("src/test/review-window-handoff.test.ts", [
      "docks the exact selected MR revision and file with its draft and native session",
      "closing the detached MR returns its private draft and selected session without moving the active sibling",
    ]),
    ...titles("src/test/deleted-branches-relocate.test.ts", [
      "lists and folds the record a relocate left under the raw path when the identity failed",
    ]),
  ]),
  "GE-REP-001": Object.freeze([
    ...titles("src/test/repo-list-worktrees.test.tsx", [
      "keeps row order and blocks competing opens while exact navigation is pending",
    ]),
    ...titles("src/test/repo-list-reopen-rows.test.tsx", [
      "offers Open in main workspace first on a hinted row's menu, acting on the right-clicked row",
      "asks about no path once the menu's row left recents",
    ]),
    ...titles("src/test/open-clone-contract.test.tsx", [
      "picker Cancel and invalid folder do not register a checkout; valid retry lands the exact new tab",
      "actual URL clone rejects failure and invalid result without registering; exact retry records and lands once",
    ]),
  ]),
});
export function verifyAppLayerRendererCase(report, platform, id) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  assert.ok(
    Object.hasOwn(APP_LAYER_RENDERER_POLICIES, id),
    "No complete App renderer policy",
  );
  const expected = APP_LAYER_RENDERER_POLICIES[id];
  const matches = report.checks.filter((c) => c.id === id);
  assert.equal(matches.length, expected.length, "Missing/extra Case markers");
  for (const row of expected) {
    const found = matches.filter((c) =>
      Object.entries(row).every(([k, v]) => c[k] === v),
    );
    assert.equal(
      found.length,
      1,
      "Missing/duplicate marker " + JSON.stringify(row),
    );
    assert.equal(found[0].result, "passed");
  }
}
export function verifyAppLayerContractCase(report, platform, id) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  assert.ok(
    Object.hasOwn(APP_LAYER_CONTRACT_POLICIES, id),
    "No complete App contract policy",
  );
  const expected = APP_LAYER_CONTRACT_POLICIES[id];
  const tests = report.actualTests;
  assert.ok(
    Number.isSafeInteger(tests?.total) && tests.total >= expected.length,
  );
  assert.equal(tests.passed, tests.total);
  assert.equal(tests.failed, 0);
  assert.equal(tests.pending, 0);
  const cases = report.cases.filter((c) => c.id === id);
  assert.equal(cases.length, 1, "Missing/duplicate Case");
  const c = cases[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(c.assertions.length, expected.length);
  for (const [path, title] of expected) {
    const actual = c.assertions.filter(
      (a) => a.path === path && a.title === title,
    );
    assert.equal(actual.length, 1, "Missing/duplicate contract " + title);
    assert.equal(actual[0].status, "passed");
    assert.ok(actual[0].fullName?.endsWith(title));
  }
}
