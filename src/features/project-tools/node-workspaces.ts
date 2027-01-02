import { decodeSafeProjectYaml } from "../../lib/extensions/safe-project-yaml.ts";

/** Supported, deliberately bounded glob subset for static workspace projection.
 * Unsupported YAML/glob syntax is partial, not interpreted as no workspaces. */
const SEGMENT = /^[A-Za-z0-9_.@*?+-]+$/;
export function hasControlCharacters(value: string) {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}
export function safeRelativePath(path: string) {
  if (
    !path ||
    path.length > 1024 ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes(":") ||
    hasControlCharacters(path)
  )
    return false;
  const parts = path.split("/");
  return parts.every(
    (part) =>
      part.length > 0 &&
      part !== "." &&
      part !== ".." &&
      ![
        ".git",
        "node_modules",
        ".pnpm",
        ".yarn",
        "target",
        "dist",
        "build",
        "coverage",
      ].includes(part),
  );
}
export function workspacePatterns(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 128)
    throw Error("workspace patterns");
  return value.map((item) => {
    if (typeof item !== "string" || item.length > 256)
      throw Error("workspace pattern");
    const pattern = item.startsWith("!") ? item.slice(1) : item;
    const parts = pattern.replace(/^\.\//, "").replace(/\/$/, "").split("/");
    if (
      !parts.length ||
      parts.length > 24 ||
      parts.some(
        (part) =>
          !SEGMENT.test(part) ||
          part === "." ||
          part === ".." ||
          (part.includes("**") && part !== "**"),
      )
    )
      throw Error("unsupported workspace pattern");
    return (item.startsWith("!") ? "!" : "") + parts.join("/");
  });
}
function match(pattern: string, path: string) {
  const a = pattern.split("/");
  const b = path.split("/");
  // Dynamic programming: no recursive glob expansion or exponential regex.
  const memo = new Map<string, boolean>();
  function dp(i: number, j: number): boolean {
    const key = i + ":" + j;
    const previous = memo.get(key);
    if (previous !== undefined) return previous;
    let result = false;
    if (i === a.length) result = j === b.length;
    else if (a[i] === "**")
      result = dp(i + 1, j) || (j < b.length && dp(i, j + 1));
    else if (j < b.length) {
      // Only known validated glob chars are converted; no regex injection.
      const re =
        "^" +
        a[i]
          .replace(/[.+]/g, "\\$&")
          .replace(/\*/g, "[^/]*")
          .replace(/\?/g, "[^/]") +
        "$";
      result = new RegExp(re).test(b[j]) && dp(i + 1, j + 1);
    }
    memo.set(key, result);
    return result;
  }
  return dp(0, 0);
}
export function inWorkspace(patterns: readonly string[], path: string) {
  if (!safeRelativePath(path) || path.split("/").length > 48) return false;
  // Include then exclude, deterministic; a negation cannot add a package.
  return (
    patterns.some((p) => !p.startsWith("!") && match(p, path)) &&
    !patterns.some((p) => p.startsWith("!") && match(p.slice(1), path))
  );
}
/** Decode actual pnpm workspace metadata through the shared strict AST
 * adapter; tags, aliases, duplicate keys and oversized documents fail closed. */
export function pnpmPatterns(text: string): string[] {
  const parsed = decodeSafeProjectYaml(text);
  if (
    parsed.status !== "parsed" ||
    parsed.value === null ||
    typeof parsed.value !== "object" ||
    Array.isArray(parsed.value)
  )
    throw Error("unsupported or malformed workspace YAML");
  return workspacePatterns(parsed.value.packages);
}
