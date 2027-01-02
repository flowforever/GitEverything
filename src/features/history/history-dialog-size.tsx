import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";

const KEY = "gd-file-history-dialog-size-v1";
export type HistoryDialogSize = { width: number; height: number };
export function clampHistorySize(
  size: HistoryDialogSize,
  viewport: HistoryDialogSize,
): HistoryDialogSize {
  const maxW = Math.max(1, viewport.width - 32),
    maxH = Math.max(1, viewport.height - 32);
  const valid = (v: number, fallback: number) =>
    Number.isFinite(v) ? v : fallback;
  return {
    width: Math.round(
      Math.min(maxW, Math.max(Math.min(720, maxW), valid(size.width, 1100))),
    ),
    height: Math.round(
      Math.min(maxH, Math.max(Math.min(440, maxH), valid(size.height, 720))),
    ),
  };
}
type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const edges: readonly Edge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
export function resizeHistorySize(
  size: HistoryDialogSize,
  edge: Edge,
  dx: number,
  dy: number,
  viewport: HistoryDialogSize,
) {
  // Modal remains centered; factor two keeps the dragged edge beneath the pointer.
  return clampHistorySize(
    {
      width:
        size.width +
        (edge.includes("e") ? 2 * dx : edge.includes("w") ? -2 * dx : 0),
      height:
        size.height +
        (edge.includes("s") ? 2 * dy : edge.includes("n") ? -2 * dy : 0),
    },
    viewport,
  );
}
function viewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}
function initial() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (
      v &&
      Number.isFinite(v.width) &&
      Number.isFinite(v.height) &&
      v.width > 0 &&
      v.height > 0
    )
      return {
        width: Math.min(v.width, 10000),
        height: Math.min(v.height, 10000),
      };
  } catch {
    /* invalid local preference */
  }
  return { width: 1100, height: 720 };
}
function persist(size: HistoryDialogSize) {
  try {
    localStorage.setItem(KEY, JSON.stringify(size));
  } catch {
    /* no durable storage */
  }
}
function edgeStyle(edge: Edge): CSSProperties {
  const corner = edge.length === 2;
  return {
    position: "absolute",
    zIndex: 10,
    touchAction: "none",
    cursor: edge + "-resize",
    ...(edge.includes("n")
      ? { top: 0 }
      : edge.includes("s")
        ? { bottom: 0 }
        : { top: 8, bottom: 8 }),
    ...(edge.includes("w")
      ? { left: 0 }
      : edge.includes("e")
        ? { right: 0 }
        : { left: 8, right: 8 }),
    ...(corner
      ? { width: 12, height: 12 }
      : edge === "n" || edge === "s"
        ? { height: 6 }
        : { width: 6 }),
  };
}
export function useHistoryDialogSize() {
  const [preferred, setPreferred] = useState<HistoryDialogSize>(initial),
    [bounds, setBounds] = useState(viewport);
  const size = clampHistorySize(preferred, bounds);
  const drag = useRef<{
    id: number;
    edge: Edge;
    x: number;
    y: number;
    start: HistoryDialogSize;
    original: HistoryDialogSize;
    latest: HistoryDialogSize;
  } | null>(null);
  useEffect(() => {
    const resize = () => setBounds(viewport());
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  function down(e: PointerEvent<HTMLDivElement>, edge: Edge) {
    if (e.button !== 0 || drag.current) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: e.pointerId,
      edge,
      x: e.clientX,
      y: e.clientY,
      start: size,
      original: preferred,
      latest: size,
    };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.latest = resizeHistorySize(
      d.start,
      d.edge,
      e.clientX - d.x,
      e.clientY - d.y,
      viewport(),
    );
    setPreferred(d.latest);
  }
  function end(e: PointerEvent<HTMLDivElement>, cancel = false) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (cancel) setPreferred(d.original);
    else persist(d.latest);
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const dx = e.key === "ArrowRight" ? 16 : e.key === "ArrowLeft" ? -16 : 0,
      dy = e.key === "ArrowDown" ? 16 : e.key === "ArrowUp" ? -16 : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    e.stopPropagation();
    const next = resizeHistorySize(size, "se", dx, dy, bounds);
    setPreferred(next);
    persist(next);
  }
  return {
    size,
    handles: edges.map((edge) => (
      <div
        key={edge}
        data-history-resize={edge}
        aria-hidden={edge !== "se" ? true : undefined}
        role={edge === "se" ? "button" : undefined}
        aria-label={
          edge === "se" ? "Resize history dialog with arrow keys" : undefined
        }
        tabIndex={edge === "se" ? 0 : undefined}
        aria-keyshortcuts={
          edge === "se" ? "ArrowLeft ArrowRight ArrowUp ArrowDown" : undefined
        }
        className={
          edge === "se"
            ? "rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
            : undefined
        }
        style={edgeStyle(edge)}
        onPointerDown={(e) => down(e, edge)}
        onPointerMove={move}
        onPointerUp={(e) => end(e)}
        onPointerCancel={(e) => end(e, true)}
        onLostPointerCapture={(e) => end(e, true)}
        onKeyDown={edge === "se" ? key : undefined}
      >
        {edge === "se" && (
          <span
            aria-hidden
            className="absolute right-0.5 bottom-0.5 size-1.5 border-r border-b border-current text-muted-foreground"
          />
        )}
      </div>
    )),
  };
}
