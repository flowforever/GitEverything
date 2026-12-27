import { describe, expect, it } from "vitest";
import { runHostCodeNavigation } from "@/features/pulls/definition/host-code-navigation-provider";
import {
  readReviewSymbols,
  resolveReviewDefinition,
} from "@/features/pulls/definition/review-definition-engine";
import type { ReviewDefinitionInput } from "@/features/pulls/definition/review-definition-types";
import { resolveReviewReferenceRequest } from "@/features/pulls/definition/review-reference-engine";
import {
  CODE_NAVIGATION_CONTRIBUTION,
  CODE_NAVIGATION_ID,
  definitionRequest,
  readDefinitionResponse,
  readSymbolResponse,
  supportsCodeNavigation,
  symbolRequest,
} from "@/lib/extensions/code-navigation-contract";

const path = "src/main.ts";
const target = "src/math.ts";
const lineText = "export const result = total();";
const files = {
  [path]: 'import { total } from "./math";\n' + lineText,
  [target]: "export function total() { return 42; }",
};
const input: ReviewDefinitionInput = {
  path,
  line: 2,
  column: lineText.indexOf("total"),
  lineText,
  paths: Object.keys(files),
  files,
};

describe("host TypeScript/JavaScript code navigation contribution", () => {
  it("preserves the existing language support and declares only read-only host operations", () => {
    expect(CODE_NAVIGATION_CONTRIBUTION.id).toBe(CODE_NAVIGATION_ID);
    expect(CODE_NAVIGATION_CONTRIBUTION.contributes).toEqual([
      "diff.goToDefinition",
      "diff.findReferences",
      "diff.peekSymbols",
    ]);
    expect(Object.isFrozen(CODE_NAVIGATION_CONTRIBUTION.contributes)).toBe(
      true,
    );
    for (const path of ["a.ts", "a.tsx", "a.js", "a.mjs", "a.cjs", "a.cts"])
      expect(supportsCodeNavigation(path)).toBe(true);
    for (const path of ["a.py", "a.json", "a.md", "a.exe"])
      expect(supportsCodeNavigation(path)).toBe(false);
  });

  it("uses the same exact definition and references engine outputs", () => {
    const request = definitionRequest(input);
    const result = readDefinitionResponse(
      request,
      runHostCodeNavigation(request),
    );
    expect(result).toEqual(resolveReviewDefinition(input));
    expect(result?.targets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: target, line: 1 }),
      ]),
    );
    const refs = { ...input, mode: "references" as const };
    const referenceRequest = definitionRequest(refs);
    expect(referenceRequest.requestId).not.toBe(request.requestId);
    const referenceResult = readDefinitionResponse(
      referenceRequest,
      runHostCodeNavigation(referenceRequest),
    );
    expect(referenceResult).toEqual(resolveReviewReferenceRequest(refs));
    expect(referenceResult?.targets.length).toBeGreaterThan(0);
  });

  it("preserves the same symbol results and empty file behavior", () => {
    for (const text of [files[target], ""]) {
      const request = symbolRequest(target, text);
      expect(
        readSymbolResponse(request, runHostCodeNavigation(request)),
      ).toEqual(readReviewSymbols(target, text));
    }
  });

  it("rejects unknown provider/operation, wrong kind, unsupported file and malformed snapshot", () => {
    const request = definitionRequest(input);
    for (const invalid of [
      { ...request, provider: "third-party.language" },
      { ...request, operation: "shell" },
      { ...request, operation: "references" },
      { ...request, requestId: 0 },
      { ...request, input: { ...input, path: "unsupported.py" } },
      {
        ...request,
        input: { ...input, files: { [path]: { body: "not text" } } },
      },
      { ...request, input: { ...input, paths: [path, 123] } },
      { ...symbolRequest("a.py", ""), input: { path: "a.py", text: "" } },
      null,
    ])
      expect(runHostCodeNavigation(invalid)).toEqual({ error: true });
  });

  it("rejects stale/cross-operation replies, malformed result and unexpected error before UI uses data", () => {
    const request = definitionRequest(input);
    const other = definitionRequest(input);
    const valid = runHostCodeNavigation(request);
    expect(readDefinitionResponse(other, valid)).toBeNull();
    expect(
      readDefinitionResponse(request, { ...valid, provider: "foreign" }),
    ).toBeNull();
    expect(
      readDefinitionResponse(request, { ...valid, operation: "references" }),
    ).toBeNull();
    expect(
      readDefinitionResponse(request, {
        ...valid,
        result: {
          read: ["src/main.ts"],
          targets: [{ path: target, line: -1, column: 0, name: "total" }],
        },
      }),
    ).toBeNull();
    expect(
      readDefinitionResponse(request, { ...valid, error: true }),
    ).toBeNull();
    const symbols = symbolRequest(target, files[target]);
    const output = runHostCodeNavigation(symbols);
    expect(
      readSymbolResponse(symbolRequest(target, files[target]), output),
    ).toBeNull();
    expect(
      readSymbolResponse(symbols, {
        ...output,
        symbols: [{ name: "bad", line: 0 }],
      }),
    ).toBeNull();
    expect(readSymbolResponse(symbols, valid)).toBeNull();
  });
});
