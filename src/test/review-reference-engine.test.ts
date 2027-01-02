import { describe, expect, it } from "vitest";
import { resolveReviewReferences } from "@/features/pulls/definition/review-reference-engine";

const file = "packages/sdk/src/index.ts";
const lineText =
  "export function validateOrder(order: string) { return order; }";
const consumer = "apps/web/src/order.ts";
const admin = "apps/admin/src/order.ts";
const unrelated = "apps/other/src/order.ts";
const files = {
  [file]: lineText,
  "packages/sdk/tsconfig.json": "{}",
  "packages/sdk/package.json": '{"name":"@demo/sdk","types":"./src/index.ts"}',
  "apps/web/tsconfig.json":
    '{"compilerOptions":{"paths":{"@sdk":["../../packages/sdk/src/index.ts"]}}}',
  [consumer]:
    'import { validateOrder as validate } from "@sdk";\nvalidate("web");',
  "apps/admin/tsconfig.json": "{}",
  [admin]:
    'import { validateOrder } from "@demo/sdk";\nvalidateOrder("admin");',
  "apps/other/tsconfig.json": "{}",
  [unrelated]: "export function validateOrder() {}\nvalidateOrder();",
};
const request = {
  path: file,
  line: 1,
  column: lineText.indexOf("validateOrder"),
  lineText,
  paths: Object.keys(files),
  files,
};
describe("review snapshot references", () => {
  it("follows aliases and workspace packages across projects but excludes namesakes", () => {
    const result = resolveReviewReferences(request);
    expect(result.resolved).toBe(true);
    expect(result.targets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: consumer, line: 2, name: "validate" }),
        expect.objectContaining({
          path: admin,
          line: 2,
          name: "validateOrder",
        }),
      ]),
    );
    expect(result.targets.some(({ path }) => path === unrelated)).toBe(false);
  });

  it("does not use a result from a different revision or an incomplete snapshot silently", () => {
    expect(
      resolveReviewReferences({ ...request, lineText: "old source" }),
    ).toEqual({
      resolved: false,
      partial: false,
      targets: [],
    });
    const result = resolveReviewReferences({
      ...request,
      files: { ...files, [consumer]: null },
    });
    expect(result.partial).toBe(true);
    expect(result.targets.some(({ path }) => path === consumer)).toBe(false);
  });
});

describe("workspace declaration outputs", () => {
  const declaration = "packages/sdk/dist/index.d.ts";
  const implementation =
    "export function validateOrder(order: string): string { return order; }";
  const config = JSON.stringify({
    compilerOptions: {
      rootDir: "src",
      outDir: "dist",
      declaration: true,
    },
  });
  const fixture = {
    ...files,
    [file]: implementation,
    "packages/sdk/tsconfig.json": config,
    "packages/sdk/package.json":
      '{"name":"@demo/sdk","types":"./dist/index.d.ts"}',
  };
  for (const [name, declarationText] of [
    ["unbuilt", undefined],
    [
      "tracked verified",
      "export declare function validateOrder(order: string): string;",
    ],
    [
      "tracked stale",
      "export declare function validateOrder(order: number): number;",
    ],
  ] as const) {
    it(`resolves only verified ${name} output identity`, () => {
      const snapshot = {
        ...fixture,
        ...(declarationText === undefined
          ? {}
          : { [declaration]: declarationText }),
      };
      const result = resolveReviewReferences({
        ...request,
        lineText: implementation,
        files: snapshot,
        paths: Object.keys(snapshot),
      });
      const adminReference = result.targets.some(
        (target) => target.path === admin && target.line === 2,
      );
      expect(adminReference).toBe(name !== "tracked stale");
      expect(result.targets.some((target) => target.path === unrelated)).toBe(
        false,
      );
      if (name === "tracked stale") expect(result.partial).toBe(true);
      if (name !== "tracked stale") {
        const callerText = 'validateOrder("admin");';
        const callerResult = resolveReviewReferences({
          ...request,
          path: admin,
          line: 2,
          column: 0,
          lineText: callerText,
          files: snapshot,
          paths: Object.keys(snapshot),
        });
        expect(
          callerResult.targets.some(
            (target) => target.path === consumer && target.line === 2,
          ),
        ).toBe(true);
      }
    });
  }
  it("reports incomplete coverage rather than guessing a declaration without output configuration", () => {
    const snapshot = {
      ...fixture,
      "packages/sdk/tsconfig.json": "{}",
      [declaration]:
        "export declare function validateOrder(order: string): string;",
    };
    const result = resolveReviewReferences({
      ...request,
      lineText: implementation,
      files: snapshot,
      paths: Object.keys(snapshot),
    });
    expect(result.partial).toBe(true);
    expect(result.targets.some((target) => target.path === admin)).toBe(false);
  });
});

describe("declaration project membership", () => {
  const publicPath = "packages/sdk/src/public.ts";
  const fixturePath = "packages/sdk/src/fixture.ts";
  const fixtureText =
    "export function fixtureCase(): string { return 'fixture'; }";
  const consumerPath = "apps/admin/src/fixture.ts";
  const consumerLine = "fixtureCase();";
  const config = {
    compilerOptions: { rootDir: "src", outDir: "dist", declaration: true },
    files: ["src/public.ts"],
  };
  function resolve(
    configText: object,
    publicText: string,
    extra: Record<string, string> = {},
  ) {
    const snapshot = {
      ...extra,
      [publicPath]: publicText,
      [fixturePath]: fixtureText,
      [consumerPath]:
        'import { fixtureCase } from "@demo/sdk/fixture";\n' + consumerLine,
      "packages/sdk/tsconfig.json": JSON.stringify(configText),
      "packages/sdk/package.json": JSON.stringify({
        name: "@demo/sdk",
        exports: { "./fixture": { types: "./dist/fixture.d.ts" } },
      }),
      "apps/admin/tsconfig.json": "{}",
    };
    return resolveReviewReferences({
      path: fixturePath,
      line: 1,
      column: fixtureText.indexOf("fixtureCase"),
      lineText: fixtureText,
      paths: Object.keys(snapshot),
      files: snapshot,
    });
  }
  it("does not invent declarations for source excluded by explicit project files", () => {
    const result = resolve(config, "export const publicValue = 1;");
    expect(result.targets.some((target) => target.path === consumerPath)).toBe(
      false,
    );
    expect(result.partial).toBe(true);
  });
  it("links a source explicitly included by the project", () => {
    const result = resolve(
      { ...config, files: ["src/public.ts", "src/fixture.ts"] },
      "export const publicValue = 1;",
    );
    expect(
      result.targets.some(
        (target) => target.path === consumerPath && target.line === 2,
      ),
    ).toBe(true);
  });
  it("links source transitively imported by an included file", () => {
    const result = resolve(config, 'export { fixtureCase } from "./fixture";');
    expect(
      result.targets.some(
        (target) => target.path === consumerPath && target.line === 2,
      ),
    ).toBe(true);
  });
  it("honors include and exclude globs", () => {
    const result = resolve(
      {
        compilerOptions: config.compilerOptions,
        include: ["src/**/*.ts"],
        exclude: ["src/fixture.ts"],
      },
      "export const publicValue = 1;",
    );
    expect(result.targets.some((target) => target.path === consumerPath)).toBe(
      false,
    );
    expect(result.partial).toBe(true);
  });
  it("honors an inherited exclusion from a tracked configuration", () => {
    const result = resolve(
      {
        extends: "./tsconfig.base.json",
        compilerOptions: config.compilerOptions,
      },
      "export const publicValue = 1;",
      {
        "packages/sdk/tsconfig.base.json": JSON.stringify({
          include: ["src/**/*.ts"],
          exclude: ["src/fixture.ts"],
        }),
      },
    );
    expect(result.targets.some((target) => target.path === consumerPath)).toBe(
      false,
    );
    expect(result.partial).toBe(true);
  });
});

it("finds semantic references to an unbuilt package whose inherited config is a pinned external source", () => {
  const snapshot = {
    ...files,
    "packages/sdk/package.json":
      '{"name":"@demo/sdk","main":"es/index.js","types":"es/index.d.ts"}',
    "packages/sdk/tsconfig.json":
      '{"extends":"@demo/build/tsconfig.json","compilerOptions":{"rootDir":"src","declarationDir":"es"},"include":["src/**/*.ts"]}',
    "node_modules/@demo/build/package.json": '{"name":"@demo/build"}',
    "node_modules/@demo/build/tsconfig.json":
      '{"compilerOptions":{"declaration":true,"emitDeclarationOnly":true}}',
  };
  const result = resolveReviewReferences({
    ...request,
    paths: Object.keys(snapshot),
    files: snapshot,
  });
  expect(result.targets).toContainEqual(
    expect.objectContaining({ path: admin, line: 2, name: "validateOrder" }),
  );
  expect(result.targets.some(({ path }) => path === unrelated)).toBe(false);
});

it("finds cross-package references with a missing shared declaration config, reporting partial coverage", () => {
  const snapshot = {
    ...files,
    "packages/sdk/package.json":
      '{"name":"@demo/sdk","type":"module","main":"es/index.js","module":"es/index.js","types":"es/index.d.ts"}',
    "packages/sdk/tsconfig.json":
      '{"extends":"@demo/build/src/typescript/tsconfig.json","compilerOptions":{"rootDir":"src","declarationDir":"es","declaration":true,"emitDeclarationOnly":true},"include":["src/**/*.ts"],"exclude":["**/__tests__/**"]}',
  };
  const result = resolveReviewReferences({
    ...request,
    paths: Object.keys(snapshot),
    files: snapshot,
  });
  expect(result.targets).toContainEqual(
    expect.objectContaining({ path: admin, line: 2, name: "validateOrder" }),
  );
  expect(result.targets.some(({ path }) => path === unrelated)).toBe(false);
  expect(result.partial).toBe(true);
});

describe("solution-style named TypeScript project references", () => {
  const declared = "packages/sdk/src/index.ts";
  const called = "apps/app/src/main.ts";
  const sameName = "apps/other/src/main.ts";
  const source = "export function calculateTotal() { return 42; }";
  const fixture = {
    "tsconfig.json": JSON.stringify({
      files: [],
      references: [
        { path: "packages/sdk/tsconfig.lib.json" },
        { path: "apps/app/tsconfig.app.json" },
        { path: "apps/other/tsconfig.other.json" },
      ],
    }),
    "packages/sdk/tsconfig.lib.json": JSON.stringify({
      compilerOptions: { composite: true, rootDir: "src", outDir: "dist" },
      include: ["src/**/*.ts"],
    }),
    "apps/app/tsconfig.app.json": JSON.stringify({
      compilerOptions: {
        composite: true,
        paths: { "@exact-sdk": ["../../packages/sdk/src/index.ts"] },
      },
      include: ["src/**/*.ts"],
    }),
    "apps/other/tsconfig.other.json": JSON.stringify({
      compilerOptions: { composite: true },
      include: ["src/**/*.ts"],
    }),
    [declared]: source,
    [called]: 'import {calculateTotal as total} from "@exact-sdk";\ntotal();',
    [sameName]:
      "export function calculateTotal() { return 0; }\ncalculateTotal();",
  };
  it("uses compiler options from explicitly referenced named configs across projects, not a solution config or same-name symbol", () => {
    const result = resolveReviewReferences({
      path: declared,
      line: 1,
      column: source.indexOf("calculateTotal"),
      lineText: source,
      paths: Object.keys(fixture),
      files: fixture,
    });
    expect(result.resolved).toBe(true);
    expect(result.targets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: called, line: 2, name: "total" }),
      ]),
    );
    expect(result.targets.some((x) => x.path === sameName)).toBe(false);
  });
  it("marks missing explicitly referenced configs partial and requests only the exact known path", () => {
    const target = "apps/app/tsconfig.app.json";
    const result = resolveReviewReferences({
      path: declared,
      line: 1,
      column: source.indexOf("calculateTotal"),
      lineText: source,
      paths: Object.keys(fixture),
      files: { ...fixture, [target]: null },
    });
    expect(result.partial).toBe(true);
    expect(result.read).toContain(target);
    expect(result.targets.some((x) => x.path === called)).toBe(false);
  });
});

it("does not guess symbol identity when referenced configurations include the same file with conflicting aliases", () => {
  const path = "src/consumer.ts",
    lineText = "total();";
  const shared = {
    "tsconfig.json": JSON.stringify({
      files: [],
      references: [{ path: "tsconfig.a.json" }, { path: "tsconfig.b.json" }],
    }),
    "tsconfig.a.json": JSON.stringify({
      compilerOptions: { paths: { "@pkg": ["./src/a.ts"] } },
      files: [path],
    }),
    "tsconfig.b.json": JSON.stringify({
      compilerOptions: { paths: { "@pkg": ["./src/b.ts"] } },
      files: [path],
    }),
    "src/a.ts": "export function total(){return 1;}",
    "src/b.ts": "export function total(){return 2;}",
    [path]: 'import {total} from "@pkg";\n' + lineText,
  };
  const result = resolveReviewReferences({
    path,
    line: 2,
    column: 0,
    lineText,
    paths: Object.keys(shared),
    files: shared,
  });
  expect(result.partial).toBe(true);
  expect(result.resolved).toBe(false);
  expect(result.targets).toEqual([]);
});
