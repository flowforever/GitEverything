import {
  DEFINITION_FILE_RE,
  type ReviewDefinitionInput,
  type ReviewDefinitionResult,
} from "@/features/pulls/definition/review-definition-types";

/** Host-only language-service contribution; not a manifest extension point.
 * The main thread owns all snapshot reads and navigation authority. */
export const CODE_NAVIGATION_ID = "ge.code-navigation.typescript" as const;
export const CODE_NAVIGATION_CONTRIBUTION = Object.freeze({
  id: CODE_NAVIGATION_ID,
  contributes: Object.freeze([
    "diff.goToDefinition",
    "diff.findReferences",
    "diff.peekSymbols",
  ] as const),
  authority: "host-read-only-pinned-snapshot" as const,
});

type Identity = {
  provider: typeof CODE_NAVIGATION_ID;
  requestId: number;
};
export type DefinitionRequest = Identity & {
  operation: "definition" | "references";
  input: ReviewDefinitionInput;
};
export type SymbolRequest = Identity & {
  operation: "symbols";
  input: { path: string; text: string };
};
export type CodeNavigationRequest = DefinitionRequest | SymbolRequest;
export type CodeNavigationSymbol = { name: string; line: number };

let requestSequence = 0;
function identity(): Identity {
  return { provider: CODE_NAVIGATION_ID, requestId: ++requestSequence };
}

export const supportsCodeNavigation = (path: string) =>
  DEFINITION_FILE_RE.test(path);

export function definitionRequest(
  input: ReviewDefinitionInput,
): DefinitionRequest {
  return {
    ...identity(),
    operation: input.mode === "references" ? "references" : "definition",
    input,
  };
}

export function symbolRequest(path: string, text: string): SymbolRequest {
  return { ...identity(), operation: "symbols", input: { path, text } };
}

export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");
const integer = (value: unknown, minimum: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
const optionalBoolean = (value: unknown) =>
  value === undefined || typeof value === "boolean";

/** Strict message identity prevents a previous round, another operation or an
 * unregistered provider from returning data into the current request. */
function matching(request: CodeNavigationRequest, response: unknown) {
  if (
    !record(response) ||
    response.provider !== request.provider ||
    response.requestId !== request.requestId ||
    response.operation !== request.operation ||
    response.error !== undefined
  )
    return null;
  return response;
}

function isDefinitionResult(value: unknown): value is ReviewDefinitionResult {
  return (
    record(value) &&
    strings(value.read) &&
    Array.isArray(value.targets) &&
    value.targets.every(
      (target) =>
        record(target) &&
        typeof target.path === "string" &&
        typeof target.name === "string" &&
        integer(target.line, 1) &&
        integer(target.column, 0),
    ) &&
    optionalBoolean(value.partial) &&
    optionalBoolean(value.resolved) &&
    (value.missingConfigPackages === undefined ||
      strings(value.missingConfigPackages)) &&
    (value.workspacePackageUnavailable === undefined ||
      value.workspacePackageUnavailable === "internal" ||
      value.workspacePackageUnavailable === "incomplete") &&
    (value.unresolvedPackageImport === undefined ||
      (record(value.unresolvedPackageImport) &&
        typeof value.unresolvedPackageImport.packageName === "string" &&
        typeof value.unresolvedPackageImport.specifier === "string"))
  );
}

export function readDefinitionResponse(
  request: DefinitionRequest,
  response: unknown,
): ReviewDefinitionResult | null {
  const value = matching(request, response)?.result;
  return isDefinitionResult(value) ? value : null;
}

export function readSymbolResponse(
  request: SymbolRequest,
  response: unknown,
): CodeNavigationSymbol[] | null {
  const value = matching(request, response)?.symbols;
  return Array.isArray(value) &&
    value.every(
      (symbol) =>
        record(symbol) &&
        typeof symbol.name === "string" &&
        integer(symbol.line, 1),
    )
    ? value
    : null;
}
