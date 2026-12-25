import { describe, expect, it } from "vitest";
import { resolveReviewDefinition } from "@/features/pulls/definition/review-definition-engine";

function resolve(
  path: string,
  text: string,
  symbol: string,
  repository: Record<string, string>,
) {
  const files = { [path]: text } as Record<string, string>;
  const tracked = { ...repository, [path]: text };
  const lines = text.split("\n");
  const line = lines.length;
  const lineText = lines[line - 1];
  for (let attempt = 0; attempt < 10; attempt++) {
    const result = resolveReviewDefinition({
      path,
      line,
      lineText,
      column: lineText.indexOf(symbol),
      files,
      paths: Object.keys(tracked),
    });
    if (!result.read.length) return result.targets;
    for (const name of result.read) files[name] = tracked[name];
  }
  throw new Error("did not settle");
}

describe("MR snapshot definition resolver", () => {
  it("finds same-file functions for JavaScript", () => {
    const text = "function sum() { return 1; }\nsum();";
    expect(resolve("src/main.js", text, "sum", {})).toEqual([
      { path: "src/main.js", line: 1, column: 9, name: "sum" },
    ]);
  });

  it("walks TSX through a re-export and the tracked alias config", () => {
    const text =
      'import { Total } from "@/ui";\nexport const page = <Total />;';
    expect(
      resolve("src/page.tsx", text, "Total", {
        "tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
        "src/ui/index.ts": 'export { Total } from "./total";',
        "src/ui/total.tsx": "export function Total() { return <strong/>; }",
      }),
    ).toEqual([
      { path: "src/ui/total.tsx", line: 1, column: 16, name: "Total" },
    ]);
  });

  it("resolves a JSX component from a tracked JS re-export", () => {
    const text = 'import { Pane } from "./ui";\nexport const view = <Pane />;';
    expect(
      resolve("src/view.jsx", text, "Pane", {
        "src/ui.js": 'export { Pane } from "./pane.jsx";',
        "src/pane.jsx": "export function Pane() { return <div/>; }",
      })[0],
    ).toMatchObject({ path: "src/pane.jsx", line: 1, name: "Pane" });
  });

  it("does not reuse text or line positions from a different commit", () => {
    const path = "src/index.ts";
    const old = "function total() { return 1; }\ntotal();";
    const next = "\nfunction total() { return 2; }\ntotal();";
    expect(resolve(path, old, "total", {})[0]?.line).toBe(1);
    expect(resolve(path, next, "total", {})[0]?.line).toBe(2);
    expect(
      resolveReviewDefinition({
        path,
        line: 2,
        column: 0,
        lineText: "total();",
        files: { [path]: next },
        paths: [path],
      }),
    ).toEqual({ read: [], targets: [] });
  });

  it("does not search outside tracked source when a dependency is missing", () => {
    const text = 'import { foo } from "untracked-dependency";\nfoo();';
    expect(resolve("src/index.ts", text, "foo", {})).toEqual([]);
  });
});

describe("same-snapshot workspace packages", () => {
  const path = "apps/web/src/index.ts";
  const consumer = 'import { total } from "@demo/utils/math";\ntotal();';
  const manifest =
    '{"name":"@demo/utils","exports":{"./math":"./src/math.ts"}}';
  const repository = {
    "packages/utils/package.json": manifest,
    "packages/utils/src/math.ts": "export function total() { return 1; }",
  };

  it("opens unchanged subpath exports at the selected revision", () => {
    expect(resolve(path, consumer, "total", repository)).toEqual([
      {
        path: "packages/utils/src/math.ts",
        line: 1,
        column: 16,
        name: "total",
      },
    ]);
    expect(
      resolve(path, consumer, "total", {
        ...repository,
        "packages/utils/src/math.ts": "\nexport function total() { return 2; }",
      })[0]?.line,
    ).toBe(2);
  });

  it("does not pick an arbitrary duplicate package", () => {
    expect(
      resolve(path, consumer, "total", {
        ...repository,
        "packages/other/package.json": manifest,
        "packages/other/src/math.ts": "export function total() { return 3; }",
      }),
    ).toEqual([]);
  });
});

describe("static package import provenance", () => {
  const path = "src/main.ts";
  function unresolved(text: string, symbol: string) {
    const lines = text.split("\n");
    const lineText = lines[lines.length - 1];
    return resolveReviewDefinition({
      path,
      line: lines.length,
      column: lineText.lastIndexOf(symbol),
      lineText,
      paths: [path],
      files: { [path]: text },
    }).unresolvedPackageImport;
  }

  it("binds aliased and namespace calls to the exact import specifier", () => {
    expect(
      unresolved(
        'import { calculate as run } from "@demo/sdk/math";\nrun();',
        "run",
      ),
    ).toEqual({ packageName: "@demo/sdk", specifier: "@demo/sdk/math" });
    expect(
      unresolved(
        'import * as math from "@demo/sdk/math";\nmath.calculate();',
        "calculate",
      ),
    ).toEqual({ packageName: "@demo/sdk", specifier: "@demo/sdk/math" });
  });

  it("does not infer a package from an unrelated property, string or relative import", () => {
    expect(
      unresolved('import { run } from "sdk";\nother.run();', "run"),
    ).toBeUndefined();
    expect(
      unresolved('import { run } from "sdk";\n"run";', "run"),
    ).toBeUndefined();
    expect(
      unresolved('import { run } from "./local";\nrun();', "run"),
    ).toBeUndefined();
  });
});

describe("local definitions under snapshot dependency pressure", () => {
  const path = "src/main.ts";
  const dependency = "src/dep.ts";
  function firstPass(text: string, symbol: string, lineText?: string) {
    const lines = text.split("\n");
    const last = lines[lines.length - 1];
    return resolveReviewDefinition({
      path,
      paths: [path, dependency],
      files: { [path]: text },
      line: lines.length,
      lineText: lineText ?? last,
      column: last.lastIndexOf(symbol),
    });
  }

  it("resolves a shadowed lexical variable immediately at either revision", () => {
    const text =
      'import { dep } from "./dep";\nconst total = dep;\nfunction check() {\n  const total = 2;\n  return total; }';
    expect(firstPass(text, "total")).toEqual({
      read: [],
      targets: [{ path, line: 4, column: 8, name: "total" }],
    });
    expect(firstPass("\n" + text, "total").targets[0]?.line).toBe(5);
    expect(firstPass(text, "total", "  return other; }")).toEqual({
      read: [],
      targets: [],
    });
  });

  it("resolves a member explicitly declared in the same class", () => {
    const text =
      'import { Base } from "./dep";\nclass Example extends Base {\n  count = 2;\n  read() { return this.count; } }';
    expect(firstPass(text, "count")).toEqual({
      read: [],
      targets: [{ path, line: 3, column: 2, name: "count" }],
    });
  });

  it("still requests dependencies for imported and inherited definitions", () => {
    for (const [text, symbol] of [
      ['import { dep } from "./dep";\ndep();', "dep"],
      [
        'import { Base } from "./dep";\nclass Example extends Base {\n  read() { return this.count; } }',
        "count",
      ],
    ]) {
      expect(firstPass(text, symbol)).toEqual({
        read: [dependency],
        targets: [],
      });
    }
  });
});

describe("unbuilt workspace and external package source mapping", () => {
  const consumer = 'import { total } from "@test/sdk";\ntotal();';
  const config = JSON.stringify({
    compilerOptions: {
      rootDir: "src",
      declarationDir: "./es",
      declaration: true,
      emitDeclarationOnly: true,
    },
    include: ["src/**/*.ts"],
  });
  const manifest = JSON.stringify({
    name: "@test/sdk",
    main: "es/index.js",
    module: "es/index.js",
    types: "es/index.d.ts",
    type: "module",
  });
  function fixture(root: string) {
    return {
      [root + "package.json"]: manifest,
      [root + "tsconfig.json"]: config,
      [root + "src/index.ts"]: 'export { total } from "./math";',
      [root + "src/math.ts"]: "export function total() { return 42; }",
    };
  }
  for (const root of ["packages/sdk/", "node_modules/@test/sdk/"]) {
    it(`follows an unbuilt declaration and barrel in ${root}`, () => {
      expect(
        resolve("apps/web/main.ts", consumer, "total", fixture(root))[0]?.path,
      ).toBe(root + "src/math.ts");
    });
  }
  it("resolves a package with an inherited external npm tsconfig", () => {
    const repository = fixture("packages/sdk/");
    repository["packages/sdk/tsconfig.json"] = JSON.stringify({
      extends: "@test/build/tsconfig.json",
      compilerOptions: { rootDir: "src", declarationDir: "es" },
      include: ["src/**/*.ts"],
    });
    expect(
      resolve("apps/web/main.ts", consumer, "total", {
        ...repository,
        "node_modules/@test/build/package.json": '{"name":"@test/build"}',
        "node_modules/@test/build/tsconfig.json":
          '{"compilerOptions":{"declaration":true,"emitDeclarationOnly":true}}',
      })[0]?.path,
    ).toBe("packages/sdk/src/math.ts");
  });
  it("uses explicit child declaration layout even if an external config package is missing", () => {
    const repository = fixture("packages/sdk/");
    repository["packages/sdk/tsconfig.json"] = JSON.stringify({
      extends: "@test/build/src/typescript/tsconfig.json",
      compilerOptions: {
        rootDir: "src",
        declarationDir: "es",
        declaration: true,
        emitDeclarationOnly: true,
      },
      include: ["src/**/*.ts"],
      exclude: ["**/__tests__/**"],
    });
    expect(
      resolve("apps/web/main.ts", consumer, "total", repository)[0]?.path,
    ).toBe("packages/sdk/src/math.ts");
    repository["packages/sdk/tsconfig.json"] = JSON.stringify({
      extends: "@test/build/src/typescript/tsconfig.json",
      compilerOptions: {
        rootDir: "src",
        declarationDir: "es",
        declaration: true,
        emitDeclarationOnly: true,
      },
      include: ["src/**/*.ts"],
    });
    expect(resolve("apps/web/main.ts", consumer, "total", repository)).toEqual(
      [],
    );
  });

  it("does not guess a source excluded by tsconfig", () => {
    const repository = fixture("packages/sdk/");
    repository["packages/sdk/tsconfig.json"] = JSON.stringify({
      compilerOptions: {
        rootDir: "src",
        declarationDir: "es",
        declaration: true,
      },
      include: ["src/math.ts"],
    });
    expect(resolve("apps/web/main.ts", consumer, "total", repository)).toEqual(
      [],
    );
  });
  it("does not override package exports", () => {
    const repository = fixture("packages/sdk/");
    repository["packages/sdk/package.json"] = JSON.stringify({
      name: "@test/sdk",
      exports: { ".": null },
      types: "es/index.d.ts",
    });
    expect(resolve("apps/web/main.ts", consumer, "total", repository)).toEqual(
      [],
    );
  });
});

describe("focused imports in large workspaces", () => {
  const path = "apps/web/src/main.ts";
  const unrelated = Object.fromEntries(
    Array.from({ length: 80 }, (_, index) => [
      "apps/web/src/extra-" + index + ".ts",
      "export const extra" + index + " = " + index + ";",
    ]),
  );
  const text = [
    'import { total as run } from "@test/sdk";',
    ...Object.keys(unrelated).map(
      (_, index) =>
        "import { extra" + index + ' } from "./extra-' + index + '";',
    ),
    "run();",
  ].join("\n");
  const repo: Record<string, string> = {
    ...unrelated,
    "packages/sdk/package.json": JSON.stringify({
      name: "@test/sdk",
      main: "es/index.js",
      module: "es/index.js",
      types: "es/index.d.ts",
      type: "module",
    }),
    "packages/sdk/tsconfig.json":
      '{"extends":"@test/build/tsconfig.json","compilerOptions":{"rootDir":"src","declarationDir":"es","declaration":true},"include":["src/**/*.ts"]}',
    "node_modules/@test/build/package.json": '{"name":"@test/build"}',
    "node_modules/@test/build/tsconfig.json":
      '{"compilerOptions":{"emitDeclarationOnly":true}}',
    "packages/sdk/src/index.ts": 'export { total } from "./math";',
    "packages/sdk/src/math.ts": "export function total() { return 42; }",
  };

  it("does not read 80 unrelated consumer imports before locating the unbuilt ESM package", () => {
    const files: Record<string, string> = { [path]: text };
    const read = new Set<string>();
    let target: string | undefined;
    for (let round = 0; round < 10; round++) {
      const result = resolveReviewDefinition({
        path,
        files,
        paths: [path, ...Object.keys(repo)],
        line: text.split("\n").length,
        column: 0,
        lineText: "run();",
      });
      if (!result.read.length) {
        target = result.targets[0]?.path;
        break;
      }
      for (const name of result.read) {
        read.add(name);
        files[name] = repo[name];
      }
    }
    expect(target).toBe("packages/sdk/src/math.ts");
    expect([...read].some((name) => name.includes("/extra-"))).toBe(false);
    expect(read.size).toBeLessThan(48);
  });

  it("keeps the local meaning of a shadowed import name", () => {
    const local = text.replace(
      "run();",
      "function f() { const run = 2; return run; }",
    );
    const last = local.split("\n").at(-1)!;
    const result = resolveReviewDefinition({
      path,
      line: local.split("\n").length,
      column: last.lastIndexOf("run"),
      lineText: last,
      files: { [path]: local },
      paths: [path, ...Object.keys(repo)],
    });
    expect(result.read).toEqual([]);
    expect(result.targets[0]?.path).toBe(path);
  });
});

describe("selected export through a wide ESM barrel", () => {
  it("does not read unrelated exported modules before the selected named re-export", () => {
    const path = "apps/web/src/main.ts";
    const text = 'import { total as run } from "@test/sdk";\nrun();';
    const files: Record<string, string> = { [path]: text };
    const siblings = Object.fromEntries(
      Array.from({ length: 210 }, (_, i) => [
        `packages/sdk/src/extra-${i}.ts`,
        `export const extra${i} = ${i};`,
      ]),
    );
    const tracked = {
      ...siblings,
      "packages/sdk/package.json": JSON.stringify({
        name: "@test/sdk",
        type: "module",
        exports: { ".": "./src/index.ts" },
      }),
      "packages/sdk/src/index.ts": [
        ...Object.keys(siblings).map(
          (_, i) => `export { extra${i} } from "./extra-${i}.js";`,
        ),
        'export { calculate as total } from "./math.js";',
      ].join("\n"),
      "packages/sdk/src/math.ts": "export function calculate() { return 42; }",
    };
    const read = new Set<string>();
    let target: unknown;
    for (let round = 0; round < 15; round++) {
      const result = resolveReviewDefinition({
        path,
        files,
        paths: [path, ...Object.keys(tracked)],
        line: 2,
        column: 0,
        lineText: "run();",
      });
      if (!result.read.length) {
        target = result.targets[0];
        break;
      }
      for (const name of result.read) {
        read.add(name);
        files[name] = tracked[name as keyof typeof tracked];
      }
    }
    expect(target).toMatchObject({
      path: "packages/sdk/src/math.ts",
      line: 1,
      column: 16,
      name: "calculate",
    });
    expect([...read].some((name) => name.includes("/extra-"))).toBe(false);
    expect(read.size).toBeLessThan(48);
  });
});

describe("focused exports preserve the actual symbol", () => {
  it("locates an exported variable at its original line and column", () => {
    const text = 'import * as sdk from "./api";\nsdk.value;';
    const path = "src/main.ts";
    const api = 'import "./unused";\n\nexport const value = () => 7;';
    const files: Record<string, string> = { [path]: text, "src/api.ts": api };
    const result = resolveReviewDefinition({
      path,
      line: 2,
      column: 4,
      lineText: "sdk.value;",
      files,
      paths: [path, "src/api.ts", "src/unused.ts"],
    });
    expect(result).toEqual({
      read: [],
      targets: [{ path: "src/api.ts", line: 3, column: 13, name: "value" }],
    });
  });

  it("keeps ordinary resolution for a local alias and overloaded declarations", () => {
    const path = "src/main.ts";
    const source = 'import { value } from "./api";\nvalue();';
    for (const api of [
      'import "./needed";\nfunction value() { return 1; }\nexport { value };',
      'import "./needed";\nexport function value(): number;\nexport function value() { return 1; }',
    ]) {
      const result = resolveReviewDefinition({
        path,
        line: 2,
        column: 0,
        lineText: "value();",
        paths: [path, "src/api.ts", "src/needed.ts"],
        files: { [path]: source, "src/api.ts": api },
      });
      expect(result.read).toContain("src/needed.ts");
      expect(result.targets).toEqual([]);
    }
  });
});

describe("definition on the import statement itself", () => {
  const path = "apps/web/src/main.ts";
  const text = 'import { calculate as run } from "@fixture/sdk";';
  const repo: Record<string, string> = {
    [path]: text,
    "apps/web/package.json": '{"type":"module"}',
    "apps/web/tsconfig.json":
      '{"compilerOptions":{"module":"NodeNext","moduleResolution":"NodeNext"}}',
    "packages/sdk/package.json":
      '{"name":"@fixture/sdk","type":"module","exports":{".":"./src/index.ts"}}',
    "packages/sdk/src/index.ts": [
      ...Array.from(
        { length: 210 },
        (_, i) => `export { unused${i} } from "./unused${i}.js";`,
      ),
      'export { calculate } from "./calculate.js";',
    ].join("\n"),
    "packages/sdk/src/calculate.ts":
      "export function calculate() { return 1; }",
    ...Object.fromEntries(
      Array.from({ length: 210 }, (_, i) => [
        `packages/sdk/src/unused${i}.ts`,
        `export const unused${i} = 0;`,
      ]),
    ),
  };
  it.each([
    ["@fixture/sdk", "packages/sdk/src/index.ts", 1, 0],
    ["calculate", "packages/sdk/src/calculate.ts", 1, 16],
    ["run", "packages/sdk/src/calculate.ts", 1, 16],
  ] as const)(
    "resolves %s directly, without reading the barrel's unrelated files",
    (selection, expected, line, column) => {
      const files: Record<string, string> = { [path]: text };
      const read = new Set<string>();
      let target: unknown;
      for (let i = 0; i < 15; i++) {
        const result = resolveReviewDefinition({
          path,
          files,
          paths: Object.keys(repo),
          line: 1,
          column: text.indexOf(selection),
          lineText: text,
        });
        if (!result.read.length) {
          target = result.targets[0];
          break;
        }
        for (const name of result.read) {
          read.add(name);
          files[name] = repo[name];
        }
      }
      expect(target).toMatchObject({ path: expected, line, column });
      expect([...read].some((name) => name.includes("/unused"))).toBe(false);
    },
  );

  it("uses the ordinary package-source picker when a selected module cannot be resolved locally", () => {
    const source = 'import { calc } from "@fixture/missing";';
    const result = resolveReviewDefinition({
      path,
      files: { [path]: source },
      paths: [path],
      line: 1,
      column: source.indexOf("@fixture/missing"),
      lineText: source,
    });
    expect(result.unresolvedPackageImport).toEqual({
      packageName: "@fixture/missing",
      specifier: "@fixture/missing",
    });
    expect(result.targets).toEqual([]);
  });
});
