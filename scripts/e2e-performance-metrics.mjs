// Deterministic statistics for actual measured samples; never treat a synthetic
// metric fixture or an unpaired future runner as a performance pass.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

export function describeSample(values) {
  assert.ok(Array.isArray(values) && values.length >= 5);
  assert.ok(values.every((x) => Number.isFinite(x) && x >= 0));
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    min: sorted[0],
    p50: sorted[Math.ceil(0.5 * sorted.length) - 1],
    p95: sorted[Math.ceil(0.95 * sorted.length) - 1],
    max: sorted.at(-1),
  };
}
export function chromeTreeRss(rootPid) {
  assert.equal(process.platform, "linux");
  assert.ok(Number.isSafeInteger(rootPid) && rootPid > 1);
  const result = spawnSync("ps", ["-eo", "pid=,ppid=,rss="], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(result.status, 0, result.stderr);
  const rows = result.stdout
    .trim()
    .split(/\n/)
    .map((s) => s.trim().split(/\s+/).map(Number));
  assert.ok(rows.every((r) => r.length === 3 && r.every(Number.isSafeInteger)));
  const members = new Set([rootPid]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const [pid, ppid] of rows)
      if (members.has(ppid) && !members.has(pid)) {
        members.add(pid);
        changed = true;
      }
  }
  const matching = rows.filter(([pid]) => members.has(pid));
  assert.ok(
    matching.some(([pid]) => pid === rootPid),
    "Exact chrome process not found",
  );
  // Aggregate RSS includes shared pages counted in each process; it is not
  // PSS and must not be mixed with OS-specific RSS accounting.
  return matching.reduce((sum, r) => sum + r[2], 0) * 1024;
}
export function metricMap(response) {
  const map = Object.fromEntries(
    response.metrics.map((m) => [m.name, m.value]),
  );
  for (const k of [
    "TaskDuration",
    "ScriptDuration",
    "LayoutDuration",
    "JSHeapUsedSize",
    "Nodes",
  ]) {
    assert.ok(
      Number.isFinite(map[k]) && map[k] >= 0,
      "Missing CDP metric " + k,
    );
  }
  return map;
}
export function summarizeLayout(samples) {
  const metrics = [
    "rendererReadyMs",
    "fullFileReadyMs",
    "wheelReadyMs",
    "idleTaskMs",
    "wheelTaskMs",
    "wheelScriptMs",
    "heapBytes",
    "nodes",
    "rssBytes",
    "mountedBodies",
    "comparisonReads",
  ];
  return Object.fromEntries(
    metrics.map((k) => [k, describeSample(samples.map((s) => s[k]))]),
  );
}
