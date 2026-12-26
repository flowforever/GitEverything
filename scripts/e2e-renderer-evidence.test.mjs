import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateRenderer } from "./e2e-renderer-evidence.mjs";

const registry = {
  schema_version: 1,
  checks: [
    {
      id: "GE-REP-003",
      check: "test",
      suite: "desktop",
      variants: ["light", "dark"],
    },
  ],
};
const catalog = [
  {
    id: "GE-REP-003",
    scope: "existing-product",
    required_matrix: [{ level: "renderer-e2e", platform: "linux" }],
  },
];
const mark = (variant) =>
  "GE_RENDERER_CHECK " +
  JSON.stringify({ id: "GE-REP-003", check: "test", variant });
const good = [mark("light"), mark("dark")].join("\n");
const evalLog = (log, conclusion = "passed") =>
  evaluateRenderer(registry, catalog, { desktop: { log, conclusion } });

test("only the exact marker set from a passing suite supplies partial renderer evidence", () => {
  const r = evalLog(good);
  assert.equal(r.outcome, "subchecks-passed");
  assert.equal(r.coverage, "partial-subchecks");
  assert.equal(r.checks.length, 2);
});
test("missing, duplicated, unexpected or malformed markers and failed suite all fail", () => {
  for (const [log, conclusion] of [
    [mark("light"), "passed"],
    [good + "\n" + mark("light"), "passed"],
    [good + "\n" + mark("other"), "passed"],
    [good + "\nGE_RENDERER_CHECK {", "passed"],
    [good, "failed"],
  ]) {
    assert.equal(evalLog(log, conclusion).outcome, "failed");
  }
});
test("a marker in the wrong suite or ordinary stdout text is never evidence", () => {
  assert.equal(
    evaluateRenderer(registry, catalog, {
      repo: { log: good, conclusion: "passed" },
    }).outcome,
    "failed",
  );
  assert.equal(
    evalLog("not a marker: " + mark("light") + "\n" + mark("dark")).outcome,
    "failed",
  );
});
test("duplicate expected markers and invalid Case scope are rejected", () => {
  assert.throws(() =>
    evaluateRenderer(
      { ...registry, checks: [registry.checks[0], registry.checks[0]] },
      catalog,
      {},
    ),
  );
  assert.throws(() => evaluateRenderer(registry, [], {}));
});
