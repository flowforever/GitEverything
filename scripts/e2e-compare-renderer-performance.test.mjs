import assert from "node:assert/strict";
import { test } from "node:test";
import { compareRendererPerformance } from "./e2e-compare-renderer-performance.mjs";
import { summarizeLayout } from "./e2e-performance-metrics.mjs";

const build = (digit) => {
  const layouts = {};
  for (const v of ["compact/dark", "horizontal/light", "vertical/light"]) {
    const samples = Array.from({ length: 20 }, (_, index) => ({
      index,
      rendererReadyMs: 1000,
      fullFileReadyMs: 300,
      wheelReadyMs: 500,
      idleTaskMs: 1,
      wheelTaskMs: 50,
      wheelScriptMs: 25,
      heapBytes: 50 * 1024 ** 2,
      nodes: 3000,
      rssBytes: 400 * 1024 ** 2,
      mountedBodies: 3,
      comparisonReads: 5,
      landedPath: "src/large/example-080.ts",
    }));
    layouts[v] = {
      viewport: { width: 1024, height: 768 },
      samples,
      statistics: summarizeLayout(samples),
    };
  }
  return {
    schemaVersion: 1,
    benchmarkRevision: 1,
    sourceSha: digit.repeat(40),
    sourceTree: digit.repeat(40),
    sourceDirty: false,
    pairedRunnerId: "synthetic-pair-token",
    harnessSha256: "a".repeat(64),
    githubRunId: "1",
    chrome: "Synthetic Chrome",
    machine: { arch: "x64" },
    cpuThrottleRate: 1,
    cacheDisabled: true,
    sampleCountPerLayout: 20,
    retainedHeapAfterGc: true,
    idleWindowMs: 500,
    layouts,
  };
};
test("paired fixture checks median, tail, memory and exact source; no unpaired success", () => {
  const a = build("b"),
    b = build("c");
  assert.equal(compareRendererPerformance(a, b).conclusion, "passed");
  for (const mutate of [
    (r) => (r.sourceDirty = true),
    (r) => (r.sourceSha = a.sourceSha),
    (r) => (r.harnessSha256 = "b".repeat(64)),
    (r) => (r.pairedRunnerId = "different-pair-id"),
    (r) => (r.chrome = "other"),
    (r) => (r.layouts["compact/dark"].samples[0].wheelReadyMs = 999),
  ]) {
    const r = structuredClone(b);
    mutate(r);
    assert.throws(() => compareRendererPerformance(a, r));
  }
  const changed = structuredClone(b);
  const l = changed.layouts["compact/dark"];
  l.samples[18].wheelReadyMs = 1000;
  l.samples[19].wheelReadyMs = 1000;
  l.statistics = summarizeLayout(l.samples);
  const result = compareRendererPerformance(a, changed);
  assert.equal(result.conclusion, "failed");
  assert.ok(
    result.failures.some(
      (f) => f.metric === "wheelReadyMs" && f.percentile === "p95",
    ),
  );
  l.samples[18].wheelReadyMs = 500;
  l.samples[19].wheelReadyMs = 500;
  l.samples.forEach((s) => (s.rssBytes = 800 * 1024 ** 2));
  l.statistics = summarizeLayout(l.samples);
  assert.ok(
    compareRendererPerformance(a, changed).failures.some(
      (f) => f.metric === "rssBytes",
    ),
  );
});
