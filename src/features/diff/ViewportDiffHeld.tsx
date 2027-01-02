import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import {
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  ViewportHunk,
  ViewportLine,
  ViewportLineReceipt,
  ViewportRowAccess,
  ViewportSide,
  ViewportSyntaxSpan,
  ViewportTextHit,
} from "./viewport-row-access";

export type ViewportDiffHandle = {
  reveal: (receipt: ViewportLineReceipt, focus?: boolean) => boolean;
  find: (
    query: string,
    matchCase: boolean,
  ) => ReturnType<ViewportRowAccess["find"]>;
  copy: () => string | null;
};

type Attachment = {
  /** Exact existing line receipt; unrelated model instances are ignored. */
  anchor: ViewportLineReceipt;
  key: string;
  content: ReactNode;
  /** Keep focused composer mounted even if scrolled out of view. */
  pin?: boolean;
};

type Props = {
  model: ViewportRowAccess;
  ref?: Ref<ViewportDiffHandle>;
  attachments?: readonly Attachment[];
  renderCode?: (
    line: ViewportLine,
    matches: readonly ViewportTextHit[],
  ) => ReactNode;
  renderHunk?: (hunk: ViewportHunk) => ReactNode;
  onSelection?: (selection: readonly ViewportLineReceipt[]) => void;
  /** Authority belongs to caller; this viewport never executes a Git/forge action. */
  renderLineActions?: (receipt: ViewportLineReceipt) => ReactNode;
  oldPanePercent?: number;
};

// A different row model is always a different lifetime, even with equal labels.
const generations = new WeakMap<ViewportRowAccess, number>();
let sequence = 0;
function modelKey(model: ViewportRowAccess) {
  let key = generations.get(model);
  if (key === undefined) {
    key = ++sequence;
    generations.set(model, key);
  }
  return key;
}

/** HELD qualification component. No production entry point imports this.
 * Exact row access and attachment slots support migration without treating
 * a mounted viewport row as a patch, permission, or source authority. */
export function ViewportDiffHeld(props: Props) {
  return <ViewportBody key={modelKey(props.model)} {...props} />;
}

function ViewportBody({
  model,
  ref,
  attachments,
  renderCode,
  renderHunk,
  onSelection,
  renderLineActions,
  oldPanePercent = 50,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const focusRequest = useRef(0);
  const [selection, setSelection] = useState<{
    anchor: ViewportLineReceipt;
    end: ViewportLineReceipt;
  } | null>(null);
  const [focused, setFocused] = useState<number>();
  const [query, setQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [currentMatch, setCurrentMatch] = useState(0);
  const [gotoSide, setGotoSide] = useState<ViewportSide>("new");
  const [gotoLine, setGotoLine] = useState("");
  const [gotoError, setGotoError] = useState(false);
  const found = useMemo(
    () => model.find(query, matchCase),
    [model, query, matchCase],
  );
  const exactAttachments = useMemo(
    () => (attachments ?? []).filter((a) => model.owns(a.anchor)),
    [model, attachments],
  );
  const attachmentsByRow = useMemo(() => {
    const result = new Map<number, Attachment[]>();
    for (const a of exactAttachments) {
      const row = a.anchor.line.row;
      const items = result.get(row) ?? [];
      items.push(a);
      result.set(row, items);
    }
    return result;
  }, [exactAttachments]);
  const hunksByRow = useMemo(() => {
    const result = new Map<number, ViewportHunk[]>();
    for (const hunk of model.hunks) {
      const list = result.get(hunk.row) ?? [];
      list.push(hunk);
      result.set(hunk.row, list);
    }
    return result;
  }, [model]);
  const hitsByLine = useMemo(() => {
    const result = new Map<ViewportLine, ViewportTextHit[]>();
    for (const hit of found.matches) {
      const list = result.get(hit.receipt.line) ?? [];
      list.push(hit);
      result.set(hit.receipt.line, list);
    }
    return result;
  }, [found]);
  const pins = useMemo(() => {
    const values = model.pinnedRows(
      exactAttachments.filter((a) => a.pin).map((a) => a.anchor),
    );
    if (focused !== undefined) values.push(focused);
    return values;
  }, [focused, exactAttachments, model]);
  const rangeExtractor = useCallback(
    (range: Parameters<typeof defaultRangeExtractor>[0]) =>
      Array.from(new Set([...defaultRangeExtractor(range), ...pins])).sort(
        (a, b) => a - b,
      ),
    [pins],
  );
  const virtual = useVirtualizer({
    count: model.rows.length,
    getScrollElement: () => host.current,
    getItemKey: (index) => model.rows[index].vendorIndex,
    estimateSize: () => 20,
    overscan: 12,
    rangeExtractor,
  });
  useEffect(
    () => () => {
      focusRequest.current++;
    },
    [],
  );
  const reveal = useCallback(
    (receipt: ViewportLineReceipt, focus = false) => {
      if (
        !model.owns(receipt) ||
        !host.current?.isConnected ||
        host.current.closest("[inert],[hidden],[aria-hidden=true]")
      )
        return false;
      const row = receipt.line.row;
      const request = ++focusRequest.current;
      if (focus) setFocused(row);
      virtual.scrollToIndex(row, { align: "center" });
      if (focus) {
        let attempts = 0;
        const land = () => {
          const root = host.current;
          if (
            focusRequest.current !== request ||
            !root?.isConnected ||
            root.closest("[inert],[hidden],[aria-hidden=true]")
          )
            return;
          const marker = root.querySelector<HTMLButtonElement>(
            `[data-viewport-row="${row}"] button[data-source-side="${receipt.line.side}"][data-source-line="${receipt.line.line}"]`,
          );
          if (marker) marker.focus({ preventScroll: true });
          else if (++attempts < 8) requestAnimationFrame(land);
        };
        requestAnimationFrame(land);
      }
      return true;
    },
    [model, virtual],
  );
  useImperativeHandle(
    ref,
    () => ({
      reveal,
      find: model.find,
      copy: () =>
        selection ? model.copy(selection.anchor, selection.end) : null,
    }),
    [model, reveal, selection],
  );
  const select = (receipt: ViewportLineReceipt, shift: boolean) => {
    if (!model.owns(receipt)) return;
    const anchor =
      shift && selection?.anchor.line.side === receipt.line.side
        ? selection.anchor
        : receipt;
    if (!model.range(anchor, receipt)) return;
    setSelection({ anchor, end: receipt });
    onSelection?.(model.changedSelection(anchor, receipt, false) ?? []);
  };
  function jumpToLine() {
    const receipt = /^\d+$/.test(gotoLine.trim())
      ? model.resolve(gotoSide, Number(gotoLine))
      : undefined;
    setGotoError(!receipt || !reveal(receipt, true));
  }
  const jumpMatch = (index: number) => {
    if (!found.matches.length) return;
    const next = (index + found.matches.length) % found.matches.length;
    setCurrentMatch(next);
    reveal(found.matches[next].receipt);
  };
  const selected = (line: ViewportLine) =>
    selection?.anchor.line.side === line.side &&
    line.line >=
      Math.min(selection.anchor.line.line, selection.end.line.line) &&
    line.line <= Math.max(selection.anchor.line.line, selection.end.line.line);
  function gutter(line: ViewportLine | undefined, side: ViewportSide) {
    const receipt = line ? model.resolve(side, line.line) : undefined;
    return (
      <button
        type="button"
        data-source-side={side}
        data-source-line={line?.line}
        aria-label={line ? `${side} line ${line.line}` : undefined}
        aria-pressed={line ? selected(line) : undefined}
        disabled={!receipt}
        tabIndex={receipt && focused === line?.row ? 0 : -1}
        style={{ width: 56, flexShrink: 0 }}
        onClick={(e) => receipt && select(receipt, e.shiftKey)}
        onFocus={() => line && setFocused(line.row)}
      >
        {line?.line}
      </button>
    );
  }
  function background(line: ViewportLine | undefined) {
    return line?.change === "added"
      ? "var(--diff-add-content--, #e3f4e9)"
      : line?.change === "deleted"
        ? "var(--diff-del-content--, #fbe6e6)"
        : undefined;
  }
  function code(line: ViewportLine | undefined) {
    if (!line) return null;
    const receipt = model.resolve(line.side, line.line);
    const matches = hitsByLine.get(line) ?? [];
    return (
      <div
        style={{ minWidth: 0, background: background(line) }}
        data-viewport-code={line.side}
        data-code-line={line.line}
      >
        {receipt && renderLineActions?.(receipt)}
        <code
          style={{
            whiteSpace: model.wrap ? "pre-wrap" : "pre",
            overflowWrap: model.wrap ? "anywhere" : undefined,
            minWidth: 0,
            background: selected(line)
              ? "color-mix(in srgb,currentColor 12%,transparent)"
              : undefined,
          }}
        >
          {renderCode ? (
            renderCode(line, matches)
          ) : (
            <ViewportPaintedText
              line={line}
              matches={matches}
              active={found.matches[currentMatch]}
              syntax={receipt ? model.syntax(receipt) : null}
            />
          )}
          {line.noTrailingNewline && (
            <span
              aria-label="No newline at end of file"
              data-no-newline-at-end-of-file-symbol
            >
              ↵
            </span>
          )}
        </code>
      </div>
    );
  }
  function renderLine(line: ViewportLine | undefined, side: ViewportSide) {
    return (
      <div
        role="gridcell"
        style={{ display: "flex", minWidth: 0, background: background(line) }}
        data-viewport-side={side}
        data-source-line={line?.line}
        data-change={line?.change}
      >
        {gutter(line, side)}
        {code(line)}
      </div>
    );
  }
  return (
    <section
      aria-label="Held paired diff viewport"
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
      }}
    >
      <div role="toolbar" aria-label="Viewport navigation">
        <select
          aria-label="Source side"
          value={gotoSide}
          onChange={(e) => setGotoSide(e.target.value as ViewportSide)}
        >
          <option value="old">Before</option>
          <option value="new">After</option>
        </select>
        <form
          style={{ display: "inline" }}
          onSubmit={(e) => {
            e.preventDefault();
            jumpToLine();
          }}
        >
          <input
            aria-label="Source line"
            inputMode="numeric"
            value={gotoLine}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                jumpToLine();
              }
            }}
            onChange={(e) => {
              setGotoLine(e.target.value);
              setGotoError(false);
            }}
          />
          <button type="submit">Go to line</button>
        </form>
        {gotoError && (
          <span role="alert">Line is not in this displayed diff.</span>
        )}
        <input
          aria-label="Find in diff"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCurrentMatch(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              jumpMatch(e.shiftKey ? currentMatch - 1 : currentMatch);
            }
          }}
        />
        <label>
          <input
            type="checkbox"
            checked={matchCase}
            onChange={(e) => {
              setMatchCase(e.target.checked);
              setCurrentMatch(0);
            }}
          />{" "}
          Match case
        </label>
        <button type="button" onClick={() => jumpMatch(currentMatch - 1)}>
          Previous match
        </button>
        <button type="button" onClick={() => jumpMatch(currentMatch + 1)}>
          Next match
        </button>
        <output aria-label="Match count">
          {found.matches.length}
          {found.capped ? "+" : ""}
        </output>
        <button
          type="button"
          onClick={() => {
            const value = model.nextChanged(focused ?? -1, 1);
            if (value) reveal(value, true);
          }}
        >
          Next change
        </button>
      </div>
      <div
        ref={host}
        data-viewport-scroll
        tabIndex={0}
        role="grid"
        aria-rowcount={model.rows.length}
        aria-colcount={model.layout === "split" ? 2 : 3}
        aria-label="Paired source rows"
        style={{
          overflow: "auto",
          flex: 1,
          minHeight: 0,
          fontFamily: "monospace",
          fontSize: 12,
          lineHeight: "20px",
          overflowAnchor: "none",
        }}
        onKeyDown={(e) => {
          if (!selection || (e.key !== "ArrowUp" && e.key !== "ArrowDown"))
            return;
          const value = model.resolve(
            selection.end.line.side,
            selection.end.line.line + (e.key === "ArrowDown" ? 1 : -1),
          );
          if (value) {
            e.preventDefault();
            select(value, e.shiftKey);
            reveal(value, true);
          }
        }}
        onCopy={(e) => {
          // Preserve an ordinary browser text selection. Explicit logical
          // gutter selections use complete model bytes even across the window.
          if (!selection || window.getSelection()?.toString()) return;
          const text = model.copy(selection.anchor, selection.end);
          if (text !== null) {
            e.preventDefault();
            e.clipboardData.setData("text/plain", text);
          }
        }}
      >
        <div
          style={{ height: virtual.getTotalSize(), position: "relative" }}
          role="rowgroup"
        >
          {virtual.getVirtualItems().map((item) => {
            const row = model.rows[item.index];
            return (
              <div
                key={row.vendorIndex}
                data-index={item.index}
                data-viewport-row={item.index}
                ref={virtual.measureElement}
                role="row"
                aria-rowindex={item.index + 1}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  minHeight: 20,
                  transform: `translateY(${item.start}px)`,
                }}
              >
                {hunksByRow.get(item.index)?.map((hunk) => (
                  <div key={hunk.index} data-viewport-hunk={hunk.index}>
                    {renderHunk?.(hunk) ?? hunk.hunk.header}
                  </div>
                ))}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      model.layout === "split"
                        ? `minmax(0,${oldPanePercent}fr) minmax(0,${100 - oldPanePercent}fr)`
                        : "56px 56px minmax(0,1fr)",
                  }}
                >
                  {model.layout === "split" ? (
                    <>
                      {renderLine(row.old, "old")}
                      {renderLine(row.new, "new")}
                    </>
                  ) : (
                    <>
                      <div role="gridcell">{gutter(row.old, "old")}</div>
                      <div role="gridcell">{gutter(row.new, "new")}</div>
                      <div role="gridcell">{code(row.new ?? row.old)}</div>
                    </>
                  )}
                </div>
                {attachmentsByRow.get(item.index)?.map((a) => (
                  <div data-viewport-attachment={a.key} key={a.key}>
                    {a.content}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function ViewportPaintedText({
  line,
  matches,
  active,
  syntax,
}: {
  line: ViewportLine;
  matches: readonly ViewportTextHit[];
  active: ViewportTextHit | undefined;
  syntax: readonly ViewportSyntaxSpan[] | null;
}) {
  const boundaries = new Set([0, line.text.length]);
  if (line.wordChange) {
    boundaries.add(line.wordChange.from);
    boundaries.add(line.wordChange.to);
  }
  for (const m of matches) {
    boundaries.add(m.from);
    boundaries.add(m.to);
  }
  for (const span of syntax ?? []) {
    boundaries.add(span.from);
    boundaries.add(span.to);
  }
  const points = Array.from(boundaries).sort((a, b) => a - b);
  let matchIndex = 0;
  let tokenIndex = 0;
  return points.slice(0, -1).map((from, i) => {
    const to = points[i + 1];
    while (matches[matchIndex] && matches[matchIndex].to <= from) matchIndex++;
    while (syntax?.[tokenIndex] && syntax[tokenIndex].to <= from) tokenIndex++;
    const m = matches[matchIndex],
      t = syntax?.[tokenIndex];
    const match = m && m.from <= from && m.to >= to ? m : undefined;
    const token = t && t.from <= from && t.to >= to ? t : undefined;
    const word =
      line.wordChange &&
      line.wordChange.from <= from &&
      line.wordChange.to >= to;
    return (
      <span
        key={from}
        className={token?.classes.join(" ")}
        data-word-change={word ? "" : undefined}
        data-find-current={match && match === active ? "" : undefined}
        style={{
          color: token?.color,
          fontStyle: token?.fontStyle,
          fontWeight: token?.fontWeight,
          textDecoration: token?.textDecoration,
          background: match
            ? match === active
              ? "#ffc75c"
              : "#ffe7a3"
            : word
              ? "color-mix(in srgb,currentColor 13%,transparent)"
              : undefined,
        }}
      >
        {line.text.slice(from, to)}
      </span>
    );
  });
}
