import { describe, expect, it } from "vitest";
import { runHostCodeNavigation } from "@/features/pulls/definition/host-code-navigation-provider";
import {
  definitionRequest,
  readDefinitionResponse,
} from "@/lib/extensions/code-navigation-contract";

const path = "apps/web/src/main.ts";
const root = "packages/kit/";
const text = 'import { paint } from "@example/kit";\npaint();';
const inventory: Record<string, string | null> = {
  [path]: text,
  [root + "package.json"]:
    '{"name":"@example/kit","type":"module","exports":{".":"./index.ts"}}',
  [root + "index.ts"]: 'export * from "./paint";\nexport * from "./other";',
  [root + "paint.ts"]: "\nexport function paint() {}",
  [root + "other.ts"]: [
    ...Array.from(
      { length: 200 },
      (_, i) => `import { x${i} } from "./value-${i}";`,
    ),
    "export const other = [" +
      Array.from({ length: 200 }, (_, i) => "x" + i).join(",") +
      "];",
  ].join("\n"),
  ...Object.fromEntries(
    Array.from({ length: 200 }, (_, i) => [
      root + `value-${i}.ts`,
      `export const x${i} = ${i};`,
    ]),
  ),
};

function navigate(tracked: Record<string, string | null>, consumer = text) {
  const files: Record<string, string | null> = { [path]: consumer };
  const read = new Set<string>();
  for (let i = 0; i < 24; i++) {
    const request = definitionRequest({
      path,
      files,
      paths: Object.keys(tracked),
      line: 2,
      column: 0,
      lineText: "paint();",
    });
    const result = readDefinitionResponse(
      request,
      runHostCodeNavigation(request),
    );
    if (!result) throw new Error("invalid navigation response");
    if (!result.read.length) return { targets: result.targets, read, result };
    expect(result.targets).toEqual([]);
    for (const name of result.read) {
      read.add(name);
      if (read.size > 160)
        throw new Error("the definition source budget would be exhausted");
      expect(Object.hasOwn(tracked, name)).toBe(true);
      files[name] = tracked[name];
    }
  }
  throw new Error("definition did not settle");
}

describe("bounded Review Go to Definition across star re-exports", () => {
  it("resolves a unique workspace export without reading unrelated implementation dependencies", () => {
    const { targets, read } = navigate(inventory);
    expect(targets).toEqual([
      { path: root + "paint.ts", line: 2, column: 16, name: "paint" },
    ]);
    expect(read.has(root + "other.ts")).toBe(true);
    expect([...read].some((name) => name.includes("value-"))).toBe(false);
    expect(read.size).toBeLessThan(16);
  });
  it("refuses conflicting star exports rather than taking the first candidate", () => {
    const { targets, read } = navigate({
      ...inventory,
      [root + "other.ts"]: "export const paint = () => 1;",
    });
    expect(targets).toEqual([]);
    expect(read.has(root + "other.ts")).toBe(true);
  });
  it.each([
    null,
    'export * from "./missing";',
    'export * from "./other";',
    "not a module",
  ])(
    "withholds a provisional target when another star branch is unprovable (%s)",
    (other) => {
      const { targets } = navigate({
        ...inventory,
        [root + "other.ts"]: other,
      });
      expect(targets).toEqual([]);
    },
  );
});

describe("star export proof boundaries", () => {
  it("preserves a named re-export that takes precedence over other stars", () => {
    const { targets, read } = navigate({
      ...inventory,
      [root + "index.ts"]:
        'export { paint } from "./paint";\nexport * from "./other";',
      [root + "other.ts"]: null,
    });
    expect(targets[0]?.path).toBe(root + "paint.ts");
    expect(read.has(root + "other.ts")).toBe(false);
  });

  it("follows nested star and renamed explicit paths to the same binding", () => {
    const { targets, read } = navigate({
      ...inventory,
      [root + "index.ts"]: 'export * from "./left";\nexport * from "./right";',
      [root + "left.ts"]: 'export { original as paint } from "./paint";',
      [root + "right.ts"]: 'export * from "./left";\nexport * from "./other";',
      [root + "paint.ts"]: "\nexport function original() {}",
    });
    expect(targets).toEqual([
      { path: root + "paint.ts", line: 2, column: 16, name: "original" },
    ]);
    expect([...read].some((name) => name.includes("value-"))).toBe(false);
  });

  it("withholds an ambiguous nested binding and never offers an external package picker", () => {
    const { targets, result } = navigate({
      ...inventory,
      [root + "other.ts"]: 'export * from "./collision";',
      [root + "collision.ts"]: "export function paint() {}",
    });
    expect(targets).toEqual([]);
    expect(result.unresolvedPackageImport).toBeUndefined();
  });

  it("handles NodeNext specifiers against the same tracked revision", () => {
    const { targets, read } = navigate({
      ...inventory,
      "apps/web/package.json": '{"name":"@example/web","type":"module"}',
      "apps/web/tsconfig.json":
        '{"compilerOptions":{"module":"NodeNext","moduleResolution":"NodeNext"}}',
      [root + "index.ts"]:
        'export * from "./paint.js";\nexport * from "./other.js";',
    });
    expect(targets[0]?.path).toBe(root + "paint.ts");
    expect([...read].some((name) => name.includes("value-"))).toBe(false);
  });

  it("keeps static ESM JavaScript modules navigable through star barrels", () => {
    const { targets } = navigate({
      [path]: text,
      [root + "package.json"]:
        '{"name":"@example/kit","type":"module","exports":{".":"./index.js"}}',
      [root + "index.js"]:
        'export * from "./paint.js";\nexport * from "./other.js";',
      [root + "paint.js"]: "\nexport function paint() {}",
      [root + "other.js"]:
        'import { unused } from "./unused.js";\nexport default unused;',
      [root + "unused.js"]: "export const unused = 0;",
    });
    expect(targets).toEqual([
      { path: root + "paint.js", line: 2, column: 16, name: "paint" },
    ]);
  });

  it("does not select a workspace package if another manifest could not be read", () => {
    const { targets, result } = navigate({
      ...inventory,
      "packages/unreadable/package.json": null,
    });
    expect(targets).toEqual([]);
    // The known package may report internal unavailable; either way the
    // incomplete catalog cannot admit a target or external source.
    expect(["internal", "incomplete"]).toContain(
      result.workspacePackageUnavailable,
    );
    expect(result.unresolvedPackageImport).toBeUndefined();
  });

  it("does not treat a default declaration's function name as a named star export", () => {
    const { targets } = navigate({
      ...inventory,
      [root + "other.ts"]: "export default function paint() {}",
    });
    expect(targets).toEqual([
      { path: root + "paint.ts", line: 2, column: 16, name: "paint" },
    ]);
  });

  it("does not supply a default import from bare star exports", () => {
    const consumer = 'import paint from "@example/kit";\npaint();';
    const { targets } = navigate(
      {
        ...inventory,
        [path]: consumer,
        [root + "paint.ts"]: "export default function paint() {}",
      },
      consumer,
    );
    expect(targets).toEqual([]);
  });

  it("keeps an oversized star surface within the existing file budget and fails closed", () => {
    const leaves = Object.fromEntries(
      Array.from({ length: 120 }, (_, i) => [
        root + `leaf-${i}.ts`,
        `export const leaf${i} = ${i};`,
      ]),
    );
    const { targets, read } = navigate({
      ...inventory,
      ...leaves,
      [root + "index.ts"]: [
        'export * from "./paint";',
        ...Array.from(
          { length: 120 },
          (_, i) => `export * from "./leaf-${i}";`,
        ),
      ].join("\n"),
    });
    expect(targets).toEqual([]);
    expect(read.size).toBeLessThan(160);
  });
});
