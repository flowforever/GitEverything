import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolvePnpmLockText } from "../src/lib/extensions/pnpm-project-lock-reader.ts";
import { decodeSafeProjectYaml } from "../src/lib/extensions/safe-project-yaml.ts";

function decoded(text) {
  const result = decodeSafeProjectYaml(text);
  assert.equal(result.status, "parsed", JSON.stringify(result));
  return result.value;
}
test("safe YAML accepts normal pnpm workspace globs, comments, scalar types", () => {
  const data = decoded(
    "packages:\n  - 'packages/*'\n  - 'apps/**'\n  - '!apps/test'\nsettings:\n  yes: true\n  count: 2\n  missing: null\n  quoted: '9.0'\n",
  );
  assert.deepEqual(data.packages, ["packages/*", "apps/**", "!apps/test"]);
  assert.deepEqual(
    { ...data.settings },
    { yes: true, count: 2, missing: null, quoted: "9.0" },
  );
  assert.equal(Object.getPrototypeOf(data), null);
  assert.equal(Object.getPrototypeOf(data.settings), null);
});
test("safe YAML rejects duplicate keys and malformed/multiple documents", () => {
  assert.equal(
    decodeSafeProjectYaml("packages: []\npackages: [apps/*]\n").reason,
    "yaml-duplicate-key",
  );
  assert.equal(decodeSafeProjectYaml("packages: [\n").status, "invalid");
  assert.equal(
    decodeSafeProjectYaml("---\na: 1\n---\nb: 2\n").status,
    "invalid",
  );
});
test("safe YAML refuses anchor/alias, merge, tags, custom versions, complex keys", () => {
  for (const value of [
    "a: &x [1, 2]\nb: *x\n",
    "a: *unknown\n",
    "a: { <<: { b: 1 }, c: 2 }\n",
    "a: !!str 1\n",
    "a: !unsafe payload\n",
    "%YAML 1.1\n---\npackages: [apps/*]\n",
    "? [a, b]\n: 1\n",
  ])
    assert.notEqual(decodeSafeProjectYaml(value).status, "parsed", value);
  assert.equal(
    decodeSafeProjectYaml("a: { <<: { b: 1 }, c: 2 }\n").reason,
    "yaml-merge-key",
  );
});
test("safe YAML does not expose prototype or execute special keys", () => {
  const result = decoded(
    "__proto__: { polluted: true }\nconstructor: ordinary\n",
  );
  assert.equal(Object.getPrototypeOf(result), null);
  assert.equal(result.__proto__.polluted, true);
  assert.equal(result.constructor, "ordinary");
  assert.equal({}.polluted, undefined);
});
test("safe YAML caps text, scalar, depth and unsafe integer", () => {
  assert.equal(
    decodeSafeProjectYaml("x".repeat(8 * 1024 * 1024 + 1)).reason,
    "yaml-size",
  );
  assert.equal(
    decodeSafeProjectYaml("a: " + "x".repeat(128 * 1024 + 1)).reason,
    "yaml-scalar",
  );
  assert.equal(
    decodeSafeProjectYaml("a: " + "[".repeat(70) + "0" + "]".repeat(70)).status,
    "capped",
  );
  assert.equal(
    decodeSafeProjectYaml("a: 9007199254740992").reason,
    "yaml-unsafe-number",
  );
  assert.equal(decodeSafeProjectYaml("a: .inf").status, "unsupported");
});
const fixture = `lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      foo:
        specifier: ^1
        version: 1.0.0(bar@1.0.0)
  apps/web:
    dependencies:
      foo:
        specifier: ^1
        version: 1.0.0(bar@2.0.0)
      shared:
        specifier: workspace:*
        version: link:../../packages/shared
  packages/shared: {}
packages:
  foo@1.0.0:
    resolution: {integrity: sha512-fixture}
  bar@1.0.0: {}
  bar@2.0.0: {}
snapshots:
  foo@1.0.0(bar@1.0.0):
    dependencies:
      bar: 1.0.0
  foo@1.0.0(bar@2.0.0):
    dependencies:
      bar: 2.0.0
  bar@1.0.0: {}
  bar@2.0.0: {}
`;
test("raw pnpm v9 YAML reads exact importer/peer graph and relative workspace link", () => {
  const root = resolvePnpmLockText(
    fixture,
    { kind: "importer", path: "" },
    "foo",
  );
  const app = resolvePnpmLockText(
    fixture,
    { kind: "importer", path: "apps/web" },
    "foo",
  );
  assert.equal(root.status, "resolved");
  assert.equal(app.status, "resolved");
  assert.notEqual(root.package.locator, app.package.locator);
  assert.equal(
    resolvePnpmLockText(
      fixture,
      { kind: "snapshot", locator: root.package.locator },
      "bar",
    ).package.version,
    "1.0.0",
  );
  assert.equal(
    resolvePnpmLockText(
      fixture,
      { kind: "snapshot", locator: app.package.locator },
      "bar",
    ).package.version,
    "2.0.0",
  );
  assert.equal(
    resolvePnpmLockText(
      fixture,
      { kind: "importer", path: "apps/web" },
      "shared",
    ).package.location,
    "packages/shared",
  );
});
test("raw pnpm unsupported YAML and lock version produce explicit failure, no fallback", () => {
  assert.equal(
    resolvePnpmLockText(
      fixture.replace("'9.0'", "'6.0'"),
      { kind: "importer", path: "" },
      "foo",
    ).status,
    "unsupported",
  );
  assert.equal(
    resolvePnpmLockText(
      fixture + "importers: {}\n",
      { kind: "importer", path: "" },
      "foo",
    ).reason,
    "yaml-duplicate-key",
  );
});
test("actual repository pnpm lock parses and resolves the pinned direct YAML runtime", () => {
  const lock = readFileSync(
    new URL("../pnpm-lock.yaml", import.meta.url),
    "utf8",
  );
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  const result = resolvePnpmLockText(
    lock,
    { kind: "importer", path: "" },
    "yaml",
  );
  assert.equal(result.status, "resolved", JSON.stringify(result));
  assert.equal(result.package.version, manifest.dependencies.yaml);
  assert.equal(result.package.locator, "yaml@" + manifest.dependencies.yaml);
  assert.equal(result.package.evidence, "lock-metadata-only");
  assert.match(result.package.artifact.integrity, /^sha512-/);
});
