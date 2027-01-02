/** Read-only source-map routing for already authorized, locally verified
 * installed artifacts (node_modules directory or PnP archive). This does not
 * open files, execute loaders, fetch URLs or grant source provenance. */
export type ArtifactIdentity = Readonly<{
  checkoutId: string;
  worktreeId: string;
  generation: string;
  revision: string;
  locator: string;
  artifactDigest: string;
}>;
export type ArtifactText = Readonly<{
  identity: ArtifactIdentity;
  path: string;
  digest: string;
  text: string;
}>;
export type SourceMapPosition = Readonly<{ line: number; column: number }>;
export type SourceMapResolution =
  | {
      status: "embedded";
      path: string;
      original: SourceMapPosition;
      text: string;
      quality: "exact" | "segment";
    }
  | {
      status: "requires-artifact-read";
      path: string;
      original: SourceMapPosition;
      quality: "exact" | "segment";
    }
  | {
      status: "unavailable" | "invalid" | "unsupported" | "capped";
      reason: string;
    };

const MAX_TEXT = 4 * 1024 * 1024,
  MAX_SEGMENTS = 250_000,
  MAX_LINES = 200_000,
  MAX_SOURCES = 4096;
const BASE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const DIGEST = /^[a-f0-9]{64}$/;
const codePath = /\.(?:[cm]?tsx?|[cm]?jsx?)$/i;
const fail = (
  status: Exclude<
    SourceMapResolution["status"],
    "embedded" | "requires-artifact-read"
  >,
  reason: string,
): SourceMapResolution => ({ status, reason });
function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function same(a: ArtifactIdentity, b: ArtifactIdentity): boolean {
  return (
    a.checkoutId === b.checkoutId &&
    a.worktreeId === b.worktreeId &&
    a.generation === b.generation &&
    a.revision === b.revision &&
    a.locator === b.locator &&
    a.artifactDigest === b.artifactDigest &&
    DIGEST.test(a.artifactDigest) &&
    [a.checkoutId, a.worktreeId, a.generation, a.revision, a.locator].every(
      (x) => typeof x === "string" && x.length > 0 && x.length <= 4096,
    )
  );
}
/** Canonical relative paths interpreted inside an already authorized package
 * root only. No URL, data URL, Windows path, escaped URI or archive traversal. */
function relative(
  base: string,
  reference: string,
  allowRoot = false,
): string | undefined {
  if (
    !reference ||
    reference.length > 2048 ||
    reference.startsWith("/") ||
    reference.includes("\\") ||
    reference.includes(":") ||
    /%|\?|#/.test(reference) ||
    [...reference].some(
      (ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127,
    )
  )
    return;
  const out = base ? base.split("/") : [];
  for (const part of reference.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return;
      out.pop();
    } else {
      if (part.length > 255 || part.toLowerCase() === ".git") return;
      out.push(part);
    }
    if (out.length > 128) return;
  }
  const path = out.join("/");
  return (path || allowRoot) && path.length <= 2048 ? path : undefined;
}
const dir = (p: string) =>
  p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
function exact(p: string) {
  return relative("", p) === p;
}
/** Only a final standalone compiler-emitted directive is recognized. It is
 * descriptive; the caller must obtain its text from the exact same artifact.
 * Never follow inlined data/HTTP/absolute/escaping paths. */
export function declaredArtifactMap(
  generated: ArtifactText,
): string | undefined {
  if (
    !exact(generated.path) ||
    generated.text.length > MAX_TEXT ||
    !DIGEST.test(generated.digest)
  )
    return;
  let tail = generated.text.slice(-4096);
  if (generated.text.length > 4096) {
    const newline = tail.indexOf("\n");
    if (newline < 0) return;
    tail = tail.slice(newline + 1);
  }
  const match =
    /(?:^|\n)[\t ]*(?:\/\/[#@][\t ]*sourceMappingURL[\t ]*=[\t ]*([^\s]+)|\/\*[#@][\t ]*sourceMappingURL[\t ]*=[\t ]*([^\s*]+)[\t ]*\*\/)[\t \r\n]*$/.exec(
      tail,
    );
  const raw = match?.[1] ?? match?.[2];
  const result = raw && relative(dir(generated.path), raw);
  return result && result.endsWith(".map") ? result : undefined;
}
/** JSON reader rejects duplicate keys/deep/token-heavy payload before parse.
 * Bounded scan without evaluating strings or relying on prototype keys. */
function parseUnique(text: string): unknown {
  if (text.length > MAX_TEXT || text.includes("\u0000")) throw Error("size");
  let i = 0,
    tokens = 0;
  const ws = () => {
    while (i < text.length && /[ \t\r\n]/.test(text[i])) i++;
  };
  const string = (): string => {
    if (text[i] !== '"') throw Error("string");
    const start = i++;
    while (i < text.length) {
      if (text[i] === "\\") i += 2;
      else if (text[i++] === '"')
        return JSON.parse(text.slice(start, i)) as string;
    }
    throw Error("unterminated");
  };
  const value = (depth: number): void => {
    if (++tokens > 200_000 || depth > 32) throw Error("limit");
    ws();
    const c = text[i];
    if (c === '"') {
      string();
      return;
    }
    if (c === "{" || c === "[") {
      const obj = c === "{",
        end = obj ? "}" : "]",
        seen = new Set<string>();
      i++;
      ws();
      if (text[i] === end) {
        i++;
        return;
      }
      for (;;) {
        ws();
        if (obj) {
          const key = string();
          if (seen.has(key)) throw Error("duplicate");
          seen.add(key);
          ws();
          if (text[i++] !== ":") throw Error("colon");
        }
        value(depth + 1);
        ws();
        if (text[i] === end) {
          i++;
          return;
        }
        if (text[i++] !== ",") throw Error("separator");
      }
    }
    const start = i;
    while (i < text.length && !/[\s,}\]]/.test(text[i])) i++;
    if (i === start) throw Error("value");
    JSON.parse(text.slice(start, i));
  };
  value(0);
  ws();
  if (i !== text.length) throw Error("trailing");
  return JSON.parse(text);
}
function decodeSegment(segment: string): number[] {
  if (!segment || segment.length > 48) throw Error("segment");
  const fields: number[] = [];
  let value = 0,
    multiplier = 1;
  for (const ch of segment) {
    const digit = BASE.indexOf(ch);
    if (digit < 0) throw Error("base64");
    value += (digit % 32) * multiplier;
    if (value > 0x7fffffff) throw Error("overflow");
    if (digit >= 32) {
      multiplier *= 32;
      if (multiplier > 0x40000000) throw Error("overflow");
    } else {
      const magnitude = Math.floor(value / 2);
      fields.push(value % 2 ? -magnitude : magnitude);
      value = 0;
      multiplier = 1;
      if (fields.length > 5) throw Error("fields");
    }
  }
  if (multiplier !== 1 || ![1, 4, 5].includes(fields.length))
    throw Error("incomplete");
  return fields;
}
function validPosition(p: SourceMapPosition): boolean {
  return (
    Number.isSafeInteger(p.line) &&
    Number.isSafeInteger(p.column) &&
    p.line >= 1 &&
    p.line <= MAX_LINES &&
    p.column >= 1 &&
    p.column <= 1_000_000
  );
}
/** Source map v3 generated-column greatest-lower-bound on the same line. A
 * one-field (unmapped) segment masks any prior mapped segment: no guessing.
 * Returned original positions are one-based UTF-16 positions, end not inferred. */
export function resolveArtifactSourceMap(
  expected: ArtifactIdentity,
  generated: ArtifactText,
  map: ArtifactText,
  wanted: SourceMapPosition,
): SourceMapResolution {
  if (
    !same(expected, generated.identity) ||
    !same(expected, map.identity) ||
    !DIGEST.test(map.digest) ||
    declaredArtifactMap(generated) !== map.path ||
    !validPosition(wanted)
  )
    return fail("invalid", "artifact-or-map-identity");
  if (map.text.length > MAX_TEXT) return fail("capped", "map-size");
  let object: unknown;
  try {
    object = parseUnique(map.text);
  } catch {
    return fail("invalid", "map-json");
  }
  if (!record(object) || object.version !== 3 || "sections" in object)
    return fail("unsupported", "only-flat-source-map-v3");
  if (
    typeof object.mappings !== "string" ||
    !Array.isArray(object.sources) ||
    object.sources.length === 0 ||
    object.sources.length > MAX_SOURCES
  )
    return fail("invalid", "map-shape");
  if (object.sourceRoot !== undefined && typeof object.sourceRoot !== "string")
    return fail("invalid", "source-root");
  if (
    object.file !== undefined &&
    (typeof object.file !== "string" ||
      relative(dir(map.path), object.file) !== generated.path)
  )
    return fail("invalid", "generated-file-mismatch");
  const root = object.sourceRoot
    ? relative(dir(map.path), object.sourceRoot, true)
    : dir(map.path);
  if (root === undefined) return fail("invalid", "source-root");
  if (
    object.sourcesContent !== undefined &&
    (!Array.isArray(object.sourcesContent) ||
      object.sourcesContent.length !== object.sources.length ||
      object.sourcesContent.some((x) => x !== null && typeof x !== "string"))
  )
    return fail("invalid", "sources-content");
  if (
    object.names !== undefined &&
    (!Array.isArray(object.names) ||
      object.names.length > 100_000 ||
      object.names.some((x) => typeof x !== "string"))
  )
    return fail("invalid", "names");
  const lines = object.mappings.split(";");
  if (lines.length > MAX_LINES) return fail("capped", "generated-lines");
  let source = 0,
    line = 0,
    column = 0,
    name = 0,
    segments = 0;
  let chosen:
    | { source: number; line: number; column: number; generated: number }
    | undefined;
  try {
    for (let gline = 0; gline < lines.length; gline++) {
      let gcol = 0,
        prev = -1;
      if (!lines[gline]) continue;
      for (const raw of lines[gline].split(",")) {
        if (++segments > MAX_SEGMENTS) return fail("capped", "segments");
        const f = decodeSegment(raw);
        gcol += f[0];
        if (gcol <= prev || gcol < 0 || gcol > 1_000_000)
          throw Error("generated column");
        prev = gcol;
        if (f.length >= 4) {
          source += f[1];
          line += f[2];
          column += f[3];
          if (
            source < 0 ||
            source >= object.sources.length ||
            line < 0 ||
            line >= MAX_LINES ||
            column < 0 ||
            column >= 1_000_000
          )
            throw Error("mapping range");
          if (f.length === 5) {
            name += f[4];
            if (
              name < 0 ||
              !Array.isArray(object.names) ||
              name >= object.names.length
            )
              throw Error("name range");
          }
        }
        if (gline === wanted.line - 1 && gcol <= wanted.column - 1)
          chosen =
            f.length === 1
              ? undefined
              : { source, line, column, generated: gcol };
      }
    }
  } catch {
    return fail("invalid", "mapping-segment");
  }
  if (!chosen) return fail("unavailable", "unmapped-position");
  const raw = object.sources[chosen.source];
  const path = typeof raw === "string" ? relative(root, raw) : undefined;
  if (!path || !codePath.test(path))
    return fail("unsupported", "source-outside-artifact-or-non-code");
  const original = { line: chosen.line + 1, column: chosen.column + 1 };
  const quality = chosen.generated === wanted.column - 1 ? "exact" : "segment";
  const text = Array.isArray(object.sourcesContent)
    ? object.sourcesContent[chosen.source]
    : null;
  if (typeof text === "string") {
    // Embedded text is part of the verified map bytes; don't pretend it was
    // fetched from a repository or validate a guessed physical source path.
    const lines = text.split(/\r\n|\n|\r/);
    if (
      original.line > lines.length ||
      original.column > lines[original.line - 1].length + 1
    )
      return fail("invalid", "embedded-source-position");
    return { status: "embedded", path, original, text, quality };
  }
  return { status: "requires-artifact-read", path, original, quality };
}
