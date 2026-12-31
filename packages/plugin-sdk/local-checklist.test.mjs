import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validateManifestText } from "./index.mjs";

const sample = JSON.parse(
  readFileSync(
    new URL(
      "../../examples/plugins/local-checklist/manifest.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const check = (m) =>
  validateManifestText(JSON.stringify(m), { appVersion: "0.15.111" });
test("installed declarative checklist is eligible only for active dashboard locations", () => {
  const result = check(sample);
  assert.equal(result.ok, true);
  assert.equal(result.enableEligible, true);
  for (const location of ["mr.review", "repo.changes", "myWork.issues"]) {
    const m = structuredClone(sample);
    m.contributes.views[0].location = location;
    assert.equal(check(m).ok, false);
  }
  const m = structuredClone(sample);
  m.contributes.views[0].nodes = [
    {
      type: "stack",
      id: "group",
      label: "Group",
      children: m.contributes.views[0].nodes,
    },
  ];
  assert.equal(check(m).ok, false);
});
test("strict checkbox values, bounded text, unique portable IDs and no callbacks", () => {
  const item = { id: "one", label: "One", checked: false };
  for (const items of [
    [],
    [item, item],
    [item, { ...item, id: "con" }],
    [{ ...item, checked: "false" }],
    [{ ...item, handler: "run" }],
    [{ ...item, label: "é".repeat(61) }],
    Array.from({ length: 17 }, (_, i) => ({ ...item, id: "i" + i })),
  ]) {
    const m = structuredClone(sample);
    m.contributes.views[0].nodes[0].items = items;
    assert.equal(check(m).ok, false);
  }
  for (const property of ["onChange", "submit", "url", "commandId"]) {
    const m = structuredClone(sample);
    m.contributes.views[0].nodes[0][property] = "host";
    assert.equal(check(m).ok, false);
  }
});
