import assert from "node:assert/strict";
import { test } from "node:test";
import { checkScope } from "./check-e2e-pr-scope.mjs";
const cases = [{ id: "GE-DIF-006", status: "implemented", candidate_evidence: ["test/apple-review-browser/check-preferences.mjs"] }];
const source = { status: "M", path: "src/features/pulls/PrContinuousFiles.tsx" };
const fragment = { status: "A", path: "changelog.d/fixed-anchor.md" };
const testFile = { status: "M", path: "test/apple-review-browser/check-preferences.mjs" };
const record = { status: "A", path: "test/e2e/changes/fix-anchor.json" };
const data = { kind: "fix", rationale: "Keep the visible card after lazy hydration.", fragments: [fragment.path], cases: [cases[0].id], assertions: [testFile.path] };
const notes = (overrides = {}) => [{ path: record.path, data: { ...data, ...overrides } }];
test("documentation and test-only changes do not demand a scope record", () => assert.equal(checkScope([testFile, { status: "M", path: "design.md" }], [], cases).required, false));
test("product changes require a new or changed record", () => assert.throws(() => checkScope([source], [], cases), /scope record/));
test("fixed case requires a real changed assertion path", () => {
  assert.throws(() => checkScope([source, fragment, record], notes(), cases), /actual changed test/);
  assert.deepEqual(checkScope([source, fragment, record, testFile], notes(), cases), { required: true, registered: ["GE-DIF-006"] });
});
test("reject unknown cases, hidden user-facing changes and unchanged feature catalogs", () => {
  assert.throws(() => checkScope([source, fragment, record, testFile], notes({ cases: ["GE-NO-001"] }), cases), /Unknown/);
  assert.throws(() => checkScope([source, fragment, record, testFile], notes({ kind: "internal" }), cases), /cannot be an internal/);
  assert.throws(() => checkScope([source, fragment, record, testFile], notes({ kind: "feature" }), cases), /must update/);
});

test("a changed but unrelated test cannot stand in for a registered Case", () => {
  const unrelated = { status: "M", path: "src/test/unrelated.test.tsx" };
  assert.throws(() => checkScope([source, fragment, record, unrelated], notes({ assertions: [unrelated.path] }), cases), /not registered/);
});
