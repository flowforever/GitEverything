import assert from "node:assert/strict";
import test from "node:test";
import {
  declaredArtifactMap,
  resolveArtifactSourceMap,
} from "../src/lib/extensions/node-artifact-source-map.ts";

const identity = {
  checkoutId: "checkout",
  worktreeId: "work",
  generation: "lease",
  revision: "rev",
  locator: "npm:pkg@1.2.3",
  artifactDigest: "a".repeat(64),
};
const artifact = (path, text, scope = identity) => ({
  identity: scope,
  path,
  text,
  digest: "b".repeat(64),
});
const source = "export const foo = 1;\nexport const bar = 2;\n";
const generated = artifact(
  "dist/index.d.ts",
  "export declare const foo = 1;\nexport declare const bar = 2;\n//# sourceMappingURL=index.d.ts.map\n",
);
const base = {
  version: 3,
  file: "index.d.ts",
  sourceRoot: "",
  sources: ["../src/index.ts"],
  sourcesContent: [source],
  names: [],
  mappings: "AAAA;AACA",
};
const map = (data = base) =>
  artifact("dist/index.d.ts.map", JSON.stringify(data));
test("maps exact declaration positions into embedded source and preserves original identity", () => {
  assert.equal(declaredArtifactMap(generated), "dist/index.d.ts.map");
  assert.deepEqual(
    resolveArtifactSourceMap(identity, generated, map(), {
      line: 2,
      column: 1,
    }),
    {
      status: "embedded",
      path: "src/index.ts",
      original: { line: 2, column: 1 },
      text: source,
      quality: "exact",
    },
  );
  assert.equal(
    resolveArtifactSourceMap(identity, generated, map(), { line: 2, column: 8 })
      .quality,
    "segment",
  );
});
test("requests only an exact authorized artifact file when content is not embedded", () => {
  assert.deepEqual(
    resolveArtifactSourceMap(
      identity,
      generated,
      map({ ...base, sourcesContent: [null] }),
      { line: 1, column: 1 },
    ),
    {
      status: "requires-artifact-read",
      path: "src/index.ts",
      original: { line: 1, column: 1 },
      quality: "exact",
    },
  );
});
test("rejects source map traversal, wrong generated identity, URL and inline payload", () => {
  for (const path of [
    "../../private.ts",
    "https://example.com/code.ts",
    "C:\\secret.ts",
    "/etc/passwd.ts",
    "%2e%2e/private.ts",
    "../.git/secret.ts",
  ]) {
    assert.equal(
      resolveArtifactSourceMap(
        identity,
        generated,
        map({ ...base, sources: [path] }),
        { line: 1, column: 1 },
      ).status,
      "unsupported",
    );
  }
  assert.equal(
    resolveArtifactSourceMap(
      identity,
      generated,
      map({ ...base, file: "other.d.ts" }),
      { line: 1, column: 1 },
    ).status,
    "invalid",
  );
  assert.equal(
    resolveArtifactSourceMap(
      { ...identity, revision: "stale" },
      generated,
      map(),
      { line: 1, column: 1 },
    ).status,
    "invalid",
  );
  for (const url of [
    "https://example.com/a.map",
    "data:application/json;base64,abc",
    "../../secret.map",
    "C:\\secret.map",
  ]) {
    assert.equal(
      declaredArtifactMap(
        artifact("dist/index.js", "x\n//# sourceMappingURL=" + url),
      ),
      undefined,
    );
  }
});
test("rejects map duplicates, indexed maps, malformed and out-of-range VLQ, and absent mapped lines", () => {
  const dup = artifact(
    "dist/index.d.ts.map",
    map().text.replace('"version":3', '"version":3,"version":3'),
  );
  assert.equal(
    resolveArtifactSourceMap(identity, generated, dup, { line: 1, column: 1 })
      .status,
    "invalid",
  );
  assert.equal(
    resolveArtifactSourceMap(
      identity,
      generated,
      map({ ...base, sections: [] }),
      { line: 1, column: 1 },
    ).status,
    "unsupported",
  );
  for (const mappings of [
    "!",
    "g",
    "AAAA,AAAA",
    "ACAA",
    "AAAg//////",
    "AAAA;AACA;AAAA,A",
  ]) {
    assert.equal(
      resolveArtifactSourceMap(
        identity,
        generated,
        map({ ...base, mappings }),
        { line: 1, column: 1 },
      ).status,
      "invalid",
      mappings,
    );
  }
  assert.equal(
    resolveArtifactSourceMap(identity, generated, map(), { line: 3, column: 1 })
      .status,
    "unavailable",
  );
});
test("unmapped generated segment masks preceding mapping, and never invents original column", () => {
  const data = map({ ...base, mappings: "AAAA,E;AACA" });
  assert.equal(
    resolveArtifactSourceMap(identity, generated, data, { line: 1, column: 2 })
      .status,
    "embedded",
  );
  assert.equal(
    resolveArtifactSourceMap(identity, generated, data, { line: 1, column: 3 })
      .status,
    "unavailable",
  );
  assert.equal(
    resolveArtifactSourceMap(identity, generated, data, { line: 2, column: 50 })
      .original.column,
    1,
  );
});
test("handles package-root sourceRoot without allowing root escapes", () => {
  const resolved = resolveArtifactSourceMap(
    identity,
    generated,
    map({ ...base, sourceRoot: "..", sources: ["src/index.ts"] }),
    { line: 1, column: 1 },
  );
  assert.equal(resolved.status, "embedded");
  assert.equal(resolved.path, "src/index.ts");
});
test("resolves actual TypeScript compiler-emitted JavaScript source map", async () => {
  const ts = (await import("typescript")).default;
  const text = "export const sample = 42;\nexport const next = sample + 1;\n";
  const compiled = ts.transpileModule(text, {
    fileName: "index.ts",
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      sourceMap: true,
      inlineSources: true,
    },
  });
  assert.ok(compiled.sourceMapText);
  const current = artifact("index.js", compiled.outputText);
  const sourceMap = artifact("index.js.map", compiled.sourceMapText);
  const result = resolveArtifactSourceMap(identity, current, sourceMap, {
    line: 2,
    column: 1,
  });
  assert.equal(result.status, "embedded");
  assert.equal(result.path, "index.ts");
  assert.equal(result.original.line, 2);
  assert.equal(result.text, text);
});
