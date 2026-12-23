import { describe, expect, it } from "vitest";
import { prioritizeReferenceSources } from "@/features/pulls/definition/prioritize-reference-sources";

describe("reference snapshot read order", () => {
  it("prioritizes downstream workspace consumers even after 160 unrelated files", () => {
    const unrelated = Array.from({ length: 200 }, (_, i) => `a/src/${i}.ts`);
    const admin = "z/admin/src/order.ts";
    const ui = "z/ui/src/button.ts";
    const own = "packages/sdk/src/helpers.ts";
    const sources = [...unrelated, admin, ui, own];
    const files = {
      "packages/sdk/package.json": '{"name":"@demo/sdk"}',
      "z/ui/package.json":
        '{"name":"@demo/ui","dependencies":{"@demo/sdk":"workspace:*"}}',
      "z/admin/package.json":
        '{"name":"admin","dependencies":{"@demo/ui":"workspace:*"}}',
    };
    const ordered = prioritizeReferenceSources(
      "packages/sdk/src/index.ts",
      sources,
      files,
    );
    expect(ordered.slice(0, 3)).toEqual([admin, ui, own]);
    expect(ordered.slice(3)).toEqual(unrelated);
  });
});
