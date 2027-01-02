import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import {
  exactArtifactRequest,
  resolveInstalledSource,
} from "../src/features/pulls/definition/installed-source-session.ts";

const hook = registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      if (
        e.code === "ERR_MODULE_NOT_FOUND" &&
        specifier.startsWith(".") &&
        !specifier.endsWith(".ts")
      )
        return next(specifier + ".ts", context);
      throw e;
    }
  },
});
const { resolveReviewDefinition } = await import(
  "../src/features/pulls/definition/review-definition-engine.ts"
);
hook.deregister();
const scope = {
  activation: {
    registrationId: "r",
    worktreeId: "w",
    leaseId: "l",
    repoPath: "/demo",
  },
  revision: "v",
};
const pkg = '{"name":"demo","dependencies":{"foo":"1.2.3"}}';
const text = 'import { add } from "foo";\nadd(1);';
const body = {
  "package.json": pkg,
  "pnpm-lock.yaml": "lock",
  "src/main.ts": text,
};
const request = async (manager, locator, version, alive = () => true) =>
  exactArtifactRequest(
    scope,
    {
      lockPath: "pnpm-lock.yaml",
      locator: {
        manager,
        name: "foo",
        locator,
        version,
        workspace: false,
        evidence: "lock-metadata-only",
      },
    },
    "src/main.ts",
    text,
    Object.keys(body),
    async (p) => body[p] ?? null,
    alive,
  );
test("native request exact current project digests and concrete PnP/peer locator", async () => {
  const a = await request("pnpm", "foo@1.2.3(peer@4.0.0)", "1.2.3");
  assert.equal(a.request.locator, "foo@1.2.3(peer@4.0.0)");
  assert.equal(a.request.manifestPath, "package.json");
  assert.match(a.request.issuerDigest, /^[a-f0-9]{64}$/);
  const p = await request("yarn-pnp", '["foo","virtual:hash#npm:1.2.3"]');
  assert.equal(p.request.version, "1.2.3");
  assert.equal(await request("yarn-pnp", '["foo","file:bad"]'), null);
  assert.equal(await request("yarn-classic", "foo@^1", "1.2.3"), null);
});
const nativeFixture = () => {
  const data = {
    "package.json":
      '{"name":"foo","version":"1.2.3","types":"dist/index.d.ts"}',
    "dist/index.d.ts":
      "export declare function add(value: number): number;\n//# sourceMappingURL=index.d.ts.map",
    "dist/index.d.ts.map": JSON.stringify({
      version: 3,
      file: "index.d.ts",
      sources: ["../src/index.ts"],
      sourcesContent: [
        "export function add(value: number) { return value + 1; }",
      ],
      mappings: "AAAA",
    }),
  };
  const identity = {
    checkoutId: "r",
    worktreeId: "w",
    generation: "l",
    revision: "v",
    locator: "foo@1.2.3",
    artifactDigest: "a".repeat(64),
  };
  let closeCount = 0,
    readCount = 0;
  const opened = {
    grantId: "g",
    identity,
    manager: "pnpm",
    name: "foo",
    version: "1.2.3",
    files: Object.keys(data),
  };
  const ports = {
    open: async () => opened,
    read: async (_, __, path) => {
      readCount++;
      assert.ok(Object.hasOwn(data, path));
      return { identity, path, digest: "b".repeat(64), text: data[path] };
    },
    close: async () => {
      closeCount++;
    },
    resolve: async (input) => resolveReviewDefinition(input),
  };
  return { ports, stats: () => ({ closeCount, readCount }) };
};
const input = {
  path: "src/main.ts",
  paths: Object.keys(body),
  files: body,
  line: 2,
  column: 1,
  lineText: "add(1);",
};
test("actual TS engine + mocked native artifact bytes navigate verified source map", async () => {
  const a = await request("pnpm", "foo@1.2.3", "1.2.3");
  const fixture = nativeFixture();
  const unresolved = resolveReviewDefinition(input);
  assert.equal(unresolved.unresolvedPackageImport?.packageName, "foo");
  const result = await resolveInstalledSource(
    scope,
    a.request,
    a.prefix,
    input,
    () => true,
    fixture.ports,
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].path, "src/index.ts");
  assert.equal(result[0].column, 0);
  assert.match(result[0].text, /value \+ 1/);
  assert.match(result[0].provenance, /embedded source map/);
  assert.equal(fixture.stats().closeCount, 1);
});
test("cancelled late open closes grant, no reads or landing", async () => {
  const a = await request("pnpm", "foo@1.2.3", "1.2.3");
  const fixture = nativeFixture();
  let live = true;
  const open = fixture.ports.open;
  fixture.ports.open = async (...args) => {
    live = false;
    return open(...args);
  };
  assert.deepEqual(
    await resolveInstalledSource(
      scope,
      a.request,
      a.prefix,
      input,
      () => live,
      fixture.ports,
    ),
    [],
  );
  assert.deepEqual(fixture.stats(), { closeCount: 1, readCount: 0 });
});
test("read failure closes grant and does not publish misleading source", async () => {
  const a = await request("pnpm", "foo@1.2.3", "1.2.3");
  const fixture = nativeFixture();
  fixture.ports.read = async () => {
    throw Error("stale native scope");
  };
  await assert.rejects(
    resolveInstalledSource(
      scope,
      a.request,
      a.prefix,
      input,
      () => true,
      fixture.ports,
    ),
    /stale/,
  );
  assert.equal(fixture.stats().closeCount, 1);
});

test("same real resolver path supports npm physical locator and data-only PnP virtual package", async () => {
  for (const [manager, locator, version] of [
    ["npm", "node_modules/foo", "1.2.3"],
    ["yarn-pnp", '["foo","npm:1.2.3"]', undefined],
  ]) {
    const a = await request(manager, locator, version);
    const fixture = nativeFixture();
    const open = fixture.ports.open;
    fixture.ports.open = async (...args) => {
      const o = await open(...args);
      return { ...o, manager };
    };
    const result = await resolveInstalledSource(
      scope,
      a.request,
      a.prefix,
      input,
      () => true,
      fixture.ports,
    );
    assert.equal(result.length, 1);
    assert.match(result[0].provenance, new RegExp(manager));
    assert.equal(fixture.stats().closeCount, 1);
  }
});
