// Reviewed fixed whole-layer requirements, not derived from mutable catalog
// mappings. The pure gesture engine and production PrContinuousFiles
// integration together cover the entire GE-DIF-013 *contract* layer:
// coasting lock, new deliberate push, threshold and release, reversal, and
// exactly-once adjacent navigation. This is not a renderer/native/physical
// admission, and the independent exact-source and artifact audit still apply.
import assert from "node:assert/strict";

const gesture = "src/test/pr-file-edge-gesture.test.ts";
export const DIFF_LAYER_CONTRACT_POLICIES = Object.freeze({
  // Hover/token and release behavior in the production navigation component,
  // same-file old/new location under a full dependency budget, lexical
  // shadowing and this.member in the semantic resolver, exact tracked
  // workspace/alias/re-export and missing/ambiguous/stale refusal.
  "GE-DIF-011": [
    [
      "src/test/review-definition-navigation.test.tsx",
      "opens an unbuilt workspace package with a private registry config from a matching local version tag",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "opens a provable old-side same-file definition despite a full dependency budget",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "opens a provable new-side same-file definition despite a full dependency budget",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "keeps a known workspace package (tracked) in the same snapshot without a source picker",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "keeps a known workspace package (missing) in the same snapshot without a source picker",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "keeps a known workspace package (duplicate) in the same snapshot without a source picker",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "underlines only the hovered identifier, with no request until click",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "joins split syntax spans and removes the highlight when navigation is disabled",
    ],
    [
      "src/test/review-definition-navigation.test.tsx",
      "keeps punctuation, comments, strings and keywords out of hover affordances",
    ],
    [
      "src/test/review-definition.test.ts",
      "finds same-file functions for JavaScript",
    ],
    [
      "src/test/review-definition.test.ts",
      "walks TSX through a re-export and the tracked alias config",
    ],
    [
      "src/test/review-definition.test.ts",
      "does not reuse text or line positions from a different commit",
    ],
    [
      "src/test/review-definition.test.ts",
      "opens unchanged subpath exports at the selected revision",
    ],
    [
      "src/test/review-definition.test.ts",
      "does not pick an arbitrary duplicate package",
    ],
    [
      "src/test/review-definition.test.ts",
      "resolves a shadowed lexical variable immediately at either revision",
    ],
    [
      "src/test/review-definition.test.ts",
      "resolves a member explicitly declared in the same class",
    ],
    [
      "src/test/review-definition.test.ts",
      "still requests dependencies for imported and inherited definitions",
    ],
  ],
  "GE-DIF-013": [
    ...[
      "locks a fling inside the same file, including a long noisy acceleration (1)",
      "locks a fling inside the same file, including a long noisy acceleration (-1)",
      "requires fresh 120px held for at least 180ms and commits on release, not while fingers push (1)",
      "requires fresh 120px held for at least 180ms and commits on release, not while fingers push (-1)",
      "does not arm for distance alone or duration alone",
      "ignores a decelerating fling beginning at the boundary",
      "cancels even an armed gesture on reversal or entering another scroll range (1)",
      "cancels even an armed gesture on reversal or entering another scroll range (-1)",
      "keeps a release arm through harmless decay and subpixel sign noise",
      "discrete wheel switches when three notches span 180ms and consumes the rest of the burst (1)",
      "discrete wheel switches when three notches span 180ms and consumes the rest of the burst (-1)",
      "does not page a discrete fast burst from inside or a three-notch burst under 180ms",
      "pulls down at the top, lifts the bottom, and caps movement at 36 pixels",
    ].map((title) => [gesture, title]),
    [
      "src/test/pr-continuous-files.test.tsx",
      "stops a fling, previews a fresh push and switches only after release; reversals cancel",
    ],
  ],
});

export function verifyDiffLayerContractCase(report, platform, id) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  assert.ok(
    Object.hasOwn(DIFF_LAYER_CONTRACT_POLICIES, id),
    "No complete Diff contract policy",
  );
  const expected = DIFF_LAYER_CONTRACT_POLICIES[id];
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
    const matches = c.assertions.filter(
      (a) => a.path === path && a.title === title,
    );
    assert.equal(matches.length, 1, "Missing/duplicate contract " + title);
    assert.equal(matches[0].status, "passed");
    assert.ok(matches[0].fullName?.endsWith(title));
  }
}
