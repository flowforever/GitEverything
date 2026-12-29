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

test("WT004 reuses both shared fixtures and separately proves Tray recovery and observation scope", () => {
  const read=(p)=>readFileSync(new URL(p,import.meta.url),"utf8");
  const runner=read("./run-e2e-browser.mjs");
  const build=read("../test/desktop-layout-browser/build-all.mjs");
  assert.equal((runner.match(/\["tray-activity-semantic", "test\/apple-repo-browser\/tray-activity-semantic-check\.mjs"\]/g)??[]).length,1);
  assert.match(runner,/APPLE_REPO_FIXTURE_DIST: path\.join\(output, "fixtures"\)/);
  assert.match(runner,/APPLE_REPO_REUSE: "1"/);
  for(const path of ["tray-activity-semantic.html","agent-observation-scope-fixture.html"])
    assert.equal(build.split('path.resolve("test/apple-repo-browser/'+path+'")').length-1,1);
  const tray=read("../test/apple-repo-browser/tray-activity-semantic-check.mjs");
  assert.match(tray,/await verifyObservationScope\(/);
  const source=tray+"\n"+read("../test/apple-repo-browser/agent-observation-scope-journey.mjs");
  const markers=[...source.matchAll(/evidence\(\s*"GE-WT-004",\s*"([^"]+)",\s*"([^"]+)"/g)].map(m=>({id:"GE-WT-004",check:m[1],variant:m[2]}));
  assert.equal(markers.length,2);
  const entries=JSON.parse(read("../test/e2e/catalog/renderer-assertions.json")).checks.filter(x=>x.suite==="tray-activity-semantic");
  assert.deepEqual(entries.flatMap(x=>x.variants.map(variant=>({id:x.id,check:x.check,variant}))),markers);
  const cases=JSON.parse(read("../test/e2e/catalog/cases.json")).cases;
  const reg={schema_version:1,checks:entries};
  const lines=markers.map(x=>"GE_RENDERER_CHECK "+JSON.stringify(x));
  const evaluate=(log,conclusion="passed")=>evaluateRenderer(reg,cases,{"tray-activity-semantic":{log:log.join("\n"),conclusion}});
  assert.equal(evaluate(lines).outcome,"subchecks-passed");
  assert.equal(evaluate(lines).coverage,"partial-subchecks");
  for(const bad of [lines.slice(1),[...lines,lines[0]],[...lines,lines[1].replace("synthetic-IPC-real-Chromium","other")]]) assert.equal(evaluate(bad).outcome,"failed");
  assert.equal(evaluate(lines,"failed").outcome,"failed");
});

test("DIF007 distinct code hunk reverse reuses the existing review fixture and requires both actual variants", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const runner = read("./run-e2e-browser.mjs");
  const build = read("../test/desktop-layout-browser/build-all.mjs");
  const source = read("../test/apple-review-browser/two-code-hunks-journey.mjs");
  const child = read("../test/apple-review-browser/two-code-hunks-check.mjs");
  assert.equal((runner.match(/\["two-code-hunks", "test\/apple-review-browser\/two-code-hunks-check\.mjs"\]/g) ?? []).length, 1);
  assert.match(runner, /GE_TWO_CODE_HUNKS_FIXTURE_DIST: path\.join\(output, "fixtures"\)/);
  assert.match(runner, /GE_TWO_CODE_HUNKS_REUSE: "1"/);
  assert.equal((build.match(/path\.resolve\("test\/apple-review-browser\/fixture\.html"\)/g) ?? []).length, 1);
  assert.match(child, /GE_TWO_CODE_HUNKS_REUSE === "1"/);
  assert.match(source, /"GE_RENDERER_CHECK "[\s\S]*id: "GE-DIF-007",[\s\S]*check: "actual-code-two-distinct-hunks-space-shift-space",/);
  const entries = JSON.parse(read("../test/e2e/catalog/renderer-assertions.json")).checks.filter(x => x.suite === "two-code-hunks");
  assert.deepEqual(entries, [{id:"GE-DIF-007",check:"actual-code-two-distinct-hunks-space-shift-space",suite:"two-code-hunks",variants:["vertical/light","compact/dark"]}]);
  const cases = JSON.parse(read("../test/e2e/catalog/cases.json")).cases;
  const reg = {schema_version:1,checks:entries};
  const lines = entries.flatMap(x=>x.variants.map(variant=>"GE_RENDERER_CHECK "+JSON.stringify({id:x.id,check:x.check,variant})));
  const evaluate=(log,conclusion="passed")=>evaluateRenderer(reg,cases,{"two-code-hunks":{log:log.join("\n"),conclusion}});
  assert.equal(evaluate(lines).outcome,"subchecks-passed");
  assert.equal(evaluate(lines).coverage,"partial-subchecks");
  for(const bad of [lines.slice(1),[...lines,lines[0]],[...lines,lines[1].replace("compact/dark","other")]]) assert.equal(evaluate(bad).outcome,"failed");
  assert.equal(evaluate(lines,"failed").outcome,"failed");
});

test("exact current agent and confirmation partial renderer markers require actual passing suites, reusing the fixture graph", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const run = read("./run-e2e-browser.mjs");
  const graph = read("../test/desktop-layout-browser/build-all.mjs");
  assert.equal((run.match(/\["agent-remaining-semantic", "test\/apple-repo-browser\/agent-remaining-semantic-check\.mjs"\]/g) ?? []).length, 1);
  assert.match(run, /APPLE_REPO_FIXTURE_DIST: path\.join\(output, "fixtures"\)/);
  assert.match(run, /APPLE_REPO_REUSE: "1"/);
  assert.equal((graph.match(/path\.resolve\("test\/apple-repo-browser\/agent-remaining-semantic\.html"\)/g) ?? []).length, 1);
  const agent = read("../test/apple-repo-browser/agent-remaining-semantic-check.mjs");
  assert.match(agent, /APPLE_REPO_REUSE === "1"/);
  const declared = [...agent.matchAll(/evidence\(\s*"(GE-(?:AG|NAT)-00[2348])",\s*"([^"]+)",\s*"([^"]+)",?\s*\)/g)].map(m => ({id:m[1],check:m[2],variant:m[3]}));
  assert.equal(declared.length, 4);
  const all = JSON.parse(read("../test/e2e/catalog/renderer-assertions.json")).checks;
  const agentEntries = all.filter(x=>x.suite==="agent-remaining-semantic");
  const modal = all.filter(x=>x.suite==="modal"&&x.check==="actual-confirmation-ax-names-tab-containment-escape-cancel");
  assert.deepEqual(agentEntries.flatMap(x=>x.variants.map(variant=>({id:x.id,check:x.check,variant}))), declared);
  assert.deepEqual(modal,[{id:"GE-NAT-008", check:"actual-confirmation-ax-names-tab-containment-escape-cancel", suite:"modal", variants:["chromium-ax-keyboard-only"]}]);
  const cases = JSON.parse(read("../test/e2e/catalog/cases.json")).cases;
  const reg={schema_version:1,checks:[...agentEntries,...modal]};
  const lines=(entries)=>entries.flatMap(x=>x.variants.map(variant=>"GE_RENDERER_CHECK "+JSON.stringify({id:x.id,check:x.check,variant}))).join("\n");
  const agentLog=lines(agentEntries), modalLog=lines(modal);
  const evaluate=(agentLog,modalLog,agentConclusion="passed",modalConclusion="passed")=>evaluateRenderer(reg,cases,{"agent-remaining-semantic":{log:agentLog,conclusion:agentConclusion},modal:{log:modalLog,conclusion:modalConclusion}});
  assert.equal(evaluate(agentLog,modalLog).outcome,"subchecks-passed");
  assert.equal(evaluate(agentLog,modalLog).coverage,"partial-subchecks");
  for(const r of [
    evaluate(agentLog,""),
    evaluate("",modalLog),
    evaluate(agentLog+"\n"+agentLog,modalLog),
    evaluate(modalLog,agentLog),
    evaluate(agentLog,modalLog,"failed"),
    evaluate(agentLog,modalLog,"passed","failed"),
  ]) assert.equal(r.outcome,"failed");
});

test("agent hooks and Tray journeys require all four exact partial markers and reuse the shared fixture graph", () => {
  const read = path => readFileSync(new URL(path,import.meta.url),"utf8");
  const suite="agent-hooks-tray-semantic";
  const runner=read("./run-e2e-browser.mjs"), graph=read("../test/desktop-layout-browser/build-all.mjs");
  assert.equal((runner.match(/\["agent-hooks-tray-semantic", "test\/apple-repo-browser\/agent-hooks-tray-semantic-check\.mjs"\]/g)??[]).length,1);
  assert.equal((graph.match(/path\.resolve\("test\/apple-repo-browser\/agent-hooks-tray-semantic\.html"\)/g)??[]).length,1);
  const all=JSON.parse(read("../test/e2e/catalog/renderer-assertions.json"));
  const cases=JSON.parse(read("../test/e2e/catalog/cases.json")).cases;
  const entries=all.checks.filter(c=>c.suite===suite);
  assert.equal(entries.length,4);
  assert.deepEqual(entries.map(x=>x.id),["GE-AG-001","GE-AG-001","GE-AG-005","GE-AG-005"]);
  assert.ok(entries.every(x=>JSON.stringify(x.variants)==='["synthetic-IPC-real-Chromium"]'));
  const authored=read("../test/apple-repo-browser/agent-hooks-tray-semantic-check.mjs");
  for(const x of entries) assert.ok(authored.includes('evidence("'+x.id+'","'+x.check+'","synthetic-IPC-real-Chromium")'));
  const subreg={...all,checks:entries};
  const marks=entries.map(x=>"GE_RENDERER_CHECK "+JSON.stringify({id:x.id,check:x.check,variant:x.variants[0]}));
  const evaluate=(log,conclusion="passed",name=suite)=>evaluateRenderer(subreg,cases,{[name]:{log,conclusion}});
  assert.equal(evaluate(marks.join("\n")).outcome,"subchecks-passed");
  assert.equal(evaluate(marks.join("\n")).coverage,"partial-subchecks");
  for(const result of [evaluate(marks.slice(1).join("\n")),evaluate(marks.concat(marks[0]).join("\n")),evaluate(marks.join("\n"),"failed"),evaluate(marks.join("\n"),"passed","wrong-suite")]) assert.equal(result.outcome,"failed");
});

test("AI finding/private history and exact MR chat context require actual passing distinct current renderer markers", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const run = read("./run-e2e-browser.mjs");
  const graph = read("../test/desktop-layout-browser/build-all.mjs");
  assert.equal((run.match(/\["ai-context-semantic", "test\/apple-review-browser\/ai-context-semantic-check\.mjs"\]/g) ?? []).length, 1);
  assert.match(run, /APPLE_REPO_FIXTURE_DIST: path\.join\(output, "fixtures"\)/);
  assert.match(run, /APPLE_REPO_REUSE: "1"/);
  assert.equal((graph.match(/path\.resolve\("test\/apple-review-browser\/ai-context-semantic\.html"\)/g) ?? []).length, 1);
  const runner = read("../test/apple-review-browser/ai-context-semantic-check.mjs");
  assert.match(runner, /APPLE_REPO_REUSE === "1"/);
  const declared = [...runner.matchAll(/evidence\(\s*"(GE-AI-00[35])",\s*"([^"]+)",\s*"([^"]+)",?\s*\)/g)].map(m=>({id:m[1],check:m[2],variant:m[3]}));
  assert.equal(declared.length,5);
  const all = JSON.parse(read("../test/e2e/catalog/renderer-assertions.json")).checks;
  const entries = all.filter(x=>x.suite==="ai-context-semantic");
  assert.deepEqual(entries.flatMap(x=>x.variants.map(variant=>({id:x.id,check:x.check,variant}))),declared);
  const cases = JSON.parse(read("../test/e2e/catalog/cases.json")).cases;
  const registry={schema_version:1,checks:entries};
  const lines=declared.map(x=>"GE_RENDERER_CHECK "+JSON.stringify(x));
  const evaluate=(log,conclusion="passed")=>evaluateRenderer(registry,cases,{"ai-context-semantic":{log,conclusion}});
  assert.equal(evaluate(lines.join("\n")).outcome,"subchecks-passed");
  assert.equal(evaluate(lines.join("\n")).coverage,"partial-subchecks");
  for(let i=0;i<lines.length;i++)assert.equal(evaluate(lines.filter((_,j)=>j!==i).join("\n")).outcome,"failed");
  assert.equal(evaluate(lines.concat(lines[0]).join("\n")).outcome,"failed");
  assert.equal(evaluate(lines.join("\n"),"failed").outcome,"failed");
});
