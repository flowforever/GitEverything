/** UTF-16 offsets, end exclusive, in the exact source text. This matches the
 * renderer's document positions; line/column are one-based for labels. */
import type { SourceLocation, SourceRange } from "./project-model.ts";
export type JsonPropertyLocation = Readonly<{
  key: string;
  keyRange: SourceRange;
  valueRange: SourceRange;
}>;
export type JsonDocument = Readonly<{
  value: unknown;
  scripts: ReadonlyMap<string, JsonPropertyLocation>;
}>;

/** Strict JSON with duplicate object keys rejected before JSON.parse projects
 * the value. Limits avoid adversarial recursion and excessive token scans.
 * Retain positions only of actual root scripts members, never regex guesses. */
export function parseUniqueJson(text: string): JsonDocument {
  if (text.length > 256 * 1024 || text.includes("\u0000")) throw Error("size");
  let i = 0;
  let tokens = 0;
  const scriptProperties = new Map<string, JsonPropertyLocation>();
  const lineStarts = [0];
  for (let offset = 0; offset < text.length; offset++) {
    if (text[offset] === "\n") lineStarts.push(offset + 1);
    else if (text[offset] === "\r" && text[offset + 1] !== "\n")
      lineStarts.push(offset + 1);
  }
  function location(offset: number): SourceLocation {
    let low = 0;
    let high = lineStarts.length;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (lineStarts[mid] <= offset) low = mid;
      else high = mid;
    }
    return { offset, line: low + 1, column: offset - lineStarts[low] + 1 };
  }
  const range = (start: number, end: number): SourceRange => ({
    start: location(start),
    end: location(end),
  });
  function ws() {
    while (i < text.length && /[ \t\r\n]/.test(text[i])) i++;
  }
  function str(): string {
    if (text[i] !== '"') throw Error("string");
    const start = i++;
    while (i < text.length) {
      if (text[i] === "\\") i += 2;
      else if (text[i++] === '"')
        return JSON.parse(text.slice(start, i)) as string;
    }
    throw Error("unterminated");
  }
  function value(depth: number, rootScripts = false) {
    if (++tokens > 32_000 || depth > 48) throw Error("limit");
    ws();
    const token = text[i];
    if (token === '"') {
      str();
      return;
    }
    if (token === "{" || token === "[") {
      const object = token === "{";
      i++;
      ws();
      const end = object ? "}" : "]";
      const keys = new Set<string>();
      if (text[i] === end) {
        i++;
        return;
      }
      for (;;) {
        let key: string | undefined;
        let keyStart = 0;
        let keyEnd = 0;
        if (object) {
          ws();
          keyStart = i;
          key = str();
          keyEnd = i;
          if (keys.has(key)) throw Error("duplicate key");
          keys.add(key);
          ws();
          if (text[i++] !== ":") throw Error("colon");
        }
        ws();
        const valueStart = i;
        value(depth + 1, depth === 0 && object && key === "scripts");
        const valueEnd = i;
        if (rootScripts && object && key !== undefined) {
          scriptProperties.set(key, {
            key,
            keyRange: range(keyStart, keyEnd),
            valueRange: range(valueStart, valueEnd),
          });
        }
        ws();
        if (text[i] === end) {
          i++;
          return;
        }
        if (text[i++] !== ",") throw Error("separator");
      }
    }
    const start = i;
    while (i < text.length && /[^,}\] \t\r\n]/.test(text[i])) i++;
    if (start === i) throw Error("value");
  }
  value(0);
  ws();
  if (i !== text.length) throw Error("trailing");
  return { value: JSON.parse(text), scripts: scriptProperties };
}
