import assert from "node:assert/strict";
import test from "node:test";
import {
  createMarkdownQuietWindow,
  exactQuietGeometry,
} from "./markdown-quiet.mjs";

const sample = (frameTime, overrides = {}) => ({
  frameTime,
  geometry: Array(19).fill(100),
  quietGeneration: 1,
  loading: 0,
  current: ["README.md"],
  candidateCount: 1,
  visible: true,
  enabled: true,
  hit: true,
  pointerEvents: [],
  events: [],
  ...overrides,
});
test("real-frame count and quiet duration both required", () => {
  const q = createMarkdownQuietWindow();
  for (let i = 0; i < 8; i++) assert.equal(q.observe(sample(i * 100)), null);
  const got = q.observe(sample(850));
  assert.equal(got.frames, 9);
  assert.equal(got.ground.frameTime, 0);
  const sparse = createMarkdownQuietWindow();
  assert.equal(sparse.observe(sample(0)), null);
  assert.equal(sparse.observe(sample(1000)), null);
});
test("wrong path/ambiguous/hit/disabled/loading/pre-input resets exact readiness", () => {
  for (const bad of [
    { current: ["other.ts"] },
    { current: ["README.md", "other.ts"] },
    { candidateCount: 2 },
    { visible: false },
    { enabled: false },
    { hit: false },
    { loading: 1 },
    { pointerEvents: [{}] },
    { events: [{}] },
    { geometry: [1] },
    { geometry: Array(19).fill(NaN) },
    { quietGeneration: null },
  ]) {
    const q = createMarkdownQuietWindow();
    assert.equal(q.observe(sample(0)), null);
    assert.equal(q.observe(sample(900, bad)), null);
    assert.equal(q.observe(sample(901)), null);
    assert.equal(q.summary().frames, 1);
  }
});
test("same-node generation and baseline geometry forbid gradual drift, remount and same frame", () => {
  const start = sample(0);
  assert.equal(
    exactQuietGeometry(start, sample(1, { geometry: Array(19).fill(100.24) })),
    true,
  );
  assert.equal(
    exactQuietGeometry(start, sample(1, { geometry: Array(19).fill(100.25) })),
    false,
  );
  assert.equal(
    exactQuietGeometry(start, sample(1, { quietGeneration: 2 })),
    false,
  );
  const q = createMarkdownQuietWindow();
  q.observe(start);
  q.observe(sample(100, { geometry: Array(19).fill(100.2) }));
  assert.equal(
    q.observe(sample(200, { geometry: Array(19).fill(100.4) })),
    null,
  );
  assert.equal(q.summary().frames, 1);
  assert.equal(
    q.observe(sample(200, { geometry: Array(19).fill(100.4) })),
    null,
  );
  assert.equal(q.summary().frames, 1);
});

test("paired benchmark overlays and hashes the exact imported quiet helper", async () => {
  const { readFile } = await import("node:fs/promises");
  const harness = await readFile(
    new URL("./check-preferences.mjs", import.meta.url),
    "utf8",
  );
  const paired = await readFile(
    new URL(
      "../../scripts/e2e-paired-renderer-performance.sh",
      import.meta.url,
    ),
    "utf8",
  );
  const hashBlock =
    /const harness = createHash\("sha256"\);\s+for \(const name of \[([\s\S]*?)\]\)/.exec(
      harness,
    );
  const overlayBlock = /^harness=\(\n([\s\S]*?)^\)/m.exec(paired);
  assert.ok(hashBlock);
  assert.ok(overlayBlock);
  const hashPaths = Array.from(
    hashBlock[1].matchAll(/"([^"]+)"/g),
    (m) => m[1],
  );
  const copyPaths = overlayBlock[1].trim().split(/\s+/);
  assert.deepEqual(hashPaths, copyPaths);
  assert.equal(
    hashPaths.filter(
      (p) => p === "test/apple-review-browser/markdown-quiet.mjs",
    ).length,
    1,
  );
  assert.match(harness, /from "\.\/markdown-quiet\.mjs";/);
});

test("final restored Markdown Diff uses the exact quiet guard in every layout", async () => {
  const { readFile } = await import("node:fs/promises");
  const harness = await readFile(
    new URL("./check-preferences.mjs", import.meta.url),
    "utf8",
  );
  assert.match(
    harness,
    /"remembered exact old snapshot"\);\s+await selectMode\("Markdown Diff", "diff", true\);\s+await until\(both, "restore default comparison"\);/,
  );
  assert.doesNotMatch(
    harness,
    /await selectMode\("Markdown Diff", "diff", [^)]*layout/,
  );
});
