import { isAlias, isMap, isNode, isScalar, isSeq, parseDocument } from "yaml";

/** Data-only YAML 1.2 for lockfiles/workspace manifests. Not a general-purpose
 * project configuration evaluator. No custom tags, aliases, object hooks,
 * merges or arbitrary executable configuration. */
export type SafeYamlValue =
  | null
  | boolean
  | number
  | string
  | SafeYamlValue[]
  | { [key: string]: SafeYamlValue };
export type SafeYamlResult =
  | { status: "parsed"; value: SafeYamlValue }
  | { status: "invalid" | "unsupported" | "capped"; reason: string };

const MAX_TEXT = 8 * 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_NODES = 250_000;
const MAX_SCALAR = 128 * 1024;
const MAX_KEY = 4096;

class DecodeFailure extends Error {
  readonly status: Exclude<SafeYamlResult["status"], "parsed">;
  readonly reason: string;
  constructor(
    status: Exclude<SafeYamlResult["status"], "parsed">,
    reason: string,
  ) {
    super(reason);
    this.status = status;
    this.reason = reason;
  }
}
function reject(
  status: Exclude<SafeYamlResult["status"], "parsed">,
  reason: string,
): never {
  throw new DecodeFailure(status, reason);
}

/** Decode the YAML library's AST ourselves. Never call toJS()/toJSON(), so
 * aliases, revivers and special tag objects cannot be expanded. This is
 * synchronous and bounded; a host should use its cancellable worker lane. */
export function decodeSafeProjectYaml(text: string): SafeYamlResult {
  if (text.length > MAX_TEXT) return { status: "capped", reason: "yaml-size" };
  try {
    const document = parseDocument(text, {
      version: "1.2",
      schema: "core",
      merge: false,
      strict: true,
      uniqueKeys: true,
      resolveKnownTags: false,
      prettyErrors: false,
    });
    if (document.directives?.yaml.version !== "1.2")
      reject("unsupported", "yaml-version");
    if (document.errors.length) {
      const duplicate = document.errors.some((e) => e.code === "DUPLICATE_KEY");
      reject("invalid", duplicate ? "yaml-duplicate-key" : "yaml-syntax");
    }
    if (document.warnings.length) reject("unsupported", "yaml-warning");
    let nodes = 0;
    function decode(node: unknown, depth: number): SafeYamlValue {
      if (++nodes > MAX_NODES) reject("capped", "yaml-nodes");
      if (depth > MAX_DEPTH) reject("capped", "yaml-depth");
      if (node == null) return null;
      if (isAlias(node)) reject("unsupported", "yaml-alias");
      if (!isNode(node)) reject("invalid", "yaml-node");
      if (node.tag || ("anchor" in node && node.anchor))
        reject("unsupported", "yaml-tag-or-anchor");
      if (isScalar(node)) {
        const value: unknown = node.value;
        if (value === null || typeof value === "boolean") return value;
        if (typeof value === "number" && Number.isFinite(value)) {
          // Exact lock/project metadata must not be rounded silently.
          if (Number.isInteger(value) && !Number.isSafeInteger(value))
            reject("unsupported", "yaml-unsafe-number");
          return value;
        }
        if (typeof value === "string") {
          if (value.length > MAX_SCALAR) reject("capped", "yaml-scalar");
          return value;
        }
        return reject("unsupported", "yaml-scalar-type");
      }
      if (isSeq(node))
        return node.items.map((child) => decode(child, depth + 1));
      if (isMap(node)) {
        // Do not expose Object.prototype or invoke a merge/object hook.
        const result: { [key: string]: SafeYamlValue } = Object.create(null);
        for (const pair of node.items) {
          const key = decode(pair.key, depth + 1);
          if (typeof key !== "string")
            reject("unsupported", "yaml-complex-key");
          if (key === "<<") reject("unsupported", "yaml-merge-key");
          if (key.length > MAX_KEY) reject("capped", "yaml-key-size");
          if (Object.hasOwn(result, key))
            reject("invalid", "yaml-duplicate-key");
          result[key] = decode(pair.value, depth + 1);
        }
        return result;
      }
      return reject("unsupported", "yaml-node-type");
    }
    return { status: "parsed", value: decode(document.contents, 0) };
  } catch (error) {
    if (error instanceof DecodeFailure)
      return { status: error.status, reason: error.reason };
    if (error instanceof RangeError)
      return { status: "capped", reason: "yaml-parser-depth" };
    return { status: "invalid", reason: "yaml-parse" };
  }
}
