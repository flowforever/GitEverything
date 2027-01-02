import {
  defaultRangeExtractor,
  observeElementOffset,
  useVirtualizer,
} from "@tanstack/react-virtual";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ANCHOR_EDGE_PX } from "./diff-rows";
import { registerFindSource, type SourceFindRange } from "./text-search";
import { ViewportPaintedText } from "./ViewportDiffHeld";
import {
  canRequestViewportComment,
  type ViewportCommentRequest,
  viewportCommentRequest,
} from "./viewport-review-handoff";
import type {
  ViewportLine,
  ViewportLineReceipt,
  ViewportRowAccess,
  ViewportSide,
  ViewportTextHit,
} from "./viewport-row-access";
import { registerSharedViewport } from "./viewport-shared-bridge";

const instanceKeys = new WeakMap<ViewportRowAccess, number>();
let sequence = 0;
function instance(model: ViewportRowAccess) {
  let value = instanceKeys.get(model);
  if (value === undefined) {
    value = ++sequence;
    instanceKeys.set(model, value);
  }
  return value;
}
type Props = {
  model: ViewportRowAccess;
  scrollerRef: { readonly current: HTMLElement | null };
  dark: boolean;
  onRequestComment?: (request: ViewportCommentRequest) => void;
};
/** Internal qualified actual DiffSurface body. Retains existing outer scroll owner and commands. */
export function QualifiedPairViewport(props: Props) {
  return <Embedded key={instance(props.model)} {...props} />;
}
function Embedded({ model, scrollerRef, dark, onRequestComment }: Props) {
  const host = useRef<HTMLDivElement>(null),
    marked = useRef<ViewportLineReceipt | null>(null),
    request = useRef(0);
  const [mark, setMark] = useState<ViewportLineReceipt | null>(null),
    [selection, setSelection] = useState<{
      anchor: ViewportLineReceipt;
      end: ViewportLineReceipt;
    } | null>(null),
    [margin, setMargin] = useState(0),
    [highlights, setHighlights] = useState<SourceFindRange[]>([]),
    [scrollHost, setScrollHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const local =
      scrollerRef.current ??
      host.current?.closest<HTMLElement>("[data-mr-review-scroller]") ??
      null;
    // Actual MR cards disable their nested vertical scroll container. Only
    // the enclosing, exact path-owned flow section may lend its scroll owner.
    const card = local?.closest<HTMLElement>("[data-review-flow-path]");
    const flow = card?.closest<HTMLElement>(
      "[data-mr-review-flow][data-mr-review-scroller]",
    );
    setScrollHost(
      card?.dataset.reviewFlowPath === model.scope.path &&
        flow &&
        flow.contains(card)
        ? flow
        : local,
    );
  }, [scrollerRef, model.scope.path]);
  const getScrollElement = useCallback(() => scrollHost, [scrollHost]);
  const virtual = useVirtualizer({
    count: model.rows.length,
    useFlushSync: false,
    getScrollElement,
    // Each lazily hydrated continuous card borrows the same outer owner.
    // TanStack's default listener does not read its current offset until
    // the first scroll event, then its mount writes initialOffset (zero).
    // Observe the real position before that write so attaching a neighbor
    // cannot reset the current file. Keep ordinary local containers on the
    // stock observer, and preserve the library's axis/RTL interpretation.
    observeElementOffset: (instance, callback) => {
      const stop = observeElementOffset(instance, callback);
      const element = instance.scrollElement;
      if (element?.matches("[data-mr-review-flow][data-mr-review-scroller]")) {
        callback(
          instance.options.horizontal
            ? element.scrollLeft * (instance.options.isRtl ? -1 : 1)
            : element.scrollTop,
          false,
        );
      }
      return stop;
    },
    estimateSize: () => 20,
    overscan: 12,
    getItemKey: (i) => model.rows[i].vendorIndex,
    scrollMargin: margin,
    rangeExtractor: useCallback(
      (range: Parameters<typeof defaultRangeExtractor>[0]) =>
        Array.from(
          new Set([
            ...defaultRangeExtractor(range),
            ...(mark ? [mark.line.row] : []),
          ]),
        ).sort((a, b) => a - b),
      [mark],
    ),
  });
  useLayoutEffect(() => {
    const root = host.current,
      scroll = scrollHost;
    if (!root || !scroll) return;
    const measure = () => {
      const next =
        root.getBoundingClientRect().top -
        scroll.getBoundingClientRect().top +
        scroll.scrollTop;
      if (Number.isFinite(next))
        setMargin((prev) => (Math.abs(prev - next) < 0.5 ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroll);
    observer.observe(root);
    return () => observer.disconnect();
  }, [scrollHost]);
  const reveal = useCallback(
    (receipt: ViewportLineReceipt, focus: boolean) => {
      const root = host.current;
      if (
        !model.owns(receipt) ||
        !root?.isConnected ||
        root.closest(
          "[inert],[hidden],[aria-hidden=true],[data-flow-current=false]",
        )
      )
        return false;
      const epoch = ++request.current;
      if (focus) {
        marked.current = receipt;
        setMark(receipt);
      }
      virtual.scrollToIndex(receipt.line.row, { align: "center" });
      if (focus) {
        let tries = 0;
        const land = () => {
          if (
            epoch !== request.current ||
            !root.isConnected ||
            root.closest("[inert],[hidden],[aria-hidden=true]")
          )
            return;
          const row = root.querySelector<HTMLElement>(
            `tr[data-viewport-row="${receipt.line.row}"]`,
          );
          if (row) row.focus({ preventScroll: true });
          else if (++tries < 8) requestAnimationFrame(land);
        };
        requestAnimationFrame(land);
      }
      return true;
    },
    [model, virtual],
  );
  const capture = useCallback(() => {
    const scroll = scrollHost;
    if (!scroll) return null;
    const item = virtual.getVirtualItemForOffset(
      scroll.scrollTop + ANCHOR_EDGE_PX,
    );
    if (!item) return null;
    const row = model.rows[item.index];
    if (!row) return null;
    return {
      old: row.old?.line,
      new: row.new?.line,
      offsetPx: item.start - scroll.scrollTop,
      heightPx: item.size,
      atTop: scroll.scrollTop <= 0,
    };
  }, [model, scrollHost, virtual]);
  useLayoutEffect(() => {
    const root = host.current;
    if (!root) return;
    const cleanup = registerSharedViewport({
      model,
      host: root,
      reveal,
      marked: () => marked.current,
      capture,
    });
    return () => {
      request.current++;
      cleanup();
    };
  }, [model, reveal, capture]);
  const cells = useMemo(() => {
    const list: { line: ViewportLine; from: number; to: number }[] = [],
      offsets = new Map<ViewportLine, number>();
    let offset = 0;
    for (const row of model.rows)
      for (const side of ["old", "new"] as const) {
        const line = row[side];
        if (!line) continue;
        offsets.set(line, offset);
        list.push({ line, from: offset, to: offset + line.text.length });
        offset += line.text.length + 1;
      }
    function at(offset: number) {
      let lo = 0,
        hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (list[mid].to < offset) lo = mid + 1;
        else hi = mid;
      }
      const cell = list[lo];
      return cell && offset >= cell.from && offset < cell.to ? cell : undefined;
    }
    return { offsets, at };
  }, [model]);
  useLayoutEffect(() => {
    const root = host.current;
    if (!root) return;
    return registerFindSource(root, {
      text: "",
      findMatches: (query, matchCase, limit) => {
        const result = model.find(query, matchCase);
        return {
          matches: result.matches.slice(0, limit).map((hit) => {
            const start = cells.offsets.get(hit.receipt.line)!;
            return { from: start + hit.from, to: start + hit.to };
          }),
          capped: result.capped || result.matches.length > limit,
        };
      },
      reveal: (from, _to, scroll) => {
        const value = cells.at(from);
        if (value && scroll) {
          const receipt = model.resolve(value.line.side, value.line.line);
          if (receipt) reveal(receipt, false);
        }
      },
      highlight: setHighlights,
    });
  }, [model, cells, reveal]);
  const byLine = useMemo(() => {
    const map = new Map<
      ViewportLine,
      { hits: ViewportTextHit[]; active?: ViewportTextHit }
    >();
    for (const range of highlights) {
      const c = cells.at(range.from);
      if (!c || range.to > c.to) continue;
      const receipt = model.resolve(c.line.side, c.line.line);
      if (!receipt) continue;
      const hit = { receipt, from: range.from - c.from, to: range.to - c.from };
      const value = map.get(c.line) ?? { hits: [] };
      value.hits.push(hit);
      if (range.active) value.active = hit;
      map.set(c.line, value);
    }
    return map;
  }, [cells, highlights, model]);
  const choose = (line: ViewportLine, shift: boolean) => {
    const receipt = model.resolve(line.side, line.line);
    if (!receipt) return;
    const anchor =
      shift && selection?.anchor.line.side === line.side
        ? selection.anchor
        : receipt;
    if (!model.range(anchor, receipt)) return;
    setSelection({ anchor, end: receipt });
    marked.current = receipt;
    setMark(receipt);
  };
  const chosen = (line: ViewportLine) =>
    selection?.anchor.line.side === line.side &&
    line.line >=
      Math.min(selection.anchor.line.line, selection.end.line.line) &&
    line.line <= Math.max(selection.anchor.line.line, selection.end.line.line);
  const bg = (line: ViewportLine | undefined) =>
    line?.change === "added"
      ? dark
        ? "#153b29"
        : "#e1f3e6"
      : line?.change === "deleted"
        ? dark
          ? "#472326"
          : "#fae2e2"
        : undefined;
  const gutter = (
    line: ViewportLine | undefined,
    side: ViewportSide,
    unified = false,
  ) =>
    line && (
      <span
        data-line-num={unified ? undefined : line.line}
        data-line-old-num={unified && side === "old" ? line.line : undefined}
        data-line-new-num={unified && side === "new" ? line.line : undefined}
        onClick={(e) => {
          e.preventDefault();
          choose(line, e.shiftKey);
        }}
        style={{
          display: "inline-block",
          minWidth: unified ? 44 : undefined,
          textAlign: "right",
          padding: "0 5px",
          cursor: "pointer",
        }}
      >
        {line.line}
        {onRequestComment &&
          (() => {
            const receipt = model.resolve(side, line.line);
            return receipt && canRequestViewportComment(model, receipt) ? (
              <button
                type="button"
                aria-label={`Add comment on ${side === "old" ? "before" : "after"} line ${line.line}`}
                onClick={(event) => {
                  event.stopPropagation();
                  const request = viewportCommentRequest(
                    model,
                    receipt,
                    selection,
                  );
                  if (request) onRequestComment(request);
                }}
              >
                +
              </button>
            ) : null;
          })()}
      </span>
    );
  const code = (line: ViewportLine | undefined) =>
    line && (
      <span
        className="diff-line-content-raw"
        style={{
          whiteSpace: model.wrap ? "pre-wrap" : "pre",
          overflowWrap: model.wrap ? "anywhere" : undefined,
          background: chosen(line)
            ? "color-mix(in srgb,currentColor 14%,transparent)"
            : undefined,
        }}
      >
        {line.change !== "context" && (
          <span
            aria-hidden
            className="diff-line-content-operator"
            data-operator={line.change === "added" ? "+" : "-"}
          >
            {line.change === "added" ? "+" : "-"}
          </span>
        )}
        <span data-template>
          <ViewportPaintedText
            line={line}
            matches={byLine.get(line)?.hits ?? []}
            active={byLine.get(line)?.active}
            syntax={model.syntax(model.resolve(line.side, line.line)!)}
          />
        </span>
        {line.noTrailingNewline && (
          <span
            data-no-newline-at-end-of-file-symbol
            aria-label="No newline at end of file"
          >
            ↵
          </span>
        )}
      </span>
    );
  return (
    <div
      ref={host}
      className="ge-qualified-pair"
      style={{
        position: "relative",
        fontSize: 12,
        lineHeight: "20px",
        fontFamily: "Menlo, Consolas, monospace",
        minWidth: 0,
      }}
      data-viewport-mark={mark?.line.row}
      onKeyDown={(e) => {
        if (
          !selection ||
          !["ArrowUp", "ArrowDown"].includes(e.key) ||
          !e.shiftKey
        )
          return;
        const r = model.resolve(
          selection.end.line.side,
          selection.end.line.line + (e.key === "ArrowDown" ? 1 : -1),
        );
        if (r) {
          e.preventDefault();
          choose(r.line, true);
          reveal(r, true);
        }
      }}
      onCopy={(e) => {
        if (!selection || document.getSelection()?.toString()) return;
        const content = model.copy(selection.anchor, selection.end);
        if (content !== null) {
          e.preventDefault();
          e.clipboardData.setData("text/plain", content);
        }
      }}
    >
      <table
        style={{
          display: "block",
          height: virtual.getTotalSize(),
          width: "100%",
          position: "relative",
        }}
        aria-rowcount={model.rows.length}
        aria-label="Paired file source"
      >
        <tbody style={{ display: "block" }}>
          {virtual.getVirtualItems().map((item) => {
            const row = model.rows[item.index],
              changed =
                row.old?.change === "deleted" || row.new?.change === "added",
              focused = mark?.line.row === row.index;
            return (
              <tr
                key={row.vendorIndex}
                data-index={item.index}
                data-line={row.vendorIndex + 1}
                data-viewport-row={item.index}
                data-state={changed ? "diff" : "plain"}
                data-source-focus-side={focused ? mark.line.side : undefined}
                className="diff-line"
                tabIndex={-1}
                ref={virtual.measureElement}
                aria-rowindex={item.index + 1}
                aria-label={
                  focused
                    ? `${mark.line.side === "old" ? "Before" : "After"} line ${mark.line.line}, comparison row ${row.index + 1} of ${model.rows.length}`
                    : undefined
                }
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    model.layout === "split"
                      ? "48px minmax(0,calc(var(--gd-diff-old-width,50%) - 48px)) 48px minmax(0,1fr)"
                      : "100px minmax(0,1fr)",
                  position: "absolute",
                  width: "100%",
                  left: 0,
                  top: 0,
                  minHeight: 20,
                  transform: `translateY(${item.start - margin}px)`,
                }}
              >
                {model.layout === "split" ? (
                  <>
                    <td
                      data-side="old"
                      className="diff-line-old-num"
                      style={{ background: bg(row.old), userSelect: "none" }}
                    >
                      {gutter(row.old, "old")}
                    </td>
                    <td
                      className="diff-line-old-content"
                      data-side="old"
                      style={{ background: bg(row.old), minWidth: 0 }}
                    >
                      {code(row.old)}
                    </td>
                    <td
                      data-side="new"
                      className="diff-line-new-num"
                      style={{ background: bg(row.new), userSelect: "none" }}
                    >
                      {gutter(row.new, "new")}
                    </td>
                    <td
                      className="diff-line-new-content"
                      data-side="new"
                      style={{ background: bg(row.new), minWidth: 0 }}
                    >
                      {code(row.new)}
                    </td>
                  </>
                ) : (
                  <>
                    <td
                      className="diff-line-num"
                      style={{
                        background: bg(row.new ?? row.old),
                        userSelect: "none",
                      }}
                    >
                      {gutter(row.old, "old", true)}
                      {gutter(row.new, "new", true)}
                    </td>
                    <td
                      className="diff-line-content"
                      style={{
                        background: bg(row.new ?? row.old),
                        minWidth: 0,
                      }}
                    >
                      {code(row.new ?? row.old)}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
