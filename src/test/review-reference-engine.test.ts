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
