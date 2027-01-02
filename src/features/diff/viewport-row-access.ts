import {
  type DiffFile,
  type DiffLine,
  DiffLineType,
  getSplitContentLines,
  getUnifiedContentLine,
} from "@git-diff-view/core";
import { type DiffHunk, parseHunks } from "@/lib/git/hunks";
import { literalSearchPattern } from "./text-search";

export type ViewportSide = "old" | "new";
export type ViewportLayout = "split" | "unified";
type Change = "context" | "added" | "deleted";

export type ViewportScope = Readonly<{
  /** Caller-owned exact comparison identity, not a display title. */
  comparison: string;
  generation: number;
  path: string;
  oldRevision: string;
  newRevision: string;
}>;

export interface ViewportLine {
  readonly side: ViewportSide;
  readonly line: number;
  readonly row: number;
  /** Exact source bytes represented as JS text, including line terminator. */
  readonly raw: string;
  readonly text: string;
  readonly change: Change;
  readonly hunk?: number;
  readonly patchLine?: number;
  readonly wordChange?: Readonly<{ from: number; to: number }>;
  readonly noTrailingNewline: boolean;
}

export interface ViewportRow {
  readonly index: number;
  readonly vendorIndex: number;
  readonly old?: ViewportLine;
  readonly new?: ViewportLine;
}

export interface ViewportLineReceipt {
  readonly scope: ViewportScope;
  readonly line: ViewportLine;
}

export interface ViewportTextHit {
  readonly receipt: ViewportLineReceipt;
  readonly from: number;
  readonly to: number;
}

export interface ViewportSyntaxSpan {
  readonly from: number;
  readonly to: number;
  readonly classes: readonly string[];
  readonly color?: string;
  readonly fontStyle?: "italic" | "normal";
  readonly fontWeight?: "bold" | "normal";
  readonly textDecoration?: "underline" | "line-through";
}

export interface ViewportHunk {
  readonly index: number;
  readonly row: number;
  readonly hunk: DiffHunk;
}

const MAX_MATCHES = 10_000;

function physicalLines(source: string) {
  return source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

function displayText(raw: string) {
  return raw.endsWith("\r\n")
    ? raw.slice(0, -2)
    : raw.endsWith("\n")
      ? raw.slice(0, -1)
      : raw;
}

type PatchLine = Readonly<{ hunk: number; patchLine: number; change: Change }>;

function patchIndex(
  text: string,
  old: readonly string[],
  next: readonly string[],
) {
  const parsed = parseHunks(text);
  const maps = {
    old: new Map<number, PatchLine>(),
    new: new Map<number, PatchLine>(),
  };
  for (const [hunk, item] of parsed.hunks.entries()) {
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(
      item.header,
    );
    if (!header) throw new Error("Unsupported patch header");
    let before = Number(header[1]);
    let after = Number(header[3]);
    const oldCount = header[2] === undefined ? 1 : Number(header[2]);
    const newCount = header[4] === undefined ? 1 : Number(header[4]);
    const startOld = before;
    const startNew = after;
    const body = item.text.split("\n").slice(1, -1);
    for (let i = 0; i < body.length; i++) {
      const value = body[i];
      if (value.startsWith("\\ No newline at end of file")) {
        // Markers are consumed only as a suffix of the immediately preceding source row.
        if (
          value !== "\\ No newline at end of file" ||
          i === 0 ||
          !/^[ +-]/.test(body[i - 1])
        )
          throw new Error("Unexpected EOF marker");
        continue;
      }
      const prefix = value[0];
      const raw =
        value.slice(1) +
        (body[i + 1] === "\\ No newline at end of file" ? "" : "\n");
      const add = (side: ViewportSide, line: number, change: Change) => {
        const source = side === "old" ? old : next;
        if (
          !Number.isSafeInteger(line) ||
          line <= 0 ||
          source[line - 1] !== raw ||
          maps[side].has(line)
        )
          throw new Error("Patch and immutable source disagree");
        maps[side].set(line, Object.freeze({ hunk, patchLine: i, change }));
      };
      if (prefix === " ") {
        add("old", before++, "context");
        add("new", after++, "context");
      } else if (prefix === "-") add("old", before++, "deleted");
      else if (prefix === "+") add("new", after++, "added");
      else throw new Error("Unsupported patch body");
    }
    if (before - startOld !== oldCount || after - startNew !== newCount)
      throw new Error("Incomplete patch hunk");
  }
  return { parsed, maps };
}

export type ViewportRowAccess = ReturnType<typeof createViewportRowAccess>;

/** A held renderer's authoritative, immutable row map. Full-pair mode must
 * account for every source line, not silently render a subset. Unsupported
 * or inconsistent data throws; caller keeps existing complete renderer. */
export function createViewportRowAccess({
  file,
  patch,
  oldSource,
  newSource,
  scope: inputScope,
  layout,
  wrap,
  full,
}: {
  file: DiffFile;
  patch: string;
  oldSource: string;
  newSource: string;
  scope: ViewportScope;
  layout: ViewportLayout;
  wrap: boolean;
  full: boolean;
}) {
  const scope = Object.freeze({ ...inputScope });
  if (
    !scope.comparison ||
    !scope.path ||
    !scope.oldRevision ||
    !scope.newRevision ||
    !Number.isSafeInteger(scope.generation) ||
    scope.generation < 0
  )
    throw new Error("Unproven comparison identity");
  if (
    file.getOldFileContent() !== oldSource ||
    file.getNewFileContent() !== newSource
  )
    throw new Error("Different source model");
  const old = physicalLines(oldSource);
  const next = physicalLines(newSource);
  const { parsed, maps: patchMaps } = patchIndex(patch, old, next);
  const rows: ViewportRow[] = [];
  const lineMaps = {
    old: new Map<number, ViewportLine>(),
    new: new Map<number, ViewportLine>(),
  };
  const hunkStarts = new Map<number, number>();
  function cell(
    side: ViewportSide,
    row: number,
    line: number | undefined,
    value: string | undefined,
    diff?: DiffLine,
  ) {
    if (!line) return undefined;
    const raw = (side === "old" ? old : next)[line - 1];
    if (
      !Number.isSafeInteger(line) ||
      line < 1 ||
      raw === undefined ||
      raw !== value ||
      lineMaps[side].has(line)
    )
      throw new Error("Inconsistent vendor physical line");
    const change: Change =
      diff?.type === DiffLineType.Add
        ? "added"
        : diff?.type === DiffLineType.Delete
          ? "deleted"
          : "context";
    const claim = patchMaps[side].get(line);
    if (
      change !== (claim?.change ?? "context") ||
      (change === "added" && side !== "new") ||
      (change === "deleted" && side !== "old")
    )
      throw new Error("Inconsistent patch mapping");
    if (claim && !hunkStarts.has(claim.hunk)) hunkStarts.set(claim.hunk, row);
    const text = displayText(raw);
    const range = diff?.changes?.range;
    const wordChange =
      range &&
      Number.isSafeInteger(range.location) &&
      Number.isSafeInteger(range.length) &&
      range.location >= 0 &&
      range.length > 0 &&
      range.location + range.length <= text.length
        ? Object.freeze({
            from: range.location,
            to: range.location + range.length,
          })
        : undefined;
    const result: ViewportLine = Object.freeze({
      side,
      line,
      row,
      raw,
      text,
      change,
      hunk: claim?.hunk,
      patchLine: claim?.patchLine,
      wordChange,
      noTrailingNewline: !raw.endsWith("\n"),
    });
    lineMaps[side].set(line, result);
    return result;
  }
  if (layout === "split") {
    for (const entry of getSplitContentLines(file)) {
      const { left, right } = entry.splitLine;
      const i = rows.length;
      rows.push(
        Object.freeze({
          index: i,
          vendorIndex: entry.index,
          old: cell("old", i, left.lineNumber, left.value, left.diff),
          new: cell("new", i, right.lineNumber, right.value, right.diff),
        }),
      );
    }
  } else {
    for (const entry of getUnifiedContentLine(file)) {
      const value = entry.unifiedLine;
      const i = rows.length;
      rows.push(
        Object.freeze({
          index: i,
          vendorIndex: entry.index,
          old: cell("old", i, value.oldLineNumber, value.value, value.diff),
          new: cell("new", i, value.newLineNumber, value.value, value.diff),
        }),
      );
    }
  }
  if (
    full &&
    (lineMaps.old.size !== old.length || lineMaps.new.size !== next.length)
  )
    throw new Error("Incomplete Full File row map");
  // Every source-bearing changed patch line must be present, even in Diff-only view.
  for (const side of ["old", "new"] as const)
    for (const [line, claim] of patchMaps[side]) {
      if (claim.change !== "context" && !lineMaps[side].has(line))
        throw new Error("Missing changed line");
    }
  const hunks: readonly ViewportHunk[] = Object.freeze(
    parsed.hunks.map((hunk, index) => {
      const row = hunkStarts.get(index);
      if (row === undefined) throw new Error("Hunk has no visible anchor");
      return Object.freeze({ index, row, hunk: Object.freeze(hunk) });
    }),
  );
  const immutableRows: readonly ViewportRow[] = Object.freeze(rows);
  const receipts = new WeakMap<ViewportLine, ViewportLineReceipt>();
  function receipt(line: ViewportLine | undefined) {
    if (!line) return undefined;
    let value = receipts.get(line);
    if (!value) {
      value = Object.freeze({ scope, line });
      receipts.set(line, value);
    }
    return value;
  }
  function resolve(side: ViewportSide, line: number) {
    return receipt(lineMaps[side].get(line));
  }
  function owns(value: ViewportLineReceipt) {
    return (
      value.scope === scope &&
      receipt(lineMaps[value.line.side].get(value.line.line)) === value
    );
  }
  function ownsHunk(value: ViewportHunk) {
    return hunks[value.index] === value;
  }
  function hunkFor(value: ViewportLineReceipt) {
    return owns(value) && value.line.hunk !== undefined
      ? hunks[value.line.hunk]
      : undefined;
  }
  /** Hold at most two independently active attachment rows, plus the focused
   * row in the view. Do not silently unmount extra pinned composers. A caller
   * with more active pins must stay on the existing complete renderer. */
  function pinnedRows(values: readonly ViewportLineReceipt[]) {
    const result = Array.from(
      new Set(values.filter(owns).map((value) => value.line.row)),
    );
    if (result.length > 2)
      throw new Error("Too many pinned viewport attachment rows");
    return result;
  }
  function range(a: ViewportLineReceipt, b: ViewportLineReceipt) {
    if (!owns(a) || !owns(b) || a.line.side !== b.line.side) return null;
    const side = a.line.side;
    const from = Math.min(a.line.line, b.line.line),
      to = Math.max(a.line.line, b.line.line);
    const result: ViewportLineReceipt[] = [];
    for (let n = from; n <= to; n++) {
      const value = resolve(side, n);
      if (!value) return null;
      result.push(value);
    }
    return result;
  }
  function copy(a: ViewportLineReceipt, b: ViewportLineReceipt) {
    return (
      range(a, b)
        ?.map((r) => r.line.raw)
        .join("") ?? null
    );
  }
  function changedSelection(
    a: ViewportLineReceipt,
    b: ViewportLineReceipt,
    both: boolean,
  ) {
    if (!owns(a) || !owns(b) || (!both && a.line.side !== b.line.side))
      return null;
    const values: ViewportLineReceipt[] = [];
    const from = Math.min(a.line.row, b.line.row),
      to = Math.max(a.line.row, b.line.row);
    for (let i = from; i <= to; i++) {
      for (const side of ["old", "new"] as const) {
        if (!both && side !== a.line.side) continue;
        const line = rows[i][side];
        if (line && line.change !== "context" && line.hunk !== undefined)
          values.push(receipt(line)!);
      }
    }
    return values;
  }
  function find(query: string, matchCase: boolean) {
    const pattern = literalSearchPattern(query, matchCase);
    const matches: ViewportTextHit[] = [];
    if (!pattern) return { matches, capped: false };
    function read(line: ViewportLine | undefined) {
      if (!line) return false;
      pattern!.lastIndex = 0;
      for (let m = pattern!.exec(line.text); m; m = pattern!.exec(line.text)) {
        if (matches.length === MAX_MATCHES) return true;
        matches.push({
          receipt: receipt(line)!,
          from: m.index,
          to: m.index + m[0].length,
        });
      }
      return false;
    }
    // Exact vendor DOM order: unwrapped split two side tables; wrapped split
    // paired rows; unified shared context searched once on the new side.
    if (layout === "split" && !wrap) {
      for (const side of ["old", "new"] as const)
        for (const row of rows)
          if (read(row[side])) return { matches, capped: true };
    } else {
      for (const row of rows) {
        if (layout === "unified") {
          if (read(row.new ?? row.old)) return { matches, capped: true };
        } else if (read(row.old) || read(row.new))
          return { matches, capped: true };
      }
    }
    return { matches, capped: false };
  }
  function nextChanged(row: number, direction: -1 | 1) {
    for (let i = row + direction; i >= 0 && i < rows.length; i += direction) {
      const item = rows[i];
      const line =
        item.new?.change === "added"
          ? item.new
          : item.old?.change === "deleted"
            ? item.old
            : undefined;
      if (line) return receipt(line);
    }
    return undefined;
  }
  function syntax(
    value: ViewportLineReceipt,
  ): readonly ViewportSyntaxSpan[] | null {
    if (!owns(value)) return null;
    const line = value.line;
    const source =
      line.side === "old"
        ? file.getOldSyntaxLine(line.line)
        : file.getNewSyntaxLine(line.line);
    if (!source || source.value !== line.raw || !Array.isArray(source.nodeList))
      return null;
    let offset = 0;
    const spans: ViewportSyntaxSpan[] = [];
    for (const { node, wrapper } of source.nodeList) {
      if (node.value !== line.raw.slice(offset, offset + node.value.length))
        return null;
      const from = offset;
      offset += node.value.length;
      const to = Math.min(offset, line.text.length);
      if (from >= to) continue;
      const properties = wrapper?.properties;
      const classes = properties?.className ?? [];
      if (
        !Array.isArray(classes) ||
        !classes.every(
          (name) =>
            typeof name === "string" && /^hljs-[a-z0-9_-]+$/i.test(name),
        )
      )
        return null;
      let color: string | undefined;
      let fontStyle: ViewportSyntaxSpan["fontStyle"];
      let fontWeight: ViewportSyntaxSpan["fontWeight"];
      let textDecoration: ViewportSyntaxSpan["textDecoration"];
      const css: unknown = properties?.style;
      if (css !== undefined) {
        if (typeof css !== "string") return null;
        for (const declaration of css
          .split(";")
          .filter((item) => item.trim())) {
          const [key, cssValue, ...rest] = declaration
            .split(":")
            .map((item) => item.trim());
          if (rest.length || !cssValue) return null;
          if (key === "color" && /^#[0-9a-f]{3,8}$/i.test(cssValue))
            color = cssValue;
          else if (
            key === "font-style" &&
            (cssValue === "italic" || cssValue === "normal")
          )
            fontStyle = cssValue;
          else if (
            key === "font-weight" &&
            (cssValue === "bold" || cssValue === "normal")
          )
            fontWeight = cssValue;
          else if (
            key === "text-decoration" &&
            (cssValue === "underline" || cssValue === "line-through")
          )
            textDecoration = cssValue;
          else return null;
        }
      }
      spans.push(
        Object.freeze({
          from,
          to,
          classes: Object.freeze([...classes]),
          color,
          fontStyle,
          fontWeight,
          textDecoration,
        }),
      );
    }
    return offset === line.raw.length ? Object.freeze(spans) : null;
  }
  return Object.freeze({
    scope,
    layout,
    wrap,
    full,
    rows: immutableRows,
    hunks,
    resolve,
    owns,
    ownsHunk,
    hunkFor,
    pinnedRows,
    range,
    copy,
    changedSelection,
    find,
    nextChanged,
    syntax,
  });
}
