import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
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


test("MR refresh maintenance requires every exact authored marker and the shared fixture build", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const runner = read("./run-e2e-browser.mjs");
  const build = read("../test/desktop-layout-browser/build-all.mjs");
  assert.equal((runner.match(/\["mr-refresh", "test\/apple-review-browser\/mr-refresh\/check\.mjs"\]/g) ?? []).length, 1);
  assert.match(runner, /GE_MR_REFRESH_FIXTURE_DIST: path\.join\(output, "fixtures"\)/);
  assert.match(runner, /GE_MR_REFRESH_REUSE: "1"/);
  assert.equal((build.match(/path\.resolve\("test\/apple-review-browser\/mr-refresh\/fixture\.html"\)/g) ?? []).length, 1);
  const source = read("../test/apple-review-browser/mr-refresh/check.mjs");
  const declared = [...source.matchAll(/evidence\(\s*"(GE-MR-00[59])",\s*"([^"]+)",\s*"([^"]+)",\s*\)/g)].map((m) => ({id:m[1],check:m[2],variant:m[3]}));
  assert.equal(declared.length, 6);
  assert.equal(declared.filter(x => x.id === "GE-MR-005").length, 4);
  assert.equal(declared.filter(x => x.id === "GE-MR-009").length, 2);
  const entries = JSON.parse(read("../test/e2e/catalog/renderer-assertions.json")).checks.filter(x => x.suite === "mr-refresh");
  assert.deepEqual(entries.flatMap(x => x.variants.map(variant => ({id:x.id,check:x.check,variant}))), declared);
  const cases = JSON.parse(read("../test/e2e/catalog/cases.json")).cases;
  const reg = {schema_version:1,checks:entries};
  const lines = declared.map(x => "GE_RENDERER_CHECK " + JSON.stringify(x));
  const evaluate = (log, conclusion="passed") => evaluateRenderer(reg,cases,{"mr-refresh":{log:log.join("\n"),conclusion}});
  assert.equal(evaluate(lines).outcome,"subchecks-passed");
  for (const bad of [lines.slice(1), [...lines, lines[0]], [...lines, lines[0].replace("split/light","split/dark")]]) assert.equal(evaluate(bad).outcome,"failed");
  assert.equal(evaluate(lines,"failed").outcome,"failed");
});

test("palette regression reuses the existing Tools fixture with exact real light/dark markers", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const runner = read("./run-e2e-browser.mjs");
  const build = read("../test/desktop-layout-browser/build-all.mjs");
  const source = read("../test/apple-repo-browser/palette-focus-journey.mjs");
  const child = read("../test/apple-repo-browser/palette-focus-regression.mjs");
  assert.equal((runner.match(/\["palette-focus", "test\/apple-repo-browser\/palette-focus-regression\.mjs"\]/g) ?? []).length, 1);
  assert.match(runner, /GE_APP008_FIXTURE_DIST: path\.join\(output, "fixtures"\)/);
  assert.match(runner, /GE_APP008_REUSE: "1"/);
  assert.equal((build.match(/path\.resolve\("test\/apple-repo-browser\/tools-integrations-journey-fixture\.html"\)/g) ?? []).length, 1);
  assert.match(child, /for \(const theme of \["light", "dark"\]\)/);
  assert.match(child, /GE_APP008_REUSE,\s*"1"/);
  const names = [...source.matchAll(/\bevidence\(\s*"([^"]+)"/g)].map(m => m[1]);
  assert.equal(names.length, 4);
  const entries = JSON.parse(read("../test/e2e/catalog/renderer-assertions.json")).checks.filter(x => x.suite === "palette-focus");
  assert.deepEqual(entries, names.map(check => ({ id: "GE-APP-008", check, suite: "palette-focus", variants: ["light", "dark"] })));
  const cases = JSON.parse(read("../test/e2e/catalog/cases.json")).cases;
  const reg = { schema_version: 1, checks: entries };
  const lines = entries.flatMap(x=>x.variants.map(variant => "GE_RENDERER_CHECK " + JSON.stringify({ id:x.id, check:x.check, variant })));
  const evaluate = (log, conclusion="passed") => evaluateRenderer(reg,cases,{"palette-focus":{log:log.join("\n"),conclusion}});
  assert.equal(evaluate(lines).outcome,"subchecks-passed");
  assert.equal(evaluate(lines).coverage,"partial-subchecks");
  for (const bad of [lines.slice(1), [...lines, lines[0]], [...lines, lines[0].replace('"light"','"other"')]]) assert.equal(evaluate(bad).outcome,"failed");
  assert.equal(evaluate(lines,"failed").outcome,"failed");
});
