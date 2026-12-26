// Compare only exact-source paired reports from the same runner, with fixed
// provisional regression budgets. No comparison is possible from unpaired
// baseline-only observations. Native startup/RSS requires its own paired test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { summarizeLayout } from "./e2e-performance-metrics.mjs";

const SHA = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;
const MiB = 1024 * 1024;
// Floors bound noise on fast routes; ratios cap proportional regressions.
// Both median and nearest-rank P95 must satisfy the same bound.
export const budgets = {
  rendererReadyMs: { ratio: 0.15, floor: 100 },
  fullFileReadyMs: { ratio: 0.15, floor: 50 },
  wheelReadyMs: { ratio: 0.2, floor: 50 },
  idleTaskMs: { ratio: 0.2, floor: 5 },
  wheelTaskMs: { ratio: 0.15, floor: 15 },
  wheelScriptMs: { ratio: 0.15, floor: 10 },
  heapBytes: { ratio: 0.15, floor: 8 * MiB },
  rssBytes: { ratio: 0.15, floor: 32 * MiB },
  nodes: { ratio: 0.1, floor: 500 },
  mountedBodies: { ratio: 0, floor: 1 },
  comparisonReads: { ratio: 0, floor: 1 },
};
const variants = ["compact/dark", "horizontal/light", "vertical/light"];

export function compareRendererPerformance(baseline, candidate) {
  for (const r of [baseline, candidate]) {
    assert.equal(r.schemaVersion, 1);
    assert.equal(r.benchmarkRevision, 1);
    assert.match(r.sourceSha, SHA);
    assert.match(r.sourceTree, SHA);
    assert.equal(r.sourceDirty, false);
    assert.match(r.harnessSha256, digest);
    assert.ok(
      typeof r.pairedRunnerId === "string" && r.pairedRunnerId.length >= 16,
      "Missing shared pair identity",
    );
    assert.equal(r.cpuThrottleRate, 1);
    assert.equal(r.cacheDisabled, true);
    assert.equal(r.sampleCountPerLayout, 20);
    assert.equal(r.retainedHeapAfterGc, true);
    assert.equal(r.idleWindowMs, 500);
    assert.deepEqual(Object.keys(r.layouts).sort(), variants);
    for (const name of variants) {
      const l = r.layouts[name];
      assert.equal(l.samples.length, r.sampleCountPerLayout);
      assert.deepEqual(
        l.samples.map((s) => s.index),
        Array.from({ length: 20 }, (_, index) => index),
      );
      assert.ok(
        l.samples.every(
          (s) =>
            s.mountedBodies <= 10 &&
            s.comparisonReads <= 20 &&
            s.landedPath?.startsWith("src/large/example-"),
        ),
      );
      assert.deepEqual(
        l.statistics,
        summarizeLayout(l.samples),
        "Raw samples disagree with report summary",
      );
    }
  }
  assert.notEqual(
    baseline.sourceSha,
    candidate.sourceSha,
    "Not two distinct commits",
  );
  assert.notEqual(
    baseline.sourceTree,
    candidate.sourceTree,
    "Not two distinct source trees",
  );
  for (const k of [
    "pairedRunnerId",
    "harnessSha256",
    "githubRunId",
    "chrome",
    "machine",
    "sampleCountPerLayout",
    "cpuThrottleRate",
    "cacheDisabled",
    "idleWindowMs",
    "retainedHeapAfterGc",
  ]) {
    assert.deepEqual(
      baseline[k],
      candidate[k],
      "Unpaired comparison field: " + k,
    );
  }
  const failures = [];
  for (const name of variants) {
    const a = baseline.layouts[name],
      b = candidate.layouts[name];
    assert.deepEqual(a.viewport, b.viewport);
    for (const [metric, budget] of Object.entries(budgets)) {
      for (const percentile of ["p50", "p95"]) {
        const before = a.statistics[metric][percentile],
          after = b.statistics[metric][percentile];
        const allowed = before + Math.max(before * budget.ratio, budget.floor);
        if (after > allowed)
          failures.push({
            variant: name,
            metric,
            percentile,
            before,
            after,
            allowed,
          });
      }
    }
  }
  return {
    scope: "paired Chromium renderer fixture only",
    baselineSha: baseline.sourceSha,
    candidateSha: candidate.sourceSha,
    pairedRunnerId: baseline.pairedRunnerId,
    budgets,
    failures,
    conclusion: failures.length ? "failed" : "passed",
  };
}
function main() {
  const a = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const b = JSON.parse(readFileSync(process.argv[3], "utf8"));
  const report = compareRendererPerformance(a, b);
  console.log(JSON.stringify(report, null, 2));
  if (report.conclusion !== "passed") process.exitCode = 1;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  main();
