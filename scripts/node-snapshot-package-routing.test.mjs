import assert from "node:assert/strict";
import test from "node:test";
import { resolveSnapshotDependency } from "../src/features/pulls/definition/node-snapshot-package-routing.ts";

const npm = (packages) =>
  JSON.stringify({
    lockfileVersion: 3,
    packages: { "": { name: "root" }, ...packages },
  });
const run = (
  files,
  issuerPath = "src/main.ts",
  immutable = true,
  current = () => true,
) => {
  const reads = [];
  return {
    reads,
    result: resolveSnapshotDependency({
      paths: [issuerPath, ...Object.keys(files)],
      issuerPath,
      packageName: "foo",
      immutable,
      current,
      readText: async (path) => {
        reads.push(path);
        return files[path] ?? null;
      },
    }),
  };
};
test("npm snapshot routing chooses exact nearest importer and virtual Git pin", async () => {
  const pin = "git+https://example.test/foo.git#" + "a".repeat(40);
  const r = run(
    {
      "package-lock.json": npm({ "node_modules/foo": { version: "1.0.0" } }),
      "apps/a/package-lock.json": npm({
        "node_modules/foo": { version: "2.0.0", resolved: pin },
        "node_modules/other/node_modules/foo": { version: "3.0.0" },
      }),
    },
    "apps/a/src/main.ts",
  );
  const x = await r.result;
  assert.equal(x.status, "resolved");
  assert.equal(x.versionHint, "2.0.0");
  assert.equal(x.virtualLocation, "apps/a/node_modules/foo");
  assert.equal(
    JSON.parse(x.npmPinMetadata).packages["node_modules/foo"].resolved,
    pin,
  );
  assert.deepEqual(r.reads, ["apps/a/package-lock.json"]);
});
test("live lock metadata cannot establish automatic source or version target", async () => {
  const x = await run(
    {
      "package-lock.json": npm({
        "node_modules/foo": {
          version: "2.0.0",
          resolved: "https://example.test/foo.tgz",
        },
      }),
    },
    undefined,
    false,
  ).result;
  assert.equal(x.status, "resolved");
  assert.equal(x.versionHint, null);
  assert.equal(x.npmPinMetadata, undefined);
  assert.equal(x.virtualLocation, undefined);
  assert.match(x.sourceHint, /live revision, source not verified/);
});
test("pnpm raw metadata chooses actual workspace importer and peer variant", async () => {
  const r = run(
    {
      "pnpm-lock.yaml": `lockfileVersion: '9.0'
importers:
  .:
    dependencies: {foo: {specifier: ^1, version: 1.0.0}}
  apps/a:
    dependencies: {foo: {specifier: ^2, version: 2.0.0(bar@1.0.0)}}
packages:
  foo@1.0.0: {}
  foo@2.0.0: {}
snapshots:
  foo@1.0.0: {}
  foo@2.0.0(bar@1.0.0): {}
`,
      "package.json": "{}",
      "apps/a/package.json": "{}",
    },
    "apps/a/src/main.ts",
  );
  const x = await r.result;
  assert.equal(x.status, "resolved");
  assert.equal(x.versionHint, "2.0.0");
  assert.equal(x.virtualLocation, undefined);
  assert.match(x.locator.locator, /bar@1.0.0/);
  assert.deepEqual(r.reads, ["pnpm-lock.yaml", "apps/a/package.json"]);
});
test("PnP executable-only and mixed manager locks fail without reading either", async () => {
  for (const files of [
    { ".pnp.cjs": "throw new Error()", "yarn.lock": "data" },
    { "package-lock.json": "{}", "pnpm-lock.yaml": "data" },
  ]) {
    const r = run(files);
    assert.notEqual((await r.result).status, "resolved");
    assert.deepEqual(r.reads, []);
  }
});
test("PnP data-only routes archive locator without reading executable or archive", async () => {
  const data = {
    ignorePatternData: null,
    enableTopLevelFallback: false,
    packageRegistryData: [
      [
        null,
        [
          [
            null,
            {
              packageLocation: "./",
              packageDependencies: [["foo", "npm:2.0.0"]],
              linkType: "SOFT",
            },
          ],
        ],
      ],
      [
        "foo",
        [
          [
            "npm:2.0.0",
            {
              packageLocation: "./.yarn/cache/foo.zip/node_modules/foo/",
              packageDependencies: [],
              linkType: "HARD",
            },
          ],
        ],
      ],
    ],
  };
  const r = run({
    ".pnp.cjs": "unsafe",
    ".pnp.data.json": JSON.stringify(data),
  });
  const x = await r.result;
  assert.equal(x.status, "resolved");
  assert.equal(x.locator.manager, "yarn-pnp");
  assert.equal(x.virtualLocation, undefined);
  assert.deepEqual(r.reads, [".pnp.data.json"]);
});
test("snapshot cancellation during native metadata read does not return stale route", async () => {
  let active = true;
  const result = await resolveSnapshotDependency({
    paths: ["src/main.ts", "package-lock.json"],
    issuerPath: "src/main.ts",
    packageName: "foo",
    immutable: true,
    current: () => active,
    readText: async () => {
      active = false;
      return npm({ "node_modules/foo": { version: "2.0.0" } });
    },
  });
  assert.equal(result.status, "unavailable");
});
