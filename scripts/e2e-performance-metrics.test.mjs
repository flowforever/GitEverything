import assert from "node:assert/strict";
import { test } from "node:test";
import {
  describeSample,
  metricMap,
  summarizeLayout,
} from "./e2e-performance-metrics.mjs";

test("nearest-rank P50/P95 are explicit, deterministic and reject deficient samples", () => {
  assert.deepEqual(describeSample([5, 1, 4, 2, 3]), {
    count: 5,
    min: 1,
    p50: 3,
    p95: 5,
    max: 5,
  });
  assert.equal(
    describeSample(Array.from({ length: 20 }, (_, i) => 20 - i)).p95,
    19,
  );
  assert.throws(() => describeSample([1, 2, 3, 4]));
  assert.throws(() => describeSample([0, 1, 2, 3, NaN]));
  assert.throws(() => describeSample([0, 1, 2, 3, -1]));
});
test("CDP metrics must contain real required fields, and every sample dimension is validated", () => {
  const names = [
    "TaskDuration",
    "ScriptDuration",
    "LayoutDuration",
    "JSHeapUsedSize",
    "Nodes",
  ];
  assert.equal(
    metricMap({ metrics: names.map((name) => ({ name, value: 1 })) }).Nodes,
    1,
  );
  assert.throws(() => metricMap({ metrics: [] }));
  assert.throws(() =>
    summarizeLayout(Array.from({ length: 5 }, () => ({ rendererReadyMs: 1 }))),
  );
});
