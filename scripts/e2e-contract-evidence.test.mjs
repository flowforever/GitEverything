import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { evaluateContract, validateAssertions } from "./run-e2e-contract.mjs";
const repo = path.resolve("/example");
const p = "src/test/contract.test.ts";
const a = { path: p, title: "preserves original Git state" };
const c = { id: "GE-GIT-001", required_matrix: [{ level: "contract", platform: "linux" }], candidate_evidence: [p] };
const entry = { id: c.id, level: "contract", platform: "linux", coverage: "partial-subchecks", assertions: [a] };
const registry = { schema_version: 1, cases: [entry] };
const result = (name = p, status = "passed", title = a.title) => ({ testResults: [{ name: path.resolve(repo, name), assertionResults: [{ title, status, fullName: "Git isolation " + title }] }] });
test("exact file and title pass only as partial subcheck", () => {
  validateAssertions(registry, [c]);
  const v = evaluateContract(registry, result(), repo, "linux")[0];
  assert.equal(v.result, "subchecks-passed");
  assert.equal(v.coverage, "partial-subchecks");
});
test("missing file/title, skipped and native scope never pass", () => {
  for (const r of [result("src/test/other.test.ts"), result(p,"passed","different"), result(p,"skipped")])
    assert.equal(evaluateContract(registry, r, repo, "linux")[0].result, "subchecks-not-passed");
  assert.deepEqual(evaluateContract(registry, result(), repo, "windows"), []);
});
test("duplicate same-title assertions cannot pass", () => {
  const r = result(); r.testResults[0].assertionResults.push(r.testResults[0].assertionResults[0]);
  assert.equal(evaluateContract(registry, r, repo, "linux")[0].assertions[0].status, "ambiguous");
});
test("unregistered assertion and false complete coverage are rejected", () => {
  assert.throws(() => validateAssertions({ ...registry, cases: [{ ...entry, coverage: "complete" }] }, [c]), /must not claim/);
  assert.throws(() => validateAssertions(registry, [{ ...c, candidate_evidence: [] }]), /Unregistered/);
});

test("the checked-in contract assertions are registered against real candidate files", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const actualRegistry = JSON.parse(readFileSync(path.join(root, "test/e2e/catalog/assertions.json"), "utf8"));
  const actualCatalog = JSON.parse(readFileSync(path.join(root, "test/e2e/catalog/cases.json"), "utf8"));
  validateAssertions(actualRegistry, actualCatalog.cases, p => existsSync(path.join(root, p)));
});
