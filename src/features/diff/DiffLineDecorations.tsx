import { ClockCounterClockwiseIcon, CopyIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { CommitAssociationLinks } from "@/features/history/CommitAssociationLinks";
import { openDiffHistory } from "@/features/history/diff-history-request";
import { copyText } from "@/lib/clipboard";
import type { CommitDetails } from "@/lib/git/types";
import { invoke } from "@/lib/tauri/invoke";
import { diffLang } from "./diff-lang";
import {
  blameWindow,
  type DiffChangeBlock,
  type DiffChangeIndex,
  type DiffPresentation,
  type DiffSide,
  oppositeChange,
  sourceLines,
} from "./diff-presentation-model";
import {
  type DiffBlameRecord,
  type DiffSources,
  type ExactDiffSource,
  readDiffBlame,
  sourceSnapshotDigest,
} from "./diff-presentation-source";
import { HighlightedLine } from "./HighlightedLine";

type Target = { cell: HTMLElement; side: DiffSide; line: number; text: string };
type Boundary = {
  cell: HTMLElement;
  side: DiffSide;
  block: DiffChangeBlock;
  position: "before" | "after" | "start" | "end";
};
type Hover =
  | {
      kind: "change";
      element: HTMLElement;
      side: DiffSide;
      block: DiffChangeBlock;
      boundary?: boolean;
    }
  | {
      kind: "blame";
      element: HTMLElement;
      source: ExactDiffSource;
      record: DiffBlameRecord;
    };
const gutterSelector =
  "td.diff-line-old-num,td.diff-line-new-num,td.diff-line-num";
const contentSelector = ".diff-line-content-raw,.diff-line-syntax-raw";
const lineRow = "tr.diff-line[data-state=diff],tr.diff-line[data-state=plain]";
const hiddenSelector = "[data-ge-side-hidden],[inert]";
function sourceNumber(cell: HTMLElement, side: DiffSide, unified: boolean) {
  const attr = unified ? `data-line-${side}-num` : "data-line-num";
  const n = Number(cell.querySelector(`[${attr}]`)?.getAttribute(attr));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
/** Mark only DOM we own through the presentation flag and restore prior
 * inertness. Native renderer widgets/comment anchors remain intact. */
function applyHiddenSide(
  host: HTMLElement,
  side: DiffSide | "split",
  owned: Set<HTMLElement>,
) {
  const wanted = new Set<HTMLElement>();
  if (side !== "split") {
    const other = side === "old" ? "new" : "old";
    const mark = (q: string) => {
      for (const node of host.querySelectorAll<HTMLElement>(q))
        wanted.add(node);
    };
    mark(`.split-diff-view-normal > .${other}-diff-table-wrapper`);
    mark(
      `.split-diff-view-wrap td[data-side="${other}"],.split-diff-view-wrap td.diff-line-extend-${other}-content,.split-diff-view-wrap td.diff-line-extend-${other}-placeholder,.split-diff-view-wrap td.diff-line-widget-${other}-content,.split-diff-view-wrap td.diff-line-widget-${other}-placeholder`,
    );
    // Remove the entirely empty side's opposite-only rows, but preserve actual
    // hunk action/header rows and selected-side comments and widgets.
    mark(
      `.split-diff-view-wrap tr.diff-line:is([data-state=diff],[data-state=plain]):has(td.diff-line-${side}-placeholder),.split-diff-view-wrap tr.diff-line-extend:has(td.diff-line-extend-${side}-placeholder),.split-diff-view-wrap tr.diff-line-widget:has(td.diff-line-widget-${side}-placeholder)`,
    );
    for (const row of host.querySelectorAll<HTMLElement>(
      `.split-diff-view-normal .${side}-diff-table-wrapper ${lineRow.split(",").join(",.split-diff-view-normal ." + side + "-diff-table-wrapper ")}`,
    ))
      if (!row.querySelector("span[data-line-num]")) wanted.add(row);
  }
  for (const node of owned)
    if (!wanted.has(node)) {
      node.removeAttribute("data-ge-side-hidden");
      if (node.hasAttribute("data-ge-side-inert")) {
        node.removeAttribute("data-ge-side-inert");
        node.removeAttribute("inert");
      }
      owned.delete(node);
    }
  for (const node of wanted)
    if (!owned.has(node)) {
      node.setAttribute("data-ge-side-hidden", "");
      if (!node.hasAttribute("inert")) {
        node.setAttribute("inert", "");
        node.setAttribute("data-ge-side-inert", "");
      }
      owned.add(node);
    }
}
function collectTargets(
  host: HTMLElement,
  mode: DiffPresentation["side"],
  onlyVisible: boolean,
) {
  const result: Target[] = [];
  const clip = host
    .closest("[data-mr-review-scroller]")
    ?.getBoundingClientRect();
  const top = (clip ? Math.max(0, clip.top) : 0) - 70,
    bottom = (clip ? Math.min(innerHeight, clip.bottom) : innerHeight) + 70;
  for (const table of host.querySelectorAll("table")) {
    if (table.closest(hiddenSelector)) continue;
    const candidates = [...table.querySelectorAll<HTMLElement>(lineRow)].filter(
      (row) => !row.closest(hiddenSelector),
    );
    let lo = 0,
      hi = candidates.length;
    const geometry =
      onlyVisible && !!candidates[0]?.getBoundingClientRect().height;
    // Full-file views can contain thousands of rows: locate first visible
    // row by monotonic table geometry instead of measuring every row on scroll.
    if (geometry)
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (candidates[mid].getBoundingClientRect().bottom < top) lo = mid + 1;
        else hi = mid;
      }
    for (let i = lo; i < candidates.length; i++) {
      const row = candidates[i];
      if (geometry && row.getBoundingClientRect().top > bottom) break;
      for (const cell of row.querySelectorAll<HTMLElement>(gutterSelector)) {
        if (cell.closest(hiddenSelector)) continue;
        const unified = cell.matches(".diff-line-num");
        const sides: DiffSide[] = unified
          ? ["new", "old"]
          : cell.matches(".diff-line-old-num")
            ? ["old"]
            : ["new"];
        const content =
          cell.nextElementSibling?.querySelector<HTMLElement>(contentSelector);
        if (!content) continue;
        for (const side of sides) {
          if (mode !== "split" && mode !== side) continue;
          const line = sourceNumber(cell, side, unified);
          if (line === null) continue;
          const exact = content.querySelector("[data-template]") ?? content;
          result.push({ cell, side, line, text: exact.textContent ?? "" });
          if (unified) break;
        }
      }
    }
  }
  return result;
}
function annotateBoundaries(
  host: HTMLElement,
  side: DiffPresentation["side"],
  model: DiffChangeIndex | null,
  owned: Set<HTMLElement>,
) {
  const wanted = new Map<HTMLElement, { side: DiffSide; line: number }>();
  if (side !== "split" && model) {
    const lines = new Map<number, HTMLElement>();
    for (const cell of host.querySelectorAll<HTMLElement>(
      `td.diff-line-${side}-num`,
    )) {
      if (cell.closest(hiddenSelector)) continue;
      const line = sourceNumber(cell, side, false),
        row = cell.closest("tr");
      if (line !== null && row) lines.set(line, row);
    }
    for (const block of side === "old"
      ? model.oldBoundaries
      : model.newBoundaries) {
      const n = side === "old" ? block.oldBoundary : block.newBoundary;
      const row = lines.get(n + 1) ?? lines.get(n);
      if (row) wanted.set(row, { side, line: lines.has(n + 1) ? n + 1 : n });
    }
  }
  for (const row of owned)
    if (!wanted.has(row)) {
      row.removeAttribute("data-ge-boundary-side");
      row.removeAttribute("data-ge-boundary-line");
      owned.delete(row);
    }
  for (const [row, anchor] of wanted) {
    owned.add(row);
    if (row.dataset.geBoundarySide !== anchor.side)
      row.dataset.geBoundarySide = anchor.side;
    if (row.dataset.geBoundaryLine !== String(anchor.line))
      row.dataset.geBoundaryLine = String(anchor.line);
  }
}
function sameTargets(a: Target[], b: Target[]) {
  return (
    a.length === b.length &&
    a.every(
      (x, i) =>
        x.cell === b[i].cell &&
        x.side === b[i].side &&
        x.line === b[i].line &&
        x.text === b[i].text,
    )
  );
}
function useRows(
  hostRef: RefObject<HTMLDivElement | null>,
  value: DiffPresentation,
  active: boolean,
  model: DiffChangeIndex | null,
) {
  const [rows, setRows] = useState<Target[]>([]);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (
      !host ||
      !active ||
      (!value.blame && !value.gutterOnly && value.side === "split")
    ) {
      setRows((prior) => (prior.length ? [] : prior));
      return;
    }
    const owned = new Set<HTMLElement>();
    const boundaryOwned = new Set<HTMLElement>();
    let dirty = true;
    let frame = 0;
    const scan = () => {
      frame = 0;
      if (dirty) {
        applyHiddenSide(host, value.side, owned);
        annotateBoundaries(host, value.side, model, boundaryOwned);
        dirty = false;
      }
      if (value.blame || value.gutterOnly || value.side !== "split") {
        const next = collectTargets(host, value.side, true);
        setRows((prior) => (sameTargets(prior, next) ? prior : next));
      } else setRows((prior) => (prior.length ? [] : prior));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(scan);
    };
    scan();
    const observer = new MutationObserver(() => {
      dirty = true;
      schedule();
    });
    observer.observe(host, { childList: true, subtree: true });
    const prioritizeDecoration = (event: MouseEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".ge-diff-change-marker,.ge-diff-blame-line")
      )
        event.stopPropagation();
    };
    host.addEventListener("mousedown", prioritizeDecoration, true);
    const resize = new ResizeObserver(schedule);
    resize.observe(host);
    document.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    });
    return () => {
      observer.disconnect();
      host.removeEventListener("mousedown", prioritizeDecoration, true);
      resize.disconnect();
      document.removeEventListener("scroll", schedule, true);
      if (frame) cancelAnimationFrame(frame);
      applyHiddenSide(host, "split", owned);
      annotateBoundaries(host, "split", null, boundaryOwned);
    };
  }, [hostRef, value.side, value.blame, value.gutterOnly, active, model]);
  return active ? rows : [];
}
function queryLines(rows: Target[], side: DiffSide) {
  const unique = new Map<number, { lineNo: number; expectedContent: string }>();
  for (const t of rows)
    if (t.side === side && !unique.has(t.line))
      unique.set(t.line, { lineNo: t.line, expectedContent: t.text });
  return [...unique.values()].sort((a, b) => a.lineNo - b.lineNo).slice(0, 200);
}
function useSourceBlame(
  source: ExactDiffSource | undefined,
  rows: Target[],
  side: DiffSide,
  enabled: boolean,
) {
  const visibleLines = useMemo(() => queryLines(rows, side), [rows, side]);
  const full = useMemo(
    () => (source?.text === undefined ? null : sourceLines(source.text)),
    [source?.text],
  );
  const lines = useMemo(
    () =>
      full
        ? blameWindow(
            visibleLines.map((x) => x.lineNo),
            full,
          )
        : visibleLines,
    [full, visibleLines],
  );
  const mutable = source?.source === "index" || source?.source === "worktree";
  const text = mutable ? source?.text : undefined;
  const [snapshot, setSnapshot] = useState<{
    text: string;
    digest: string;
  } | null>(null);
  useEffect(() => {
    if (text === undefined) return;
    let current = true;
    sourceSnapshotDigest(text)
      .then((digest) => {
        if (current) setSnapshot({ text, digest });
      })
      .catch(() => {
        if (current) setSnapshot(null);
      });
    return () => {
      current = false;
    };
  }, [text]);
  const digest =
    text !== undefined && snapshot?.text === text ? snapshot.digest : undefined;
  return useQuery({
    queryKey: [
      "diff-blame-exact",
      source?.repoPath,
      source?.path,
      source?.revision,
      source?.source,
      digest,
      lines,
    ],
    queryFn: () =>
      source ? readDiffBlame(source, lines, digest) : Promise.resolve([]),
    enabled: enabled && !!source && lines.length > 0 && (!mutable || !!digest),
    retry: false,
    staleTime: 60000,
    gcTime: 30000,
    networkMode: "always",
  });
}
function CommitHover({
  source,
  record,
}: {
  source: ExactDiffSource;
  record: DiffBlameRecord;
}) {
  const hash = record.hash;
  const q = useQuery({
    queryKey: ["diff-blame-commit", source.repoPath, hash],
    queryFn: () =>
      invoke<CommitDetails & { repoPath: string }>("git_diff_commit_details", {
        repoPath: source.repoPath,
        hash,
      }),
    enabled: record.status === "committed" && !!hash,
    retry: false,
    staleTime: 60_000,
    networkMode: "always",
  });
  const detail =
    q.data?.hash === hash && q.data.repoPath === source.repoPath
      ? q.data
      : undefined;
  return (
    <div className="ge-diff-commit-hover">
      <div className="ge-diff-commit-author">
        <span aria-hidden>
          {(record.author ?? "U").slice(0, 1).toUpperCase()}
        </span>
        <div>
          <strong>{record.author ?? "Uncommitted"}</strong>
          {record.time !== null && (
            <span className="text-muted-foreground text-xs">
              {new Date(record.time * 1000).toLocaleString()}
            </span>
          )}
        </div>
      </div>
      {hash && record.status === "committed" ? (
        <>
          <div className="ge-diff-blame-sha">
            <code>{hash}</code>
            <Button
              variant="ghost"
              size="icon-xs"
              title="Copy full commit SHA"
              aria-label="Copy full commit SHA"
              onClick={() => void copyText(hash)}
            >
              <CopyIcon className="size-3.5" />
            </Button>
          </div>
          <strong>
            {detail?.subject ?? record.summary ?? "Commit details unavailable"}
          </strong>
          {detail?.body && (
            <p className="ge-diff-blame-body">
              {detail.body.slice(0, 1200)}
              {detail.body.length > 1200 ? "…" : ""}
            </p>
          )}
          {q.isError && (
            <span className="text-xs text-muted-foreground">
              Commit details unavailable
            </span>
          )}
          <CommitAssociationLinks
            repoPath={source.repoPath}
            commit={hash}
            lens={source.lens}
            active
          />
          <Button
            variant="ghost"
            size="xs"
            className="self-end"
            onClick={() =>
              openDiffHistory({
                repoPath: source.repoPath,
                path: source.path,
                revision: source.revision,
                commit: hash,
                line: record.lineNo,
                kind: "file",
                lens: source.lens,
              })
            }
          >
            <ClockCounterClockwiseIcon className="size-3.5" />
            View History
          </Button>
        </>
      ) : (
        <span className="text-muted-foreground text-xs">
          This line has no committed source yet.
        </span>
      )}
    </div>
  );
}
function ChangeHover({
  hover,
  filePath,
}: {
  hover: Extract<Hover, { kind: "change" }>;
  filePath: string;
}) {
  const opposite = oppositeChange(hover.block, hover.side);
  const old = hover.side === "new";
  const boundary =
    hover.side === "old" ? hover.block.oldBoundary : hover.block.newBoundary;
  return (
    <div className="ge-diff-change-hover">
      <div className="ge-diff-change-hover-header">
        <strong>{old ? "Before" : "After"}</strong>
        <span data-side={old ? "old" : "new"}>{old ? "Removed" : "Added"}</span>
        {hover.boundary && <small>Boundary after line {boundary}</small>}
      </div>
      {opposite.length ? (
        <>
          <div
            className="ge-diff-change-preview"
            data-side={old ? "old" : "new"}
          >
            {opposite.slice(0, 50).map((line) => (
              <div key={line.line}>
                <span>{line.line}</span>
                <HighlightedLine
                  language={diffLang(filePath)}
                  content={line.content.slice(0, 4000)}
                />
              </div>
            ))}
          </div>
          {opposite.length > 50 && (
            <small>{opposite.length - 50} more lines</small>
          )}
          {hover.boundary && (
            <small>No corresponding line on the displayed side</small>
          )}
        </>
      ) : (
        <small>No corresponding lines on the other side</small>
      )}
    </div>
  );
}
export function DiffLineDecorations({
  hostRef,
  value,
  patch,
  model,
  sources,
  filePath,
  active,
}: {
  hostRef: RefObject<HTMLDivElement | null>;
  value: DiffPresentation;
  patch: string;
  model: DiffChangeIndex | null;
  sources: DiffSources;
  filePath: string;
  active: boolean;
}) {
  const rows = useRows(hostRef, value, active, model);
  const old = useSourceBlame(sources.old, rows, "old", active && value.blame);
  const next = useSourceBlame(sources.new, rows, "new", active && value.blame);
  const oldRecords = useMemo(
    () =>
      new Map(
        !old.isPlaceholderData && !old.isError
          ? (old.data?.map((x) => [x.lineNo, x]) ?? [])
          : [],
      ),
    [old.data, old.isPlaceholderData, old.isError],
  );
  const newRecords = useMemo(
    () =>
      new Map(
        !next.isPlaceholderData && !next.isError
          ? (next.data?.map((x) => [x.lineNo, x]) ?? [])
          : [],
      ),
    [next.data, next.isPlaceholderData, next.isError],
  );
  const oldTextLines = useMemo(
    () =>
      sources.old?.text === undefined ? null : sourceLines(sources.old.text),
    [sources.old?.text],
  );
  const newTextLines = useMemo(
    () =>
      sources.new?.text === undefined ? null : sourceLines(sources.new.text),
    [sources.new?.text],
  );
  const [hover, setHover] = useState<Hover | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelClose = () => {
    if (timeout.current !== null) {
      clearTimeout(timeout.current);
      timeout.current = null;
    }
  };
  const close = () => {
    cancelClose();
    timeout.current = setTimeout(() => setHover(null), 120);
  };
  const open = (value: Hover) => {
    cancelClose();
    setHover(value);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: dismiss on exact displayed patch/presentation change even when same DOM target remains
  useEffect(() => {
    setHover(null);
    return () => {
      if (timeout.current !== null) clearTimeout(timeout.current);
    };
  }, [
    patch,
    value.side,
    value.blame,
    value.gutterOnly,
    active,
    sources.old?.revision,
    sources.new?.revision,
    sources.old?.path,
    sources.new?.path,
  ]);
  useEffect(() => {
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHover(null);
    };
    const scroll = (e: Event) => {
      if (
        !(e.target instanceof Element) ||
        !e.target.closest(".ge-diff-detail-popover")
      )
        setHover(null);
    };
    document.addEventListener("keydown", dismiss);
    document.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("scroll", scroll, true);
    };
  }, []);
  if (!active) return null;
  const showMarkers = value.gutterOnly || value.side !== "split";
  const boundary: Boundary[] = [];
  if (value.side !== "split" && model) {
    const side = value.side,
      blocks = side === "old" ? model.oldBoundaries : model.newBoundaries;
    for (const block of blocks) {
      const n = side === "old" ? block.oldBoundary : block.newBoundary;
      const after = rows.find((t) => t.side === side && t.line === n + 1);
      const before = rows.find((t) => t.side === side && t.line === n);
      if (after)
        boundary.push({
          cell: after.cell,
          side,
          block,
          position: n === 0 ? "start" : "before",
        });
      else if (before)
        boundary.push({
          cell: before.cell,
          side,
          block,
          position:
            sources[side]?.text !== undefined &&
            sourceLines(sources[side]?.text ?? "").length === n
              ? "end"
              : "after",
        });
      else if (hostRef.current?.querySelector("[data-ge-empty-side]"))
        boundary.push({
          cell: hostRef.current.querySelector<HTMLElement>(
            "[data-ge-empty-side]",
          ) as HTMLElement,
          side,
          block,
          position: "start",
        });
    }
  }
  const marker = (
    side: DiffSide,
    block: DiffChangeBlock,
    b?: Boundary["position"],
  ) => {
    const kind = b ? (side === "old" ? "new" : "old") : side;
    const label = b
      ? "Opposite-side boundary change"
      : side === "old"
        ? "Removed line"
        : "Added line";
    return (
      <button
        type="button"
        className="ge-diff-change-marker"
        data-side={kind}
        data-boundary={b}
        aria-label={label}
        title={label}
        onMouseEnter={(e) =>
          open({
            kind: "change",
            element: e.currentTarget,
            side,
            block,
            boundary: !!b,
          })
        }
        onMouseLeave={close}
        onFocus={(e) =>
          open({
            kind: "change",
            element: e.currentTarget,
            side,
            block,
            boundary: !!b,
          })
        }
        onBlur={close}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          open({
            kind: "change",
            element: e.currentTarget,
            side,
            block,
            boundary: !!b,
          });
        }}
      />
    );
  };
  return (
    <>
      {rows.map((t) => {
        const changed = model?.[t.side].get(t.line);
        const source = sources[t.side];
        const record = (t.side === "old" ? oldRecords : newRecords).get(t.line);
        const exactLine = (t.side === "old" ? oldTextLines : newTextLines)?.[
          t.line - 1
        ];
        const verified =
          record &&
          (record.content === t.text ||
            (t.text.endsWith("\r") &&
              exactLine === record.content &&
              record.content === t.text.slice(0, -1)))
            ? record
            : undefined;
        return createPortal(
          <>
            {showMarkers && changed && marker(t.side, changed)}
            {value.blame && (
              <button
                type="button"
                className="ge-diff-blame-line"
                data-unavailable={!verified || undefined}
                disabled={!verified || !source}
                title={
                  verified
                    ? verified.status === "uncommitted"
                      ? "Uncommitted"
                      : `${verified.author ?? ""} · ${verified.hash?.slice(0, 7) ?? ""}`
                    : "Blame unavailable for this exact version"
                }
                onMouseEnter={(e) => {
                  if (verified && source)
                    open({
                      kind: "blame",
                      element: e.currentTarget,
                      source,
                      record: verified,
                    });
                }}
                onMouseLeave={close}
                onFocus={(e) => {
                  if (verified && source)
                    open({
                      kind: "blame",
                      element: e.currentTarget,
                      source,
                      record: verified,
                    });
                }}
                onBlur={close}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (
                    source &&
                    verified?.hash &&
                    verified.status === "committed"
                  )
                    openDiffHistory({
                      repoPath: source.repoPath,
                      path: source.path,
                      revision: source.revision,
                      commit: verified.hash,
                      line: verified.lineNo,
                      kind: "file",
                      lens: source.lens,
                    });
                }}
              >
                {verified ? (
                  verified.status === "uncommitted" ? (
                    "Uncommitted"
                  ) : (
                    <>
                      {verified.author ?? "Unknown"} ·{" "}
                      <code>{verified.hash?.slice(0, 7)}</code>
                    </>
                  )
                ) : (t.side === "old" ? old.isFetching : next.isFetching) ? (
                  "Loading…"
                ) : (
                  "Unavailable"
                )}
              </button>
            )}
          </>,
          t.cell,
          `row-${t.side}-${t.line}`,
        );
      })}
      {boundary.map((b, i) =>
        createPortal(
          marker(b.side, b.block, b.position),
          b.cell,
          `boundary-${b.side}-${i}`,
        ),
      )}
      {hover?.element.isConnected &&
        createPortal(
          <DetailPopover
            hover={hover}
            filePath={filePath}
            onEnter={cancelClose}
            onLeave={close}
          />,
          document.body,
        )}
    </>
  );
}
function DetailPopover({
  hover,
  filePath,
  onEnter,
  onLeave,
}: {
  hover: Hover;
  filePath: string;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0, ready: false });
  useLayoutEffect(() => {
    const r = hover.element.getBoundingClientRect(),
      p = ref.current?.getBoundingClientRect();
    if (!p) return;
    let left = hover.kind === "blame" ? r.right + 7 : r.left + 12;
    if (left + p.width > innerWidth - 8)
      left = Math.max(8, innerWidth - p.width - 8);
    let top = hover.kind === "blame" ? r.top : r.bottom + 6;
    if (top + p.height > innerHeight - 8)
      top = Math.max(8, r.top - p.height - 6);
    setPos({ left, top, ready: true });
  }, [hover]);
  return (
    <div
      ref={ref}
      role={hover.kind === "blame" ? "dialog" : "tooltip"}
      className="ge-diff-detail-popover"
      style={{
        left: pos.left,
        top: pos.top,
        visibility: pos.ready ? "visible" : "hidden",
      }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      {hover.kind === "blame" ? (
        <CommitHover source={hover.source} record={hover.record} />
      ) : (
        <ChangeHover hover={hover} filePath={filePath} />
      )}
    </div>
  );
}
