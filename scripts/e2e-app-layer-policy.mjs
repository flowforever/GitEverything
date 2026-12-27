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
