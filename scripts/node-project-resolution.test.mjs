import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import {
  pnpZipFileLocator,
  readPackageZipFile,
} from "../src/lib/extensions/node-package-zip.ts";
import {
  resolveNpmPackage,
  resolvePnpmPackage,
  resolveYarnClassicPackage,
  resolveYarnPnpPackage,
} from "../src/lib/extensions/node-project-resolution.ts";

const npm = (packages, version = 3) =>
  JSON.stringify({
    lockfileVersion: version,
    packages: { "": { name: "root" }, ...packages },
  });
const pnpm = {
  lockfileVersion: "9.0",
  importers: {
    ".": {
      dependencies: { foo: { specifier: "^1", version: "1.0.0(bar@1.0.0)" } },
    },
    "apps/a": {
      dependencies: {
        foo: { specifier: "^1", version: "1.0.0(bar@2.0.0)" },
        shared: {
          specifier: "workspace:*",
          version: "link:../../packages/shared",
        },
      },
    },
    "packages/shared": {},
  },
  packages: {
    "foo@1.0.0": { resolution: { integrity: "sha512-fixture" } },
    "bar@1.0.0": {},
    "bar@2.0.0": {},
  },
  snapshots: {
    "foo@1.0.0(bar@1.0.0)": { dependencies: { bar: "1.0.0" } },
    "foo@1.0.0(bar@2.0.0)": { dependencies: { bar: "2.0.0" } },
    "bar@1.0.0": {},
    "bar@2.0.0": {},
  },
};
const classic =
  '# yarn lockfile v1\n\nfoo@^1, foo@~1.2:\n  version "1.2.9"\n  resolved "https://registry.example/foo/-/foo-1.2.9.tgz"\n  integrity sha512-first\n\nfoo@^2:\n  version "2.0.1"\n  resolved "https://registry.example/foo/-/foo-2.0.1.tgz"\n';
const pnp = {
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
            packageDependencies: [
              ["foo", "virtual:a#npm:1.0.0"],
              ["alias", ["foo", "virtual:a#npm:1.0.0"]],
              ["missing", null],
            ],
            linkType: "SOFT",
          },
        ],
      ],
    ],
    [
      "app",
      [
        [
          "workspace:apps/app",
          {
            packageLocation: "./apps/app/",
            packageDependencies: [["foo", "virtual:b#npm:1.0.0"]],
            linkType: "SOFT",
          },
        ],
      ],
    ],
    [
      "foo",
      [
        [
          "virtual:a#npm:1.0.0",
          {
            packageLocation:
              "./.yarn/__virtual__/foo-a/0/cache/foo.zip/node_modules/foo/",
            packageDependencies: [["bar", "npm:1.0.0"]],
            linkType: "HARD",
          },
        ],
        [
          "virtual:b#npm:1.0.0",
          {
            packageLocation:
              "./.yarn/__virtual__/foo-b/0/cache/foo.zip/node_modules/foo/",
            packageDependencies: [["bar", "npm:2.0.0"]],
            linkType: "HARD",
          },
        ],
      ],
    ],
    [
      "bar",
      [
        [
          "npm:1.0.0",
          {
            packageLocation: "./.yarn/cache/bar1.zip/node_modules/bar/",
            packageDependencies: [],
            linkType: "HARD",
          },
        ],
        [
          "npm:2.0.0",
          {
            packageLocation: "./.yarn/cache/bar2.zip/node_modules/bar/",
            packageDependencies: [],
            linkType: "HARD",
          },
        ],
      ],
    ],
  ],
};
function resolved(r) {
  assert.equal(r.status, "resolved", JSON.stringify(r));
  assert.equal(r.package.evidence, "lock-metadata-only");
  return r.package;
}
test("npm v3 chooses exact nested issuer version, not global name", () => {
  const lock = npm({
    "apps/a": { version: "1" },
    "apps/b": { version: "1" },
    "node_modules/foo": { version: "1.0.0" },
    "apps/a/node_modules/foo": { version: "2.0.0" },
  });
  assert.equal(
    resolved(resolveNpmPackage(lock, "apps/a/src", "foo")).version,
    "2.0.0",
  );
  assert.equal(
    resolved(resolveNpmPackage(lock, "apps/b/src", "foo")).version,
    "1.0.0",
  );
});
test("npm v2 transitive ancestor lookup skips duplicate node_modules", () => {
  const lock = npm(
    {
      "node_modules/a": { version: "1" },
      "node_modules/bar": { version: "3" },
      "node_modules/a/node_modules/bar": { version: "4" },
    },
    2,
  );
  assert.equal(
    resolved(resolveNpmPackage(lock, "node_modules/a/lib", "bar")).locator,
    "node_modules/a/node_modules/bar",
  );
});
test("npm workspace link resolves only exact existing package, and rejects traversal", () => {
  const lock = npm({
    "packages/foo": { name: "foo", version: "0.0.1" },
    "node_modules/foo": { link: true, resolved: "packages/foo" },
  });
  assert.equal(
    resolved(resolveNpmPackage(lock, "src", "foo")).location,
    "packages/foo",
  );
  assert.equal(
    resolveNpmPackage(
      npm({ "node_modules/foo": { link: true, resolved: "../outside" } }),
      "",
      "foo",
    ).status,
    "unavailable",
  );
});
test("npm alias preserves actual package name and raw integrity metadata, never source proof", () => {
  const lock = npm({
    "node_modules/alias": {
      name: "actual",
      version: "2",
      resolved: "https://private.example/a.tgz",
      integrity: "sha512-fixture",
    },
  });
  assert.deepEqual(resolved(resolveNpmPackage(lock, "", "alias")).artifact, {
    resolved: "https://private.example/a.tgz",
    integrity: "sha512-fixture",
  });
  assert.equal(resolved(resolveNpmPackage(lock, "", "alias")).name, "actual");
});
test("npm unsupported or invalid inputs cannot select package", () => {
  assert.equal(resolveNpmPackage(npm({}, 1), "", "foo").status, "unsupported");
  assert.equal(
    resolveNpmPackage(
      npm({ "node_modules/foo": { version: "1" } }),
      "../outside",
      "foo",
    ).status,
    "invalid",
  );
  assert.equal(
    resolveNpmPackage(npm({}), "", "@scope/../other").status,
    "invalid",
  );
  assert.equal(
    resolveNpmPackage("x".repeat(8 * 1024 * 1024 + 1), "", "foo").status,
    "capped",
  );
  assert.equal(resolveNpmPackage(npm({}), "", "foo").status, "unavailable");
});
test("pnpm v9 distinct importer peer contexts and transitive snapshots", () => {
  const root = resolved(
    resolvePnpmPackage(pnpm, { kind: "importer", path: "" }, "foo"),
  );
  const app = resolved(
    resolvePnpmPackage(pnpm, { kind: "importer", path: "apps/a" }, "foo"),
  );
  assert.notEqual(root.locator, app.locator);
  assert.equal(root.location, undefined);
  assert.equal(
    resolved(
      resolvePnpmPackage(
        pnpm,
        { kind: "snapshot", locator: root.locator },
        "bar",
      ),
    ).version,
    "1.0.0",
  );
  assert.equal(
    resolved(
      resolvePnpmPackage(
        pnpm,
        { kind: "snapshot", locator: app.locator },
        "bar",
      ),
    ).version,
    "2.0.0",
  );
});
test("pnpm workspace link is importer-relative and must remain in declared importers", () => {
  const r = resolved(
    resolvePnpmPackage(pnpm, { kind: "importer", path: "apps/a" }, "shared"),
  );
  assert.equal(r.location, "packages/shared");
  const changed = structuredClone(pnpm);
  changed.importers["apps/a"].dependencies.shared.version =
    "link:../../../outside";
  assert.equal(
    resolvePnpmPackage(changed, { kind: "importer", path: "apps/a" }, "shared")
      .status,
    "unavailable",
  );
});
test("pnpm unsupported versions, absent exact peer snapshot and conflicting edges", () => {
  const changed = structuredClone(pnpm);
  changed.lockfileVersion = "6.0";
  assert.equal(
    resolvePnpmPackage(changed, { kind: "importer", path: "" }, "foo").status,
    "unsupported",
  );
  changed.lockfileVersion = "9.0";
  changed.importers["."].dependencies.foo.version = "1.0.0(bar@9.0.0)";
  assert.equal(
    resolvePnpmPackage(changed, { kind: "importer", path: "" }, "foo").status,
    "unavailable",
  );
  changed.importers["."].optionalDependencies = {
    foo: { version: "1.0.0(bar@2.0.0)" },
  };
  assert.equal(
    resolvePnpmPackage(changed, { kind: "importer", path: "" }, "foo").status,
    "ambiguous",
  );
});
test("pnpm alias chooses exact logical identity from snapshots", () => {
  const changed = structuredClone(pnpm);
  changed.importers["."].dependencies.alias = {
    version: "foo@1.0.0(bar@1.0.0)",
  };
  const result = resolved(
    resolvePnpmPackage(changed, { kind: "importer", path: "" }, "alias"),
  );
  assert.equal(result.name, "foo");
  assert.equal(result.locator, "foo@1.0.0(bar@1.0.0)");
});
test("Yarn Classic descriptor-specific distinct versions, no global fallback", () => {
  assert.equal(
    resolved(resolveYarnClassicPackage(classic, "foo", "^1")).version,
    "1.2.9",
  );
  assert.equal(
    resolved(resolveYarnClassicPackage(classic, "foo", "~1.2")).version,
    "1.2.9",
  );
  assert.equal(
    resolved(resolveYarnClassicPackage(classic, "foo", "^2")).version,
    "2.0.1",
  );
  assert.equal(
    resolveYarnClassicPackage(classic, "foo", "^3").status,
    "unavailable",
  );
});
test("Yarn Classic duplicate descriptor or malformed metadata fails", () => {
  assert.equal(
    resolveYarnClassicPackage(
      classic + '\nfoo@^1:\n  version "2.0.0"\n',
      "foo",
      "^1",
    ).status,
    "ambiguous",
  );
  assert.equal(
    resolveYarnClassicPackage('# unknown\nfoo@1:\n  version "1"\n', "foo", "1")
      .status,
    "unsupported",
  );
});
test("PnP exact issuer, virtual peer locator, same physical zip different dependency graph", () => {
  const text = JSON.stringify(pnp);
  const a = resolved(
    resolveYarnPnpPackage(text, { name: null, reference: null }, "foo"),
  );
  const b = resolved(
    resolveYarnPnpPackage(text, { path: "apps/app/src/index.ts" }, "foo"),
  );
  assert.notEqual(a.locator, b.locator);
  assert.equal(a.location, ".yarn/cache/foo.zip/node_modules/foo");
  assert.equal(a.location, b.location);
  assert.equal(
    resolved(
      resolveYarnPnpPackage(
        text,
        { name: "foo", reference: "virtual:a#npm:1.0.0" },
        "bar",
      ),
    ).location,
    ".yarn/cache/bar1.zip/node_modules/bar",
  );
  assert.equal(
    resolved(
      resolveYarnPnpPackage(
        text,
        { name: "foo", reference: "virtual:b#npm:1.0.0" },
        "bar",
      ),
    ).location,
    ".yarn/cache/bar2.zip/node_modules/bar",
  );
});
test("PnP alias and unresolved peer, no executable loader or implicit fallback", () => {
  const text = JSON.stringify(pnp);
  assert.equal(
    resolved(
      resolveYarnPnpPackage(text, { name: null, reference: null }, "alias"),
    ).name,
    "foo",
  );
  assert.equal(
    resolveYarnPnpPackage(text, { name: null, reference: null }, "missing")
      .status,
    "unavailable",
  );
  assert.equal(
    resolveYarnPnpPackage(
      JSON.stringify({ ...pnp, enableTopLevelFallback: true }),
      { name: null, reference: null },
      "unknown",
    ).status,
    "unsupported",
  );
  assert.equal(
    resolveYarnPnpPackage(
      "module.exports = require('evil')",
      { name: null, reference: null },
      "foo",
    ).status,
    "invalid",
  );
});
test("PnP outside-root location, ignore regex and duplicate issuer rejected", () => {
  const changed = structuredClone(pnp);
  changed.packageRegistryData[2][1][0][1].packageLocation = "../outside/";
  assert.equal(
    resolveYarnPnpPackage(
      JSON.stringify(changed),
      { name: null, reference: null },
      "foo",
    ).status,
    "unsupported",
  );
  assert.equal(
    resolveYarnPnpPackage(
      JSON.stringify({ ...pnp, ignorePatternData: ".*" }),
      { name: null, reference: null },
      "foo",
    ).status,
    "unsupported",
  );
  const duplicated = structuredClone(pnp);
  duplicated.packageRegistryData.push([
    "app2",
    [
      [
        "workspace:apps/app",
        {
          packageLocation: "./apps/app/",
          packageDependencies: [],
          linkType: "SOFT",
        },
      ],
    ],
  ]);
  assert.equal(
    resolveYarnPnpPackage(
      JSON.stringify(duplicated),
      { path: "apps/app/index.ts" },
      "foo",
    ).status,
    "ambiguous",
  );
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(entries) {
  const locals = [],
    central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name),
      bytes = Buffer.from(e.text ?? "source");
    const packed = e.method === 8 ? deflateRawSync(bytes) : bytes;
    const crc = e.crc ?? crc32(bytes),
      method = e.method ?? 0;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(method, 8);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(packed.length, 18);
    header.writeUInt32LE(e.length ?? bytes.length, 22);
    header.writeUInt16LE(name.length, 26);
    const local = Buffer.concat([header, name, packed]);
    locals.push(local);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(3 << 8, 4);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(e.length ?? bytes.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(e.mode ?? 0x81a40000, 38);
    c.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([c, name]));
    offset += local.length;
  }
  const dir = Buffer.concat(central),
    e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50);
  e.writeUInt16LE(entries.length, 8);
  e.writeUInt16LE(entries.length, 10);
  e.writeUInt32LE(dir.length, 12);
  e.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, e]);
}
test("ZIP VFS reads stored and deflated exact bytes, does not extract", async () => {
  const filename = "node_modules/foo/dist/index.d.ts";
  for (const method of [0, 8]) {
    const bytes = zip([
      { name: filename, text: "export declare const x: string;", method },
    ]);
    const result = await readPackageZipFile(bytes, filename);
    assert.equal(result.status, "read", JSON.stringify(result));
    assert.equal(
      Buffer.from(result.bytes).toString(),
      "export declare const x: string;",
    );
  }
});
test("ZIP VFS rejects traversal, duplicates, symlinks, missing entries", async () => {
  const name = "node_modules/foo/index.js";
  assert.equal(
    (await readPackageZipFile(zip([{ name }]), "../evil")).status,
    "invalid",
  );
  assert.equal(
    (await readPackageZipFile(zip([{ name }, { name: "../evil" }]), name))
      .status,
    "invalid",
  );
  assert.equal(
    (await readPackageZipFile(zip([{ name }, { name }]), name)).status,
    "invalid",
  );
  assert.equal(
    (await readPackageZipFile(zip([{ name, mode: 0xa1ff0000 }]), name)).status,
    "unsupported",
  );
  assert.equal(
    (await readPackageZipFile(zip([{ name }]), "other")).status,
    "unavailable",
  );
});
test("ZIP VFS checks CRC, local identity, size claims, cancellation", async () => {
  const name = "node_modules/foo/index.js";
  assert.equal(
    (await readPackageZipFile(zip([{ name, crc: 0 }]), name)).reason,
    "entry-crc",
  );
  const mismatched = zip([{ name }]);
  mismatched[30] = 65;
  assert.equal(
    (await readPackageZipFile(mismatched, name)).reason,
    "local-name-mismatch",
  );
  assert.equal(
    (
      await readPackageZipFile(
        zip([{ name, method: 8, length: 4 * 1024 * 1024 + 1 }]),
        name,
      )
    ).status,
    "capped",
  );
  assert.equal(
    (
      await readPackageZipFile(
        zip([{ name, method: 8, length: 1, text: "longer" }]),
        name,
      )
    ).reason,
    "deflate-output",
  );
  const cancel = new AbortController();
  cancel.abort();
  assert.equal(
    (await readPackageZipFile(zip([{ name }]), name, cancel.signal)).reason,
    "cancelled",
  );
});

test("PnP ZIP location splits exact package root, refuses traversal and ADS", () => {
  assert.deepEqual(
    pnpZipFileLocator(
      ".yarn/cache/foo.zip/node_modules/foo",
      "dist/index.d.ts",
    ),
    {
      archive: ".yarn/cache/foo.zip",
      entry: "node_modules/foo/dist/index.d.ts",
    },
  );
  assert.equal(
    pnpZipFileLocator(
      ".yarn/cache/foo.zip/node_modules/foo",
      "../other/index.js",
    ),
    undefined,
  );
  assert.equal(
    pnpZipFileLocator(
      ".yarn/cache/foo.zip/node_modules/foo",
      "index.js:secret",
    ),
    undefined,
  );
  assert.equal(
    pnpZipFileLocator("workspace/packages/foo", "index.js"),
    undefined,
  );
});
