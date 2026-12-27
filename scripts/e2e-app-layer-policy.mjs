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
  // Real picker/clone UI and exact synthetic API requests, valid branch
  // row and actual Changes tab identity; actual Git contents/OS picker
  // are separate native layers.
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
