// Explicit partial renderer evidence emitted only at assertion completion points.
import assert from "node:assert/strict";

const prefix = "GE_RENDERER_CHECK ";
const key = (x) => JSON.stringify([x.suite, x.id, x.check, x.variant]);

export function evaluateRenderer(registry, catalog, suites) {
  assert.equal(registry.schema_version, 1);
  const expected = new Map();
  for (const entry of registry.checks) {
    assert.ok(
      catalog.some(
        (c) =>
          c.id === entry.id &&
          c.scope === "existing-product" &&
          c.required_matrix.some(
            (m) => m.level === "renderer-e2e" && m.platform === "linux",
          ),
      ),
      "unknown/inapplicable renderer Case",
    );
    assert.ok(entry.check && entry.suite && entry.variants.length);
    for (const variant of entry.variants) {
      assert.ok(typeof variant === "string" && variant);
      const record = {
        suite: entry.suite,
        id: entry.id,
        check: entry.check,
        variant,
      };
      assert.ok(
        !expected.has(key(record)),
        "duplicate expected renderer assertion",
      );
      expected.set(key(record), record);
    }
  }
  assert.ok(expected.size, "No renderer assertions registered");
  const matches = new Map();
  const errors = [];
  for (const [suite, result] of Object.entries(suites)) {
    for (const line of result.log.split(/\r?\n/)) {
      if (!line.startsWith(prefix)) continue;
      try {
        const marker = JSON.parse(line.slice(prefix.length));
        assert.deepEqual(Object.keys(marker).sort(), [
          "check",
          "id",
          "variant",
        ]);
        const k = key({ suite, ...marker });
        if (!expected.has(k)) {
          errors.push("Unexpected renderer marker: " + k);
          continue;
        }
        matches.set(k, (matches.get(k) ?? 0) + 1);
      } catch {
        errors.push("Malformed renderer marker in " + suite);
      }
    }
  }
  const checks = [...expected].map(([k, record]) => {
    const seen = matches.get(k) ?? 0;
    const result =
      seen === 0
        ? "missing"
        : seen > 1
          ? "duplicate"
          : suites[record.suite]?.conclusion === "passed"
            ? "passed"
            : "suite-failed";
    return { ...record, result };
  });
  return {
    coverage: "partial-subchecks",
    outcome:
      errors.length === 0 && checks.every((x) => x.result === "passed")
        ? "subchecks-passed"
        : "failed",
    checks,
    errors,
  };
}
