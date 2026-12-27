import {
  CODE_NAVIGATION_ID,
  type CodeNavigationRequest,
  record,
  supportsCodeNavigation,
} from "@/lib/extensions/code-navigation-contract";
import {
  readReviewSymbols,
  resolveReviewDefinition,
} from "./review-definition-engine";
import type { ReviewDefinitionInput } from "./review-definition-types";
import { resolveReviewReferenceRequest } from "./review-reference-engine";

/** Worker-side built-in, deliberately not imported by the main UI (which only
 * imports the protocol). It can inspect supplied snapshot text, never load a
 * file, resolve a network URL, execute a callback, or land a UI target. */
function isInput(value: unknown): value is ReviewDefinitionInput {
  return (
    record(value) &&
    typeof value.path === "string" &&
    supportsCodeNavigation(value.path) &&
    typeof value.line === "number" &&
    Number.isSafeInteger(value.line) &&
    value.line >= 1 &&
    typeof value.column === "number" &&
    Number.isSafeInteger(value.column) &&
    value.column >= 0 &&
    typeof value.lineText === "string" &&
    Array.isArray(value.paths) &&
    value.paths.every((path) => typeof path === "string") &&
    record(value.files) &&
    Object.values(value.files).every(
      (text) => text === null || typeof text === "string",
    )
  );
}

function isRequest(value: unknown): value is CodeNavigationRequest {
  if (
    !record(value) ||
    value.provider !== CODE_NAVIGATION_ID ||
    typeof value.requestId !== "number" ||
    !Number.isSafeInteger(value.requestId) ||
    value.requestId < 1
  )
    return false;
  if (value.operation === "symbols")
    return (
      record(value.input) &&
      typeof value.input.path === "string" &&
      supportsCodeNavigation(value.input.path) &&
      typeof value.input.text === "string"
    );
  return (
    isInput(value.input) &&
    ((value.operation === "definition" && value.input.mode === undefined) ||
      (value.operation === "references" && value.input.mode === "references"))
  );
}

/** Fixed operation dispatch. No dynamic provider registry or arbitrary
 * command names. Malformed or foreign requests fail without engine dispatch. */
export function runHostCodeNavigation(value: unknown) {
  if (!isRequest(value)) return { error: true };
  const envelope = {
    provider: value.provider,
    requestId: value.requestId,
    operation: value.operation,
  };
  try {
    if (value.operation === "symbols")
      return {
        ...envelope,
        symbols: readReviewSymbols(value.input.path, value.input.text),
      };
    return {
      ...envelope,
      result:
        value.operation === "references"
          ? resolveReviewReferenceRequest(value.input)
          : resolveReviewDefinition(value.input),
    };
  } catch {
    return { ...envelope, error: true };
  }
}
